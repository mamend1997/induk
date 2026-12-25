import test from "node:test";
import assert from "node:assert/strict";
import { createExcelBuffer, createStudentTemplateBuffer, parseStudentExcel } from "./excel.js";
import { STUDENT_REQUIRED_HEADERS, STUDENT_TEMPLATE_HEADERS } from "./csv.js";
import { STUDENT_TEMPLATE_FIELDS } from "./student-fields.js";

const sampleStudent = {
  nis: "00123",
  nama: "Ayu, Siswa",
  kelas: "VI A",
  jenis_kelamin: "Perempuan",
  tempat_lahir: "Cilacap",
  tanggal_lahir: "2014-08-12",
  nisn: "0098765432",
  nik_siswa: "3301000000000001",
  no_kk: "3301000000000002",
  agama: "Islam",
  asal_sekolah_sebelumnya: "SD Contoh",
  tanggal_masuk: "2022-07-18",
  npsn_sekolah_asal: "00123456",
  no_whatsapp_siswa: "081234567890",
  email_siswa_orang_tua: "ortu@example.com",
  anak_ke: "2",
  jumlah_saudara: "3",
  hobi: "Membaca",
  cita_cita: "Guru",
  berat_badan: "32",
  tinggi_badan: "140",
  lingkar_kepala: "52",
  nik_ayah: "3301000000000003",
  nama_ayah: "Budi",
  pendidikan_terakhir_ayah: "SMA",
  pekerjaan_ayah: "Wiraswasta",
  penghasilan_ayah_per_bulan: "3000000",
  no_telepon_ayah: "081111111111",
  nik_ibu: "3301000000000004",
  nama_ibu: "Siti",
  pendidikan_terakhir_ibu: "SMA",
  pekerjaan_ibu: "Guru",
  penghasilan_ibu_per_bulan: "2500000",
  no_telepon_ibu: "082222222222",
  alamat_lengkap: "Jl. Contoh No. 1",
};

test("Excel student template round-trips text identifiers and ISO dates", async () => {
  const buffer = await createExcelBuffer([
    STUDENT_TEMPLATE_HEADERS,
    STUDENT_TEMPLATE_HEADERS.map((key) => sampleStudent[key] || ""),
  ], "Data Siswa");

  const [student] = await parseStudentExcel(buffer);
  Object.entries(sampleStudent).forEach(([key, value]) => assert.equal(student[key], value));
  assert.equal(student.nama_wali, "");
  assert.equal(student.no_hp_wali, "");
});

test("titled Indonesian Excel template stays importable", async () => {
  const buffer = await createStudentTemplateBuffer();
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  assert.equal(sheet.getCell("A1").value, "TEMPLATE IMPORT DATA SISWA");
  assert.deepEqual(sheet.getRow(4).values.slice(1), STUDENT_TEMPLATE_FIELDS.map((field) => field.label));
  assert.equal(sheet.getRow(4).values.includes("Nama Wali"), false);
  sheet.addRow(STUDENT_TEMPLATE_FIELDS.map(({ key }) => sampleStudent[key] || ""));
  const [student] = await parseStudentExcel(await workbook.xlsx.writeBuffer());
  Object.entries(sampleStudent).forEach(([key, value]) => assert.equal(student[key], value));
  assert.equal(student.nama_wali, "");
  assert.equal(student.no_hp_wali, "");
});

test("Excel import maps reordered labels and accepts legacy guardian columns", async () => {
  const fields = ["Nama Siswa", "NISN", "NIS", "Kelas", "Jenis Kelamin", "Tempat Lahir", "Tanggal Lahir", "Nama Ayah", "Nama Wali", "No. HP Wali"];
  const buffer = await createExcelBuffer([
    fields,
    ["Ayu", "0098765432", "00123", "VI A", "Perempuan", "Cilacap", "2014-08-12", "Budi", "Wali", "0812345"],
  ], "Data Siswa");
  const [student] = await parseStudentExcel(buffer);

  assert.equal(student.nama, "Ayu");
  assert.equal(student.nis, "00123");
  assert.equal(student.nisn, "0098765432");
  assert.equal(student.nama_ayah, "Budi");
  assert.equal(student.nama_wali, "Wali");
  assert.equal(student.no_hp_wali, "0812345");
  assert.deepEqual(STUDENT_REQUIRED_HEADERS, ["nis", "nama", "kelas", "jenis_kelamin", "tempat_lahir", "tanggal_lahir"]);
});

test("Excel student import normalizes actual date cells to ISO dates", async () => {
  const buffer = await createExcelBuffer([
    [...STUDENT_REQUIRED_HEADERS, "tanggal_masuk"],
    ["00123", "Ayu", "VI A", "Perempuan", "Cilacap", new Date(Date.UTC(2014, 7, 12)), new Date(Date.UTC(2022, 6, 18))],
  ]);
  const [student] = await parseStudentExcel(buffer);
  assert.equal(student.tanggal_lahir, "2014-08-12");
  assert.equal(student.tanggal_masuk, "2022-07-18");
});

test("Excel student import validates required headers and rejects formulas", async () => {
  const missingHeaders = await createExcelBuffer([["nis", "nama"], ["1", "Siswa"]]);
  await assert.rejects(() => parseStudentExcel(missingHeaders), /Kolom wajib tidak ditemukan/);

  const unknownHeader = await createExcelBuffer([
    [...STUDENT_REQUIRED_HEADERS, "kolom_tidak_dikenal"],
    ["1", "Siswa", "VI A", "Perempuan", "Cilacap", "2014-08-12", "data"],
  ]);
  await assert.rejects(() => parseStudentExcel(unknownHeader), /Kolom tidak dikenali/);

  const formulaWorkbook = await createExcelBuffer([STUDENT_REQUIRED_HEADERS, ["1", "Siswa", "VI A", "Perempuan", "Cilacap", "2014-08-12"]]);
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(formulaWorkbook);
  workbook.worksheets[0].getCell("B2").value = { formula: "1+1", result: 2 };
  const formulaBuffer = await workbook.xlsx.writeBuffer();
  await assert.rejects(() => parseStudentExcel(formulaBuffer), /rumus Excel tidak diizinkan/);

  const invalidAdmissionDate = await createExcelBuffer([
    [...STUDENT_REQUIRED_HEADERS, "Tanggal Masuk"],
    ["1", "Siswa", "VI A", "Perempuan", "Cilacap", "2014-08-12", "2024-02-31"],
  ]);
  await assert.rejects(() => parseStudentExcel(invalidAdmissionDate), /tanggal_masuk harus berformat YYYY-MM-DD/);
});
