export const COMPLETE_STUDENT_FIELDS = [
  "nis", "nama", "kelas", "jenis_kelamin", "tanggal_lahir", "nama_wali", "no_hp_wali",
];

export function average(values) {
  return values.length
    ? values.reduce((sum, value) => sum + Number(value || 0), 0) / values.length
    : 0;
}

export function isStudentComplete(student) {
  return COMPLETE_STUDENT_FIELDS.every((key) => String(student[key] ?? "").trim().length > 0);
}

export function semesterPrimaryRecord(rows, subject) {
  return rows.find((record) => record.mata_pelajaran === subject
    && (!record.jenis_nilai || record.jenis_nilai === "Ujian Semester")) || null;
}

export function semesterDraftScore(rows, subject) {
  const primary = semesterPrimaryRecord(rows, subject);
  if (primary) return String(primary.nilai);
  const subjectScores = rows.filter((record) => record.mata_pelajaran === subject).map((record) => record.nilai);
  return subjectScores.length ? String(average(subjectScores)) : "";
}

export function filterByYear(records, year) {
  return records.filter((record) => record.tahunPelajaran === year
    || (!record.tahunPelajaran && record.semester?.includes(year)));
}

export function resolveStudentForRecord(record, students) {
  if (record.studentId) return students.find((student) => student.id === record.studentId) || null;
  if (!record.siswa) return null;
  const matches = students.filter((student) => student.nama === record.siswa);
  return matches.length === 1 ? matches[0] : null;
}

export function recordBelongsToStudent(record, student, students) {
  return Boolean(student && resolveStudentForRecord(record, students)?.id === student.id);
}
