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
      { key: "nisn", label: "NISN", inputMode: "numeric" },
      { key: "nik_siswa", label: "NIK Siswa", inputMode: "numeric" },
      { key: "no_kk", label: "No. Kartu Keluarga (KK)", inputMode: "numeric" },
      { key: "agama", label: "Agama" },
      { key: "asal_sekolah_sebelumnya", label: "Asal Sekolah Sebelumnya" },
      { key: "tanggal_masuk", label: "Tanggal Masuk Sekolah", type: "date" },
      { key: "npsn_sekolah_asal", label: "NPSN Sekolah Asal", inputMode: "numeric" },
      { key: "no_whatsapp_siswa", label: "No. WhatsApp Calon Siswa", type: "tel" },
      { key: "email_siswa_orang_tua", label: "Email Siswa / Orang Tua", type: "email" },
      { key: "anak_ke", label: "Anak ke-", inputMode: "numeric" },
      { key: "jumlah_saudara", label: "Jumlah Saudara", inputMode: "numeric" },
      { key: "hobi", label: "Hobi" },
      { key: "cita_cita", label: "Cita-cita" },
      { key: "berat_badan", label: "Berat Badan (kg)", inputMode: "decimal" },
      { key: "tinggi_badan", label: "Tinggi Badan (cm)", inputMode: "decimal" },
      { key: "lingkar_kepala", label: "Lingkar Kepala (cm)", inputMode: "decimal" },
    ],
  },
  {
    title: "Data Ayah",
    fields: [
      { key: "nik_ayah", label: "NIK Ayah", inputMode: "numeric" },
      { key: "nama_ayah", label: "Nama Ayah" },
      { key: "pendidikan_terakhir_ayah", label: "Pendidikan Terakhir Ayah" },
      { key: "pekerjaan_ayah", label: "Pekerjaan Ayah" },
      { key: "penghasilan_ayah_per_bulan", label: "Penghasilan Ayah per Bulan" },
      { key: "no_telepon_ayah", label: "No. Telepon / WA Ayah", type: "tel" },
    ],
  },
  {
    title: "Data Ibu dan Alamat",
    fields: [
      { key: "nik_ibu", label: "NIK Ibu", inputMode: "numeric" },
      { key: "nama_ibu", label: "Nama Ibu" },
      { key: "pendidikan_terakhir_ibu", label: "Pendidikan Terakhir Ibu" },
      { key: "pekerjaan_ibu", label: "Pekerjaan Ibu" },
      { key: "penghasilan_ibu_per_bulan", label: "Penghasilan Ibu per Bulan" },
      { key: "no_telepon_ibu", label: "No. Telepon / WA Ibu", type: "tel" },
      { key: "alamat_lengkap", label: "Alamat Lengkap", multiline: true },
    ],
  },
];

export const LEGACY_STUDENT_FIELDS = [
  { key: "nama_wali", label: "Nama Wali" },
  { key: "no_hp_wali", label: "No. HP Wali", inputMode: "numeric" },
];

export const STUDENT_TEMPLATE_FIELDS = [
  ...REQUIRED_STUDENT_FIELDS,
  ...OPTIONAL_STUDENT_FIELD_GROUPS.flatMap((group) => group.fields),
];
