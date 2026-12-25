import { getStudentProfileValidationError, isValidIsoDate, isValidNumericField } from "./data.js";
import {
  LEGACY_STUDENT_FIELDS, OPTIONAL_STUDENT_FIELD_GROUPS, REQUIRED_STUDENT_FIELDS, STUDENT_TEMPLATE_FIELDS,
} from "./student-fields.js";

export const STUDENT_REQUIRED_HEADERS = REQUIRED_STUDENT_FIELDS.map((field) => field.key);
export const STUDENT_TEMPLATE_HEADERS = STUDENT_TEMPLATE_FIELDS.map((field) => field.key);
const STUDENT_LEGACY_HEADERS = LEGACY_STUDENT_FIELDS.map((field) => field.key);
const STUDENT_HEADERS = [...STUDENT_TEMPLATE_HEADERS, ...STUDENT_LEGACY_HEADERS];

const normalizeHeaderText = (value) => String(value ?? "")
  .trim()
  .toLocaleLowerCase("id")
  .replace(/[._]/g, " ")
  .replace(/[()]/g, " ")
  .replace(/[/-]/g, " ")
  .replace(/\s+/g, " ")
  .trim();

const studentHeaderAliases = new Map();
[
  ...REQUIRED_STUDENT_FIELDS,
  ...OPTIONAL_STUDENT_FIELD_GROUPS.flatMap((group) => group.fields),
  ...LEGACY_STUDENT_FIELDS,
].forEach((field) => {
  studentHeaderAliases.set(normalizeHeaderText(field.key), field.key);
  studentHeaderAliases.set(normalizeHeaderText(field.label), field.key);
});
studentHeaderAliases.set("nama", "nama");
studentHeaderAliases.set("nama lengkap", "nama");

export function normalizeStudentHeader(value) {
  return studentHeaderAliases.get(normalizeHeaderText(value)) || "";
}

export function parseCsv(text) {
  const input = String(text).replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') quoted = false;
      else field += character;
    } else if (character === '"' && field === "") quoted = true;
    else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      row.push(field);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      field = "";
      if (character === "\r" && input[index + 1] === "\n") index += 1;
    } else field += character;
  }
  if (quoted) throw new Error("CSV memiliki tanda kutip yang tidak berpasangan.");
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

export function parseStudentCsv(text) {
  return parseStudentRows(parseCsv(text));
}

export function parseStudentRows(rows) {
  if (rows.length < 2) throw new Error("File belum berisi baris siswa.");
  const headers = rows[0].map(normalizeStudentHeader);
  const unknown = rows[0].map((header, index) => normalizeStudentHeader(header) ? "" : String(header ?? "").trim())
    .filter(Boolean);
  if (unknown.length) throw new Error(`Kolom tidak dikenali: ${unknown.join(", ")}.`);
  if (new Set(headers).size !== headers.length) throw new Error("File memiliki nama kolom duplikat.");
  const missing = STUDENT_REQUIRED_HEADERS.filter((header) => !headers.includes(header));
  if (missing.length) throw new Error(`Kolom wajib tidak ditemukan: ${missing.join(", ")}.`);
  const columnIndex = new Map(headers.map((header, index) => [header, index]));

  return rows.slice(1).map((cells, index) => {
    if (cells.length > headers.length) throw new Error(`Baris ${index + 2}: jumlah kolom melebihi header.`);
    const student = Object.fromEntries(STUDENT_HEADERS.map((header) => [
      header,
      String(cells[columnIndex.get(header)] ?? "").trim(),
    ]));
    const line = index + 2;
    const invalid = STUDENT_REQUIRED_HEADERS
      .filter((key) => !student[key]);
    if (invalid.length) throw new Error(`Baris ${line}: kolom wajib kosong (${invalid.join(", ")}).`);
    if (!["Laki-laki", "Perempuan"].includes(student.jenis_kelamin)) {
      throw new Error(`Baris ${line}: jenis_kelamin harus Laki-laki atau Perempuan.`);
    }
    if (!isValidNumericField(student.nis)) {
      throw new Error(`Baris ${line}: nis harus berisi 1–10 digit angka.`);
    }
    if (student.no_hp_wali && !/^\d+$/.test(student.no_hp_wali)) {
      throw new Error(`Baris ${line}: no_hp_wali harus hanya berisi angka.`);
    }
    const profileError = getStudentProfileValidationError(student);
    if (profileError) {
      throw new Error(`Baris ${line}: ${profileError}`);
    }
    if (!isValidIsoDate(student.tanggal_lahir)) {
      throw new Error(`Baris ${line}: tanggal_lahir harus berformat YYYY-MM-DD.`);
    }
    if (student.tanggal_masuk && !isValidIsoDate(student.tanggal_masuk)) {
      throw new Error(`Baris ${line}: tanggal_masuk harus berformat YYYY-MM-DD.`);
    }
    return student;
  });
}

export function encodeCsv(rows) {
  return `\uFEFF${rows.map((row) => row.map((value) => {
    const raw = String(value ?? "");
    const cell = /^[\s]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
  }).join(",")).join("\r\n")}`;
}

export { STUDENT_HEADERS };
