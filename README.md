# Buku Induk Digital

Aplikasi Vite + React untuk deploy ke Netlify dengan Firebase Authentication, Cloud Firestore, dan Cloud Storage.

Semua halaman membaca koleksi Firestore yang sama melalui listener real-time. Perubahan dari halaman lain, pengguna lain, atau Firebase Console akan memperbarui dashboard dan modul terkait tanpa memuat ulang halaman. Setelah sinkronisasi berhasil, jika seluruh koleksi operasional (`siswa`, `nilai`, `foto`, dan `absensi`) kosong, aplikasi menampilkan sedikit data contoh lokal dalam mode pratinjau. Contoh tidak dapat diedit atau dihapus dan tidak pernah ditulis ke Firestore; Tambah Siswa dan Impor CSV tetap tersedia untuk mulai memasukkan data nyata. Contoh tidak ditampilkan jika Firestore sudah berisi data atau gagal disinkronkan.

Dashboard, laporan, rekap nilai, dan foto mengambil angka dari data siswa/nilai/foto Firestore untuk tahun pelajaran aktif. Nilai/foto/absensi baru ditautkan memakai `studentId`; nama siswa ditampilkan dari dokumen siswa, termasuk relasi legacy yang nama salinannya masih unik. Penghapusan siswa mengunci pembuatan relasi baru lalu memeriksa nilai, foto, dan absensi terbaru dari server sebelum menghapus.

Modul **Absensi** menyediakan pencatatan harian satu status per siswa per tanggal. Modul Data Siswa menyediakan impor CSV bertahap dan template dalam satu dialog; katalog kelas dapat dikelola dari tombol **Data Kelas**. Laporan dapat diekspor sebagai CSV. Impor memakai header `nis,nama,kelas,jenis_kelamin,tempat_lahir,tanggal_lahir,nama_wali,no_hp_wali` dan tanggal `YYYY-MM-DD`.

`Code.gs` dan `index (1).html` lama hanya dipertahankan lokal sebagai referensi migrasi dan dikecualikan dari deploy/commit. Aplikasi Vite memakai `index.html` dan tidak memanggil Google Apps Script.

## Pemetaan fitur lama

| Fitur/Sheet lama | Firebase | Model utama |
| --- | --- | --- |
| `Users` dan `apiLogin` | Firebase Authentication + `users/{uid}` | Email/kata sandi dikelola di Firebase Auth. Profil berisi `nama`, `role` (`Admin`/`Guru`), `aktif` (boolean), dan opsional `kelas`. |
| `Siswa` (`apiSaveRecord`, `apiDeleteRecord`) | `siswa/{id}` | `nis`, `nama`, `kelas`, `jenis_kelamin`, `tempat_lahir`, `tanggal_lahir`, `nama_wali`, `no_hp_wali`, `status_data`, `fotoProfil`. |
| `Nilai` | `nilai/{id}` | `studentId`, `siswa` (salinan legacy/display), `mata_pelajaran`, `jenis_nilai`, `nilai`, `semester`, `tahunPelajaran`. Relasi utama adalah `studentId`; rata-rata dihitung dari nilai semester yang sedang dipilih. |
| `Foto` | `foto/{id}` + Storage `fotos/{uid}/{studentId}/...` | `studentId`, `siswa`, `semester`, `tahunPelajaran`, `url`, `storagePath`. Foto file dikompresi di browser; tautan eksternal juga dapat disimpan. |
| `Absensi` | `absensi/{id}` | `studentId`, `tanggal`, `kelas`, `siswa`, `status`; data lama masih dapat dibaca dan dilink saat diedit. |
| Katalog kelas | `kelas/{id}` | `nama`, `tingkat`, `waliKelas`, dan `namaNormalisasi` untuk mencegah duplikasi. Data kelas dipakai pada form siswa dan KPI dashboard. |
| Tahun pelajaran | `tahun_pelajaran/{id}` + `konfigurasi/tahunPelajaran` | Daftar tahun tersimpan berada di koleksi `tahun_pelajaran`; satu dokumen konfigurasi menyimpan `tahunAktif`, sehingga hanya ada satu tahun aktif. Tahun dari data lama tetap tersedia untuk filter arsip. |
| Statistik dashboard / filter tahun | Diolah dari koleksi Firestore | Persentase kelengkapan, cakupan foto, rata-rata, dan grafik dihitung dari data sesuai tahun pelajaran aktif. |

`Code.gs` lama mengisi data contoh saat setup. Migrasi ini **tidak** menyalin data contoh atau data Sheets secara otomatis; contoh lokal yang tampil saat Firestore kosong hanya untuk pratinjau dan tidak tersimpan. Untuk siswa sebenarnya, unduh template CSV dari halaman Data Siswa dan impor file yang sudah diisi, atau tambahkan siswa dari form. Untuk data nilai/foto/absensi lama, impor melalui Firebase Console/Admin SDK, pertahankan NIS sebagai string, isi `studentId`, dan isi `tahunPelajaran` pada nilai/foto agar relasinya tidak bergantung nama siswa. Foto Firebase lama tanpa `storagePath` perlu diunggah ulang atau dipetakan ke path Storage sebelum bisa ditampilkan.

## Menyiapkan Firebase

1. Buat proyek Firebase, aktifkan **Authentication → Email/Password**, **Cloud Firestore**, dan **Storage**. Firebase Console saat ini menyatakan bahwa aktivasi Storage memerlukan paket Blaze/billing; perubahan paket dapat menimbulkan biaya. Unggah file dan pembacaan foto privat memerlukan Storage aktif serta CORS bucket. Tautan HTTPS eksternal tetap tersedia tanpa Storage.
2. Salin `.env.example` menjadi `.env.local` untuk pengujian lokal dan isi enam nilai konfigurasi aplikasi web Firebase.
3. Buat akun staf di Firebase Authentication. Ambil UID-nya, lalu buat dokumen `users/{UID}` di Firestore, misalnya:

   ```json
   { "nama": "Lita, S.Pd.", "role": "Guru", "aktif": true, "kelas": "VI" }
   ```

   Gunakan `role: "Admin"` untuk administrator. Peran Guru saat ini tetap dapat melihat semua kelas sesuai pilihan pemilik aplikasi. Dokumen profil dibuat melalui Firebase Console/Admin SDK; aplikasi klien tidak dapat mengubah peran atau mengaktifkan akunnya sendiri. Halaman login menyediakan tautan reset kata sandi melalui Firebase Authentication.
4. Deploy `firestore.rules` dan `storage.rules` melalui Firebase Console atau Firebase CLI. Aturan memvalidasi field pokok, rentang nilai 0–100, dan keberadaan dokumen siswa yang dirujuk; penghapusan data hanya untuk Admin. Storage menerima gambar di bawah 5 MB setelah kompresi. Untuk Firebase CLI, jalankan login dan deploy dari terminal lokal interaktif:

   ```sh
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules,storage --project buku-induk-digital-9a0fb
   ```

   Tunggu `login` selesai sebelum menjalankan deploy. `firebase.json` memetakan konfigurasi CLI ke kedua berkas rules. Rules mewajibkan penghapusan siswa melalui status `deleting` dan mencegah nilai/foto/absensi baru merujuk siswa yang sedang dihapus. Deploy rules ke Firebase adalah langkah terpisah dari deploy situs Netlify.
5. Untuk menampilkan foto Storage tanpa menyimpan URL unduhan bertoken, browser membaca berkas melalui Firebase SDK terautentikasi. Atur CORS bucket agar mengizinkan domain yang dipakai aplikasi. Sesuaikan daftar origin di `storage.cors.json`, lalu terapkan dengan Google Cloud CLI:

   ```sh
   gcloud storage buckets update gs://NAMA_BUCKET --cors-file=storage.cors.json
   ```

   Gunakan bucket dari `VITE_FIREBASE_STORAGE_BUCKET`. Foto lama dengan `storagePath` akan otomatis dibaca secara terautentikasi; tautan Firebase lama tanpa `storagePath` tidak lagi ditampilkan. Migrasikan foto tersebut dengan menambahkan `storagePath`.
6. Siapkan data sekolah melalui modul **Data Kelas** dan **Tahun Pelajaran**. Saat belum ada konfigurasi, `2025/2026` dipakai sebagai nilai awal; tambahkan tahun baru dan aktifkan dari modul Tahun Pelajaran. Pilihan filter tetap memuat tahun arsip yang ditemukan pada nilai/foto.

NIS dicek terhadap snapshot server sebelum disimpan dan saat impor, tetapi dua pembuatan bersamaan masih memerlukan registry unik transaksional untuk jaminan database penuh. Foto unggahan baru disimpan dengan `storagePath`; aplikasi tidak menggunakan URL unduhan bertoken Firebase. URL foto eksternal harus HTTPS.

Jangan masukkan kredensial Admin SDK atau service-account ke variabel `VITE_*`; nilai konfigurasi Firebase Web memang tersedia di bundle, dan akses data dilindungi Firebase Security Rules.

## Netlify dan pengujian lokal

- **Netlify → Site configuration → Environment variables**: tambahkan enam `VITE_FIREBASE_*` yang sama dengan `.env.local`. Set build command `npm run build` dan publish directory `dist` (sudah tersedia di `netlify.toml`).
- Untuk menguji: `npm install`, salin dan isi `.env.local`, lalu `npm run dev`. Jalankan uji logika, relasi, tanggal, agregasi, dan CSV dengan `npm test`; build produksi: `npm run build`.
- Firebase Storage Rules menggunakan pemeriksaan profil Firestore; aktifkan integrasi Rules/Firestore pada proyek Firebase dan pastikan dokumen profil pengguna ada sebelum menguji unggah.
- Backup terjadwal Firestore dan audit log yang tidak dapat diubah belum dikonfigurasi. Keduanya memerlukan bucket tujuan, kebijakan retensi, serta Cloud Scheduler/Cloud Functions atau backend tepercaya di Google Cloud; jangan mengandalkan log yang ditulis hanya dari browser sebagai jejak audit resmi.
