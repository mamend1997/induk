export const REQUIRED_STUDENT_FIELDS = [
  { key: "nis", label: "NIS" },
  { key: "nama", label: "Nama Siswa" },
  { key: "kelas", label: "Kelas" },
  { key: "jenis_kelamin", label: "Jenis Kelamin" },
  { key: "tempat_lahir", label: "Tempat Lahir" },
  { key: "tanggal_lahir", label: "Tanggal Lahir" },
];

export const OPTIONAL_STUDENT_FIELD_GROUPS = [
  {
    title: "Informasi Tambahan Siswa",
    fields: [
      { key: "nisn", label: "NISN", inputMode: "numeric", numericOnly: true, exactLength: 10 },
      { key: "nik_siswa", label: "NIK Siswa", inputMode: "numeric", numericOnly: true, exactLength: 16 },
      { key: "no_kk", label: "No. Kartu Keluarga (KK)", inputMode: "numeric", numericOnly: true, exactLength: 16 },
      { key: "agama", label: "Agama" },
      { key: "asal_sekolah_sebelumnya", label: "Asal Sekolah Sebelumnya" },
      { key: "tanggal_masuk", label: "Tanggal Masuk Sekolah", type: "date" },
      { key: "npsn_sekolah_asal", label: "NPSN Sekolah Asal", inputMode: "numeric", numericOnly: true },
      { key: "no_whatsapp_siswa", label: "No. WhatsApp Siswa", type: "tel", inputMode: "numeric", numericOnly: true },
      { key: "email_siswa_orang_tua", label: "Email Siswa / Orang Tua", type: "email", pattern: "[^\\s@]+@[^\\s@]+\\.[^\\s@]+" },
      { key: "anak_ke", label: "Anak ke-", inputMode: "numeric", numericOnly: true },
      { key: "jumlah_saudara", label: "Jumlah Saudara", inputMode: "numeric", numericOnly: true },
      { key: "hobi", label: "Hobi" },
      { key: "cita_cita", label: "Cita-cita" },
      { key: "berat_badan", label: "Berat Badan (kg)", inputMode: "decimal", numericFormat: "decimal" },
      { key: "tinggi_badan", label: "Tinggi Badan (cm)", inputMode: "decimal", numericFormat: "decimal" },
      { key: "lingkar_kepala", label: "Lingkar Kepala (cm)", inputMode: "decimal", numericFormat: "decimal" },
    ],
  },
  {
    title: "Data Ayah",
    fields: [
      { key: "nik_ayah", label: "NIK Ayah", inputMode: "numeric", numericOnly: true, exactLength: 16 },
      { key: "nama_ayah", label: "Nama Ayah" },
      {
        key: "pendidikan_terakhir_ayah", label: "Pendidikan Terakhir Ayah",
        options: ["SD/Sederajat", "SMP/Sederajat", "SMA/SMK/Sederajat", "D1/D2/D3", "S1/D4", "S2", "S3", "Tidak Sekolah"],
      },
      { key: "pekerjaan_ayah", label: "Pekerjaan Ayah" },
      { key: "penghasilan_ayah_per_bulan", label: "Penghasilan Ayah per Bulan", numericFormat: "thousands" },
      { key: "no_telepon_ayah", label: "No. Telepon / WA Ayah", type: "tel", inputMode: "numeric", numericOnly: true },
    ],
  },
  {
    title: "Data Ibu dan Alamat",
    fields: [
      { key: "nik_ibu", label: "NIK Ibu", inputMode: "numeric", numericOnly: true, exactLength: 16 },
      { key: "nama_ibu", label: "Nama Ibu" },
      {
        key: "pendidikan_terakhir_ibu", label: "Pendidikan Terakhir Ibu",
        options: ["SD/Sederajat", "SMP/Sederajat", "SMA/SMK/Sederajat", "D1/D2/D3", "S1/D4", "S2", "S3", "Tidak Sekolah"],
      },
      { key: "pekerjaan_ibu", label: "Pekerjaan Ibu" },
      { key: "penghasilan_ibu_per_bulan", label: "Penghasilan Ibu per Bulan", numericFormat: "thousands" },
      { key: "no_telepon_ibu", label: "No. Telepon / WA Ibu", type: "tel", inputMode: "numeric", numericOnly: true },
      { key: "alamat_lengkap", label: "Alamat Lengkap", multiline: true },
    ],
  },
];

export const LEGACY_STUDENT_FIELDS = [
  { key: "nama_wali", label: "Nama Wali" },
  { key: "no_hp_wali", label: "No. HP Wali", inputMode: "numeric", numericOnly: true },
];

export const STUDENT_TEMPLATE_FIELDS = [
  ...REQUIRED_STUDENT_FIELDS,
  ...OPTIONAL_STUDENT_FIELD_GROUPS.flatMap((group) => group.fields),
];
