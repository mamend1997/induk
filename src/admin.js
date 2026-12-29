import { auth } from "./firebase";
import { authenticatedPost } from "./authenticated-request";

export async function adminRequest(action, values = {}) {
  const user = auth?.currentUser;
  if (!user) throw new Error("Sesi login tidak tersedia. Silakan masuk kembali.");

  return authenticatedPost(
    user,
    "/api/admin",
    { action, ...values },
    {
      unavailable: "Fungsi administrator tidak dapat dijangkau. Jalankan aplikasi melalui Cloudflare Pages atau deploy ke Cloudflare Pages.",
      invalidResponse: "Fungsi administrator mengirim respons yang tidak valid.",
      unexpectedContentType: "Endpoint administrator mengembalikan halaman aplikasi, bukan API. Pastikan Cloudflare Pages Functions di folder functions ikut ter-deploy.",
      failed: "Permintaan administrator gagal",
    },
  );
}
