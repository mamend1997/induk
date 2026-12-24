import test from "node:test";
import assert from "node:assert/strict";
import {
  average, filterByYear, isStudentComplete, recordBelongsToStudent, resolveStudentForRecord,
  semesterDraftScore, semesterPrimaryRecord,
} from "./data.js";

test("resolves related records by stable student ID before copied names", () => {
  const students = [{ id: "s1", nama: "New Name" }, { id: "s2", nama: "Old Name" }];
  const record = { studentId: "s1", siswa: "Old Name" };

  assert.equal(resolveStudentForRecord(record, students), students[0]);
  assert.equal(recordBelongsToStudent(record, students[0], students), true);
});

test("uses a legacy copied name only when it identifies one student", () => {
  const student = { id: "s1", nama: "Legacy Name" };
  const students = [student];

  assert.equal(resolveStudentForRecord({ siswa: "Legacy Name" }, students), student);
  assert.equal(resolveStudentForRecord({ siswa: "Legacy Name" }, [...students, { id: "s2", nama: "Legacy Name" }]), null);
});

test("filters records by explicit or legacy semester year", () => {
  const records = [
    { tahunPelajaran: "2025/2026" },
    { semester: "Semester 2 (2025/2026)" },
    { tahunPelajaran: "2024/2025", semester: "Semester 1 (2024/2025)" },
  ];

  assert.equal(filterByYear(records, "2025/2026").length, 2);
});

test("averages numeric values and returns zero for no records", () => {
  assert.equal(average([80, 90]), 85);
  assert.equal(average([]), 0);
});

test("counts student data as complete only when all required fields are nonblank", () => {
  const student = {
    nis: "123", nama: "Name", kelas: "VI A", jenis_kelamin: "Laki-laki",
    tanggal_lahir: "2014-08-12", nama_wali: "Guardian", no_hp_wali: "08123",
  };

  assert.equal(isStudentComplete(student), true);
  assert.equal(isStudentComplete({ ...student, tanggal_lahir: "  " }), false);
});

test("semester editing targets exam entries and averages other types for a starting value", () => {
  const rows = [
    { mata_pelajaran: "Matematika", jenis_nilai: "Tugas", nilai: 80 },
    { mata_pelajaran: "Matematika", jenis_nilai: "Ujian Semester", nilai: 90 },
  ];

  assert.equal(semesterPrimaryRecord(rows, "Matematika"), rows[1]);
  assert.equal(semesterDraftScore(rows, "Matematika"), "90");
  assert.equal(semesterDraftScore(rows.slice(0, 1), "Matematika"), "80");
});
