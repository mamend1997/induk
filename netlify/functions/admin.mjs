import { randomBytes, randomUUID } from "node:crypto";
import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createDocumentSetWrite, createFirebaseAdminServices, FieldValue, FirebaseRestError } from "./firebase-admin-rest.mjs";
import { FirebaseTokenVerificationError, verifyFirebaseIdToken } from "./firebase-token.mjs";

const TRASHABLE_COLLECTIONS = new Set(["siswa", "alumni", "nilai", "foto", "absensi", "riwayat_siswa"]);
const BACKUP_COLLECTIONS = new Set(["siswa", "alumni", "nilai", "foto", "absensi", "penempatan_siswa", "riwayat_siswa", "kelas", "tahun_pelajaran", "users", "konfigurasi", "mata_pelajaran", "activity_logs", "sampah"]);
const ALLOWED_ROLES = new Set(["Admin", "Guru"]);
const ALLOWED_SCHOOL_LEVELS = new Set(["PAUD", "SD", "MI", "SMP", "MTs", "SMA", "MA", "SMK"]);
const ALLOWED_GRADE_LEVELS = new Set(["Kelompok A", "Kelompok B", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"]);
const ALLOWED_ACTIVITY_TYPES = new Set(["login", "logout", "create", "update", "delete", "move", "move-class", "restore", "permanent-delete", "deactivate", "import", "rollover", "transfer", "exit", "reactivate", "graduate", "backup"]);
const ALLOWED_ACTIVITY_RESOURCES = new Set(["account", "profile", "student", "alumni", "grade", "attendance", "photo", "subject", "class", "academic-year", "school-identity", "trash", "backup"]);
const MAX_REQUEST_BYTES = 500 * 1024;
const MAX_IMAGE_DATA_LENGTH = 220000;

function serializeBackupValue(value) {
  if (value && typeof value.toDate === "function") {
    return { __bukuIndukTimestamp: value.toDate().toISOString() };
  }
  if (value instanceof Date) return { __bukuIndukTimestamp: value.toISOString() };
  if (Array.isArray(value)) return value.map(serializeBackupValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, serializeBackupValue(child)]));
  }
  return value;
}

function deserializeBackupValue(value) {
  if (Array.isArray(value)) return value.map(deserializeBackupValue);
  if (value && typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === "__bukuIndukTimestamp"
      && typeof value.__bukuIndukTimestamp === "string"
      && Number.isFinite(Date.parse(value.__bukuIndukTimestamp))) {
      return new Date(value.__bukuIndukTimestamp);
    }
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, deserializeBackupValue(child)]));
  }
  return value;
}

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
    throw new RequestError(503, "Konfigurasi Firebase Admin belum lengkap pada server.");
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

function readBearerToken(request) {
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match) throw new RequestError(401, "Sesi Firebase tidak ditemukan.");
  return match[1];
}

async function requireStaff(request) {
  const services = getAdminServices();
  let identity;
  try { identity = await verifyFirebaseIdToken(readBearerToken(request), services.projectId); }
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
  const profileSnapshot = await services.db.collection("users").doc(identity.uid).get();
  const profile = profileSnapshot.data();
  if (!profileSnapshot.exists || profile?.aktif !== true || !ALLOWED_ROLES.has(profile?.role)) {
    throw new RequestError(403, "Hanya staf aktif yang dapat mengakses data ini.");
  }
  return { ...services, uid: identity.uid, role: profile.role, profile };
}

async function requireAdmin(request) {
  const actor = await requireStaff(request);
  if (actor.role !== "Admin") {
    throw new RequestError(403, "Hanya administrator aktif yang dapat mengelola pengaturan ini.");
  }
  return actor;
}

function validateId(value, label) {
  if (typeof value !== "string" || !value.trim() || value.includes("/") || value.length > 1500) {
    throw new RequestError(400, `${label} tidak valid.`);
  }
  return value.trim();
}

export function validateActivity(body) {
  const activityType = typeof body.activityType === "string" ? body.activityType : "";
  const resourceType = typeof body.resourceType === "string" ? body.resourceType : "";
  const count = body.count === undefined ? 1 : body.count;
  if (!ALLOWED_ACTIVITY_TYPES.has(activityType)) throw new RequestError(400, "Jenis aktivitas tidak valid.");
  if (!ALLOWED_ACTIVITY_RESOURCES.has(resourceType)) throw new RequestError(400, "Jenis data aktivitas tidak valid.");
  if (!Number.isInteger(count) || count < 0 || count > 100000) throw new RequestError(400, "Jumlah data aktivitas tidak valid.");
  if (["login", "logout"].includes(activityType) && resourceType !== "account") {
    throw new RequestError(400, "Aktivitas masuk dan keluar harus terkait akun.");
  }
  return { activityType, resourceType, count };
}

export function validatePasswordReset(body) {
  const uid = validateId(body.uid, "ID pengguna");
  if (body.mode === "generate") return { uid, mode: "generate" };
  if (body.mode !== "custom") throw new RequestError(400, "Pilih cara reset kata sandi.");
  const password = typeof body.password === "string" ? body.password : "";
  if (password.length < 6 || password.length > 128) {
    throw new RequestError(400, "Kata sandi harus berisi 6 sampai 128 karakter.");
  }
  return { uid, mode: "custom", password };
}

async function exportBackup(actor) {
  const entries = await Promise.all([...BACKUP_COLLECTIONS].map(async (collectionName) => {
    const snapshot = await actor.db.collection(collectionName).get();
    return [collectionName, snapshot.docs.map((item) => ({
      id: item.id,
      data: serializeBackupValue(item.data()),
    }))];
  }));
  return jsonResponse(200, {
    format: "buku-induk-digital-backup",
    version: 1,
    projectId: actor.projectId,
    exportedAt: new Date().toISOString(),
    collections: Object.fromEntries(entries),
  });
}

async function restoreBackupChunk(body, actor) {
  const collectionName = body.collectionName;
  if (typeof collectionName !== "string" || !BACKUP_COLLECTIONS.has(collectionName)) {
    throw new RequestError(400, "Koleksi backup tidak valid.");
  }
  if (!Array.isArray(body.documents) || !body.documents.length || body.documents.length > 100) {
    throw new RequestError(400, "Pilih antara 1 sampai 100 dokumen backup per bagian.");
  }
  const seenIds = new Set();
  const writes = body.documents.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new RequestError(400, "Dokumen backup tidak valid.");
    const id = validateId(item.id, "ID dokumen backup");
    if (seenIds.has(id)) throw new RequestError(400, "ID dokumen backup duplikat.");
    seenIds.add(id);
    if (!item.data || typeof item.data !== "object" || Array.isArray(item.data)) {
      throw new RequestError(400, "Data dokumen backup tidak valid.");
    }
    const data = deserializeBackupValue(item.data);
    if (collectionName === "users" && id === actor.uid) {
      data.role = actor.role;
      data.aktif = true;
      delete data.deletedAt;
      delete data.deletedBy;
    }
    return createDocumentSetWrite(actor.db.collection(collectionName).doc(id), data);
  });
  await actor.db.commit(writes);
  return jsonResponse(200, { restored: writes.length });
}

async function resetUserPassword(body, actor) {
  const values = validatePasswordReset(body);
  const profileSnapshot = await actor.db.collection("users").doc(values.uid).get();
  if (!profileSnapshot.exists || profileSnapshot.data()?.deletedAt) throw new RequestError(404, "Pengguna tidak ditemukan.");
  const password = values.mode === "generate"
    ? randomBytes(18).toString("base64url")
    : values.password;
  await actor.auth.updateUser(values.uid, { password });
  return jsonResponse(200, {
    reset: true,
    ...(values.mode === "generate" ? { password } : {}),
  });
}

async function recordActivity(body, actor) {
  const values = validateActivity(body);
  const record = {
    actorUid: actor.uid,
    actorName: String(actor.profile?.nama || "").trim().slice(0, 120),
    actorRole: actor.role,
    ...values,
    createdAt: FieldValue.serverTimestamp(),
  };
  await actor.db.collection("activity_logs").doc().set(record);
  return jsonResponse(201, { recorded: true });
}

function activityTimestampMillis(value) {
  const date = value && typeof value.toDate === "function" ? value.toDate() : new Date(value || 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

async function listActivityLogs(actor) {
  const snapshot = await actor.db.collection("activity_logs").get();
  const logs = snapshot.docs
    .map((item) => ({ ...item.data(), id: item.id }))
    .sort((left, right) => activityTimestampMillis(right.createdAt) - activityTimestampMillis(left.createdAt)
      || String(right.id).localeCompare(String(left.id)));
  return jsonResponse(200, { logs });
}

async function clearActivityLogs(actor) {
  const snapshot = await actor.db.collection("activity_logs").get();
  let deleted = 0;
  let failed = 0;
  for (let start = 0; start < snapshot.docs.length; start += 400) {
    const batch = snapshot.docs.slice(start, start + 400);
    try {
      await actor.db.commit(batch.map((item) => ({ delete: item.ref.name })));
      deleted += batch.length;
    } catch (error) {
      failed += batch.length;
      console.error("Activity log deletion batch failed", {
        message: error?.message || String(error),
      });
    }
  }
  return jsonResponse(failed ? 207 : 200, { deleted, failed });
}

export function validateSubject(body) {
  const nama = typeof body.nama === "string" ? body.nama.trim() : "";
  const kode = typeof body.kode === "string" ? body.kode.trim().toUpperCase() : "";
  const jenjangKelas = Array.isArray(body.jenjangKelas)
    ? [...new Set(body.jenjangKelas.map((level) => typeof level === "string" ? level.trim() : ""))]
    : [];
  const kategori = typeof body.kategori === "string" ? body.kategori : "";
  const namaGuru = typeof body.namaGuru === "string" ? body.namaGuru.trim() : "";
  if (!nama || nama.length > 120) throw new RequestError(400, "Nama mata pelajaran wajib diisi (maksimal 120 karakter).");
  if (kode.length > 20) throw new RequestError(400, "Kode mapel maksimal 20 karakter.");
  if (!jenjangKelas.length || jenjangKelas.some((level) => !ALLOWED_GRADE_LEVELS.has(level))) {
    throw new RequestError(400, "Pilih minimal satu jenjang kelas yang valid.");
  }
  if (!["Umum", "Mulok"].includes(kategori)) throw new RequestError(400, "Kategori mata pelajaran tidak valid.");
  if (!namaGuru || namaGuru.length > 120) throw new RequestError(400, "Nama guru wajib diisi (maksimal 120 karakter).");
  return { nama, namaNormalisasi: nama.toLocaleLowerCase("id-ID"), kode, jenjangKelas, kategori, namaGuru };
}

async function listSubjects(actor) {
  const snapshot = await actor.db.collection("mata_pelajaran").get();
  const subjects = snapshot.docs
    .map((item) => ({ ...item.data(), id: item.id }))
    .sort((left, right) => String(left.nama || "").localeCompare(String(right.nama || ""), "id"));
  return jsonResponse(200, { subjects });
}

async function saveSubject(body, actor) {
  const values = validateSubject(body);
  const collectionRef = actor.db.collection("mata_pelajaran");
  const subjectId = body.subjectId ? validateId(body.subjectId, "ID mata pelajaran") : "";
  const subjectRef = subjectId ? collectionRef.doc(subjectId) : collectionRef.doc();
  let created = false;

  await actor.db.runTransaction(async (transaction) => {
    const records = await transaction.get(collectionRef);
    const current = subjectId ? await transaction.get(subjectRef) : null;
    if (subjectId && !current.exists) throw new RequestError(404, "Mata pelajaran tidak ditemukan.");
    if (records.docs.some((item) => item.id !== subjectRef.id
      && String(item.data().nama || "").trim().toLocaleLowerCase("id-ID") === values.namaNormalisasi)) {
      throw new RequestError(409, "Mata pelajaran tersebut sudah terdaftar.");
    }

    created = !current;
    const changes = {
      ...values,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: actor.uid,
    };
    if (created) {
      changes.createdAt = FieldValue.serverTimestamp();
      changes.createdBy = actor.uid;
    }
    transaction.set(subjectRef, changes, { merge: true });
  });

  return jsonResponse(created ? 201 : 200, {
    subject: { ...values, id: subjectRef.id },
  });
}

async function deleteSubject(body, actor) {
  const subjectId = validateId(body.subjectId, "ID mata pelajaran");
  const subjectRef = actor.db.collection("mata_pelajaran").doc(subjectId);
  const subject = await subjectRef.get();
  if (!subject.exists) throw new RequestError(404, "Mata pelajaran tidak ditemukan.");
  await subjectRef.delete();
  return jsonResponse(200, { deleted: true, subjectId });
}

function validateImageData(value, fieldName, optional = true) {
  if (value === undefined && optional) return undefined;
  if (value === null || value === "") return "";
  if (typeof value !== "string" || value.length > MAX_IMAGE_DATA_LENGTH
    || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) {
    throw new RequestError(400, `${fieldName} harus berupa gambar terkompresi yang valid.`);
  }
  return value;
}

export function validateSchoolIdentity(body) {
  const dashboardWelcomeTitle = body.dashboardWelcomeTitle === undefined
    ? "Selamat Datang"
    : typeof body.dashboardWelcomeTitle === "string" ? body.dashboardWelcomeTitle.trim() : null;
  const dashboardWelcomeMessage = body.dashboardWelcomeMessage === undefined
    ? ""
    : typeof body.dashboardWelcomeMessage === "string" ? body.dashboardWelcomeMessage.trim() : null;
  const identity = {
    namaSekolah: typeof body.namaSekolah === "string" ? body.namaSekolah.trim() : "",
    jenjangPendidikan: typeof body.jenjangPendidikan === "string" && body.jenjangPendidikan
      ? body.jenjangPendidikan
      : "SD",
    npsn: typeof body.npsn === "string" ? body.npsn.trim() : "",
    alamat: typeof body.alamat === "string" ? body.alamat.trim() : "",
    namaKepalaSekolah: typeof body.namaKepalaSekolah === "string" ? body.namaKepalaSekolah.trim() : "",
    nip: typeof body.nip === "string" ? body.nip.trim() : "",
    logoData: validateImageData(body.logoData, "Logo sekolah", false),
    loginBannerLeft: body.loginBannerLeft === undefined
      ? ""
      : validateImageData(body.loginBannerLeft, "Banner login kiri", false),
    loginBannerRight: body.loginBannerRight === undefined
      ? ""
      : validateImageData(body.loginBannerRight, "Banner login kanan", false),
    dashboardWelcomeImage: body.dashboardWelcomeImage === undefined
      ? ""
      : validateImageData(body.dashboardWelcomeImage, "Banner dashboard", false),
    dashboardWelcomeTitle,
    dashboardWelcomeMessage,
  };
  if (!identity.namaSekolah || identity.namaSekolah.length > 120) {
    throw new RequestError(400, "Nama sekolah wajib diisi dan maksimal 120 karakter.");
  }
  if (!ALLOWED_SCHOOL_LEVELS.has(identity.jenjangPendidikan)) {
    throw new RequestError(400, "Jenjang pendidikan sekolah tidak valid.");
  }
  if (identity.npsn.length > 30 || identity.alamat.length > 500
    || identity.namaKepalaSekolah.length > 120 || identity.nip.length > 30) {
    throw new RequestError(400, "Salah satu field identitas sekolah melebihi batas panjang.");
  }
  if (typeof identity.dashboardWelcomeTitle !== "string" || !identity.dashboardWelcomeTitle
    || identity.dashboardWelcomeTitle.length > 100) {
    throw new RequestError(400, "Judul sambutan wajib diisi dan maksimal 100 karakter.");
  }
  if (typeof identity.dashboardWelcomeMessage !== "string" || identity.dashboardWelcomeMessage.length > 240) {
    throw new RequestError(400, "Keterangan banner maksimal 240 karakter.");
  }
  return identity;
}

async function getSchoolIdentity(actor) {
  const snapshot = await actor.db.collection("konfigurasi").doc("identitasSekolah").get();
  const data = snapshot.data();
  const identity = snapshot.exists ? {
    namaSekolah: data.namaSekolah || "",
    jenjangPendidikan: data.jenjangPendidikan || "SD",
    npsn: data.npsn || "",
    alamat: data.alamat || "",
    namaKepalaSekolah: data.namaKepalaSekolah || "",
    nip: data.nip || "",
    logoData: data.logoData || "",
    loginBannerLeft: typeof data.loginBannerLeft === "string" ? data.loginBannerLeft : "",
    loginBannerRight: typeof data.loginBannerRight === "string" ? data.loginBannerRight : "",
    dashboardWelcomeImage: typeof data.dashboardWelcomeImage === "string" ? data.dashboardWelcomeImage : "",
    dashboardWelcomeTitle: typeof data.dashboardWelcomeTitle === "string" && data.dashboardWelcomeTitle.trim()
      ? data.dashboardWelcomeTitle.trim()
      : "Selamat Datang",
    dashboardWelcomeMessage: typeof data.dashboardWelcomeMessage === "string"
      ? data.dashboardWelcomeMessage
      : "",
  } : null;
  return jsonResponse(200, { identity });
}

async function saveSchoolIdentity(body, actor) {
  const identity = validateSchoolIdentity(body);
  await actor.db.collection("konfigurasi").doc("identitasSekolah").set({
    ...identity,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: actor.uid,
  }, { merge: true });
  return jsonResponse(200, { identity });
}

export function validateOwnProfile(body) {
  const nama = typeof body.nama === "string" ? body.nama.trim() : "";
  const fotoProfilData = validateImageData(body.fotoProfilData, "Foto profil");
  if (!nama || nama.length > 120) {
    throw new RequestError(400, "Nama pengguna wajib diisi dan maksimal 120 karakter.");
  }
  return { nama, fotoProfilData };
}

async function updateOwnProfile(body, actor) {
  const values = validateOwnProfile(body);
  const changes = {
    nama: values.nama,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: actor.uid,
  };
  if (values.fotoProfilData !== undefined) changes.fotoProfilData = values.fotoProfilData;
  await actor.db.collection("users").doc(actor.uid).update(changes);
  return jsonResponse(200, { profile: { nama: values.nama, ...("fotoProfilData" in changes ? { fotoProfilData: changes.fotoProfilData } : {}) } });
}

export function validateStudentNis(body) {
  const nisList = Array.isArray(body.nisList)
    ? [...new Set(body.nisList.map((value) => typeof value === "string" ? value.trim() : ""))]
    : [typeof body.nis === "string" ? body.nis.trim() : ""];
  const excludeStudentId = typeof body.excludeStudentId === "string" ? validateId(body.excludeStudentId, "ID siswa") : "";
  const excludeAlumniId = typeof body.excludeAlumniId === "string" ? validateId(body.excludeAlumniId, "ID alumni") : "";
  if (!nisList.length || nisList.length > 30 || nisList.some((nis) => !/^[0-9]{1,10}$/.test(nis))) {
    throw new RequestError(400, "NIS harus berisi 1–10 digit angka, maksimal 30 per pemeriksaan.");
  }
  return { nisList, excludeStudentId, excludeAlumniId };
}

async function checkStudentNis(body, actor) {
  const { nisList, excludeStudentId, excludeAlumniId } = validateStudentNis(body);
  const field = nisList.length === 1 ? "==" : "in";
  const value = nisList.length === 1 ? nisList[0] : nisList;
  const [students, alumni] = await Promise.all([
    actor.db.collection("siswa").where("nis", field, value).get(),
    actor.db.collection("alumni").where("nis", field, value).get(),
  ]);
  const existing = new Set([
    ...students.docs.filter((item) => item.id !== excludeStudentId).map((item) => String(item.data().nis || "")),
    ...alumni.docs.filter((item) => item.id !== excludeAlumniId).map((item) => String(item.data().nis || "")),
  ]);
  return nisList.length === 1
    ? jsonResponse(200, { exists: existing.has(nisList[0]) })
    : jsonResponse(200, { duplicates: nisList.filter((nis) => existing.has(nis)) });
}

export function validateUser(body, creating) {
  const nama = typeof body.nama === "string" ? body.nama.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const role = typeof body.role === "string" ? body.role : "";
  const submittedClasses = Array.isArray(body.kelasIds) ? body.kelasIds : body.kelas ? [body.kelas] : [];
  const kelasIds = [...new Set(submittedClasses
    .filter((value) => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean))];
  if (!nama || nama.length > 120) throw new RequestError(400, "Nama pengguna wajib diisi (maksimal 120 karakter).");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new RequestError(400, "Alamat email tidak valid.");
  if (!ALLOWED_ROLES.has(role)) throw new RequestError(400, "Peran pengguna tidak valid.");
  if (typeof body.aktif !== "boolean") throw new RequestError(400, "Status aktif pengguna tidak valid.");
  if (role === "Guru" && kelasIds.length > 1) throw new RequestError(400, "Wali Kelas hanya dapat ditugaskan ke satu kelas.");
  if (role === "Guru" && body.aktif && !kelasIds.length) {
    throw new RequestError(400, "Pilih satu kelas untuk Wali Kelas aktif.");
  }
  const fotoProfilData = validateImageData(body.fotoProfilData, "Foto profil");
  const password = typeof body.password === "string" ? body.password : "";
  if (creating && password.length < 6) throw new RequestError(400, "Kata sandi awal minimal 6 karakter.");
  return { nama, email, role, aktif: body.aktif, kelasIds: role === "Guru" ? kelasIds : [], fotoProfilData, password };
}

function profileForList(uid, profile, email) {
  return {
    uid,
    nama: profile.nama || "",
    role: profile.role || "",
    email: email ?? profile.email ?? "",
    aktif: profile.aktif === true,
    kelasIds: Array.isArray(profile.kelasIds) ? profile.kelasIds : profile.kelas ? [profile.kelas] : [],
    hasFotoProfil: Boolean(profile.fotoProfilData),
    fotoProfilData: profile.fotoProfilData || "",
  };
}

async function assertAssignedClassesExist(actor, kelasIds) {
  if (!kelasIds.length) return;
  const snapshot = await actor.db.collection("kelas").where("nama", "in", kelasIds).get();
  const existingNames = new Set(snapshot.docs.map((item) => String(item.data().nama || "")));
  const missingNames = kelasIds.filter((name) => !existingNames.has(name));
  if (missingNames.length) {
    throw new RequestError(400, `Kelas tidak ditemukan: ${missingNames.join(", ")}.`);
  }
}

async function validateHomeroomAssignments(actor, uid, values) {
  if (values.role !== "Guru" || !values.aktif) return;
  if (values.kelasIds.length > 1) throw new RequestError(400, "Wali Kelas hanya dapat ditugaskan ke satu kelas.");
  if (!values.kelasIds.length) throw new RequestError(400, "Pilih satu kelas untuk Wali Kelas aktif.");
  const snapshot = await actor.db.collection("users").get();
  const className = values.kelasIds[0];
  const occupants = snapshot.docs
    .filter((item) => item.id !== uid)
    .map((item) => ({ id: item.id, ...item.data() }))
    .filter((item) => item.deletedAt !== true && item.aktif === true && item.role === "Guru")
    .filter((item) => {
      const ids = Array.isArray(item.kelasIds) ? item.kelasIds : item.kelas ? [item.kelas] : [];
      return ids.length === 1 && String(ids[0] || "").trim() === className;
    });
  if (occupants.length) {
    throw new RequestError(409, `Kelas ${className} sudah memiliki Wali Kelas ${occupants.map((item) => item.nama).filter(Boolean).join(", ")}.`);
  }
}

async function syncHomeroomClasses(actor, previousProfile, values) {
  const previousNames = Array.isArray(previousProfile?.kelasIds)
    ? previousProfile.kelasIds
    : previousProfile?.kelas ? [previousProfile.kelas] : [];
  const newNames = values.role === "Guru" && values.aktif ? values.kelasIds : [];
  const names = [...new Set([...previousNames, ...newNames].filter(Boolean))];
  if (!names.length) return;
  const snapshot = await actor.db.collection("kelas").where("nama", "in", names).get();
  await Promise.all(snapshot.docs.map(async (item) => {
    const className = String(item.data().nama || "");
    const shouldAssign = newNames.includes(className);
    const previousHomeroom = typeof previousProfile?.nama === "string" ? previousProfile.nama : "";
    if (shouldAssign) {
      await item.ref.update({ waliKelas: values.nama });
    } else if (item.data().waliKelas === previousHomeroom) {
      await item.ref.update({ waliKelas: "" });
    }
  }));
}

async function listUsers(actor) {
  const snapshot = await actor.db.collection("users").get();
  const users = await Promise.all(snapshot.docs
    .filter((item) => !item.data().deletedAt)
    .map(async (item) => {
      let email = item.data().email || "";
      try { email = (await actor.auth.getUser(item.id)).email || email; }
      catch (error) {
        if (error.code === "auth/insufficient-permission") {
          console.warn("Firebase Authentication user lookup denied; using the saved profile email.");
        } else if (error.code !== "auth/user-not-found") {
          throw error;
        }
      }
      return profileForList(item.id, item.data(), email);
    }));
  users.sort((left, right) => left.nama.localeCompare(right.nama, "id"));
  return jsonResponse(200, { users });
}

async function listHomeroomUsers(actor) {
  const snapshot = await actor.db.collection("users").get();
  const users = snapshot.docs
    .filter((item) => {
      const profile = item.data();
      return !profile.deletedAt && profile.aktif === true
        && String(profile.role || "").trim().toLocaleLowerCase("id-ID") === "guru";
    })
    .map((item) => {
      const profile = item.data();
      return {
        uid: item.id,
        nama: profile.nama || "",
        role: profile.role || "",
        aktif: profile.aktif === true,
        kelasIds: Array.isArray(profile.kelasIds) ? profile.kelasIds : profile.kelas ? [profile.kelas] : [],
        kelas: profile.kelas || "",
      };
    })
    .sort((left, right) => String(left.nama).localeCompare(String(right.nama), "id"));
  return jsonResponse(200, { users });
}

async function saveAttendanceBulk(body, actor) {
  if (!Array.isArray(body.rows) || !body.rows.length || body.rows.length > 1000) {
    throw new RequestError(400, "Pilih 1 sampai 1000 catatan absensi.");
  }
  if (typeof body.year !== "string" || !/^\d{4}\/\d{4}$/.test(body.year)) {
    throw new RequestError(400, "Tahun pelajaran tidak valid.");
  }
  const attendanceSnapshot = await actor.db.collection("absensi").get();
  const existing = new Set(attendanceSnapshot.docs.map((item) => {
    const data = item.data();
    return `${data.studentId || ""}\u0000${data.tanggal || ""}`;
  }));
  const writes = [];
  for (const row of body.rows) {
    const studentId = typeof row.studentId === "string" ? row.studentId.trim() : "";
    const tanggal = typeof row.tanggal === "string" ? row.tanggal : "";
    const kelas = typeof row.kelas === "string" ? row.kelas.trim() : "";
    const siswa = typeof row.siswa === "string" ? row.siswa.trim() : "";
    const status = typeof row.status === "string" ? row.status : "";
    if (!studentId || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal)
      || !kelas || !siswa || !["Hadir", "Izin", "Sakit", "Alpa"].includes(status)) {
      throw new RequestError(400, "Data absensi tidak lengkap atau tidak valid.");
    }
    const studentSnapshot = await actor.db.collection("siswa").doc(studentId).get();
    const student = studentSnapshot.data();
    if (!studentSnapshot.exists || student?.nama !== siswa || student?.kelas !== kelas) {
      throw new RequestError(400, "Siswa dan kelas absensi tidak cocok.");
    }
    const key = `${studentId}\u0000${tanggal}`;
    if (existing.has(key)) throw new RequestError(409, `Absensi ${siswa} pada ${tanggal} sudah tercatat.`);
    existing.add(key);
    writes.push(createDocumentSetWrite(actor.db.collection("absensi").doc(randomUUID()), {
      studentId,
      siswa,
      kelas,
      tanggal,
      status,
      tahunPelajaran: body.year,
      createdAt: FieldValue.serverTimestamp(),
      createdBy: actor.uid,
      updatedAt: FieldValue.serverTimestamp(),
    }));
  }
  for (let start = 0; start < writes.length; start += 450) {
    await actor.db.commit(writes.slice(start, start + 450));
  }
  return jsonResponse(201, { saved: writes.length });
}

async function ensureAnotherActiveAdmin(actor, uid) {
  const profiles = await actor.db.collection("users").get();
  if (!profiles.docs.some((item) => item.id !== uid
    && item.data().role === "Admin"
    && item.data().aktif === true
    && !item.data().deletedAt)) {
    throw new RequestError(409, "Operasi dibatalkan agar sekolah tetap memiliki minimal satu Admin aktif.");
  }
}

async function saveClass(body, actor) {
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const year = typeof body.year === "string" ? body.year : "";
  const values = body.values && typeof body.values === "object" ? body.values : {};
  const nama = typeof values.nama === "string" ? values.nama.trim() : "";
  const tingkat = typeof values.tingkat === "string" ? values.tingkat.trim() : "";
  if (!nama || !tingkat) throw new RequestError(400, "Nama kelas dan tingkat kelas wajib diisi.");
  if (!/^\d{4}\/\d{4}$/.test(year)) throw new RequestError(400, "Tahun pelajaran tidak valid.");
  let previousName = "";
  let classRef;
  if (id) {
    validateId(id, "ID kelas");
    classRef = actor.db.collection("kelas").doc(id);
    const classSnapshot = await classRef.get();
    if (!classSnapshot.exists) throw new RequestError(404, "Data kelas tidak ditemukan.");
    previousName = String(classSnapshot.data().nama || "").trim();
  }
  const usersSnapshot = await actor.db.collection("users").get();
  const homeroomProfiles = usersSnapshot.docs
    .map((item) => ({ id: item.id, ref: item.ref, ...item.data() }))
    .filter((item) => item.deletedAt !== true && item.aktif === true && item.role === "Guru");
  const assignedClassName = (item) => {
    const ids = Array.isArray(item.kelasIds) ? item.kelasIds : item.kelas ? [item.kelas] : [];
    return ids.length === 1 ? String(ids[0] || "").trim() : "";
  };
  const multiAssignedProfiles = homeroomProfiles.filter((item) => {
    const ids = Array.isArray(item.kelasIds) ? item.kelasIds : item.kelas ? [item.kelas] : [];
    return ids.length > 1;
  });
  if (multiAssignedProfiles.length) {
    throw new RequestError(409, `Wali Kelas ${multiAssignedProfiles.map((item) => item.nama).filter(Boolean).join(", ") || "tertentu"} ditugaskan ke lebih dari satu kelas.`);
  }
  const profilesForClass = homeroomProfiles.filter((item) => assignedClassName(item) === nama);
  if (profilesForClass.length > 1) {
    throw new RequestError(409, `Kelas ${nama} memiliki lebih dari satu Wali Kelas: ${profilesForClass.map((item) => item.nama).filter(Boolean).join(", ")}.`);
  }
  const canonicalProfile = profilesForClass[0];
  const waliKelas = canonicalProfile?.nama || "";
  const namaNormalisasi = nama.toLocaleLowerCase("id-ID");
  const duplicate = await actor.db.collection("kelas").where("namaNormalisasi", "==", namaNormalisasi).get();
  if (duplicate.docs.some((item) => item.id !== id && (!item.data().tahunPelajaran || item.data().tahunPelajaran === year))) {
    throw new RequestError(409, "Nama kelas tersebut sudah terdaftar pada tahun pelajaran aktif.");
  }
  if (id) {
    const ref = classRef;
    if (previousName && previousName !== nama) {
      await Promise.all(homeroomProfiles
        .filter((item) => assignedClassName(item) === previousName)
        .map((item) => item.ref.update({ kelas: nama, kelasIds: [nama] })));
    }
    await ref.update({
      nama, tingkat, waliKelas, namaNormalisasi, tahunPelajaran: year,
      updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid,
    });
    if (previousName && previousName !== nama) {
      const students = await actor.db.collection("siswa").where("kelas", "==", previousName).get();
      await Promise.all(students.docs.map((item) => item.ref.update({
        kelas: nama,
        updatedAt: FieldValue.serverTimestamp(),
      })));
    }
  } else {
    await actor.db.collection("kelas").doc(randomUUID()).set({
      nama, tingkat, waliKelas, namaNormalisasi, tahunPelajaran: year,
      createdAt: FieldValue.serverTimestamp(), createdBy: actor.uid,
    });
  }
  return jsonResponse(200, { saved: true });
}

async function deleteClass(body, actor) {
  const id = typeof body.id === "string" ? body.id.trim() : "";
  validateId(id, "ID kelas");
  const ref = actor.db.collection("kelas").doc(id);
  const snapshot = await ref.get();
  if (!snapshot.exists) throw new RequestError(404, "Data kelas tidak ditemukan.");
  const name = String(snapshot.data().nama || "").trim();
  if (name) {
    const students = await actor.db.collection("siswa").where("kelas", "==", name).get();
    if (students.docs.length) throw new RequestError(409, `Kelas ${name} masih digunakan oleh siswa. Pindahkan siswa ke kelas lain sebelum menghapus.`);
  }
  await ref.delete();
  return jsonResponse(200, { deleted: true });
}

async function createUser(body, actor) {
  const values = validateUser(body, true);
  await assertAssignedClassesExist(actor, values.kelasIds);
  await validateHomeroomAssignments(actor, "", values);
  let created;
  try {
    created = await actor.auth.createUser({
      email: values.email,
      password: values.password,
      displayName: values.nama,
      disabled: !values.aktif,
    });
  } catch (error) {
    if (error.code === "auth/email-already-exists") throw new RequestError(409, "Email tersebut sudah digunakan.");
    if (error.code === "auth/invalid-password") throw new RequestError(400, "Kata sandi awal minimal 6 karakter.");
    throw error;
  }

  const profile = {
    nama: values.nama,
    email: values.email,
    role: values.role,
    aktif: values.aktif,
    kelas: values.kelasIds[0] || "",
    kelasIds: values.kelasIds,
    fotoProfilData: values.fotoProfilData || "",
    createdAt: FieldValue.serverTimestamp(),
    createdBy: actor.uid,
  };
  try {
    await actor.db.collection("users").doc(created.uid).set(profile);
  } catch (error) {
    try { await actor.auth.deleteUser(created.uid); }
    catch (rollbackError) {
      console.error("Firebase Auth rollback failed after profile creation failure", rollbackError);
      throw new RequestError(500, "Profil pengguna gagal disimpan dan akun Auth tidak dapat dibatalkan. Hubungi administrator.");
    }
    throw error;
  }
  await syncHomeroomClasses(actor, { nama: "", kelasIds: [] }, { ...values, role: values.role, aktif: values.aktif });
  return jsonResponse(201, { user: profileForList(created.uid, profile, values.email) });
}

async function updateUser(body, actor) {
  const uid = validateId(body.uid, "ID pengguna");
  const values = validateUser(body, false);
  await assertAssignedClassesExist(actor, values.kelasIds);
  await validateHomeroomAssignments(actor, uid, values);
  const profileRef = actor.db.collection("users").doc(uid);
  const profileSnapshot = await profileRef.get();
  const previous = profileSnapshot.data();
  if (!profileSnapshot.exists || previous?.deletedAt) throw new RequestError(404, "Pengguna tidak ditemukan.");

  const isSelf = uid === actor.uid;
  if (isSelf && (values.email !== (await actor.auth.getUser(uid)).email
    || values.role !== previous.role || values.aktif !== (previous.aktif === true))) {
    throw new RequestError(409, "Akun sendiri tidak dapat mengganti email, peran, atau status dari manajemen pengguna.");
  }
  if (previous.role === "Admin" && (values.role !== "Admin" || !values.aktif)) {
    await ensureAnotherActiveAdmin(actor, uid);
  }

  const existingAuth = await actor.auth.getUser(uid);
  const authChanges = {
    email: values.email,
    displayName: values.nama,
    disabled: !values.aktif,
  };
  await actor.auth.updateUser(uid, authChanges);

  const changes = {
    nama: values.nama,
    email: values.email,
    role: values.role,
    aktif: values.aktif,
    kelas: values.kelasIds[0] || "",
    kelasIds: values.kelasIds,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: actor.uid,
  };
  if (values.fotoProfilData !== undefined) changes.fotoProfilData = values.fotoProfilData;
  try {
    await profileRef.update(changes);
  } catch (error) {
    try {
      await actor.auth.updateUser(uid, {
        email: existingAuth.email,
        displayName: existingAuth.displayName,
        disabled: existingAuth.disabled,
      });
    } catch (rollbackError) {
      console.error("Firebase Auth rollback failed after profile update failure", rollbackError);
      throw new RequestError(500, "Profil gagal diperbarui dan perubahan Firebase Authentication tidak dapat dibatalkan.");
    }
    throw error;
  }
  const updated = { ...previous, ...changes };
  await syncHomeroomClasses(actor, previous, values);
  return jsonResponse(200, { user: profileForList(uid, updated, values.email) });
}

async function softDeleteUser(body, actor) {
  const uid = validateId(body.uid, "ID pengguna");
  if (uid === actor.uid) throw new RequestError(409, "Akun Admin yang sedang digunakan tidak dapat dihapus.");
  const userRef = actor.db.collection("users").doc(uid);
  const profileSnapshot = await userRef.get();
  const profile = profileSnapshot.data();
  if (!profileSnapshot.exists || profile?.deletedAt) throw new RequestError(404, "Pengguna tidak ditemukan.");
  if (profile.role === "Admin" && profile.aktif === true) await ensureAnotherActiveAdmin(actor, uid);

  const account = await actor.auth.getUser(uid);
  await actor.auth.updateUser(uid, { disabled: true });
  const trashRef = actor.db.collection("sampah").doc(randomUUID());
  try {
    await actor.db.runTransaction(async (transaction) => {
      const current = await transaction.get(userRef);
      if (!current.exists || current.data().deletedAt) throw new RequestError(409, "Pengguna sudah dihapus atau berubah.");
      transaction.create(trashRef, {
        originalCollection: "users",
        originalId: uid,
        itemType: "Pengguna",
        itemName: profile.nama || account.email || uid,
        data: current.data(),
        deletedAt: FieldValue.serverTimestamp(),
        deletedBy: actor.uid,
      });
      transaction.update(userRef, {
        aktif: false,
        deletedAt: FieldValue.serverTimestamp(),
        deletedBy: actor.uid,
      });
    });
  } catch (error) {
    try { await actor.auth.updateUser(uid, { disabled: account.disabled }); }
    catch (rollbackError) {
      console.error("Firebase Auth rollback failed after user trash operation failed", rollbackError);
      throw new RequestError(500, "Pengguna gagal dipindahkan ke kotak sampah dan status Auth tidak dapat dipulihkan.");
    }
    throw error;
  }
  return jsonResponse(200, { deleted: true });
}

export async function findStudentRelatedRecords(db, studentId, studentName, collectionNames = ["nilai", "foto", "absensi", "riwayat_siswa"]) {
  const sameNameStudents = studentName
    ? await db.collection("siswa").where("nama", "==", studentName).get()
    : { docs: [] };
  const related = await Promise.all(collectionNames.map(async (collectionName) => {
    const collectionRef = db.collection(collectionName);
    const legacyNameField = collectionName === "riwayat_siswa" ? "studentNama" : "siswa";
    const [byId, byName] = await Promise.all([
      collectionRef.where("studentId", "==", studentId).get(),
      studentName ? collectionRef.where(legacyNameField, "==", studentName).get() : Promise.resolve({ docs: [] }),
    ]);
    const docs = new Map(byId.docs.map((item) => [item.id, { collectionName, recordId: item.id }]));
    byName.docs.forEach((item) => {
      if (!item.data().studentId) {
        const legacyRecord = {
          collectionName,
          recordId: item.id,
        };
        if (sameNameStudents.docs.length !== 1 || sameNameStudents.docs[0].id !== studentId) {
          legacyRecord.ambiguous = true;
        }
        docs.set(item.id, legacyRecord);
      }
    });
    return [...docs.values()];
  }));
  return related.flat();
}

async function clearStudentDeleteLock(studentRef) {
  try {
    const snapshot = await studentRef.get();
    if (!snapshot.exists || snapshot.data().deleting !== true) return;
    await studentRef.update({
      deleting: FieldValue.delete(),
      deletingAt: FieldValue.delete(),
      deletingBy: FieldValue.delete(),
    });
  } catch (error) {
    console.error("Could not clear student delete lock", error);
    throw new RequestError(500, "Status penguncian siswa tidak dapat dibatalkan. Hubungi administrator.");
  }
}

function getItemName(collectionName, data, recordId) {
  return data.nama || data.siswa || data.mata_pelajaran || data.email || recordId;
}

export async function moveRecordToTrash(actor, collectionName, recordId) {
  if (!TRASHABLE_COLLECTIONS.has(collectionName)) throw new RequestError(400, "Jenis data tidak dapat dipindahkan ke kotak sampah.");
  const sourceRef = actor.db.collection(collectionName).doc(recordId);
  const trashRef = actor.db.collection("sampah").doc(randomUUID());
  let studentLockSet = false;
  let relatedMoved = 0;

  try {
    if (collectionName === "siswa") {
      await actor.db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(sourceRef);
        if (!snapshot.exists) throw new RequestError(404, "Data siswa tidak ditemukan.");
        if (snapshot.data().deleting === true) throw new RequestError(409, "Data siswa sedang diproses.");
        transaction.update(sourceRef, {
          deleting: true,
          deletingAt: FieldValue.serverTimestamp(),
          deletingBy: actor.uid,
        });
      });
      studentLockSet = true;
      const currentStudent = await sourceRef.get();
      const relatedRecords = await findStudentRelatedRecords(actor.db, recordId, currentStudent.data()?.nama || "");
      const ambiguousLegacyRecords = relatedRecords.filter((item) => item.ambiguous);
      if (ambiguousLegacyRecords.length) {
        throw new RequestError(409, `Ada ${ambiguousLegacyRecords.length} data lama tanpa ID siswa yang memakai nama sama dengan siswa lain. Periksa dan perbaiki data tersebut terlebih dahulu.`);
      }
      for (const related of relatedRecords) {
        await moveRecordToTrash(actor, related.collectionName, related.recordId);
        relatedMoved += 1;
      }
      const remainingRecords = await findStudentRelatedRecords(actor.db, recordId, currentStudent.data()?.nama || "");
      if (remainingRecords.length) {
        throw new RequestError(409, `Masih ada ${remainingRecords.length} nilai, foto, atau absensi terkait yang belum dapat dipindahkan.`);
      }
    } else if (collectionName === "alumni") {
      const alumniSnapshot = await sourceRef.get();
      if (!alumniSnapshot.exists) throw new RequestError(404, "Data alumni tidak ditemukan.");
      const alumni = alumniSnapshot.data();
      const studentId = alumni.sourceStudentId || recordId;
      const relatedHistory = await findStudentRelatedRecords(
        actor.db,
        studentId,
        alumni.nama || "",
        ["riwayat_siswa"],
      );
      const ambiguousLegacyHistory = relatedHistory.filter((item) => item.ambiguous);
      if (ambiguousLegacyHistory.length) {
        throw new RequestError(409, `Ada ${ambiguousLegacyHistory.length} riwayat lama dengan nama alumni yang ambigu. Periksa data tersebut sebelum menghapus alumni.`);
      }
      for (const related of relatedHistory) {
        await moveRecordToTrash(actor, related.collectionName, related.recordId);
        relatedMoved += 1;
      }
    }

    await actor.db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(sourceRef);
      if (!snapshot.exists) throw new RequestError(404, "Data tidak ditemukan atau sudah dipindahkan.");
      if (collectionName === "siswa" && snapshot.data().deleting !== true) {
        throw new RequestError(409, "Data siswa berubah saat diproses. Coba lagi.");
      }
      const data = snapshot.data();
      if (collectionName === "siswa") {
        delete data.deleting;
        delete data.deletingAt;
        delete data.deletingBy;
      }
      transaction.create(trashRef, {
        originalCollection: collectionName,
        originalId: recordId,
        itemType: collectionName,
        itemName: getItemName(collectionName, data, recordId),
        data,
        deletedAt: FieldValue.serverTimestamp(),
        deletedBy: actor.uid,
      });
      transaction.delete(sourceRef);
    });
    studentLockSet = false;
  } catch (error) {
    if (studentLockSet) await clearStudentDeleteLock(sourceRef);
    if (relatedMoved) {
      const recordLabel = collectionName === "alumni" ? "alumni" : "siswa";
      throw new RequestError(409, `${relatedMoved} data terkait sudah dipindahkan ke kotak sampah; ${recordLabel} belum dihapus. Coba lagi. ${error.message}`);
    }
    throw error;
  }
}

async function trashRecords(body, actor) {
  const collectionName = body.collectionName;
  const ids = body.recordIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 200) {
    throw new RequestError(400, "Pilih 1–200 data untuk dipindahkan ke kotak sampah.");
  }
  const uniqueIds = [...new Set(ids.map((id) => validateId(id, "ID data")))];
  let moved = 0;
  try {
    for (const id of uniqueIds) {
      await moveRecordToTrash(actor, collectionName, id);
      moved += 1;
    }
  } catch (error) {
    if (moved) throw new RequestError(409, `${moved} data berhasil dipindahkan ke kotak sampah sebelum proses terhenti: ${error.message}`);
    throw error;
  }
  return jsonResponse(200, { moved });
}

function dateMillis(value) {
  return typeof value?.toMillis === "function" ? value.toMillis() : 0;
}

async function listTrash(actor) {
  const snapshot = await actor.db.collection("sampah").get();
  const items = snapshot.docs.map((item) => {
    const data = item.data();
    return {
      id: item.id,
      originalCollection: data.originalCollection || "",
      originalId: data.originalId || "",
      itemType: data.itemType || data.originalCollection || "Data",
      itemName: data.itemName || data.originalId || "Data",
      deletedAt: typeof data.deletedAt?.toDate === "function" ? data.deletedAt.toDate().toISOString() : "",
      deletedAtMillis: dateMillis(data.deletedAt),
    };
  }).sort((left, right) => right.deletedAtMillis - left.deletedAtMillis);
  return jsonResponse(200, { items });
}

function restoredData(trash) {
  const data = { ...trash.data };
  if (trash.originalCollection === "siswa") {
    delete data.deleting;
    delete data.deletingAt;
    delete data.deletingBy;
  }
  return data;
}

async function restoreTrash(body, actor) {
  const trashId = validateId(body.trashId, "ID kotak sampah");
  const trashRef = actor.db.collection("sampah").doc(trashId);
  const snapshot = await trashRef.get();
  const trash = snapshot.data();
  if (!snapshot.exists || !trash?.data || !trash.originalCollection || !trash.originalId) {
    throw new RequestError(404, "Data kotak sampah tidak ditemukan.");
  }

  if (trash.originalCollection === "users") {
    const userRef = actor.db.collection("users").doc(trash.originalId);
    const account = await actor.auth.getUser(trash.originalId);
    await actor.auth.updateUser(trash.originalId, { disabled: trash.data.aktif !== true });
    try {
      await actor.db.runTransaction(async (transaction) => {
        const [currentTrash, currentUser] = await Promise.all([transaction.get(trashRef), transaction.get(userRef)]);
        if (!currentTrash.exists || !currentTrash.data().data) throw new RequestError(404, "Data pengguna sudah dipulihkan.");
        if (!currentUser.exists || !currentUser.data().deletedAt) throw new RequestError(409, "Profil pengguna berubah dan tidak dapat dipulihkan.");
        transaction.set(userRef, trash.data);
        transaction.delete(trashRef);
      });
    } catch (error) {
      try { await actor.auth.updateUser(trash.originalId, { disabled: account.disabled }); }
      catch (rollbackError) {
        console.error("Firebase Auth rollback failed after user restore failure", rollbackError);
        throw new RequestError(500, "Pemulihan profil gagal dan status Auth tidak dapat dipulihkan.");
      }
      throw error;
    }
    return jsonResponse(200, { restored: true });
  }

  if (!TRASHABLE_COLLECTIONS.has(trash.originalCollection)) throw new RequestError(400, "Jenis data ini tidak dapat dipulihkan.");
  const sourceRef = actor.db.collection(trash.originalCollection).doc(trash.originalId);
  await actor.db.runTransaction(async (transaction) => {
    const [currentTrash, currentSource] = await Promise.all([transaction.get(trashRef), transaction.get(sourceRef)]);
    if (!currentTrash.exists) throw new RequestError(404, "Data kotak sampah sudah dipulihkan.");
    if (currentSource.exists) throw new RequestError(409, "Data dengan ID tersebut sudah ada. Data tidak ditimpa.");
    transaction.create(sourceRef, restoredData(currentTrash.data()));
    transaction.delete(trashRef);
  });
  return jsonResponse(200, { restored: true });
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

async function permanentlyDeleteTrashEntry(trashId, actor) {
  const trashRef = actor.db.collection("sampah").doc(trashId);
  const snapshot = await trashRef.get();
  const trash = snapshot.data();
  if (!snapshot.exists || !trash) throw new RequestError(404, "Data kotak sampah tidak ditemukan.");

  if (trash.originalCollection === "users") {
    if (trash.originalId === actor.uid) throw new RequestError(409, "Akun Admin yang sedang digunakan tidak dapat dihapus.");
    try { await actor.auth.deleteUser(trash.originalId); }
    catch (error) {
      if (error.code !== "auth/user-not-found") throw error;
    }
    await actor.db.runTransaction(async (transaction) => {
      const [currentTrash, userRefSnapshot] = await Promise.all([
        transaction.get(trashRef),
        transaction.get(actor.db.collection("users").doc(trash.originalId)),
      ]);
      if (!currentTrash.exists) throw new RequestError(404, "Data kotak sampah sudah dihapus.");
      if (userRefSnapshot.exists) transaction.delete(actor.db.collection("users").doc(trash.originalId));
      transaction.delete(trashRef);
    });
    return;
  }

  if (!TRASHABLE_COLLECTIONS.has(trash.originalCollection)) throw new RequestError(400, "Jenis data ini tidak dapat dihapus permanen.");
  if (trash.originalCollection === "foto" && trash.data?.storageProvider === "r2") {
    const objectKey = trash.data.storagePath;
    if (typeof objectKey !== "string" || !/^fotos\/[^/]+\/[^/]+\/\d{4}-\d{4}\/[0-9a-f-]+\.jpg$/i.test(objectKey)) {
      throw new RequestError(400, "Kunci foto R2 pada kotak sampah tidak valid.");
    }
    const { bucket, client } = getR2Resources();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey }));
  } else if (trash.originalCollection === "foto" && trash.data?.storagePath) {
    const bucket = process.env.VITE_FIREBASE_STORAGE_BUCKET;
    if (!bucket) throw new RequestError(503, "Atur VITE_FIREBASE_STORAGE_BUCKET di konfigurasi server untuk menghapus foto Firebase lama.");
    await actor.deleteStorageObject(bucket, trash.data.storagePath);
  }

  await trashRef.delete();
}

async function permanentlyDeleteTrash(body, actor) {
  const trashId = validateId(body.trashId, "ID kotak sampah");
  await permanentlyDeleteTrashEntry(trashId, actor);
  return jsonResponse(200, { deleted: true });
}

export async function permanentlyDeleteTrashEntries(trashIds, actor) {
  if (!Array.isArray(trashIds) || !trashIds.length || trashIds.length > 200) {
    throw new RequestError(400, "Pilih 1–200 data untuk dihapus permanen.");
  }
  const uniqueIds = [...new Set(trashIds.map((id) => validateId(id, "ID kotak sampah")))];
  let deleted = 0;
  const failures = [];
  for (let start = 0; start < uniqueIds.length; start += 8) {
    const results = await Promise.all(uniqueIds.slice(start, start + 8).map(async (trashId) => {
      try {
        await permanentlyDeleteTrashEntry(trashId, actor);
        return { deleted: true };
      } catch (error) {
        return { trashId, error: error.message || "Terjadi kesalahan saat menghapus data." };
      }
    }));
    results.forEach((result) => {
      if (result.deleted) deleted += 1;
      else failures.push(result);
    });
  }
  return { deleted, failures };
}

async function permanentlyDeleteTrashMany(body, actor) {
  const result = await permanentlyDeleteTrashEntries(body.trashIds, actor);
  return jsonResponse(result.failures.length ? 207 : 200, result);
}

async function readBody(request) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_REQUEST_BYTES) throw new RequestError(413, "Ukuran permintaan melebihi batas.");
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_REQUEST_BYTES) throw new RequestError(413, "Ukuran permintaan melebihi batas.");
  try { return JSON.parse(text); }
  catch { throw new RequestError(400, "Isi permintaan tidak valid."); }
}

export default async function adminHandler(request) {
  if (request.method !== "POST") return jsonResponse(405, { error: "Metode tidak diizinkan." });

  try {
    const body = await readBody(request);
    if (["list-subjects", "save-subject", "get-school-identity", "update-own-profile", "check-student-nis", "record-activity", "list-homeroom-users", "save-attendance-bulk"].includes(body?.action)) {
      const actor = await requireStaff(request);
      if (body.action === "list-subjects") return await listSubjects(actor);
      if (body.action === "list-homeroom-users") return await listHomeroomUsers(actor);
      if (body.action === "save-attendance-bulk") return await saveAttendanceBulk(body, actor);
      if (body.action === "get-school-identity") return await getSchoolIdentity(actor);
      if (body.action === "update-own-profile") return await updateOwnProfile(body, actor);
      if (body.action === "check-student-nis") return await checkStudentNis(body, actor);
      if (body.action === "record-activity") return await recordActivity(body, actor);
      return await saveSubject(body, actor);
    }
    const actor = await requireAdmin(request);
    switch (body?.action) {
      case "save-school-identity": return await saveSchoolIdentity(body, actor);
      case "export-backup": return await exportBackup(actor);
      case "restore-backup-chunk": return await restoreBackupChunk(body, actor);
      case "reset-user-password": return await resetUserPassword(body, actor);
      case "list-activity-logs": return await listActivityLogs(actor);
      case "clear-activity-logs": return await clearActivityLogs(actor);
      case "list-users": return await listUsers(actor);
      case "save-class": return await saveClass(body, actor);
      case "delete-class": return await deleteClass(body, actor);
      case "create-user": return await createUser(body, actor);
      case "update-user": return await updateUser(body, actor);
      case "delete-user": return await softDeleteUser(body, actor);
      case "trash-records": return await trashRecords(body, actor);
      case "list-trash": return await listTrash(actor);
      case "restore-trash": return await restoreTrash(body, actor);
      case "permanently-delete-trash": return await permanentlyDeleteTrash(body, actor);
      case "permanently-delete-trash-many": return await permanentlyDeleteTrashMany(body, actor);
      case "delete-subject": return await deleteSubject(body, actor);
      default: throw new RequestError(400, "Aksi administrator tidak dikenal.");
    }
  } catch (error) {
    if (error instanceof RequestError) return jsonResponse(error.status, { error: error.message });
    if (error instanceof FirebaseRestError && error.code === "auth/insufficient-permission") {
      return jsonResponse(403, { error: "Service account Cloudflare belum memiliki izin Firebase Authentication. Berikan peran Firebase Authentication Admin (roles/firebaseauth.admin) pada service account." });
    }
    if (error instanceof FirebaseRestError && error.code === "firestore/insufficient-permission") {
      return jsonResponse(403, { error: "Service account Cloudflare belum memiliki izin Firestore. Berikan peran Cloud Datastore User (roles/datastore.user) pada service account." });
    }
    if (error instanceof FirebaseRestError && error.code === "auth/api-key-not-configured") {
      return jsonResponse(503, { error: error.message });
    }
    if (error.code === "auth/email-already-exists") return jsonResponse(409, { error: "Email tersebut sudah digunakan." });
    if (error.code === "auth/user-not-found") return jsonResponse(404, { error: "Pengguna Firebase Authentication tidak ditemukan." });
    console.error("School administrator request failed", {
      code: error?.code || "",
      status: error?.status || 0,
      message: error?.message || String(error),
    });
    return jsonResponse(500, { error: "Permintaan administrator gagal. Periksa konfigurasi Firebase Admin dan izin service account." });
  }
}
