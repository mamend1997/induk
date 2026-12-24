import ExcelJS from "exceljs";
import { isValidIsoDate } from "./data.js";
import { parseStudentRows, STUDENT_HEADERS } from "./csv.js";

const STUDENT_DATE_COLUMN = "tanggal_lahir";
const STUDENT_TEMPLATE_LABELS = [
  "NIS", "Nama Siswa", "Kelas", "Jenis Kelamin", "Tempat Lahir", "Tanggal Lahir", "Nama Wali", "No. HP Wali",
];
const STUDENT_HEADER_ALIASES = new Map([
  ["nis", "nis"],
  ["nama", "nama"],
  ["nama siswa", "nama"],
  ["kelas", "kelas"],
  ["jenis kelamin", "jenis_kelamin"],
  ["tempat lahir", "tempat_lahir"],
  ["tanggal lahir", "tanggal_lahir"],
  ["nama wali", "nama_wali"],
  ["no hp wali", "no_hp_wali"],
]);

function studentHeader(value) {
  const normalized = String(value ?? "").trim().toLocaleLowerCase("id").replace(/[._]/g, " ").replace(/\s+/g, " ");
  return STUDENT_HEADER_ALIASES.get(normalized) || "";
}

function normalizeCell(value, rowNumber, fieldName) {
  if (value == null) return "";
  if (value instanceof Date) {
    const isoDate = value.toISOString().slice(0, 10);
    if (isValidIsoDate(isoDate)) return isoDate;
    throw new Error(`Baris ${rowNumber}: tanggal ${fieldName} tidak valid.`);
  }
  if (typeof value === "object") {
    if ("formula" in value || "sharedFormula" in value) {
      throw new Error(`Baris ${rowNumber}: rumus Excel tidak diizinkan.`);
    }
    if ("text" in value) return String(value.text ?? "");
    if ("result" in value) return String(value.result ?? "");
    return "";
  }
  const text = String(value).trim();
  if (fieldName !== STUDENT_DATE_COLUMN || !text) return text;
  if (isValidIsoDate(text)) return text;
  const localizedDate = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!localizedDate) return text;
  const [, day, month, year] = localizedDate;
  const normalized = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return isValidIsoDate(normalized) ? normalized : text;
}

export async function parseStudentExcel(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error("File Excel tidak memiliki lembar kerja.");
  const sourceRows = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    sourceRows.push({ rowNumber, values: row.values.slice(1) });
  });
  const headerIndex = sourceRows.findIndex(({ values }) => {
    const headers = values.map(studentHeader);
    return STUDENT_HEADERS.every((header) => headers.includes(header));
  });
  if (headerIndex < 0) {
    const rows = sourceRows.map(({ rowNumber, values }) => values.map((value) => normalizeCell(value, rowNumber, "")));
    return parseStudentRows(rows);
  }
  const headerRow = sourceRows[headerIndex];
  const fieldNames = headerRow.values.map(studentHeader);
  const rows = sourceRows.slice(headerIndex + 1).map(({ rowNumber, values }) => values.map((value, index) =>
    normalizeCell(value, rowNumber, fieldNames[index] || ""),
  ));
  return parseStudentRows([STUDENT_HEADERS, ...rows]);
}

export async function createExcelBuffer(rows, sheetName = "Data") {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Buku Induk Digital";
  const sheet = workbook.addWorksheet(sheetName);
  rows.forEach((row) => sheet.addRow(row));
  sheet.views = [{ state: "frozen", ySplit: rows.length ? 1 : 0 }];
  if (rows.length) {
    sheet.getRow(1).font = { bold: true, color: { argb: "FF23344E" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEAF1FC" } };
    const header = rows[0].map((value) => String(value).trim().toLowerCase());
    const nisColumn = header.indexOf("nis") + 1;
    const phoneColumn = header.indexOf("no_hp_wali") + 1;
    const dateColumn = header.indexOf(STUDENT_DATE_COLUMN) + 1;
    if (nisColumn) sheet.getColumn(nisColumn).numFmt = "@";
    if (phoneColumn) sheet.getColumn(phoneColumn).numFmt = "@";
    if (dateColumn) sheet.getColumn(dateColumn).numFmt = "yyyy-mm-dd";
    sheet.columns.forEach((column) => {
      const longest = Math.max(12, ...column.values.map((value) => String(value ?? "").length));
      column.width = Math.min(36, longest + 2);
    });
  }
  return workbook.xlsx.writeBuffer();
}

export async function createStudentTemplateBuffer() {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Buku Induk Digital";
  const sheet = workbook.addWorksheet("Data Siswa");
  sheet.addRow(["TEMPLATE IMPORT DATA SISWA"]);
  sheet.addRow(["Isi semua kolom wajib. Jangan mengubah urutan kolom; tanggal lahir menggunakan format YYYY-MM-DD."]);
  sheet.addRow([]);
  sheet.addRow(STUDENT_TEMPLATE_LABELS);
  sheet.addRow([]);
  sheet.mergeCells("A1:H1");
  sheet.mergeCells("A2:H2");
  sheet.views = [{ state: "frozen", ySplit: 4 }];
  sheet.autoFilter = { from: "A4", to: "H4" };
  sheet.getRow(1).height = 28;
  sheet.getRow(1).font = { bold: true, size: 16, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D4ED8" } };
  sheet.getRow(2).height = 30;
  sheet.getRow(2).alignment = { vertical: "middle", wrapText: true };
  sheet.getRow(2).font = { italic: true, color: { argb: "FF52627A" } };
  sheet.getRow(4).height = 24;
  sheet.getRow(4).font = { bold: true, color: { argb: "FF23344E" } };
  sheet.getRow(4).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEAF1FC" } };
  sheet.columns = [13, 24, 14, 20, 18, 18, 24, 18].map((width) => ({ width }));
  [1, 8].forEach((column) => { sheet.getColumn(column).numFmt = "@"; });
  sheet.getColumn(6).numFmt = "@";
  return workbook.xlsx.writeBuffer();
}
