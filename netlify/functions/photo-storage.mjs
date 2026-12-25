import { createHash, randomUUID } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createFirebaseAdminServices, FieldValue } from "./firebase-admin-rest.mjs";
import { FirebaseTokenVerificationError, verifyFirebaseIdToken } from "./firebase-token.mjs";

const MAX_PHOTO_BYTES = 250 * 1024;
const MAX_BACKUP_PHOTO_BYTES = 5 * 1024 * 1024;
const SIGNED_URL_SECONDS = 3600;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

let adminServices;
function getAdminServices() {
  if (adminServices) return adminServices;
  const rawAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawAccount) throw new RequestError(503, "FIREBASE_SERVICE_ACCOUNT_JSON belum diatur pada server.");

  let serviceAccount;
  try { serviceAccount = JSON.parse(rawAccount); }
  catch { throw new RequestError(503, "FIREBASE_SERVICE_ACCOUNT_JSON bukan JSON yang valid."); }

  const projectId = process.env.VITE_FIREBASE_PROJECT_ID || serviceAccount.project_id;
  if (!projectId || !serviceAccount.client_email || !serviceAccount.private_key) {
    throw new RequestError(503, "Konfigurasi Firebase Admin belum lengkap pada Netlify.");
  }
  if (serviceAccount.project_id && serviceAccount.project_id !== projectId) {
    throw new RequestError(503, "Service account Firebase tidak cocok dengan proyek aplikasi.");
  }

  adminServices = {
    ...createFirebaseAdminServices({ projectId, serviceAccount }),
    projectId,
  };
  return adminServices;
}

let r2Resources;
function getR2Resources() {
  if (r2Resources) return r2Resources;
  const { R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  if (!R2_ACCOUNT_ID || !R2_BUCKET_NAME || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
    throw new RequestError(503, "Konfigurasi bucket Cloudflare R2 belum lengkap pada server.");
  }
  r2Resources = {
    bucket: R2_BUCKET_NAME,
    client: new S3Client({
      region: "auto",
      endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
    }),
  };
  return r2Resources;
}

function readBearerToken(request) {
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match) throw new RequestError(401, "Sesi Firebase tidak ditemukan.");
  return match[1];
}

async function requireActiveStaff(request) {
  const services = getAdminServices();
  const { db, projectId } = services;
  let identity;
  try { identity = await verifyFirebaseIdToken(readBearerToken(request), projectId); }
  catch (error) {
    if (error instanceof RequestError) throw error;
    console.error("Firebase ID token verification failed", {
      code: error?.code || "",
      name: error?.name || "",
      message: error?.message || String(error),
    });
    if (error instanceof FirebaseTokenVerificationError && error.status === 503) {
      throw new RequestError(503, "Layanan verifikasi Firebase sementara tidak tersedia. Coba lagi sebentar.");
    }
    throw new RequestError(401, "Sesi Firebase tidak valid atau sudah berakhir. Silakan masuk kembali.");
  }
  const profile = await db.collection("users").doc(identity.uid).get();
  const data = profile.data();
  if (!profile.exists || data?.aktif !== true || !["Admin", "Guru"].includes(data?.role)) {
    throw new RequestError(403, "Akun tidak aktif atau tidak memiliki akses staf.");
  }
  return {
    uid: identity.uid,
    role: data.role,
    kelasIds: Array.isArray(data.kelasIds) ? data.kelasIds : data.kelas ? [data.kelas] : [],
    db,
  };
}

function validateMetadata(body) {
  const studentId = typeof body.studentId === "string" ? body.studentId.trim() : "";
  const year = typeof body.year === "string" ? body.year : "";
  const semester = typeof body.semester === "string" ? body.semester : "";
  const match = /^(\d{4})\/(\d{4})$/.exec(year);
  if (!studentId || studentId.length > 1500 || studentId.includes("/") || studentId.trim() !== studentId) {
    throw new RequestError(400, "ID siswa tidak valid.");
  }
  if (!match || Number(match[2]) !== Number(match[1]) + 1) throw new RequestError(400, "Tahun pelajaran tidak valid.");
  if (!["Semester 1", "Semester 2"].includes(semester)) throw new RequestError(400, "Semester foto tidak valid.");
  return { studentId, year, semester };
}

function validateOwnedObjectKey(uid, { studentId, year, objectKey }) {
  if (typeof objectKey !== "string") throw new RequestError(400, "Kunci foto tidak valid.");
  const prefix = `fotos/${uid}/${studentId}/${year.replace("/", "-")}/`;
  const filename = objectKey.startsWith(prefix) ? objectKey.slice(prefix.length) : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$/i.test(filename)) {
    throw new RequestError(403, "Kunci foto tidak sesuai dengan akun dan siswa.");
  }
  return objectKey;
}

function isStudentPhotoObjectKey(objectKey, studentId, year) {
  const [folder, ownerId, storedStudentId, storedYear, filename, ...extra] = String(objectKey || "").split("/");
  return folder === "fotos"
    && Boolean(ownerId)
    && storedStudentId === studentId
    && storedYear === year.replace("/", "-")
    && extra.length === 0
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$/i.test(filename || "");
}

async function getStudent(db, studentId) {
  const snapshot = await db.collection("siswa").doc(studentId).get();
  const data = snapshot.data();
  if (!snapshot.exists || data?.deleting === true) throw new RequestError(404, "Siswa tidak ditemukan atau sedang dihapus.");
  return data;
}

function assertClassAccess(actor, className) {
  if (actor.role !== "Admin" && !actor.kelasIds.includes(className)) {
    throw new RequestError(403, "Siswa ini tidak termasuk kelas yang ditugaskan kepada akun Anda.");
  }
}

function assertStudentClassAccess(actor, student) {
  assertClassAccess(actor, student.kelas);
}

async function handleStartUpload(body, actor) {
  const metadata = validateMetadata(body);
  const student = await getStudent(actor.db, metadata.studentId);
  assertStudentClassAccess(actor, student);
  const { bucket, client } = getR2Resources();
  const objectKey = `fotos/${actor.uid}/${metadata.studentId}/${metadata.year.replace("/", "-")}/${randomUUID()}.jpg`;
  const uploadUrl = await getSignedUrl(client, new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    ContentType: "image/jpeg",
  }), { expiresIn: 300 });
  return jsonResponse(200, { uploadUrl, objectKey });
}

async function handleFinishUpload(body, actor) {
  const metadata = validateMetadata(body);
  const objectKey = validateOwnedObjectKey(actor.uid, { ...metadata, objectKey: body.objectKey });
  const student = await getStudent(actor.db, metadata.studentId);
  assertStudentClassAccess(actor, student);
  const replacePhotoId = typeof body.replacePhotoId === "string" ? body.replacePhotoId : "";
  if (body.replacePhotoId !== undefined && !/^[a-f0-9]{64}$/i.test(replacePhotoId)) {
    throw new RequestError(400, "ID foto pengganti tidak valid.");
  }
  const { bucket, client } = getR2Resources();

  let object;
  try { object = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey })); }
  catch (error) {
    if (error?.name === "NotFound" || error?.name === "NoSuchKey" || error?.$metadata?.httpStatusCode === 404) {
      throw new RequestError(400, "Berkas unggahan tidak ditemukan. Coba unggah ulang.");
    }
    throw error;
  }
  if (!object.ContentLength || object.ContentLength > MAX_PHOTO_BYTES || object.ContentType !== "image/jpeg") {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey }));
    throw new RequestError(400, "Foto harus berupa JPEG dengan ukuran maksimal 250 KB setelah kompresi.");
  }

  const photoId = createHash("sha256").update(objectKey).digest("hex");
  const photoRef = actor.db.collection("foto").doc(replacePhotoId || photoId);
  const photoData = {
    studentId: metadata.studentId,
    siswa: student.nama || "",
    kelas: student.kelas || "",
    url: "",
    storagePath: objectKey,
    storageProvider: "r2",
    semester: `${metadata.semester} (${metadata.year})`,
    tahunPelajaran: metadata.year,
  };
  let previousPhoto;
  try {
    await actor.db.runTransaction(async (transaction) => {
      const current = await transaction.get(photoRef);
      if (replacePhotoId) {
        const currentPhoto = current.data();
        if (!current.exists
          || currentPhoto.storageProvider !== "r2"
          || currentPhoto.studentId !== metadata.studentId
          || currentPhoto.tahunPelajaran !== metadata.year
          || !String(currentPhoto.semester || "").startsWith(metadata.semester)) {
          throw new RequestError(409, "Foto yang akan diganti tidak lagi cocok dengan siswa, semester, atau tahun pelajaran ini.");
        }
        previousPhoto = currentPhoto;
        transaction.update(photoRef, {
          ...photoData,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: actor.uid,
        });
      } else if (current.exists) {
        if (current.data().storagePath !== objectKey) throw new RequestError(409, "ID foto sudah digunakan.");
      } else {
        transaction.create(photoRef, {
          ...photoData,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: actor.uid,
        });
      }
    });
  } catch (error) {
    const current = await photoRef.get();
    if (!current.exists || current.data().storagePath !== objectKey) {
      try { await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey })); }
      catch (cleanupError) {
        console.error("R2 cleanup after Firestore failure", cleanupError);
        throw new RequestError(500, "Foto belum tercatat dan berkas sementara belum dapat dibersihkan.");
      }
      throw error;
    }
  }

  let cleanupPending = false;
  if (previousPhoto?.storagePath && previousPhoto.storagePath !== objectKey) {
    if (previousPhoto.storageProvider === "r2"
      && isStudentPhotoObjectKey(previousPhoto.storagePath, metadata.studentId, metadata.year)) {
      try {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: previousPhoto.storagePath }));
      } catch (error) {
        console.error("Could not clean up replaced student photo", error);
        cleanupPending = true;
      }
    } else {
      cleanupPending = true;
    }
  }
  return jsonResponse(200, { photoId: photoRef.id, cleanupPending });
}

async function handleCleanupUpload(body, actor) {
  const metadata = validateMetadata(body);
  const objectKey = validateOwnedObjectKey(actor.uid, { ...metadata, objectKey: body.objectKey });
  const { bucket, client } = getR2Resources();
  const linkedPhoto = await actor.db.collection("foto").where("storagePath", "==", objectKey).limit(1).get();
  if (!linkedPhoto.empty) return jsonResponse(409, { error: "Foto sudah tercatat; berkas tidak dihapus." });
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey }));
  return jsonResponse(200, { cleaned: true });
}

async function handleReadPhoto(body, actor) {
  const photoId = typeof body.photoId === "string" ? body.photoId.trim() : "";
  if (!/^[a-f0-9]{64}$/i.test(photoId)) throw new RequestError(400, "ID foto tidak valid.");
  const photoSnapshot = await actor.db.collection("foto").doc(photoId).get();
  const photo = photoSnapshot.data();
  if (!photoSnapshot.exists || photo?.storageProvider !== "r2" || typeof photo.storagePath !== "string") {
    throw new RequestError(404, "Foto tidak ditemukan.");
  }
  const student = await getStudent(actor.db, photo.studentId);
  assertClassAccess(actor, photo.kelas || student.kelas);
  if (student.deleting === true) throw new RequestError(404, "Foto tidak tersedia.");
  const { bucket, client } = getR2Resources();
  const url = await getSignedUrl(client, new GetObjectCommand({
    Bucket: bucket,
    Key: photo.storagePath,
  }), { expiresIn: SIGNED_URL_SECONDS });
  return jsonResponse(200, { url, expiresIn: SIGNED_URL_SECONDS });
}

async function handleDownloadPhoto(body, actor) {
  const photoId = typeof body.photoId === "string" ? body.photoId.trim() : "";
  if (!/^[a-f0-9]{64}$/i.test(photoId)) throw new RequestError(400, "ID foto tidak valid.");
  const photoSnapshot = await actor.db.collection("foto").doc(photoId).get();
  const photo = photoSnapshot.data();
  if (!photoSnapshot.exists || photo?.storageProvider !== "r2" || typeof photo.storagePath !== "string") {
    throw new RequestError(404, "Foto tidak ditemukan.");
  }
  const student = await getStudent(actor.db, photo.studentId);
  assertClassAccess(actor, photo.kelas || student.kelas);
  const { bucket, client } = getR2Resources();
  const object = await client.send(new GetObjectCommand({
    Bucket: bucket,
    Key: photo.storagePath,
  }));
  if (!object.Body) throw new RequestError(502, "Berkas foto dari penyimpanan kosong.");
  const bytes = await object.Body.transformToByteArray();
  return new Response(bytes, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "image/jpeg",
    },
  });
}

async function getBackupPhotoRecord(body, actor) {
  if (actor.role !== "Admin") throw new RequestError(403, "Hanya Admin yang dapat memproses foto backup.");
  const targetType = body.targetType;
  const targetId = typeof body.targetId === "string" ? body.targetId.trim() : "";
  if (!["foto", "sampah"].includes(targetType) || !targetId || targetId.includes("/") || targetId.length > 1500) {
    throw new RequestError(400, "Referensi foto backup tidak valid.");
  }
  const snapshot = await actor.db.collection(targetType).doc(targetId).get();
  if (!snapshot.exists) throw new RequestError(404, "Foto backup tidak ditemukan.");
  const entry = snapshot.data();
  if (targetType === "sampah" && entry.originalCollection !== "foto") {
    throw new RequestError(400, "Data kotak sampah bukan foto.");
  }
  const photo = targetType === "foto" ? entry : entry.data;
  if (photo?.storageProvider !== "r2" || typeof photo.storagePath !== "string" || !photo.storagePath) {
    throw new RequestError(400, "Foto ini tidak tersimpan di R2.");
  }
  return { targetType, targetId, entry, photo };
}

async function handleBackupDownloadPhoto(body, actor) {
  const { photo } = await getBackupPhotoRecord(body, actor);
  const { bucket, client } = getR2Resources();
  const metadata = await client.send(new HeadObjectCommand({
    Bucket: bucket,
    Key: photo.storagePath,
  }));
  if (metadata.ContentLength > MAX_BACKUP_PHOTO_BYTES) {
    throw new RequestError(413, "Foto backup melebihi batas maksimal 5 MB.");
  }
  const object = await client.send(new GetObjectCommand({
    Bucket: bucket,
    Key: photo.storagePath,
  }));
  if (!object.Body) throw new RequestError(502, "Berkas foto backup kosong.");
  return new Response(await object.Body.transformToByteArray(), {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": object.ContentType || photo.contentType || "image/jpeg",
    },
  });
}

async function handleRestoreBackupPhoto(body, actor) {
  if (actor.role !== "Admin") throw new RequestError(403, "Hanya Admin yang dapat memulihkan foto backup.");
  const targetType = body.targetType;
  const targetId = typeof body.targetId === "string" ? body.targetId.trim() : "";
  const contentType = typeof body.contentType === "string" ? body.contentType : "";
  const encoded = typeof body.data === "string" ? body.data : "";
  if (!["foto", "sampah"].includes(targetType) || !targetId || targetId.includes("/") || targetId.length > 1500) {
    throw new RequestError(400, "Referensi foto backup tidak valid.");
  }
  if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(contentType)) {
    throw new RequestError(400, "Format foto backup tidak didukung.");
  }
  if (!encoded || encoded.length > Math.ceil(MAX_BACKUP_PHOTO_BYTES / 3) * 4
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw new RequestError(400, "Isi foto backup tidak valid.");
  }
  const bytes = Buffer.from(encoded, "base64");
  if (!bytes.length || bytes.length > MAX_BACKUP_PHOTO_BYTES) {
    throw new RequestError(413, "Ukuran foto backup melebihi batas maksimal 5 MB.");
  }
  const reference = actor.db.collection(targetType).doc(targetId);
  const snapshot = await reference.get();
  if (!snapshot.exists) throw new RequestError(404, "Data foto tujuan tidak ditemukan.");
  const entry = snapshot.data();
  if (targetType === "sampah" && entry.originalCollection !== "foto") {
    throw new RequestError(400, "Data kotak sampah bukan foto.");
  }
  const photo = targetType === "foto" ? entry : entry.data;
  if (!photo || typeof photo !== "object") throw new RequestError(400, "Metadata foto backup tidak valid.");
  const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[contentType];
  const { bucket, client } = getR2Resources();
  const backupId = createHash("sha256").update(`${targetType}/${targetId}`).digest("hex").slice(0, 20);
  const contentHash = createHash("sha256").update(bytes).digest("hex").slice(0, 20);
  const objectKey = photo.storageProvider === "r2"
    && isStudentPhotoObjectKey(photo.storagePath, photo.studentId, photo.tahunPelajaran)
    ? photo.storagePath
    : `fotos/${actor.uid}/backup/${backupId}-${contentHash}.${extension}`;
  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    Body: bytes,
    ContentType: contentType,
  }));
  try {
    const restoredPhoto = { ...photo, storageProvider: "r2", storagePath: objectKey, contentType };
    if (targetType === "foto") await reference.update(restoredPhoto);
    else await reference.update({ data: restoredPhoto });
  } catch (error) {
    try { await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey })); }
    catch (cleanupError) {
      console.error("Could not clean up restored backup photo", cleanupError);
    }
    throw error;
  }
  return jsonResponse(200, { restored: true });
}

async function handleDeletePhoto(body, actor) {
  if (actor.role !== "Admin") throw new RequestError(403, "Hanya Admin yang dapat menghapus foto.");
  const photoId = typeof body.photoId === "string" ? body.photoId.trim() : "";
  if (!/^[a-f0-9]{64}$/i.test(photoId)) throw new RequestError(400, "ID foto tidak valid.");
  const photoRef = actor.db.collection("foto").doc(photoId);
  const snapshot = await photoRef.get();
  const photo = snapshot.data();
  if (!snapshot.exists || photo?.storageProvider !== "r2" || typeof photo.storagePath !== "string") {
    throw new RequestError(404, "Foto R2 tidak ditemukan.");
  }
  const { bucket, client } = getR2Resources();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: photo.storagePath }));
  await photoRef.delete();
  return jsonResponse(200, { deleted: true });
}

export default async function photoStorageHandler(request) {
  if (request.method !== "POST") return jsonResponse(405, { error: "Metode tidak diizinkan." });
  let body;
  try {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > 8 * 1024 * 1024) {
      return jsonResponse(413, { error: "Ukuran permintaan melebihi batas." });
    }
    body = JSON.parse(text);
  }
  catch { return jsonResponse(400, { error: "Isi permintaan tidak valid." }); }

  try {
    const actor = await requireActiveStaff(request);
    switch (body?.action) {
      case "start-upload": return await handleStartUpload(body, actor);
      case "finish-upload": return await handleFinishUpload(body, actor);
      case "cleanup-upload": return await handleCleanupUpload(body, actor);
      case "read": return await handleReadPhoto(body, actor);
      case "download": return await handleDownloadPhoto(body, actor);
      case "backup-download": return await handleBackupDownloadPhoto(body, actor);
      case "restore-backup-photo": return await handleRestoreBackupPhoto(body, actor);
      case "delete": return await handleDeletePhoto(body, actor);
      default: throw new RequestError(400, "Aksi penyimpanan foto tidak dikenal.");
    }
  } catch (error) {
    if (error instanceof RequestError) return jsonResponse(error.status, { error: error.message });
    console.error("Private photo storage request failed", error);
    return jsonResponse(500, { error: "Penyimpanan foto gagal. Periksa konfigurasi fungsi dan bucket R2." });
  }
}
