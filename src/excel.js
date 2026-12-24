import ExcelJS from "exceljs";
import { isValidIsoDate } from "./data.js";
import { parseStudentRows } from "./csv.js";

const STUDENT_DATE_COLUMN = "tanggal_lahir";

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
  const rows = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    rows.push(row.values.slice(1).map((value, index) => {
      const fieldName = rowNumber === 1 ? "" : String(rows[0]?.[index] ?? "").trim().toLowerCase();
      return normalizeCell(value, rowNumber, fieldName);
    }));
  });
  return parseStudentRows(rows);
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
