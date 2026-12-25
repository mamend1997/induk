import { LEGACY_STUDENT_FIELDS, STUDENT_TEMPLATE_FIELDS } from "./student-fields.js";

export const COMPLETE_STUDENT_FIELDS = [
  ...STUDENT_TEMPLATE_FIELDS.map(({ key }) => key),
];

export const SCHOOL_EDUCATION_LEVELS = [
  { value: "SMK", label: "Sekolah Menengah Kejuruan (SMK)", grades: ["X", "XI", "XII"] },
  { value: "SMA", label: "Sekolah Menengah Atas (SMA)", grades: ["X", "XI", "XII"] },
  { value: "MA", label: "Madrasah Aliyah (MA)", grades: ["X", "XI", "XII"] },
  { value: "SMP", label: "Sekolah Menengah Pertama (SMP)", grades: ["VII", "VIII", "IX"] },
  { value: "MTs", label: "Madrasah Tsanawiyah (MTs)", grades: ["VII", "VIII", "IX"] },
  { value: "SD", label: "Sekolah Dasar (SD)", grades: ["I", "II", "III", "IV", "V", "VI"] },
  { value: "MI", label: "Madrasah Ibtidaiyah (MI)", grades: ["I", "II", "III", "IV", "V", "VI"] },
  { value: "PAUD", label: "PAUD / TK / RA", grades: ["Kelompok A", "Kelompok B"] },
];

export function getClassGradeLevels(educationLevel) {
  return SCHOOL_EDUCATION_LEVELS.find((item) => item.value === educationLevel)?.grades || [];
}

export function getClassesForYear(classes, academicYear) {
  return classes.filter((item) => !item.tahunPelajaran || item.tahunPelajaran === academicYear);
}

export function getSubjectsForClassLevel(subjects, classLevel) {
  const selectedLevel = String(classLevel || "").trim();
  return subjects.filter((subject) => {
    const assignedLevels = Array.isArray(subject.jenjangKelas)
      ? subject.jenjangKelas.filter((level) => typeof level === "string" && level.trim())
        .map((level) => level.trim())
      : [];
    return !assignedLevels.length || Boolean(selectedLevel && assignedLevels.includes(selectedLevel));
  });
}

export function reconcileImportedStudentClasses(students, classes) {
  const normalize = (value) => String(value || "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const classesByName = new Map(classes
    .map((item) => [normalize(item.nama), String(item.nama || "").trim()])
    .filter(([name, registeredName]) => name && registeredName));
  const missingClasses = new Set();
  const normalizedStudents = students.map((student) => {
    const className = String(student.kelas || "").trim();
    const registeredName = classesByName.get(normalize(className));
    if (!registeredName) {
      missingClasses.add(className);
      return student;
    }
    return { ...student, kelas: registeredName };
  });
  return {
    students: normalizedStudents,
    missingClasses: [...missingClasses].sort((left, right) => left.localeCompare(right, "id")),
  };
}

export function compareClassThenName(left, right, getClass = (record) => record.kelas || record.kelasTerakhir || "", getName = (record) => record.nama || record.siswa || "") {
  const classOrder = String(getClass(left) || "").localeCompare(String(getClass(right) || ""), "id", { numeric: true, sensitivity: "base" });
  return classOrder || String(getName(left) || "").localeCompare(String(getName(right) || ""), "id", { numeric: true, sensitivity: "base" });
}

export function isStudentInFinalGrade(student, classes, gradeLevels) {
  if (!gradeLevels.length) return false;
  const className = String(student?.kelas || "").trim().toLocaleLowerCase();
  const classRecord = classes.find((item) => String(item.nama || "").trim().toLocaleLowerCase() === className);
  return Boolean(classRecord && classRecord.tingkat === gradeLevels[gradeLevels.length - 1]);
}

export function isNextAcademicYear(currentYear, nextYear) {
  const current = /^(\d{4})\/(\d{4})$/.exec(String(currentYear ?? ""));
  const next = /^(\d{4})\/(\d{4})$/.exec(String(nextYear ?? ""));
  return Boolean(current && next
    && Number(current[2]) === Number(next[1])
    && Number(next[2]) === Number(next[1]) + 1);
}

export function getNextClassName(classRecord, gradeLevels) {
  const level = String(classRecord?.tingkat || "").trim();
  const index = gradeLevels.indexOf(level);
  if (index < 0 || index >= gradeLevels.length - 1) return "";
  const name = String(classRecord?.nama || "").trim();
  const prefix = name.startsWith(level) ? "" : name.startsWith(`Kelas ${level}`) ? "Kelas " : null;
  if (prefix === null) return "";
  const section = name.slice(prefix.length + level.length).trim();
  return [prefix + gradeLevels[index + 1], section].filter(Boolean).join(" ");
}

export function planStudentRollover(students, classes, gradeLevels, { advanceStudents, graduateFinal }) {
  if (!advanceStudents && !graduateFinal) return { promoted: [], graduates: [] };
  if (!gradeLevels.length) throw new Error("Jenjang pendidikan sekolah belum menentukan tingkat kelas.");
  const classesByName = new Map();
  classes.forEach((item) => {
    const key = String(item.nama || "").trim().toLocaleLowerCase();
    if (!key || classesByName.has(key)) throw new Error("Data Kelas memiliki nama kelas kosong atau duplikat.");
    classesByName.set(key, item);
  });
  const promoted = [];
  const graduates = [];
  students.forEach((student) => {
    const className = String(student.kelas || "").trim();
    const classRecord = classesByName.get(className.toLocaleLowerCase());
    if (!classRecord) throw new Error(`Kelas siswa ${student.nama} (${className || "belum ditentukan"}) tidak ditemukan di Data Kelas.`);
    const levelIndex = gradeLevels.indexOf(String(classRecord.tingkat || "").trim());
    if (levelIndex < 0) throw new Error(`Tingkat kelas ${classRecord.tingkat || "kosong"} pada kelas ${classRecord.nama} tidak sesuai jenjang sekolah.`);
    if (levelIndex === gradeLevels.length - 1 && graduateFinal) {
      graduates.push(student);
      return;
    }
    if (!advanceStudents || levelIndex === gradeLevels.length - 1) return;
    const nextClassName = getNextClassName(classRecord, gradeLevels);
    if (!nextClassName) throw new Error(`Nama kelas ${classRecord.nama} tidak dapat dinaikkan otomatis. Pastikan nama diawali tingkat kelas.`);
    if (!classesByName.has(nextClassName.toLocaleLowerCase())) {
      throw new Error(`Kelas tujuan ${nextClassName} belum tersedia di Data Kelas.`);
    }
    promoted.push({ student, nextClassName });
  });
  return { promoted, graduates };
}

export function isOperationalDataEmpty(data) {
  const collections = Object.values(data);
  return collections.length > 0 && collections.every((records) => Array.isArray(records) && records.length === 0);
}

export function average(values) {
  const numericValues = values
    .filter((value) => value !== null && value !== undefined && String(value).trim() !== "")
    .map(Number)
    .filter(Number.isFinite);
  return numericValues.length
    ? numericValues.reduce((sum, value) => sum + value, 0) / numericValues.length
    : 0;
}

export function getDashboardSubjectLabel(subjectName, subjectCode = "") {
  const name = String(subjectName ?? "").trim();
  const code = String(subjectCode ?? "").trim();
  if (code) return code;

  const words = name.split(/\s+/).filter(Boolean);
  if (words[0]?.toLocaleLowerCase("id-ID") === "bahasa" && words[1]) {
    return `B. ${words[1].slice(0, 4)}`;
  }
  if (words.length >= 3) {
    return words
      .filter((word) => !["dan", "dengan"].includes(word.toLocaleLowerCase("id-ID")))
      .map((word) => word[0])
      .join("")
      .toLocaleUpperCase("id-ID");
  }
  if (words.length === 2 && words[0].length >= 8) {
    return `${words[0][0]}. ${words[1].slice(0, 4)}`;
  }
  return name.length > 12 ? `${name.slice(0, 6)}…` : name;
}

export function isStudentComplete(student) {
  return COMPLETE_STUDENT_FIELDS.every((key) => String(student[key] ?? "").trim().length > 0);
}

export function isActiveStudent(student) {
  return !student.statusSiswa || student.statusSiswa === "Aktif";
}

export function getStudentsForAcademicYear(students, enrollments, year, activeYear, yearRecords = []) {
  const activeStudents = students.filter(isActiveStudent);
  const studentsById = new Map(students.map((student) => [student.id, student]));
  const rosterById = new Map();
  enrollments.filter((item) => item.tahunPelajaran === year).forEach((enrollment) => {
    const student = studentsById.get(enrollment.studentId);
    if (student && !rosterById.has(student.id)) {
      rosterById.set(student.id, {
        ...student,
        kelas: enrollment.kelas || (year === activeYear ? student.kelas : ""),
      });
    }
  });
  yearRecords.forEach((record) => {
    const student = resolveStudentForRecord(record, students);
    if (!student) return;
    const existing = rosterById.get(student.id);
    if (!existing) {
      rosterById.set(student.id, { ...student, kelas: String(record.kelas || "") });
    } else if (!existing.kelas && record.kelas) {
      rosterById.set(student.id, { ...existing, kelas: String(record.kelas) });
    }
  });
  if (year === activeYear) {
    activeStudents.forEach((student) => {
      if (!rosterById.has(student.id)) rosterById.set(student.id, student);
    });
  }
  return [...rosterById.values()].sort(compareClassThenName);
}

export function getActiveTeacherNames(users) {
  return [...new Set(users
    .filter((user) => user.aktif === true
      && String(user.role || "").trim().toLocaleLowerCase("id-ID") === "guru")
    .map((user) => String(user.nama || "").trim())
    .filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, "id"));
}

export function sanitizeNumericInput(value, maxLength = 10) {
  return String(value ?? "").replace(/\D/g, "").slice(0, maxLength);
}

export function isValidNumericField(value) {
  return /^\d{1,10}$/.test(String(value ?? ""));
}

export function getStudentProfileValidationError(student) {
  const fields = [...STUDENT_TEMPLATE_FIELDS, ...LEGACY_STUDENT_FIELDS];
  for (const field of fields) {
    const value = String(student?.[field.key] ?? "").trim();
    if (!value) continue;
    if (field.exactLength && !new RegExp(`^\\d{${field.exactLength}}$`).test(value)) {
      return `${field.label} harus terdiri dari tepat ${field.exactLength} digit angka.`;
    }
    if (field.numericOnly && !/^\d+$/.test(value)) {
      return `${field.label} hanya boleh berisi angka.`;
    }
    if (field.numericFormat === "decimal" && !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) {
      return `${field.label} harus berupa angka.`;
    }
    if (field.numericFormat === "thousands" && !/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(value)) {
      return `${field.label} harus berupa angka dengan pemisah ribuan titik.`;
    }
    if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      return `${field.label} harus menggunakan format email yang valid.`;
    }
  }
  return "";
}

export function isValidScoreInput(value, decimals = 2) {
  const input = String(value ?? "");
  if (input === "") return true;
  const pattern = new RegExp(`^\\d{0,3}(?:[.,]\\d{0,${decimals}})?$`);
  if (!pattern.test(input)) return false;
  if (input.endsWith(".") || input.endsWith(",")) return true;
  const score = Number(input.replace(",", "."));
  return Number.isFinite(score) && score <= 100;
}

export function parseScoreInput(value) {
  const input = String(value ?? "").trim();
  return input ? Number(input.replace(",", ".")) : Number.NaN;
}

export function isValidAcademicYear(value) {
  const match = /^(\d{4})\/(\d{4})$/.exec(String(value ?? ""));
  return Boolean(match && Number(match[2]) === Number(match[1]) + 1);
}

export function isValidAcademicYearRange(startDate, endDate) {
  return isValidIsoDate(startDate) && isValidIsoDate(endDate) && startDate <= endDate;
}

export function hasAcademicYearDateOverlap(startDate, endDate, academicYears, excludedYear = "") {
  if (!isValidAcademicYearRange(startDate, endDate)) return false;
  return academicYears.some((item) => item.tahun !== excludedYear
    && isValidAcademicYear(item.tahun)
    && isValidAcademicYearRange(item.tanggalMulai, item.tanggalAkhir)
    && startDate <= item.tanggalAkhir
    && endDate >= item.tanggalMulai);
}

export function getCalendarDays(year, month) {
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  return [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)];
}

export function formatDateId(value, { month = "2-digit" } = {}) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !isValidIsoDate(value)) return value;
  if (!value) return "—";
  const date = value instanceof Date
    ? value
    : typeof value?.toDate === "function"
      ? value.toDate()
      : typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? new Date(`${value}T00:00:00`)
        : null;
  if (!date || Number.isNaN(date.getTime())) return typeof value === "string" ? value : "—";
  return new Intl.DateTimeFormat("id-ID", { day: "2-digit", month, year: "numeric" }).format(date).replaceAll("/", "-");
}

export function isValidIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function attendanceSemesterForDate(value) {
  if (!isValidIsoDate(value)) return "";
  return Number(value.slice(5, 7)) >= 7 ? "Semester 1" : "Semester 2";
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

export function semesterSubjectAverage(rows, subject, semester) {
  const scores = rows.filter((record) => record.mata_pelajaran === subject
    && record.semester?.startsWith(semester)).map((record) => record.nilai);
  return scores.length ? average(scores) : null;
}

export function filterByYear(records, year) {
  return records.filter((record) => record.tahunPelajaran === year
    || (!record.tahunPelajaran && record.semester?.includes(year)));
}

export function academicYearForDate(date, academicYears) {
  if (!isValidIsoDate(date)) return "";
  const matches = academicYears.filter((item) => item.tahun
    && isValidAcademicYear(item.tahun)
    && isValidAcademicYearRange(item.tanggalMulai, item.tanggalAkhir)
    && date >= item.tanggalMulai
    && date <= item.tanggalAkhir);
  return matches.length === 1 ? matches[0].tahun : "";
}

export function filterAttendanceByYear(records, year, academicYears) {
  const selectedYear = academicYears.find((item) => item.tahun === year);
  if (selectedYear && isValidAcademicYearRange(selectedYear.tanggalMulai, selectedYear.tanggalAkhir)) {
    return records.filter((record) => academicYearForDate(record.tanggal, academicYears) === year);
  }
  return records.filter((record) => record.tahunPelajaran === year);
}

export function getAvailableYears(records, suggestedYears) {
  const discovered = records.flatMap((record) => {
    const values = [record.tahunPelajaran || ""];
    const semester = String(record.semester || "");
    values.push(...[...semester.matchAll(/(\d{4}\/\d{4})/g)].map((match) => match[1]));
    return values;
  }).filter((value) => /^\d{4}\/\d{4}$/.test(value));
  return [...new Set([...suggestedYears, ...discovered])]
    .sort((left, right) => Number(right.slice(0, 4)) - Number(left.slice(0, 4)));
}

export function resolveStudentForRecord(record, students) {
  if (record.studentId) return students.find((student) => student.id === record.studentId) || null;
  if (!record.siswa) return null;
  const matches = students.filter((student) => student.nama === record.siswa);
  return matches.length === 1 ? matches[0] : null;
}

export function groupStudentSemesterPhotos(photos, students, terms = ["Semester 1", "Semester 2"]) {
  const grouped = new Map();
  photos.forEach((photo) => {
    if (!photo.storagePath && !photo.url) return;
    const student = resolveStudentForRecord(photo, students);
    const semester = terms.find((term) => String(photo.semester || "").startsWith(term));
    if (!student || !semester) return;
    if (!grouped.has(student.id)) grouped.set(student.id, { student, photos: {} });
    const entry = grouped.get(student.id);
    if (!entry.photos[semester]) entry.photos[semester] = photo;
  });
  return [...grouped.values()]
    .sort((left, right) => compareClassThenName(left.student, right.student));
}

export function createStudentResolver(students) {
  const byId = new Map(students.map((student) => [student.id, student]));
  const byName = new Map();
  students.forEach((student) => {
    if (byName.has(student.nama)) byName.set(student.nama, null);
    else byName.set(student.nama, student);
  });
  return (record) => {
    if (record.studentId) return byId.get(record.studentId) || null;
    return record.siswa ? byName.get(record.siswa) || null : null;
  };
}

export function buildDailyAttendanceSummary(records, date, students) {
  const statuses = ["Hadir", "Izin", "Sakit", "Alpa", "Belum ditentukan"];
  const counts = Object.fromEntries(statuses.map((status) => [status, 0]));
  const resolveStudent = createStudentResolver(students);
  const classes = new Map();
  const selectedRecords = records.filter((record) => record.tanggal === date);

  selectedRecords.forEach((record) => {
    const status = statuses.includes(record.status) ? record.status : "Belum ditentukan";
    const className = String(record.kelas || resolveStudent(record)?.kelas || "").trim() || "Kelas belum ditentukan";
    counts[status] += 1;
    if (!classes.has(className)) {
      classes.set(className, {
        kelas: className,
        total: 0,
        counts: Object.fromEntries(statuses.map((item) => [item, 0])),
      });
    }
    const classSummary = classes.get(className);
    classSummary.total += 1;
    classSummary.counts[status] += 1;
  });

  return {
    total: selectedRecords.length,
    counts,
    classes: [...classes.values()].sort((left, right) => (
      right.counts.Alpa - left.counts.Alpa
      || (right.counts.Izin + right.counts.Sakit) - (left.counts.Izin + left.counts.Sakit)
      || left.kelas.localeCompare(right.kelas, "id")
    )),
  };
}

export function buildGradeCoverageSummary(students, grades, subjects, semesters = ["Semester 1", "Semester 2"]) {
  const subjectNames = [...new Set(subjects.map((subject) => String(subject || "").trim()).filter(Boolean))];
  const resolveStudent = createStudentResolver(students);
  const filledBySubject = new Map(subjectNames.map((subject) => [subject, new Set()]));
  const classCoverage = new Map();

  students.forEach((student) => {
    const className = String(student.kelas || "").trim() || "Kelas belum ditentukan";
    if (!classCoverage.has(className)) {
      classCoverage.set(className, { kelas: className, students: new Set(), filled: new Set() });
    }
    classCoverage.get(className).students.add(student.id);
  });

  grades.forEach((grade) => {
    const student = resolveStudent(grade);
    const subject = String(grade.mata_pelajaran || "").trim();
    const semester = semesters.find((item) => String(grade.semester || "").startsWith(item));
    if (!student || !subject || !semester || !filledBySubject.has(subject)) return;

    filledBySubject.get(subject).add(`${student.id}\u0000${semester}`);
    const className = String(student.kelas || "").trim() || "Kelas belum ditentukan";
    classCoverage.get(className)?.filled.add(`${student.id}\u0000${subject}\u0000${semester}`);
  });

  const subjectsSummary = [...filledBySubject].map(([subject, filledRecords]) => {
    const expected = students.length * semesters.length;
    return {
      subject,
      filled: filledRecords.size,
      expected,
      percentage: expected ? Math.round(filledRecords.size / expected * 100) : 0,
    };
  }).sort((left, right) => left.percentage - right.percentage || left.subject.localeCompare(right.subject, "id"));

  const classesSummary = [...classCoverage.values()].map(({ kelas, students: classStudents, filled }) => {
    const expected = classStudents.size * subjectNames.length * semesters.length;
    return {
      kelas,
      filled: filled.size,
      expected,
      percentage: expected ? Math.round(filled.size / expected * 100) : 0,
    };
  }).sort((left, right) => left.percentage - right.percentage || left.kelas.localeCompare(right.kelas, "id"));

  return { subjects: subjectsSummary, classes: classesSummary };
}

export function aggregateGradesByStudentSubject(records, students) {
  const resolveStudent = createStudentResolver(students);
  const groups = new Map();
  records.forEach((record) => {
    const student = resolveStudent(record);
    if (!student || !record.mata_pelajaran) return;
    const key = `${student.id}\u0000${record.mata_pelajaran}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record.nilai);
  });
  return new Map([...groups].map(([key, scores]) => [key, average(scores)]));
}

export function buildStudentReports(students, grades, subjects) {
  const examGrades = grades.filter((grade) => String(grade.jenis_nilai || "Ujian Semester").trim() === "Ujian Semester");
  const averagesBySubject = aggregateGradesByStudentSubject(examGrades, students);
  const examCounts = new Map();
  const subjectsByStudent = new Map();
  const resolveStudent = createStudentResolver(students);
  examGrades.forEach((grade) => {
    const owner = resolveStudent(grade);
    if (!owner) return;
    examCounts.set(owner.id, (examCounts.get(owner.id) || 0) + 1);
    if (!subjectsByStudent.has(owner.id)) subjectsByStudent.set(owner.id, new Set());
    subjectsByStudent.get(owner.id).add(grade.mata_pelajaran);
  });
  const expectedScores = subjects.length * 2;
  return students.map((student) => {
    const averages = subjects.map((subject) => averagesBySubject.get(`${student.id}\u0000${subject}`))
      .filter((value) => value !== undefined);
    const scoreCount = examCounts.get(student.id) || 0;
    return {
      ...student,
      nilaiRata: averages.length ? average(averages) : undefined,
      jumlahNilai: scoreCount,
      jumlahNilaiDiharapkan: expectedScores,
      jumlahMapelDinilai: subjectsByStudent.get(student.id)?.size || 0,
    };
  }).sort(compareClassThenName);
}

export function buildEnrollmentBackfill({ students, grades, photos, attendance, alumni, events = [], academicYears, currentYear }) {
  const resolveStudent = createStudentResolver(students);
  const evidence = new Map();
  const addEvidence = (studentId, year, className) => {
    if (!studentId || !isValidAcademicYear(year) || !String(className || "").trim()) return;
    const key = `${studentId}\u0000${year}`;
    if (!evidence.has(key)) evidence.set(key, { studentId, year, classes: new Set() });
    evidence.get(key).classes.add(String(className).trim());
  };
  const yearFromRecord = (record) => record.tahunPelajaran
    || String(record.semester || "").match(/\d{4}\/\d{4}/)?.[0]
    || "";
  [...grades, ...photos].forEach((record) => {
    addEvidence(resolveStudent(record)?.id, yearFromRecord(record), record.kelas);
  });
  attendance.forEach((record) => {
    addEvidence(
      resolveStudent(record)?.id,
      academicYearForDate(record.tanggal, academicYears) || record.tahunPelajaran,
      record.kelas,
    );
  });
  const studentByNis = new Map();
  students.forEach((student) => {
    const nis = String(student.nis || "").trim();
    if (studentByNis.has(nis)) studentByNis.set(nis, null);
    else if (nis) studentByNis.set(nis, student);
  });
  alumni.forEach((record) => {
    const student = students.find((item) => item.id === record.sourceStudentId)
      || studentByNis.get(String(record.nis || "").trim());
    addEvidence(student?.id, record.tahunLulus, record.kelasTerakhir || record.kelas);
  });
  events.forEach((event) => addEvidence(event.studentId, event.tahunPelajaran, event.kelas));
  students.filter((student) => isActiveStudent(student)).forEach((student) => {
    addEvidence(student.id, currentYear, student.kelas);
  });

  const entries = [];
  let conflicts = 0;
  evidence.forEach(({ studentId, year, classes }) => {
    if (classes.size !== 1) {
      conflicts += 1;
      return;
    }
    const student = students.find((item) => item.id === studentId);
    const alumniRecord = alumni.find((item) => item.sourceStudentId === studentId && item.tahunLulus === year);
    const latestEvent = events.filter((event) => event.studentId === studentId && event.tahunPelajaran === year)
      .sort((left, right) => Number(right.createdAt?.seconds || 0) - Number(left.createdAt?.seconds || 0))[0];
    const currentActive = year === currentYear && isActiveStudent(student);
    const eventStatus = latestEvent?.jenis === "Pindah" ? "Pindah"
      : latestEvent?.jenis === "Keluar" ? "Keluar"
        : latestEvent?.jenis === "Lulus" ? "Lulus"
          : latestEvent ? "Aktif" : "Terdaftar";
    entries.push({
      studentId,
      tahunPelajaran: year,
      kelas: [...classes][0],
      status: alumniRecord ? "Lulus" : currentActive ? student.statusSiswa || "Aktif" : eventStatus,
      sumber: currentActive ? "roster-aktif" : "rekaman-terverifikasi",
    });
  });
  return { entries, conflicts };
}

export function recordBelongsToStudent(record, student, students) {
  return Boolean(student && resolveStudentForRecord(record, students)?.id === student.id);
}

export function getStudentGradeHistory(record, grades, students) {
  const studentId = record?.sourceStudentId || record?.id || "";
  if (!studentId) return [];
  const student = students.find((item) => item.id === studentId) || { ...record, id: studentId };
  const groups = new Map();
  grades.filter((grade) => grade.nilai !== null
    && grade.nilai !== undefined
    && String(grade.nilai).trim() !== ""
    && Number.isFinite(Number(grade.nilai))
    && (grade.studentId === studentId
      || (!grade.studentId && recordBelongsToStudent(grade, student, students))))
    .forEach((grade) => {
      const semesterText = String(grade.semester || "");
      const semesterNumber = semesterText.match(/semester\s*(\d+)/i)?.[1] || "";
      const semester = semesterNumber ? `Semester ${semesterNumber}` : semesterText || "Semester tidak diketahui";
      const year = grade.tahunPelajaran || semesterText.match(/\d{4}\/\d{4}/)?.[0] || "Tahun pelajaran tidak diketahui";
      const key = `${year}\u0000${semester}`;
      if (!groups.has(key)) groups.set(key, { tahunPelajaran: year, semester, records: [] });
      groups.get(key).records.push(grade);
    });
  return [...groups.values()]
    .sort((left, right) => right.tahunPelajaran.localeCompare(left.tahunPelajaran, "id", { numeric: true })
      || right.semester.localeCompare(left.semester, "id", { numeric: true }))
    .map((group) => ({
      ...group,
      records: group.records.sort((left, right) =>
        String(left.mata_pelajaran || "").localeCompare(String(right.mata_pelajaran || ""), "id")
        || String(left.jenis_nilai || "").localeCompare(String(right.jenis_nilai || ""), "id")),
    }));
}

export function getStudentSemesterExamGrades(record, grades, students, year, semester = "Semester 1") {
  const historyGroup = getStudentGradeHistory(record, grades, students)
    .find((group) => group.tahunPelajaran === year && group.semester === semester);
  return (historyGroup?.records || []).filter((grade) => (
    (!grade.jenis_nilai || String(grade.jenis_nilai).trim().toLocaleLowerCase("id-ID") === "ujian semester")
    && Boolean(String(grade.mata_pelajaran || "").trim())
  ));
}

export function getStudentPhotoRecords(record, photos, students) {
  const sourceId = record?.sourceStudentId || record?.id || "";
  const matchingNis = record?.nis ? students.filter((student) => student.nis === record.nis) : [];
  const linkedStudent = students.find((student) => student.id === sourceId)
    || (matchingNis.length === 1 ? matchingNis[0] : null);
  const studentId = linkedStudent?.id || sourceId;
  return photos.filter((photo) => photo.studentId === studentId
    || (!photo.studentId && linkedStudent
      && resolveStudentForRecord(photo, students)?.id === linkedStudent.id));
}

export function excludeTransferredExitedAndAlumniPhotos(photos, students, alumni = []) {
  const alumniStudentIds = new Set(alumni.flatMap((record) => [record.id, record.sourceStudentId].filter(Boolean)));
  return photos.filter((photo) => {
    const student = resolveStudentForRecord(photo, students);
    if (student && ["Pindah", "Keluar"].includes(student.statusSiswa)) return false;
    if (photo.studentId && alumniStudentIds.has(photo.studentId)) return false;
    if (!photo.studentId && photo.siswa) {
      const alumniNameMatches = alumni.filter((record) => record.nama === photo.siswa);
      const currentNameMatches = students.filter((record) => record.nama === photo.siswa);
      if (alumniNameMatches.length === 1 && !currentNameMatches.length) return false;
    }
    return true;
  });
}

export function getStudentRecordsToRename(records, student, students, nextName) {
  if (!student || nextName === student.nama) return [];
  const legacyNameIsUnique = students.filter((item) => item.nama === student.nama).length === 1;
  return records.filter(({ record }) => (
    (record.studentId === student.id
      && Object.prototype.hasOwnProperty.call(record, "siswa")
      && record.siswa !== nextName)
    || (legacyNameIsUnique && !record.studentId && record.siswa === student.nama)
  ));
}
