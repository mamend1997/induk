import test from "node:test";
import assert from "node:assert/strict";
import { encodeCsv, parseCsv, parseStudentCsv } from "./csv.js";

test("parses quoted CSV cells, escaped quotes, and Windows line endings", () => {
  assert.deepEqual(parseCsv('nama,keterangan\r\n"Ayu, S.Pd.","kata ""kutip"""\r\n'), [
    ["nama", "keterangan"],
    ["Ayu, S.Pd.", 'kata "kutip"'],
  ]);
});

test("student CSV parsing requires schema and validates essential fields", () => {
  const header = "nis,nama,kelas,jenis_kelamin,tempat_lahir,tanggal_lahir,nama_wali,no_hp_wali";
  const [student] = parseStudentCsv(`${header}\n001,"Nama, Siswa",VI A,Perempuan,Cilacap,2014-08-12,Wali,08123`);
  assert.equal(student.nis, "001");
  assert.equal(student.nama, "Nama, Siswa");
  assert.throws(() => parseStudentCsv(`${header}\n001,Nama,VI A,L,Cilacap,2014-08-12,Wali,08123`), /jenis_kelamin/);
  assert.throws(() => parseStudentCsv(`${header}\n12345678901,Nama,VI A,Perempuan,Cilacap,2014-08-12,Wali,08123`), /nis harus/);
  assert.throws(() => parseStudentCsv(`${header}\n001,Nama,VI A,Perempuan,Cilacap,2014-08-12,Wali,08123456789`), /no_hp_wali harus/);
  assert.throws(() => parseStudentCsv("nis,nama\n001,A"), /Kolom wajib tidak ditemukan/);
  assert.throws(() => parseCsv('"baris tidak selesai'), /tanda kutip/);
});

test("CSV output escapes delimiters and quotes", () => {
  assert.equal(encodeCsv([["nama", "catatan"], ["A, B", 'kata "kutip"']]), '\uFEFFnama,catatan\r\n"A, B","kata ""kutip"""');
  assert.equal(encodeCsv([["=cmd"]]), "\uFEFF'=cmd");
});
