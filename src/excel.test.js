import test from "node:test";
import assert from "node:assert/strict";
import { createExcelBuffer, createStudentTemplateBuffer, parseStudentExcel } from "./excel.js";
import { STUDENT_HEADERS } from "./csv.js";

test("Excel student template round-trips text identifiers and ISO dates", async () => {
  const buffer = await createExcelBuffer([
    STUDENT_HEADERS,
    ["00123", "Ayu, Siswa", "VI A", "Perempuan", "Cilacap", "2014-08-12", "Wali", "08123"],
  ], "Data Siswa");

  assert.deepEqual(await parseStudentExcel(buffer), [{
    nis: "00123",
    nama: "Ayu, Siswa",
    kelas: "VI A",
    jenis_kelamin: "Perempuan",
    tempat_lahir: "Cilacap",
    tanggal_lahir: "2014-08-12",
    nama_wali: "Wali",
    no_hp_wali: "08123",
  }]);
});

test("titled Indonesian Excel template stays importable", async () => {
  const buffer = await createStudentTemplateBuffer();
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  assert.equal(sheet.getCell("A1").value, "TEMPLATE IMPORT DATA SISWA");
  assert.deepEqual(sheet.getRow(4).values.slice(1), [
    "NIS", "Nama Siswa", "Kelas", "Jenis Kelamin", "Tempat Lahir", "Tanggal Lahir", "Nama Wali", "No. HP Wali",
  ]);
  sheet.addRow(["00123", "Ayu", "VI A", "Perempuan", "Cilacap", "2014-08-12", "Wali", "08123"]);
  assert.deepEqual(await parseStudentExcel(await workbook.xlsx.writeBuffer()), [{
    nis: "00123",
    nama: "Ayu",
    kelas: "VI A",
    jenis_kelamin: "Perempuan",
    tempat_lahir: "Cilacap",
    tanggal_lahir: "2014-08-12",
    nama_wali: "Wali",
    no_hp_wali: "08123",
  }]);
});

test("Excel student import normalizes actual date cells to ISO dates", async () => {
  const buffer = await createExcelBuffer([
    STUDENT_HEADERS,
    ["00123", "Ayu", "VI A", "Perempuan", "Cilacap", new Date(Date.UTC(2014, 7, 12)), "Wali", "08123"],
  ]);
  const [student] = await parseStudentExcel(buffer);
  assert.equal(student.tanggal_lahir, "2014-08-12");
});

test("Excel student import validates required headers and rejects formulas", async () => {
  const missingHeaders = await createExcelBuffer([["nis", "nama"], ["1", "Siswa"]]);
  await assert.rejects(() => parseStudentExcel(missingHeaders), /Kolom wajib tidak ditemukan/);

  const formulaWorkbook = await createExcelBuffer([STUDENT_HEADERS, ["1", "Siswa", "VI A", "Perempuan", "Cilacap", "2014-08-12", "Wali", "08123"]]);
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(formulaWorkbook);
  workbook.worksheets[0].getCell("B2").value = { formula: "1+1", result: 2 };
  const formulaBuffer = await workbook.xlsx.writeBuffer();
  await assert.rejects(() => parseStudentExcel(formulaBuffer), /rumus Excel tidak diizinkan/);
});
