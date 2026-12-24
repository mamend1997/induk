# Buku Induk Digital

Aplikasi Vite + React untuk deploy ke Netlify dengan Firebase Authentication, Cloud Firestore, dan Cloud Storage.

Semua halaman membaca koleksi Firestore yang sama melalui listener real-time. Perubahan dari halaman lain, pengguna lain, atau Firebase Console akan memperbarui dashboard dan modul terkait tanpa memuat ulang halaman. Jika koleksi belum berisi data, UI menampilkan keadaan kosong; aplikasi tidak mengisi atau menyimpan data contoh.

Dashboard, laporan, rekap nilai, dan foto mengambil angka dari data siswa/nilai/foto Firestore untuk tahun pelajaran aktif. Nilai/foto ditautkan memakai `studentId`; nama siswa ditampilkan dari dokumen siswa, termasuk relasi legacy yang nama salinannya masih unik. Penghapusan siswa dari aplikasi dicegah selama masih ada nilai atau foto terkait.

`Code.gs` dan `index (1).html` lama hanya dipertahankan lokal sebagai referensi migrasi dan dikecualikan dari deploy/commit. Aplikasi Vite memakai `index.html` dan tidak memanggil Google Apps Script.

## Pemetaan fitur lama

| Fitur/Sheet lama | Firebase | Model utama |
| --- | --- | --- |
| `Users` dan `apiLogin` | Firebase Authentication + `users/{uid}` | Email/kata sandi dikelola di Firebase Auth. Profil berisi `nama`, `role` (`Admin`/`Guru`), `aktif` (boolean), dan opsional `kelas`. |
| `Siswa` (`apiSaveRecord`, `apiDeleteRecord`) | `siswa/{id}` | `nis`, `nama`, `kelas`, `jenis_kelamin`, `tempat_lahir`, `tanggal_lahir`, `nama_wali`, `no_hp_wali`, `status_data`, `fotoProfil`. |
| `Nilai` | `nilai/{id}` | `studentId`, `siswa` (salinan legacy/display), `mata_pelajaran`, `jenis_nilai`, `nilai`, `semester`, `tahunPelajaran`. Relasi utama adalah `studentId`; rata-rata dihitung dari nilai semester yang sedang dipilih. |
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
4. Deploy `firestore.rules` dan `storage.rules` melalui Firebase Console atau Firebase CLI. Aturan memvalidasi field pokok, rentang nilai 0–100, dan keberadaan dokumen siswa yang dirujuk; penghapusan data hanya untuk Admin. Storage menerima gambar di bawah 5 MB setelah kompresi. Untuk Firebase CLI, jalankan login dan deploy dari terminal lokal interaktif:

   ```sh
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules,storage --project buku-induk-digital-9a0fb
   ```

   Tunggu `login` selesai sebelum menjalankan deploy. `firebase.json` memetakan konfigurasi CLI ke kedua berkas rules. Deploy rules ke Firebase adalah langkah terpisah dari deploy situs Netlify.
5. Siapkan data sekolah sebelum pemakaian. Antarmuka memilih tahun pelajaran `2025/2026` secara default.

Jangan masukkan kredensial Admin SDK atau service-account ke variabel `VITE_*`; nilai konfigurasi Firebase Web memang tersedia di bundle, dan akses data dilindungi Firebase Security Rules.

## Netlify dan pengujian lokal

- **Netlify → Site configuration → Environment variables**: tambahkan enam `VITE_FIREBASE_*` yang sama dengan `.env.local`. Set build command `npm run build` dan publish directory `dist` (sudah tersedia di `netlify.toml`).
- Untuk menguji: `npm install`, salin dan isi `.env.local`, lalu `npm run dev`. Jalankan uji logika relasi/periode dengan `npm test`; build produksi: `npm run build`.
- Firebase Storage Rules menggunakan pemeriksaan profil Firestore; aktifkan integrasi Rules/Firestore pada proyek Firebase dan pastikan dokumen profil pengguna ada sebelum menguji unggah.
