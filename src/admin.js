import { auth } from "./firebase";

export async function adminRequest(action, values = {}) {
  const user = auth?.currentUser;
  if (!user) throw new Error("Sesi login tidak tersedia. Silakan masuk kembali.");

  const token = await user.getIdToken();
  let response;
  try {
    response = await fetch("/.netlify/functions/admin", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action, ...values }),
    });
  } catch {
    throw new Error("Fungsi administrator tidak dapat dijangkau. Jalankan aplikasi melalui Netlify Dev atau deploy ke Netlify.");
  }

  let result;
  try { result = await response.json(); }
  catch { throw new Error("Fungsi administrator mengirim respons yang tidak valid."); }
  if (!response.ok) throw new Error(result.error || `Permintaan administrator gagal (${response.status}).`);
  return result;
}
