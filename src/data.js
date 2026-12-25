export const COMPLETE_STUDENT_FIELDS = [
  "nis", "nama", "kelas", "jenis_kelamin", "tempat_lahir", "tanggal_lahir", "nama_wali", "no_hp_wali",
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

export function isStudentComplete(student) {
  return COMPLETE_STUDENT_FIELDS.every((key) => String(student[key] ?? "").trim().length > 0);
}

export function sanitizeNumericInput(value, maxLength = 10) {
  return String(value ?? "").replace(/\D/g, "").slice(0, maxLength);
}

export function isValidNumericField(value) {
  return /^\d{1,10}$/.test(String(value ?? ""));
}

export function isValidScoreInput(value, decimals = 2) {
  const input = String(value ?? "");
  if (input === "") return true;
  const pattern = new RegExp(`^\\d{0,3}(?:\\.\\d{0,${decimals}})?$`);
  if (!pattern.test(input)) return false;
  if (input.endsWith(".")) return true;
  const score = Number(input);
  return Number.isFinite(score) && score <= 100;
}

export function isValidAcademicYear(value) {
  const match = /^(\d{4})\/(\d{4})$/.exec(String(value ?? ""));
  return Boolean(match && Number(match[2]) === Number(match[1]) + 1);
}

export function isValidAcademicYearRange(startDate, endDate) {
  return isValidIsoDate(startDate) && isValidIsoDate(endDate) && startDate <= endDate;
}

export function getCalendarDays(year, month) {
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  return [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)];
}

export function formatDateId(value) {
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
  return new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date).replaceAll("/", "-");
}

export function isValidIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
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
  const averagesBySubject = aggregateGradesByStudentSubject(grades, students);
  const gradeCounts = new Map();
  const resolveStudent = createStudentResolver(students);
  grades.forEach((grade) => {
    const owner = resolveStudent(grade);
    if (owner) gradeCounts.set(owner.id, (gradeCounts.get(owner.id) || 0) + 1);
  });
  return students.map((student) => {
    const averages = subjects.map((subject) => averagesBySubject.get(`${student.id}\u0000${subject}`))
      .filter((value) => value !== undefined);
    return {
      ...student,
      nilaiRata: averages.length ? average(averages) : undefined,
      jumlahNilai: gradeCounts.get(student.id) || 0,
    };
  });
}

export function recordBelongsToStudent(record, student, students) {
  return Boolean(student && resolveStudentForRecord(record, students)?.id === student.id);
}
