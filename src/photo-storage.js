import { auth } from "./firebase";
import { authenticatedPost, authenticatedPostBlob } from "./authenticated-request";

const requestMessages = {
  unavailable: "Fungsi penyimpanan foto tidak dapat dijangkau. Jalankan aplikasi melalui Cloudflare Pages atau deploy ke Cloudflare Pages.",
  invalidResponse: "Fungsi penyimpanan foto mengirim respons yang tidak valid.",
  failed: "Permintaan penyimpanan foto gagal",
};

export async function photoStorageRequest(action, values = {}) {
  const user = auth?.currentUser;
  if (!user) throw new Error("Sesi login tidak tersedia. Silakan masuk kembali.");

  return authenticatedPost(user, "/api/photo-storage", { action, ...values }, requestMessages);
}

export async function photoStorageBlobRequest(action, values = {}) {
  const user = auth?.currentUser;
  if (!user) throw new Error("Sesi login tidak tersedia. Silakan masuk kembali.");

  return authenticatedPostBlob(user, "/api/photo-storage", { action, ...values }, requestMessages);
}

export async function uploadPhotoToR2(file, metadata) {
  const { uploadUrl, objectKey } = await photoStorageRequest("start-upload", metadata);
  try {
    const uploadResponse = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
      body: file,
    });
    if (!uploadResponse.ok) {
      throw new Error(`R2 menolak unggahan (HTTP ${uploadResponse.status}). Periksa konfigurasi CORS bucket.`);
    }
    return await photoStorageRequest("finish-upload", { ...metadata, objectKey });
  } catch (error) {
    try { await photoStorageRequest("cleanup-upload", { ...metadata, objectKey }); }
    catch (cleanupError) {
      throw new Error(`${error.message} Pembersihan unggahan sementara juga gagal: ${cleanupError.message}`);
    }
    throw error;
  }
}
