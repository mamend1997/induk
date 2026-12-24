# Buku Induk Digital

Aplikasi Vite + React untuk deploy ke Netlify dengan Firebase Authentication, Cloud Firestore, dan Cloud Storage.

Dashboard menampilkan data contoh (32 siswa, profil Ahmad Fikri Ramadhan, nilai dan foto contoh) hanya saat koleksi `siswa`, `nilai`, `foto`, dan `absensi` semuanya kosong. Badge pratinjau menjelaskan bahwa perubahan saat mode contoh hanya tersimpan di memori sesi. Begitu ada data Firestore, UI beralih ke data sebenarnya dan operasi CRUD tersimpan ke Firestore. Ilustrasi/banner contoh disajikan dari SVG lokal di `public/assets`, sehingga tidak bergantung pada URL gambar eksternal.

Donut dan grafik semester memakai Chart.js; nilai/baris dan rata-rata diambil dari Firestore ketika data tersedia.

`Code.gs` dan `index (1).html` lama hanya dipertahankan lokal sebagai referensi migrasi dan dikecualikan dari deploy/commit. Aplikasi Vite memakai `index.html` dan tidak memanggil Google Apps Script.

## Pemetaan fitur lama

| Fitur/Sheet lama | Firebase | Model utama |
| --- | --- | --- |
| `Users` dan `apiLogin` | Firebase Authentication + `users/{uid}` | Email/kata sandi dikelola di Firebase Auth. Profil berisi `nama`, `role` (`Admin`/`Guru`), `aktif` (boolean), dan opsional `kelas`. |
| `Siswa` (`apiSaveRecord`, `apiDeleteRecord`) | `siswa/{id}` | `nis`, `nama`, `kelas`, `jenis_kelamin`, `tempat_lahir`, `tanggal_lahir`, `nama_wali`, `no_hp_wali`, `status_data`, `fotoProfil`. |
| `Nilai` | `nilai/{id}` | `studentId`, `siswa`, `mata_pelajaran`, `jenis_nilai`, `nilai`, `semester`, `tahunPelajaran`. Rata-rata dihitung dari nilai semester yang sedang dipilih. |
| `Foto` | `foto/{id}` + Storage `fotos/{uid}/{studentId}/...` | `studentId`, `siswa`, `semester`, `tahunPelajaran`, `url`, `storagePath`. Foto file dikompresi di browser; tautan eksternal juga dapat disimpan. |
| `Absensi` | `absensi/{id}` | Koleksi disiapkan untuk data lama (`tanggal`, `kelas`, `siswa`, `status`); layar utama yang diminta berfokus pada buku induk, nilai, dan foto. |
| Statistik dashboard / filter tahun | Diolah dari koleksi Firestore | Persentase kelengkapan, cakupan foto, rata-rata, dan grafik dihitung dari data sesuai tahun pelajaran aktif. |

`Code.gs` mengisi data contoh saat setup. Migrasi ini **tidak** menyalin data contoh atau data Sheets secara otomatis: ekspor Sheets ke JSON/CSV dan impor ke koleksi di atas, pertahankan NIS sebagai string, ubah kolom lama `tautan_foto` menjadi `url`, dan isi `studentId` pada nilai/foto agar relasinya tidak bergantung nama siswa. Nilai lama dengan semester seperti `Semester 1 (2025/2026)` dapat dipertahankan apa adanya; isi `tahunPelajaran` agar filter periode dapat menggunakannya.

## Menyiapkan Firebase

1. Buat proyek Firebase, aktifkan **Authentication → Email/Password**, **Cloud Firestore**, dan **Storage**.
2. Salin `.env.example` menjadi `.env.local` untuk pengujian lokal dan isi enam nilai konfigurasi aplikasi web Firebase.
3. Buat akun staf di Firebase Authentication. Ambil UID-nya, lalu buat dokumen `users/{UID}` di Firestore, misalnya:

   ```json
   { "nama": "Lita, S.Pd.", "role": "Guru", "aktif": true, "kelas": "VI" }
   ```

   Gunakan `role: "Admin"` untuk administrator. Dokumen profil dibuat melalui Firebase Console/Admin SDK; aplikasi klien tidak dapat mengubah peran atau mengaktifkan akunnya sendiri.
4. Deploy `firestore.rules` dan `storage.rules` melalui Firebase Console atau Firebase CLI. Aturan membatasi baca/tulis kepada staf aktif; penghapusan data hanya untuk Admin. Storage menerima gambar di bawah 5 MB setelah kompresi. Untuk Firestore, jalankan login dan deploy dari terminal lokal interaktif:

   ```sh
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules --project buku-induk-digital-9a0fb
   ```

   Tunggu `login` selesai sebelum menjalankan deploy. `firebase.json` memetakan konfigurasi CLI ke `firestore.rules`.
5. Siapkan data sekolah sebelum pemakaian. Antarmuka memilih tahun pelajaran `2025/2026` secara default.

Jangan masukkan kredensial Admin SDK atau service-account ke variabel `VITE_*`; nilai konfigurasi Firebase Web memang tersedia di bundle, dan akses data dilindungi Firebase Security Rules.

## Netlify dan pengujian lokal

- **Netlify → Site configuration → Environment variables**: tambahkan enam `VITE_FIREBASE_*` yang sama dengan `.env.local`. Set build command `npm run build` dan publish directory `dist` (sudah tersedia di `netlify.toml`).
- Untuk menguji: `npm install`, salin dan isi `.env.local`, lalu `npm run dev`. Build produksi: `npm run build`.
- Firebase Storage Rules menggunakan pemeriksaan profil Firestore; aktifkan integrasi Rules/Firestore pada proyek Firebase dan pastikan dokumen profil pengguna ada sebelum menguji unggah.
