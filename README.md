# Buku Induk Digital

Aplikasi Vite + React untuk deploy ke Cloudflare Pages dengan Firebase Authentication, Cloud Firestore, Cloudflare R2 privat, dan Pages Functions. `netlify/functions` tetap menjadi sumber handler bersama agar deploy Netlify lama masih dapat dipakai, sedangkan aplikasi memanggil endpoint same-origin `/api/admin` dan `/api/photo-storage`. Pages middleware mengambil nama sekolah dari `konfigurasi/identitasSekolah` untuk metadata Open Graph sehingga pratinjau tautan sosial menampilkan nama sekolah yang sedang dikonfigurasi.

Setiap modul memiliki URL slug, misalnya `/dashboard`, `/data-siswa`, `/nilai-semester`, dan `/pengaturan/manajemen-pengguna`. URL dapat dibuka langsung, disegarkan, dan dinavigasi dengan tombol Back/Forward browser; Cloudflare Pages melayani aplikasi SPA untuk slug selain endpoint `/api/*`.

Koleksi operasional dibaca melalui listener real-time; katalog mata pelajaran diambil lewat Pages Function tepercaya untuk menghindari kegagalan izin baca/tulis langsung di browser. Perubahan data operasional dari halaman lain, pengguna lain, atau Firebase Console memperbarui modul terkait tanpa memuat ulang; daftar mata pelajaran dimuat saat staf masuk dan diperbarui setelah perubahan katalog. Setelah sinkronisasi berhasil, jika seluruh koleksi operasional (`siswa`, `nilai`, `foto`, dan `absensi`) kosong, aplikasi menampilkan sedikit data contoh lokal dalam mode pratinjau. Contoh tidak dapat diedit atau dihapus dan tidak pernah ditulis ke Firestore; Tambah Siswa dan Impor Excel tetap tersedia untuk mulai memasukkan data nyata. Contoh tidak ditampilkan jika Firestore sudah berisi data atau gagal disinkronkan.

Dashboard, laporan, rekap nilai, dan foto mengambil angka dari data siswa/nilai/foto Firestore untuk tahun pelajaran aktif. Nilai/foto/absensi baru ditautkan memakai `studentId`; nama siswa ditampilkan dari dokumen siswa, termasuk relasi legacy yang nama salinannya masih unik. Penghapusan siswa mengunci pembuatan relasi baru lalu memeriksa nilai, foto, dan absensi terbaru dari server sebelum menghapus. Katalog mata pelajaran tersimpan di `mata_pelajaran`; tidak ada mapel bawaan yang disisipkan. Staf dapat menambah dan mengedit semua entri, Admin dapat menghapus semua entri, dan nilai lama tetap tersimpan sebagai riwayat setelah mapel dihapus.

Modul **Absensi** menyediakan pencatatan harian satu status per siswa per tanggal. Modul Data Siswa menyediakan impor file Excel `.xlsx` dan template dalam satu dialog; katalog kelas dan tahun pelajaran dapat dikelola dari tombol terkait di halaman tersebut. Daftar siswa dapat difilter berdasarkan kelas dan jenis kelamin. Form tambah/edit siswa menerima unggahan foto opsional terpisah untuk Semester 1 dan Semester 2; unggahan baru disimpan privat di R2. Laporan dapat diekspor sebagai file Excel `.xlsx`. Template impor memakai kolom `nis`, `nama`, `kelas`, `jenis_kelamin`, `tempat_lahir`, `tanggal_lahir`, `nama_wali`, dan `no_hp_wali`; tanggal diterima sebagai `YYYY-MM-DD` atau format tanggal Excel yang valid.

Menu **Pengaturan** berisi tab Identitas Sekolah, Manajemen Pengguna, dan Kotak Sampah. Identitas sekolah dan teks banner sambutan dashboard tersimpan pada `konfigurasi/identitasSekolah` dan dimuat/disimpan melalui Pages Function; logo dan foto profil staf dikompresi lalu disimpan sebagai data gambar kecil di Firestore. Manajemen akun Auth dan isi kotak sampah hanya tersedia melalui Pages Function untuk Admin aktif. Penghapusan data operasional dan akun pengguna dinonaktifkan terlebih dahulu dan dapat dipulihkan; penghapusan permanen dilakukan terpisah.

`Code.gs` dan `index (1).html` lama hanya dipertahankan lokal sebagai referensi migrasi dan dikecualikan dari deploy/commit. Aplikasi Vite memakai `index.html` dan tidak memanggil Google Apps Script.

## Pemetaan fitur lama

| Fitur/Sheet lama | Firebase | Model utama |
| --- | --- | --- |
| `Users` dan `apiLogin` | Firebase Authentication + `users/{uid}` | Email/kata sandi dikelola di Firebase Auth. Profil berisi `nama`, `role` (`Admin`/`Guru`), `aktif` (boolean), opsional `kelas`, dan `fotoProfilData` terkompresi. Admin berikutnya dapat dikelola dari Pengaturan. |
| `Siswa` (`apiSaveRecord`, `apiDeleteRecord`) | `siswa/{id}` | `nis`, `nama`, `kelas`, `jenis_kelamin`, `tempat_lahir`, `tanggal_lahir`, `nama_wali`, `no_hp_wali`, `status_data`, `fotoProfil`. |
| `Nilai` | `nilai/{id}` | `studentId`, `siswa` (salinan legacy/display), `mata_pelajaran`, `jenis_nilai`, `nilai`, `semester`, `tahunPelajaran`. Relasi utama adalah `studentId`; nama mapel disimpan sebagai teks agar nilai arsip tetap terbaca walau entri katalog dihapus. |
| `Foto` | `foto/{id}` + Cloudflare R2 `fotos/{uid}/{studentId}/...` | `studentId`, `siswa`, `semester`, `tahunPelajaran`, `url`, `storagePath`, `storageProvider`. Foto R2 privat diakses memakai URL bertanda tangan singkat dari Pages Function; tautan eksternal lama tetap dapat dibaca. |
| `Absensi` | `absensi/{id}` | `studentId`, `tanggal`, `kelas`, `siswa`, `status`; data lama masih dapat dibaca dan dilink saat diedit. |
| Katalog kelas | `kelas/{id}` | `nama`, `tingkat`, `waliKelas`, dan `namaNormalisasi` untuk mencegah duplikasi. Data kelas dipakai pada form siswa dan KPI dashboard. |
| Mata pelajaran | `mata_pelajaran/{id}` | `nama`, `namaNormalisasi`, `kategori` (`Umum`/`Mulok`), dan `namaGuru`. Daftar serta perubahan katalog dilayani melalui Pages Function untuk staf aktif; penghapusan dibatasi ke Admin. |
| Tahun pelajaran | `tahun_pelajaran/{id}` + `konfigurasi/tahunPelajaran` | Dokumen menyimpan `tahun`, `tanggalMulai`, dan `tanggalAkhir`; satu dokumen konfigurasi menyimpan `tahunAktif`, sehingga hanya ada satu tahun aktif. Nama tahun dikunci saat edit agar tetap cocok dengan arsip nilai/foto. Tahun dari data lama tetap tersedia untuk filter arsip. |
| Identitas sekolah | `konfigurasi/identitasSekolah` | Nama sekolah, jenjang, NPSN, alamat, nama kepala sekolah, NIP, logo kecil untuk sidebar/favicon, serta gambar, judul, dan keterangan banner sambutan dashboard. Hanya Admin yang dapat mengubah. |
| Kotak sampah | `sampah/{id}` | Snapshot data yang dipindahkan, collection dan ID asal, waktu, serta staf penghapus. Dibaca/diubah hanya melalui Pages Function Admin. Foto Storage/R2 dipertahankan sampai penghapusan permanen. |
| Statistik dashboard / filter tahun | Diolah dari koleksi Firestore | Persentase kelengkapan, cakupan foto, rata-rata, dan grafik dihitung dari data sesuai tahun pelajaran aktif. |

`Code.gs` lama mengisi data contoh saat setup. Migrasi ini **tidak** menyalin data contoh atau data Sheets secara otomatis; contoh lokal yang tampil saat Firestore kosong hanya untuk pratinjau dan tidak tersimpan. Untuk siswa sebenarnya, unduh template Excel dari halaman Data Siswa dan impor file `.xlsx` yang sudah diisi, atau tambahkan siswa dari form. Untuk data nilai/foto/absensi lama, impor melalui Firebase Console/Admin SDK, pertahankan NIS sebagai string, isi `studentId`, dan isi `tahunPelajaran` pada nilai/foto agar relasinya tidak bergantung nama siswa. Foto lama Firebase Storage tetap dapat dibaca bila bucket lama masih aktif dan `VITE_FIREBASE_STORAGE_BUCKET` diatur; foto R2 menggunakan `storageProvider: "r2"` dan kunci objek di `storagePath`.

## Menyiapkan Firebase

1. Buat proyek Firebase dan aktifkan **Authentication → Email/Password** serta **Cloud Firestore**. Aplikasi memakai Cloudflare R2 untuk unggahan foto; Firebase Storage tidak dibutuhkan untuk foto baru. Penggunaan R2 mengikuti paket dan biaya akun Cloudflare.
2. Salin `.env.example` menjadi `.env.local` untuk pengujian lokal dan isi lima nilai konfigurasi aplikasi web Firebase yang berawalan `VITE_FIREBASE_`. `VITE_FIREBASE_STORAGE_BUCKET` opsional dan hanya diperlukan untuk foto lama yang tersimpan di Firebase Storage.
3. Buat akun Admin pertama di Firebase Authentication. Ambil UID-nya, lalu buat dokumen `users/{UID}` di Firestore, misalnya:

   ```json
   { "nama": "Lita, S.Pd.", "role": "Guru", "aktif": true, "kelas": "VI" }
   ```

   Gunakan `role: "Admin"` untuk administrator. Peran Guru saat ini tetap dapat melihat semua kelas sesuai pilihan pemilik aplikasi. Profil Admin pertama dibuat melalui Firebase Console/Admin SDK; setelah itu Admin dapat menambah dan mengelola akun staf dari tab Manajemen Pengguna.
4. Deploy `firestore.rules` melalui Firebase Console atau Firebase CLI. Aturan memvalidasi field pokok, rentang nilai 0–100, dan keberadaan dokumen siswa yang dirujuk; penghapusan data hanya untuk Admin. Foto R2 dicatat melalui Pages Function tepercaya. Untuk Firebase CLI, jalankan login dan deploy dari terminal lokal interaktif:

   ```sh
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules --project buku-induk-digital-9a0fb
   ```

   Tunggu `login` selesai sebelum menjalankan deploy. Rules mewajibkan penghapusan siswa melalui status `deleting` dan mencegah nilai/foto/absensi baru merujuk siswa yang sedang dihapus. Deploy rules ke Firebase adalah langkah terpisah dari deploy situs.
5. Siapkan Cloudflare R2:
   - Buat bucket **private** dan API token R2 yang hanya memiliki akses baca/tulis objek pada bucket tersebut.
   - Di Cloudflare Pages → **Settings → Variables and Secrets**, isi runtime variables `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, dan `R2_SECRET_ACCESS_KEY`.
   - Buat service account khusus untuk Pages Functions dan beri peran IAM **Cloud Datastore User** (`roles/datastore.user`) untuk Firestore serta peran khusus Firebase Authentication yang hanya berisi `firebaseauth.users.get`, `firebaseauth.users.create`, `firebaseauth.users.update`, dan `firebaseauth.users.delete`. Jangan gunakan peran Firebase Authentication Admin yang lebih luas. Tambahkan **Storage Object Admin** pada bucket Firebase Storage hanya jika perlu menghapus foto lama dari kotak sampah. Pages Functions memanggil REST API Google dengan token OAuth yang ditandatangani memakai Web Crypto; akses Firestore memakai IAM dan tidak dibatasi oleh Firestore Security Rules. Batasi izin dan akses secret. Simpan JSON sebagai server-side secret `FIREBASE_SERVICE_ACCOUNT_JSON`; jangan gunakan prefiks `VITE_`, masukkan ke Git, atau ke bundle browser.
   - Terapkan kebijakan CORS bucket dari `r2.cors.json`: ganti origin contoh dengan domain `*.pages.dev`/custom domain yang benar serta origin lokal yang dipakai; izinkan method `PUT`, `GET`, `HEAD` dan header `Content-Type`.
   - Pages Function memverifikasi Firebase ID token serta profil `users/{uid}` aktif sebelum menandatangani operasi. Upload dibatasi ke JPEG di bawah 5 MB setelah kompresi; tautan upload/lihat hanya berlaku singkat. Jangan membuat bucket publik.
6. Siapkan data sekolah dari halaman **Data Siswa**: tombol **Data Kelas** untuk mengelola kelas dan tombol **Tahun Pelajaran** untuk mengelola arsip tahun. Saat belum ada konfigurasi, `2025/2026` dipakai sebagai nilai awal; tambahkan tahun baru dan aktifkan dari halaman tersebut. Pilihan filter tetap memuat tahun arsip yang ditemukan pada nilai/foto. Mata pelajaran dapat dikelola dari tombol **Mata Pelajaran** di halaman Nilai Semester.

NIS dicek terhadap snapshot server sebelum disimpan dan saat impor, tetapi dua pembuatan bersamaan masih memerlukan registry unik transaksional untuk jaminan database penuh. Tanggal tahun pelajaran divalidasi dengan pemilih tanggal kustom; tanggal akhir tidak boleh mendahului tanggal mulai.

Jangan masukkan kredensial Admin SDK atau service-account ke variabel `VITE_*`; nilai konfigurasi Firebase Web memang tersedia di bundle, dan akses data dilindungi Firebase Security Rules.

## Cloudflare Pages dan pengujian lokal

- Hubungkan repository ini di **Cloudflare → Workers & Pages → Create application → Pages → Connect to Git**. Build command `npm run build` dan output directory `dist`; `wrangler.toml` sudah menetapkan nama proyek, compatibility date, dan Node.js compatibility untuk Pages Functions.
- Tambahkan `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, dan `VITE_FIREBASE_APP_ID` ke build environment untuk production dan preview.
- Di **Settings → Variables and Secrets**, tambahkan runtime configuration `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, dan `R2_SECRET_ACCESS_KEY`. `VITE_FIREBASE_API_KEY` diperlukan oleh endpoint Firebase Auth untuk menambah pengguna; batasi API key ke Identity Toolkit API. Jadikan service account dan access/secret key R2 sebagai encrypted secrets; jangan menyimpan nilai rahasia di Git atau sebagai `VITE_*`.
- Jika deploy lewat Wrangler CLI, login ke Cloudflare lalu jalankan `npx wrangler pages project create buku-induk-digital` (hanya untuk membuat proyek baru), kemudian `npm run build` dan `npx wrangler pages deploy dist --project-name buku-induk-digital`. Untuk Git deploy, biarkan Cloudflare membangun repository setelah variabel build dan runtime sudah disetel.
- Untuk UI lokal: salin `.env.example` menjadi `.env.local`, isi Firebase Web config, lalu jalankan `npm run dev`. Untuk menguji Pages Functions lokal: siapkan secret di `.dev.vars` (file ini di-ignore Git), `npm run build`, lalu `npx wrangler pages dev dist`. Jalankan tes dengan `npm test`; build produksi: `npm run build`.
- Foto Firebase Storage lama tetap memerlukan bucket lama dan `VITE_FIREBASE_STORAGE_BUCKET` serta izin IAM Storage bila dihapus permanen; unggahan baru menggunakan R2.
- Deploy Pages tidak otomatis memperbarui `firestore.rules`; deploy rules tetap dilakukan terpisah ke Firebase.
- Backup terjadwal Firestore dan audit log yang tidak dapat diubah belum dikonfigurasi. Keduanya memerlukan bucket tujuan, kebijakan retensi, serta Cloud Scheduler/Cloud Functions atau backend tepercaya di Google Cloud; jangan mengandalkan log yang ditulis hanya dari browser sebagai jejak audit resmi.
