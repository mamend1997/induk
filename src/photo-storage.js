import { auth } from "./firebase";

export async function photoStorageRequest(action, values = {}) {
  const user = auth?.currentUser;
  if (!user) throw new Error("Sesi login tidak tersedia. Silakan masuk kembali.");

  const token = await user.getIdToken();
  let response;
  try {
    response = await fetch("/.netlify/functions/photo-storage", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action, ...values }),
    });
  } catch {
    throw new Error("Fungsi penyimpanan foto tidak dapat dijangkau. Jalankan aplikasi melalui Netlify Dev atau deploy ke Netlify.");
  }

  let result;
  try { result = await response.json(); }
  catch { throw new Error("Fungsi penyimpanan foto mengirim respons yang tidak valid."); }
  if (!response.ok) throw new Error(result.error || `Permintaan penyimpanan foto gagal (${response.status}).`);
  return result;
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
