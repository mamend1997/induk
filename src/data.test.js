import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STUDENT_TEMPLATE_FIELDS } from "./student-fields.js";
import {
  academicYearForDate, aggregateGradesByStudentSubject, attendanceSemesterForDate, average, buildDailyAttendanceSummary, buildEnrollmentBackfill, buildGradeCoverageSummary, buildStudentReports, compareClassThenName, createStudentResolver, filterAttendanceByYear, filterByYear, formatDateId, getCalendarDays, getClassesForYear, getDashboardSubjectLabel, getNextClassName, getStudentProfileValidationError, getStudentPhotoRecords, getSubjectsForClassLevel, groupStudentSemesterPhotos, hasAcademicYearDateOverlap, isActiveStudent, isNextAcademicYear, isOperationalDataEmpty, isStudentComplete, isValidAcademicYear, isValidAcademicYearRange, isValidIsoDate, isValidNumericField, isValidScoreInput,
  getActiveTeacherNames, getAvailableYears, getClassGradeLevels, getStudentRecordsToRename, getStudentsForAcademicYear, isStudentInFinalGrade, parseScoreInput, planStudentRollover, recordBelongsToStudent, resolveStudentForRecord, semesterDraftScore, semesterPrimaryRecord,
  semesterSubjectAverage, sanitizeNumericInput, reconcileImportedStudentClasses, getStudentGradeHistory, getStudentSemesterExamGrades, excludeTransferredExitedAndAlumniPhotos,
} from "./data.js";

test("Firestore student completeness checks every profile template field", () => {
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  const match = rules.match(/function studentIsComplete\(data\) \{([\s\S]*?)\n    \}/);
  assert.ok(match, "studentIsComplete rule helper must exist");
  for (const { key } of STUDENT_TEMPLATE_FIELDS) {
    assert.match(match[1], new RegExp(`'${key}'`));
    assert.match(match[1], new RegExp(`nonBlank\\(data\\.${key}\\)`));
  }
});

test("reconciles imported class names and reports unregistered classes", () => {
  const result = reconcileImportedStudentClasses([
    { nama: "Alya", kelas: "  kelas   1a " },
    { nama: "Budi", kelas: "Kelas 2" },
  ], [{ nama: "Kelas 1A" }]);

  assert.deepEqual(result.students, [
    { nama: "Alya", kelas: "Kelas 1A" },
    { nama: "Budi", kelas: "Kelas 2" },
  ]);
  assert.deepEqual(result.missingClasses, ["Kelas 2"]);
});

test("groups full grade history across years without merging ambiguous names", () => {
  const student = { id: "s1", nama: "Nama Sama" };
  const grades = [
    { id: "old", studentId: "s1", mata_pelajaran: "Matematika", semester: "Semester 2 (2024/2025)", tahunPelajaran: "2024/2025", nilai: 80 },
    { id: "current", studentId: "s1", mata_pelajaran: "IPA", semester: "Semester 1 (2025/2026)", tahunPelajaran: "2025/2026", nilai: 90 },
    { id: "empty", studentId: "s1", mata_pelajaran: "Fisika", semester: "Semester 1 (2026/2027)", tahunPelajaran: "2026/2027", nilai: "" },
    { id: "ambiguous", siswa: "Nama Sama", mata_pelajaran: "Bahasa", semester: "Semester 1 (2025/2026)", tahunPelajaran: "2025/2026", nilai: 70 },
    { id: "other", studentId: "s2", siswa: "Nama Sama", mata_pelajaran: "Lain", semester: "Semester 1 (2025/2026)", nilai: 60 },
  ];

  const history = getStudentGradeHistory(student, grades, [student, { id: "s2", nama: "Nama Sama" }]);
  assert.deepEqual(history.map(({ tahunPelajaran, semester, records }) => [
    tahunPelajaran, semester, records.map(({ id }) => id),
  ]), [
    ["2025/2026", "Semester 1", ["current"]],
    ["2024/2025", "Semester 2", ["old"]],
  ]);
});

test("selects only populated semester-one exam grades for the requested student and year", () => {
  const student = { id: "s1", nama: "Siswa Satu" };
  const grades = [
    { id: "math", studentId: "s1", mata_pelajaran: "Matematika", jenis_nilai: "Ujian Semester", nilai: 87.5, semester: "Semester 1 (2026/2027)", tahunPelajaran: "2026/2027" },
    { id: "legacy", studentId: "s1", mata_pelajaran: "Bahasa Indonesia", nilai: 90, semester: "Semester 1 (2026/2027)", tahunPelajaran: "2026/2027" },
    { id: "task", studentId: "s1", mata_pelajaran: "IPA", jenis_nilai: "Tugas", nilai: 95, semester: "Semester 1 (2026/2027)", tahunPelajaran: "2026/2027" },
    { id: "empty", studentId: "s1", mata_pelajaran: "IPS", jenis_nilai: "Ujian Semester", nilai: "", semester: "Semester 1 (2026/2027)", tahunPelajaran: "2026/2027" },
    { id: "semester-two", studentId: "s1", mata_pelajaran: "PPKn", jenis_nilai: "Ujian Semester", nilai: 84, semester: "Semester 2 (2026/2027)", tahunPelajaran: "2026/2027" },
    { id: "old-year", studentId: "s1", mata_pelajaran: "Seni", jenis_nilai: "Ujian Semester", nilai: 91, semester: "Semester 1 (2025/2026)", tahunPelajaran: "2025/2026" },
    { id: "other-student", studentId: "s2", mata_pelajaran: "Olahraga", jenis_nilai: "Ujian Semester", nilai: 99, semester: "Semester 1 (2026/2027)", tahunPelajaran: "2026/2027" },
  ];

  assert.deepEqual(getStudentSemesterExamGrades(student, grades, [student, { id: "s2", nama: "Siswa Dua" }], "2026/2027").map(({ id }) => id), ["legacy", "math"]);
});

test("maps school education levels to valid class grade options", () => {
  assert.deepEqual(getClassGradeLevels("SD"), ["I", "II", "III", "IV", "V", "VI"]);
  assert.deepEqual(getClassGradeLevels("MI"), ["I", "II", "III", "IV", "V", "VI"]);
  assert.deepEqual(getClassGradeLevels("SMP"), ["VII", "VIII", "IX"]);
  assert.deepEqual(getClassGradeLevels("MTs"), ["VII", "VIII", "IX"]);
  assert.deepEqual(getClassGradeLevels("SMA"), ["X", "XI", "XII"]);
  assert.deepEqual(getClassGradeLevels("SMK"), ["X", "XI", "XII"]);
  assert.deepEqual(getClassGradeLevels("PAUD"), ["Kelompok A", "Kelompok B"]);
  assert.deepEqual(getClassGradeLevels("unknown"), []);
});

test("filters subject choices by class level and keeps legacy subjects available", () => {
  const subjects = [
    { nama: "Matematika", jenjangKelas: ["I", "II"] },
    { nama: "IPA", jenjangKelas: ["V", "VI"] },
    { nama: "Pendidikan Agama Islam" },
  ];
  assert.deepEqual(getSubjectsForClassLevel(subjects, "II").map(({ nama }) => nama), ["Matematika", "Pendidikan Agama Islam"]);
  assert.deepEqual(getSubjectsForClassLevel(subjects, "").map(({ nama }) => nama), ["Pendidikan Agama Islam"]);
});

test("sorts records by natural class order followed by student name", () => {
  const records = [
    { id: "c", kelas: "Kelas 10", nama: "Andi" },
    { id: "b", kelas: "Kelas 2", nama: "Zahra" },
    { id: "a", kelas: "Kelas 2", nama: "Alya" },
  ];

  assert.deepEqual(records.sort(compareClassThenName).map((record) => record.id), ["a", "b", "c"]);
});

test("builds report rows in class and student-name order", () => {
  const report = buildStudentReports([
    { id: "s3", kelas: "Kelas 2", nama: "Zahra" },
    { id: "s2", kelas: "Kelas 10", nama: "Andi" },
    { id: "s1", kelas: "Kelas 2", nama: "Alya" },
  ], [], []);

  assert.deepEqual(report.map((student) => student.id), ["s1", "s3", "s2"]);
});

test("only allows graduation for a student whose class is the school's final grade", () => {
  const classes = [
    { nama: "VIII A", tingkat: "VIII" },
    { nama: "IX A", tingkat: "IX" },
  ];
  const gradeLevels = getClassGradeLevels("SMP");

  assert.equal(isStudentInFinalGrade({ kelas: "IX A" }, classes, gradeLevels), true);
  assert.equal(isStudentInFinalGrade({ kelas: "VIII A" }, classes, gradeLevels), false);
  assert.equal(isStudentInFinalGrade({ kelas: "X A" }, classes, gradeLevels), false);
  assert.equal(isStudentInFinalGrade({ kelas: "IX A" }, classes, []), false);
});

test("plans class promotion by preserving the rombel and graduates only the final level", () => {
  const classes = [
    { nama: "I A", tingkat: "I" },
    { nama: "II A", tingkat: "II" },
    { nama: "III A", tingkat: "III" },
  ];
  const students = [{ id: "s1", nama: "Student 1", kelas: "I A" }, { id: "s2", nama: "Student 2", kelas: "III A" }];
  const plan = planStudentRollover(students, classes, ["I", "II", "III"], {
    advanceStudents: true, graduateFinal: true,
  });

  assert.equal(getNextClassName(classes[0], ["I", "II", "III"]), "II A");
  assert.deepEqual(plan.promoted.map(({ student, nextClassName }) => [student.id, nextClassName]), [["s1", "II A"]]);
  assert.deepEqual(plan.graduates.map((student) => student.id), ["s2"]);
  assert.equal(isNextAcademicYear("2025/2026", "2026/2027"), true);
  assert.equal(isNextAcademicYear("2025/2026", "2027/2028"), false);
});

test("includes legacy classes in the active year and rejects missing promotion targets", () => {
  assert.deepEqual(getClassesForYear([
    { id: "legacy", nama: "I A" },
    { id: "current", nama: "II A", tahunPelajaran: "2026/2027" },
    { id: "other", nama: "III A", tahunPelajaran: "2025/2026" },
  ], "2026/2027").map((item) => item.id), ["legacy", "current"]);
  assert.throws(() => planStudentRollover(
    [{ id: "s1", nama: "Student 1", kelas: "I A" }],
    [{ nama: "I A", tingkat: "I" }],
    ["I", "II"],
    { advanceStudents: true, graduateFinal: false },
  ), /Kelas tujuan II A belum tersedia/);
});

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

test("resolves saved photos for students and alumni by source student ID", () => {
  const student = { id: "s1", nis: "001", nama: "Student Name" };
  const photos = [
    { id: "current", studentId: "s1" },
    { id: "legacy", siswa: "Student Name" },
    { id: "other", studentId: "s2" },
  ];

  assert.deepEqual(getStudentPhotoRecords(student, photos, [student]).map(({ id }) => id), ["current", "legacy"]);
  assert.deepEqual(
    getStudentPhotoRecords({ id: "a1", sourceStudentId: "s1", nis: "001", nama: "Student Name" }, photos, [student])
      .map(({ id }) => id),
    ["current", "legacy"],
  );
});

test("hides semester photos of transferred, exited, and alumni records", () => {
  const students = [
    { id: "active", nama: "Aktif", statusSiswa: "Aktif" },
    { id: "moved", nama: "Pindah", statusSiswa: "Pindah" },
    { id: "exited", nama: "Keluar", statusSiswa: "Keluar" },
  ];
  const alumni = [{ id: "alumni-1", sourceStudentId: "old-student", nama: "Alumni" }];
  const photos = [
    { id: "active-photo", studentId: "active" },
    { id: "moved-photo", studentId: "moved" },
    { id: "exited-photo", siswa: "Keluar" },
    { id: "alumni-linked-photo", studentId: "old-student" },
    { id: "alumni-legacy-photo", siswa: "Alumni" },
    { id: "unlinked-photo", siswa: "Siswa lama" },
  ];

  assert.deepEqual(excludeTransferredExitedAndAlumniPhotos(photos, students, alumni).map(({ id }) => id), [
    "active-photo", "unlinked-photo",
  ]);
});

test("does not resolve alumni photos through an ambiguous NIS", () => {
  const students = [
    { id: "s1", nis: "001", nama: "Student One" },
    { id: "s2", nis: "001", nama: "Student Two" },
  ];
  const photos = [{ id: "p1", studentId: "s1" }, { id: "p2", studentId: "s2" }];

  assert.deepEqual(getStudentPhotoRecords({ id: "a1", nis: "001" }, photos, students), []);
});

test("only updates linked records when a student name actually changes", () => {
  const student = { id: "s1", nama: "Old Name" };
  const students = [student];
  const records = [
    { collection: "nilai", record: { id: "g1", studentId: "s1", siswa: "Old Name" } },
    { collection: "foto", record: { id: "p1", studentId: "s1", siswa: "Old Name" } },
    { collection: "nilai", record: { id: "g2", siswa: "Old Name" } },
    { collection: "nilai", record: { id: "g3", studentId: "s1", siswa: "Already Renamed" } },
  ];

  assert.deepEqual(getStudentRecordsToRename(records, student, students, "Old Name"), []);
  assert.deepEqual(
    getStudentRecordsToRename(records, student, students, "New Name").map(({ record }) => record.id),
    ["g1", "p1", "g2", "g3"],
  );
});

test("does not rename ambiguous legacy records when names are duplicated", () => {
  const student = { id: "s1", nama: "Same Name" };
  const records = [
    { collection: "nilai", record: { id: "legacy", siswa: "Same Name" } },
    { collection: "nilai", record: { id: "linked", studentId: "s1", siswa: "Same Name" } },
  ];

  assert.deepEqual(
    getStudentRecordsToRename(records, student, [student, { id: "s2", nama: "Same Name" }], "New Name")
      .map(({ record }) => record.id),
    ["linked"],
  );
});

test("filters records by explicit or legacy semester year", () => {
  const records = [
    { tahunPelajaran: "2025/2026" },
    { semester: "Semester 2 (2025/2026)" },
    { tahunPelajaran: "2024/2025", semester: "Semester 1 (2024/2025)" },
  ];

  assert.equal(filterByYear(records, "2025/2026").length, 2);
});

test("maps attendance to exactly one configured academic-year date range", () => {
  const years = [
    { tahun: "2024/2025", tanggalMulai: "2024-07-01", tanggalAkhir: "2025-06-30" },
    { tahun: "2025/2026", tanggalMulai: "2025-07-01", tanggalAkhir: "2026-06-30" },
  ];
  const records = [
    { tanggal: "2025-06-30" },
    { tanggal: "2025-07-01" },
    { tanggal: "2025-07-02", tahunPelajaran: "2024/2025" },
  ];

  assert.equal(academicYearForDate("2025-07-01", years), "2025/2026");
  assert.equal(academicYearForDate("invalid", years), "");
  assert.deepEqual(filterAttendanceByYear(records, "2025/2026", years), [records[1], records[2]]);
  assert.equal(academicYearForDate("2025-07-01", [
    ...years,
    { tahun: "2026/2027", tanggalMulai: "2025-07-01", tanggalAkhir: "2026-06-30" },
  ]), "");
});

test("maps attendance dates to semesters using the July academic-year boundary", () => {
  assert.equal(attendanceSemesterForDate("2026-06-30"), "Semester 2");
  assert.equal(attendanceSemesterForDate("2026-07-01"), "Semester 1");
  assert.equal(attendanceSemesterForDate("not-a-date"), "");
});

test("uses explicit attendance year only when a configured date range is unavailable", () => {
  const records = [
    { tanggal: "2025-08-01", tahunPelajaran: "2025/2026" },
    { tanggal: "2025-08-02" },
  ];
  assert.deepEqual(filterAttendanceByYear(records, "2025/2026", []), [records[0]]);
});

test("backfills enrollment only from a single reliable class per student and year", () => {
  const students = [
    { id: "s1", nis: "001", nama: "A", kelas: "VII A" },
    { id: "s2", nis: "002", nama: "B", kelas: "VI A", statusSiswa: "Lulus" },
  ];
  const result = buildEnrollmentBackfill({
    students,
    grades: [
      { studentId: "s1", tahunPelajaran: "2024/2025", kelas: "VI A" },
      { studentId: "s1", tahunPelajaran: "2024/2025", kelas: "VI A" },
      { studentId: "s2", tahunPelajaran: "2023/2024", kelas: "V A" },
      { studentId: "s2", tahunPelajaran: "2023/2024", kelas: "V B" },
    ],
    photos: [],
    attendance: [],
    events: [{ studentId: "s1", tahunPelajaran: "2024/2025", kelas: "VI A", jenis: "Pindah" }],
    alumni: [{ sourceStudentId: "s2", tahunLulus: "2022/2023", kelasTerakhir: "IV A", nis: "002" }],
    academicYears: [],
    currentYear: "2025/2026",
  });
  assert.deepEqual(result.entries, [
    { studentId: "s1", tahunPelajaran: "2024/2025", kelas: "VI A", status: "Pindah", sumber: "rekaman-terverifikasi" },
    { studentId: "s2", tahunPelajaran: "2022/2023", kelas: "IV A", status: "Lulus", sumber: "rekaman-terverifikasi" },
    { studentId: "s1", tahunPelajaran: "2025/2026", kelas: "VII A", status: "Aktif", sumber: "roster-aktif" },
  ]);
  assert.equal(result.conflicts, 1);
});

test("backfills exited students with the exit lifecycle status", () => {
  const result = buildEnrollmentBackfill({
    students: [{ id: "s1", nis: "001", nama: "A", kelas: "VII A", statusSiswa: "Keluar" }],
    grades: [],
    photos: [],
    attendance: [],
    alumni: [],
    events: [{ studentId: "s1", tahunPelajaran: "2025/2026", kelas: "VII A", jenis: "Keluar" }],
    academicYears: [],
    currentYear: "2025/2026",
  });

  assert.deepEqual(result.entries, [
    { studentId: "s1", tahunPelajaran: "2025/2026", kelas: "VII A", status: "Keluar", sumber: "rekaman-terverifikasi" },
  ]);
});

test("adds historic years found in records to the selectable year list", () => {
  assert.deepEqual(getAvailableYears([{ tahunPelajaran: "2019/2020" }, { semester: "Semester 2 (2018/2019)" }], ["2025/2026"]), [
    "2025/2026", "2019/2020", "2018/2019",
  ]);
});

test("averages numeric values and returns zero for no records", () => {
  assert.equal(average([80, 90]), 85);
  assert.equal(average([]), 0);
  assert.equal(average([80, null, "", "invalid"]), 80);
});

test("dashboard subject labels prefer codes and compact long names", () => {
  assert.equal(getDashboardSubjectLabel("Bahasa Indonesia", "BIN"), "BIN");
  assert.equal(getDashboardSubjectLabel("Bahasa Indonesia"), "B. Indo");
  assert.equal(getDashboardSubjectLabel("Pendidikan Agama Islam"), "PAI");
  assert.equal(getDashboardSubjectLabel("Kemuhammadiyahan"), "Kemuha…");
});

test("uses demo data only when every operational collection is empty", () => {
  assert.equal(isOperationalDataEmpty({ siswa: [], nilai: [], foto: [], absensi: [] }), true);
  assert.equal(isOperationalDataEmpty({ siswa: [{ id: "s1" }], nilai: [], foto: [], absensi: [] }), false);
  assert.equal(isOperationalDataEmpty({}), false);
});

test("counts all profile template fields as complete without requiring legacy guardian duplicates", () => {
  const student = Object.fromEntries(STUDENT_TEMPLATE_FIELDS.map(({ key }) => [key, "terisi"]));
  assert.equal(isStudentComplete(student), true);
  assert.equal(isStudentComplete({ ...student, tanggal_lahir: "  " }), false);
  assert.equal(isStudentComplete({ ...student, nama_ibu: "" }), false);
  assert.equal(isStudentComplete({ ...student, nama_wali: "", no_hp_wali: "" }), true);
});

test("only active and legacy students remain in the active roster", () => {
  assert.equal(isActiveStudent({ statusSiswa: "Aktif" }), true);
  assert.equal(isActiveStudent({}), true);
  assert.equal(isActiveStudent({ statusSiswa: "Pindah" }), false);
  assert.equal(isActiveStudent({ statusSiswa: "Keluar" }), false);
  assert.equal(isActiveStudent({ statusSiswa: "Lulus" }), false);
});

test("builds historical rosters from year placements, including now-inactive students", () => {
  const students = [
    { id: "old-student", nama: "Zahra", kelas: "II A" },
    { id: "new-student", nama: "Andi", kelas: "I A" },
    { id: "moved-student", nama: "Budi", kelas: "III A", statusSiswa: "Pindah" },
  ];
  const enrollments = [
    { studentId: "old-student", tahunPelajaran: "2025/2026", kelas: "I A" },
    { studentId: "old-student", tahunPelajaran: "2026/2027", kelas: "II A" },
    { studentId: "new-student", tahunPelajaran: "2026/2027", kelas: "I A" },
    { studentId: "moved-student", tahunPelajaran: "2025/2026", kelas: "III A" },
  ];

  assert.deepEqual(
    getStudentsForAcademicYear(students, enrollments, "2025/2026", "2026/2027")
      .map(({ id, kelas }) => [id, kelas]),
    [["old-student", "I A"], ["moved-student", "III A"]],
  );
  assert.deepEqual(
    getStudentsForAcademicYear(students, enrollments, "2026/2027", "2026/2027")
      .map(({ id, kelas }) => [id, kelas]),
    [["new-student", "I A"], ["old-student", "II A"]],
  );
});

test("adds students with selected-year records while keeping unrelated future students out", () => {
  const students = [
    { id: "historic", nama: "Alya", kelas: "VI A" },
    { id: "future", nama: "Budi", kelas: "I A" },
  ];

  assert.deepEqual(getStudentsForAcademicYear(students, [], "2025/2026", "2026/2027"), []);
  assert.deepEqual(getStudentsForAcademicYear(
    students,
    [],
    "2025/2026",
    "2026/2027",
    [{ studentId: "historic", tahunPelajaran: "2025/2026", kelas: "VI B" }],
  ).map(({ id, kelas }) => [id, kelas]), [["historic", "VI B"]]);
});

test("keeps unplaced legacy students only in the active academic year", () => {
  const students = [{ id: "legacy", nama: "Alya", kelas: "IV A" }];
  assert.deepEqual(getStudentsForAcademicYear(students, [], "2025/2026", "2026/2027"), []);
  assert.deepEqual(getStudentsForAcademicYear(students, [], "2026/2027", "2026/2027"), students);
});

test("class homeroom options include active Guru accounts with normalized role text", () => {
  assert.deepEqual(getActiveTeacherNames([
    { nama: "  Guru A ", role: " guru ", aktif: true },
    { nama: "Guru B", role: "Guru", aktif: true },
    { nama: "Nonaktif", role: "Guru", aktif: false },
    { nama: "Admin", role: "Admin", aktif: true },
    { role: "Guru", aktif: true },
  ]), ["Guru A", "Guru B"]);
});

test("formats ISO dates and Firestore Timestamp-compatible values safely", () => {
  assert.equal(formatDateId("2014-08-12"), "12-08-2014");
  assert.equal(formatDateId("2014-12-12", { month: "long" }), "12 Desember 2014");
  assert.equal(formatDateId({ toDate: () => new Date(2014, 7, 12) }), "12-08-2014");
  assert.equal(formatDateId("date tidak dikenal"), "date tidak dikenal");
  assert.equal(isValidIsoDate("2014-08-12"), true);
  assert.equal(isValidIsoDate("2014-02-31"), false);
});

test("sanitizes and validates numeric student fields up to ten digits", () => {
  assert.equal(sanitizeNumericInput("08a12-34567890"), "0812345678");
  assert.equal(sanitizeNumericInput("123456789012"), "1234567890");
  assert.equal(isValidNumericField("001234"), true);
  assert.equal(isValidNumericField("12345678901"), false);
  assert.equal(isValidNumericField("12-34"), false);
});

test("validates profile number lengths, email, decimals, and formatted income", () => {
  const validProfile = {
    nisn: "0123456789",
    nik_siswa: "1234567890123456",
    no_kk: "2234567890123456",
    nik_ayah: "3234567890123456",
    nik_ibu: "4234567890123456",
    npsn_sekolah_asal: "00123456",
    no_whatsapp_siswa: "081234567890",
    email_siswa_orang_tua: "orangtua@example.com",
    anak_ke: "2",
    jumlah_saudara: "3",
    berat_badan: "35.5",
    penghasilan_ayah_per_bulan: "1.000.000",
    no_telepon_ibu: "08123456789",
  };

  assert.equal(getStudentProfileValidationError(validProfile), "");
  assert.match(getStudentProfileValidationError({ ...validProfile, nik_siswa: "123456789012345" }), /tepat 16 digit/);
  assert.match(getStudentProfileValidationError({ ...validProfile, nisn: "123456789" }), /tepat 10 digit/);
  assert.match(getStudentProfileValidationError({ ...validProfile, email_siswa_orang_tua: "invalid@email" }), /format email/);
  assert.match(getStudentProfileValidationError({ ...validProfile, no_telepon_ibu: "0812-345" }), /hanya boleh berisi angka/);
  assert.match(getStudentProfileValidationError({ ...validProfile, penghasilan_ayah_per_bulan: "1.00.000" }), /pemisah ribuan titik/);
});

test("groups dashboard semester photos per student and ignores empty or orphan photos", () => {
  const students = [
    { id: "s2", nama: "Budi", kelas: "II A" },
    { id: "s1", nama: "Alya", kelas: "I A" },
  ];
  const slides = groupStudentSemesterPhotos([
    { id: "s1-sem1", studentId: "s1", semester: "Semester 1 (2025/2026)", storagePath: "one.jpg" },
    { id: "s1-sem2", studentId: "s1", semester: "Semester 2 (2025/2026)", url: "two.jpg" },
    { id: "s2-no-source", studentId: "s2", semester: "Semester 1 (2025/2026)" },
    { id: "orphan", studentId: "missing", semester: "Semester 1 (2025/2026)", url: "orphan.jpg" },
    { id: "wrong-term", studentId: "s2", semester: "Semester 3", url: "three.jpg" },
  ], students);

  assert.deepEqual(slides.map((entry) => entry.student.id), ["s1"]);
  assert.deepEqual(Object.keys(slides[0].photos), ["Semester 1", "Semester 2"]);
});

test("keeps score input within 0–100 and at most three integer digits", () => {
  assert.equal(isValidScoreInput("100", 1), true);
  assert.equal(isValidScoreInput("100.00", 2), true);
  assert.equal(isValidScoreInput("99.99", 2), true);
  assert.equal(isValidScoreInput("100.1", 1), false);
  assert.equal(isValidScoreInput("101", 2), false);
  assert.equal(isValidScoreInput("1000", 2), false);
  assert.equal(isValidScoreInput("10.123", 2), false);
  assert.equal(isValidScoreInput("99,9", 1), true);
  assert.equal(isValidScoreInput("100,1", 1), false);
  assert.equal(isValidScoreInput("8,5.2", 2), false);
  assert.equal(parseScoreInput("84,5"), 84.5);
  assert.equal(parseScoreInput("84.5"), 84.5);
  assert.equal(Number.isNaN(parseScoreInput("")), true);
});

test("validates consecutive academic year ranges", () => {
  assert.equal(isValidAcademicYear("2025/2026"), true);
  assert.equal(isValidAcademicYear("2025/2027"), false);
  assert.equal(isValidAcademicYear("2025-2026"), false);
});

test("validates academic year start and end dates", () => {
  assert.equal(isValidAcademicYearRange("2025-07-01", "2026-06-30"), true);
  assert.equal(isValidAcademicYearRange("2026-06-30", "2025-07-01"), false);
  assert.equal(isValidAcademicYearRange("2025-02-31", "2026-06-30"), false);
});

test("rejects ambiguous date ranges between academic years", () => {
  const years = [{ tahun: "2025/2026", tanggalMulai: "2025-07-01", tanggalAkhir: "2026-06-30" }];
  assert.equal(hasAcademicYearDateOverlap("2026-06-30", "2027-06-29", years), true);
  assert.equal(hasAcademicYearDateOverlap("2026-07-01", "2027-06-30", years), false);
  assert.equal(hasAcademicYearDateOverlap("2025-07-01", "2026-06-30", years, "2025/2026"), false);
});

test("builds calendar days with weekday offset and leap years", () => {
  const february2024 = getCalendarDays(2024, 1);
  assert.equal(february2024[0], null);
  assert.equal(february2024.length, 33);
  assert.equal(february2024[february2024.length - 1], 29);
  const february2025 = getCalendarDays(2025, 1);
  assert.equal(february2025[february2025.length - 1], 28);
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

test("missing semester scores remain empty instead of becoming zero", () => {
  assert.equal(semesterSubjectAverage([{ mata_pelajaran: "Matematika", semester: "Semester 1 (2025/2026)", nilai: 80 }], "Matematika", "Semester 2"), null);
});

test("builds student-subject aggregates in one pass and ignores ambiguous legacy names", () => {
  const students = [{ id: "s1", nama: "A" }, { id: "s2", nama: "B" }, { id: "s3", nama: "B" }];
  const grades = [
    { studentId: "s1", siswa: "old A", mata_pelajaran: "IPA", nilai: 80 },
    { studentId: "s1", mata_pelajaran: "IPA", nilai: 90 },
    { siswa: "B", mata_pelajaran: "IPA", nilai: 100 },
  ];
  const resolver = createStudentResolver(students);
  const aggregates = aggregateGradesByStudentSubject(grades, students);

  assert.equal(resolver({ studentId: "s1" }), students[0]);
  assert.equal(resolver({ siswa: "B" }), null);
  assert.equal(aggregates.get("s1\u0000IPA"), 85);
  assert.equal(aggregates.has("s2\u0000IPA"), false);
});

test("summarizes attendance for the selected date by status and class", () => {
  const students = [{ id: "s1", nama: "A", kelas: "I A" }];
  const summary = buildDailyAttendanceSummary([
    { studentId: "s1", tanggal: "2026-12-25", status: "Hadir" },
    { studentId: "s2", siswa: "B", kelas: "II A", tanggal: "2026-12-25", status: "Alpa" },
    { studentId: "s1", tanggal: "2026-12-24", status: "Izin" },
  ], "2026-12-25", students);

  assert.equal(summary.total, 2);
  assert.equal(summary.counts.Hadir, 1);
  assert.equal(summary.counts.Alpa, 1);
  assert.deepEqual(summary.classes.map(({ kelas, total }) => [kelas, total]), [["II A", 1], ["I A", 1]]);
});

test("calculates grade coverage per subject and class with unique semester entries", () => {
  const students = [
    { id: "s1", nama: "A", kelas: "I A" },
    { id: "s2", nama: "B", kelas: "I A" },
    { id: "s3", nama: "C", kelas: "II A" },
  ];
  const grades = [
    { studentId: "s1", mata_pelajaran: "Matematika", semester: "Semester 1 (2026/2027)", nilai: 80 },
    { studentId: "s1", mata_pelajaran: "Matematika", semester: "Semester 1 (2026/2027)", jenis_nilai: "Tugas", nilai: 90 },
    { studentId: "s2", mata_pelajaran: "Matematika", semester: "Semester 2 (2026/2027)", nilai: 85 },
    { studentId: "s1", mata_pelajaran: "IPA", semester: "Semester 1 (2026/2027)", nilai: 70 },
    { studentId: "unknown", mata_pelajaran: "IPA", semester: "Semester 1 (2026/2027)", nilai: 99 },
  ];

  const summary = buildGradeCoverageSummary(students, grades, ["Matematika", "IPA"]);
  const math = summary.subjects.find((item) => item.subject === "Matematika");
  const classOne = summary.classes.find((item) => item.kelas === "I A");
  const classTwo = summary.classes.find((item) => item.kelas === "II A");

  assert.deepEqual([math.filled, math.expected], [2, 6]);
  assert.deepEqual([classOne.filled, classOne.expected], [3, 8]);
  assert.deepEqual([classTwo.filled, classTwo.expected], [0, 4]);
});

test("builds per-student report summaries with missing grades left empty", () => {
  const students = [{ id: "s1", nama: "A" }, { id: "s2", nama: "B" }];
  const report = buildStudentReports(students, [
    { studentId: "s1", mata_pelajaran: "IPA", jenis_nilai: "Ujian Semester", nilai: 80 },
    { studentId: "s1", mata_pelajaran: "IPA", jenis_nilai: "Ujian Semester", nilai: 90 },
    { studentId: "s1", mata_pelajaran: "Matematika", jenis_nilai: "Tugas", nilai: 100 },
  ], ["IPA"]);
  assert.equal(report[0].nilaiRata, 85);
  assert.equal(report[0].jumlahNilai, 2);
  assert.equal(report[0].jumlahNilaiDiharapkan, 2);
  assert.equal(report[0].jumlahMapelDinilai, 1);
  assert.equal(report[1].nilaiRata, undefined);
  assert.equal(report[1].jumlahNilai, 0);
});
