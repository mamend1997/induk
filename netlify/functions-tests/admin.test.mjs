import assert from "node:assert/strict";
import { test } from "node:test";
import adminHandler, { findStudentRelatedRecords, moveRecordToTrash, permanentlyDeleteTrashEntries, validateActivity, validateOwnProfile, validatePasswordReset, validateSchoolIdentity, validateStudentNis, validateSubject, validateUser } from "../functions/admin.mjs";

test("admin handler rejects methods other than POST", async () => {
  const response = await adminHandler(new Request("http://localhost/.netlify/functions/admin"));
  assert.equal(response.status, 405);
});

test("admin handler rejects malformed JSON before authenticating", async () => {
  const response = await adminHandler(new Request("http://localhost/.netlify/functions/admin", {
    method: "POST",
    body: "{",
  }));
  assert.equal(response.status, 400);
});

test("admin handler rejects oversized request bodies", async () => {
  const response = await adminHandler(new Request("http://localhost/.netlify/functions/admin", {
    method: "POST",
    body: JSON.stringify({ action: "list-users", padding: "x".repeat(510 * 1024) }),
  }));
  assert.equal(response.status, 413);
});

test("admin handler fails closed without Firebase Admin credentials", async (context) => {
  const original = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  context.after(() => {
    if (original === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = original;
  });

  const response = await adminHandler(new Request("http://localhost/.netlify/functions/admin", {
    method: "POST",
    headers: { Authorization: "Bearer invalid" },
    body: JSON.stringify({ action: "list-users" }),
  }));
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /FIREBASE_SERVICE_ACCOUNT_JSON/);
});

test("activity validation accepts bounded events and rejects invalid actors or counts", () => {
  assert.deepEqual(validateActivity({ activityType: "login", resourceType: "account" }), {
    activityType: "login",
    resourceType: "account",
    count: 1,
  });
  assert.deepEqual(validateActivity({ activityType: "backup", resourceType: "backup", count: 5 }), {
    activityType: "backup",
    resourceType: "backup",
    count: 5,
  });
  assert.deepEqual(validateActivity({ activityType: "update", resourceType: "student", count: 12 }).count, 12);
  assert.equal(validateActivity({ activityType: "rollover", resourceType: "academic-year", count: 0 }).count, 0);
  assert.throws(() => validateActivity({ activityType: "login", resourceType: "student" }), /harus terkait akun/);
  assert.throws(() => validateActivity({ activityType: "open-page", resourceType: "account" }), /Jenis aktivitas tidak valid/);
  assert.throws(() => validateActivity({ activityType: "delete", resourceType: "trash", count: -1 }), /Jumlah data aktivitas tidak valid/);
});

test("password reset validation supports generated and bounded custom passwords", () => {
  assert.deepEqual(validatePasswordReset({ uid: "user-1", mode: "generate" }), { uid: "user-1", mode: "generate" });
  assert.deepEqual(validatePasswordReset({ uid: "user-1", mode: "custom", password: "custom-pass" }), {
    uid: "user-1",
    mode: "custom",
    password: "custom-pass",
  });
  assert.throws(() => validatePasswordReset({ uid: "user-1", mode: "custom", password: "short" }), /6 sampai 128/);
  assert.throws(() => validatePasswordReset({ uid: "user-1", mode: "custom", password: "p".repeat(129) }), /6 sampai 128/);
});

test("subject validation trims fields, normalizes code, and generates a normalized name", () => {
  assert.deepEqual(validateSubject({
    nama: "  Bahasa Jawa  ",
    kode: "  bj  ",
    jenjangKelas: [" I ", "II", "I"],
    kategori: "Mulok",
    namaGuru: "  Ibu Guru  ",
  }), {
    nama: "Bahasa Jawa",
    namaNormalisasi: "bahasa jawa",
    kode: "BJ",
    jenjangKelas: ["I", "II"],
    kategori: "Mulok",
    namaGuru: "Ibu Guru",
  });
  assert.equal(validateSubject({ nama: "IPA", kategori: "Umum", jenjangKelas: ["IV"], namaGuru: "Guru" }).kode, "");
});

test("subject validation rejects unsupported categories and empty required fields", () => {
  assert.throws(() => validateSubject({ nama: "IPA", kategori: "Bawaan", jenjangKelas: ["I"], namaGuru: "Guru" }), /Kategori mata pelajaran tidak valid/);
  assert.throws(() => validateSubject({ nama: " ", kategori: "Umum", jenjangKelas: ["I"], namaGuru: "Guru" }), /Nama mata pelajaran wajib diisi/);
  assert.throws(() => validateSubject({ nama: "IPA", kategori: "Umum", jenjangKelas: ["I"], namaGuru: " " }), /Nama guru wajib diisi/);
  assert.throws(() => validateSubject({ nama: "IPA", kode: "A".repeat(21), kategori: "Umum", jenjangKelas: ["I"], namaGuru: "Guru" }), /Kode mapel maksimal 20 karakter/);
  assert.throws(() => validateSubject({ nama: "IPA", kategori: "Umum", namaGuru: "Guru" }), /Pilih minimal satu jenjang kelas/);
  assert.throws(() => validateSubject({ nama: "IPA", kategori: "Umum", jenjangKelas: ["Kelas 1"], namaGuru: "Guru" }), /Pilih minimal satu jenjang kelas/);
});

test("school identity validation accepts an empty logo and trims supplied fields", () => {
  assert.deepEqual(validateSchoolIdentity({
    namaSekolah: "  SD Contoh  ",
    npsn: "",
    alamat: "  Jalan Sekolah  ",
    namaKepalaSekolah: "",
    nip: "",
    logoData: "",
  }), {
    namaSekolah: "SD Contoh",
    jenjangPendidikan: "SD",
    npsn: "",
    alamat: "Jalan Sekolah",
    namaKepalaSekolah: "",
    nip: "",
    logoData: "",
    dashboardWelcomeImage: "",
    dashboardWelcomeTitle: "Selamat Datang",
    dashboardWelcomeMessage: "Kelola data buku induk siswa dengan mudah dan lengkap.",
  });
});

test("school identity validation trims and limits the dashboard welcome banner", () => {
  const identity = {
    namaSekolah: "SD Contoh",
    jenjangPendidikan: "SD",
    logoData: "",
    dashboardWelcomeTitle: "  Selamat Pagi  ",
    dashboardWelcomeMessage: "  Semangat belajar hari ini.  ",
  };

  assert.equal(validateSchoolIdentity(identity).dashboardWelcomeTitle, "Selamat Pagi");
  assert.equal(validateSchoolIdentity(identity).dashboardWelcomeMessage, "Semangat belajar hari ini.");
  assert.throws(() => validateSchoolIdentity({ ...identity, dashboardWelcomeTitle: " " }), /Judul sambutan wajib diisi/);
  assert.throws(() => validateSchoolIdentity({ ...identity, dashboardWelcomeTitle: "x".repeat(101) }), /Judul sambutan wajib diisi/);
  assert.throws(() => validateSchoolIdentity({ ...identity, dashboardWelcomeMessage: "x".repeat(241) }), /Keterangan banner maksimal 240 karakter/);
  assert.throws(() => validateSchoolIdentity({ ...identity, dashboardWelcomeTitle: 123 }), /Judul sambutan wajib diisi/);
});

test("school identity validation accepts compressed webp and rejects non-image data", () => {
  const identity = {
    namaSekolah: "SD Contoh",
    jenjangPendidikan: "SMK",
    npsn: "",
    alamat: "",
    namaKepalaSekolah: "",
    nip: "",
    logoData: "data:image/webp;base64,AAAA",
    dashboardWelcomeImage: "data:image/webp;base64,BBBB",
  };
  assert.equal(validateSchoolIdentity(identity).jenjangPendidikan, "SMK");
  assert.equal(validateSchoolIdentity(identity).logoData, identity.logoData);
  assert.equal(validateSchoolIdentity(identity).dashboardWelcomeImage, identity.dashboardWelcomeImage);
  assert.throws(() => validateSchoolIdentity({ ...identity, logoData: "data:image/svg+xml;base64,AAAA" }), /gambar terkompresi yang valid/);
  assert.throws(() => validateSchoolIdentity({ ...identity, dashboardWelcomeImage: "data:image/svg+xml;base64,AAAA" }), /Banner dashboard harus berupa gambar terkompresi yang valid/);
  assert.throws(() => validateSchoolIdentity({ ...identity, jenjangPendidikan: "TK" }), /Jenjang pendidikan sekolah tidak valid/);
});

test("own profile validation trims names and accepts an optional compressed photo", () => {
  assert.deepEqual(validateOwnProfile({
    nama: "  Guru Kelas  ",
    fotoProfilData: "data:image/webp;base64,AAAA",
  }), {
    nama: "Guru Kelas",
    fotoProfilData: "data:image/webp;base64,AAAA",
  });
  assert.deepEqual(validateOwnProfile({ nama: "Guru" }), {
    nama: "Guru",
    fotoProfilData: undefined,
  });
  assert.throws(() => validateOwnProfile({ nama: " " }), /Nama pengguna wajib diisi/);
});

test("user validation requires a bounded class assignment for active teachers", () => {
  const values = validateUser({
    nama: "Guru",
    email: "guru@example.sch.id",
    role: "Guru",
    aktif: true,
    kelasIds: [" VI A ", "VI A", "VI B"],
    password: "password",
  }, true);
  assert.deepEqual(values.kelasIds, ["VI A", "VI B"]);
  assert.throws(() => validateUser({
    nama: "Guru",
    email: "guru@example.sch.id",
    role: "Guru",
    aktif: true,
    kelasIds: [],
    password: "password",
  }, true), /Pilih minimal satu kelas/);
  assert.throws(() => validateUser({
    nama: "Guru",
    email: "guru@example.sch.id",
    role: "Guru",
    aktif: true,
    kelasIds: Array.from({ length: 31 }, (_, index) => `Kelas ${index}`),
    password: "password",
  }, true), /maksimal ke 30 kelas/);
});

test("NIS checks accept bounded numeric values and batches", () => {
  assert.deepEqual(validateStudentNis({ nis: "001234", excludeStudentId: "student-1" }), {
    nisList: ["001234"],
    excludeStudentId: "student-1",
    excludeAlumniId: "",
  });
  assert.deepEqual(validateStudentNis({ nisList: ["001234", "567890"] }).nisList, ["001234", "567890"]);
  assert.throws(() => validateStudentNis({ nis: "12-34" }), /1–10 digit angka/);
  assert.throws(() => validateStudentNis({ nisList: Array.from({ length: 31 }, (_, index) => String(index + 1)) }), /maksimal 30/);
});

test("finds linked and legacy student records across collections without year filtering", async () => {
  const records = {
    siswa: [{ id: "student-1", data: { nama: "Siswa Contoh" } }],
    nilai: [
      { id: "grade-old-year", data: { studentId: "student-1", tahunPelajaran: "2022/2023" } },
      { id: "grade-legacy", data: { siswa: "Siswa Contoh", semester: "Semester 1 (2020/2021)" } },
      { id: "grade-other", data: { studentId: "student-2", siswa: "Siswa Contoh" } },
    ],
    foto: [{ id: "photo-old-year", data: { studentId: "student-1", tahunPelajaran: "2019/2020" } }],
    absensi: [],
    riwayat_siswa: [
      { id: "event-linked", data: { studentId: "student-1", studentNama: "Siswa Contoh", jenis: "Keluar" } },
      { id: "event-legacy", data: { studentNama: "Siswa Contoh", jenis: "Pindah" } },
    ],
  };
  const db = {
    collection: (collectionName) => ({
      where: (field, operator, value) => ({
        get: async () => ({
          docs: (records[collectionName] || []).filter((item) => item.data[field] === value)
            .map((item) => ({ id: item.id, data: () => item.data })),
        }),
      }),
    }),
  };

  const related = await findStudentRelatedRecords(db, "student-1", "Siswa Contoh");
  assert.deepEqual(related, [
    { collectionName: "nilai", recordId: "grade-old-year" },
    { collectionName: "nilai", recordId: "grade-legacy" },
    { collectionName: "foto", recordId: "photo-old-year" },
    { collectionName: "riwayat_siswa", recordId: "event-linked" },
    { collectionName: "riwayat_siswa", recordId: "event-legacy" },
  ]);
});

test("marks name-only legacy records ambiguous when student names are duplicated", async () => {
  const records = {
    siswa: [
      { id: "student-1", data: { nama: "Siswa Contoh" } },
      { id: "student-2", data: { nama: "Siswa Contoh" } },
    ],
    nilai: [{ id: "grade-legacy", data: { siswa: "Siswa Contoh" } }],
    foto: [],
    absensi: [],
    riwayat_siswa: [{ id: "event-legacy", data: { studentNama: "Siswa Contoh" } }],
  };
  const db = {
    collection: (collectionName) => ({
      where: (field, operator, value) => ({
        get: async () => ({
          docs: (records[collectionName] || []).filter((item) => item.data[field] === value)
            .map((item) => ({ id: item.id, data: () => item.data })),
        }),
      }),
    }),
  };

  assert.deepEqual(await findStudentRelatedRecords(db, "student-1", "Siswa Contoh"), [
    { collectionName: "nilai", recordId: "grade-legacy", ambiguous: true },
    { collectionName: "riwayat_siswa", recordId: "event-legacy", ambiguous: true },
  ]);
});

test("moves a student and all linked records to trash together", async () => {
  const collections = new Map(Object.entries({
    siswa: new Map([["student-1", { nama: "Siswa Contoh", nis: "001" }]]),
    nilai: new Map([["grade-1", { studentId: "student-1", tahunPelajaran: "2020/2021" }]]),
    foto: new Map([["photo-1", { studentId: "student-1", tahunPelajaran: "2021/2022" }]]),
    absensi: new Map([["attendance-1", { studentId: "student-1", tanggal: "2022-01-01" }]]),
    riwayat_siswa: new Map([["event-1", { studentId: "student-1", studentNama: "Siswa Contoh", jenis: "Keluar" }]]),
    sampah: new Map(),
  }));
  const snapshot = (id, value) => ({ id, exists: value !== undefined, data: () => value && { ...value } });
  const db = {
    collection: (collectionName) => ({
      doc: (id) => {
        const records = collections.get(collectionName);
        return {
          id,
          get: async () => snapshot(id, records.get(id)),
          update: async (values) => records.set(id, { ...records.get(id), ...values }),
        };
      },
      where: (field, operator, value) => ({
        get: async () => ({
          docs: [...(collections.get(collectionName) || new Map()).entries()]
            .filter(([, record]) => record[field] === value)
            .map(([id, record]) => snapshot(id, record)),
        }),
      }),
    }),
    runTransaction: async (callback) => callback({
      get: (reference) => reference.get(),
      update: (reference, values) => collections.get(reference.collectionName).set(reference.id, {
        ...collections.get(reference.collectionName).get(reference.id), ...values,
      }),
      create: (reference, value) => collections.get(reference.collectionName).set(reference.id, value),
      delete: (reference) => collections.get(reference.collectionName).delete(reference.id),
    }),
  };
  const originalCollection = db.collection;
  db.collection = (collectionName) => {
    const collectionRef = originalCollection(collectionName);
    const originalDoc = collectionRef.doc;
    collectionRef.doc = (id) => ({ ...originalDoc(id), collectionName });
    return collectionRef;
  };

  await moveRecordToTrash({ db, uid: "admin-1" }, "siswa", "student-1");

  assert.equal(collections.get("siswa").size, 0);
  assert.equal(collections.get("nilai").size, 0);
  assert.equal(collections.get("foto").size, 0);
  assert.equal(collections.get("absensi").size, 0);
  assert.equal(collections.get("riwayat_siswa").size, 0);
  assert.deepEqual([...collections.get("sampah").values()].map((item) => item.originalCollection).sort(), [
    "absensi", "foto", "nilai", "riwayat_siswa", "siswa",
  ]);
});

test("moves an alumnus and its status history to trash together", async () => {
  const collections = new Map(Object.entries({
    siswa: new Map(),
    alumni: new Map([["alumni-1", { sourceStudentId: "student-1", nama: "Siswa Contoh" }]]),
    riwayat_siswa: new Map([["event-1", { studentId: "student-1", studentNama: "Siswa Contoh", jenis: "Lulus" }]]),
    sampah: new Map(),
  }));
  const snapshot = (id, value) => ({ id, exists: value !== undefined, data: () => value && { ...value } });
  const db = {
    collection: (collectionName) => ({
      doc: (id) => ({
        id,
        collectionName,
        get: async () => snapshot(id, collections.get(collectionName).get(id)),
        update: async (values) => collections.get(collectionName).set(id, {
          ...collections.get(collectionName).get(id), ...values,
        }),
      }),
      where: (field, operator, value) => ({
        get: async () => ({
          docs: [...(collections.get(collectionName) || new Map()).entries()]
            .filter(([, record]) => record[field] === value)
            .map(([id, record]) => snapshot(id, record)),
        }),
      }),
    }),
    runTransaction: async (callback) => callback({
      get: (reference) => reference.get(),
      create: (reference, value) => collections.get(reference.collectionName).set(reference.id, value),
      delete: (reference) => collections.get(reference.collectionName).delete(reference.id),
    }),
  };

  await moveRecordToTrash({ db, uid: "admin-1" }, "alumni", "alumni-1");

  assert.equal(collections.get("alumni").size, 0);
  assert.equal(collections.get("riwayat_siswa").size, 0);
  assert.deepEqual([...collections.get("sampah").values()].map((item) => item.originalCollection).sort(), [
    "alumni", "riwayat_siswa",
  ]);
});

test("permanently deletes selected trash records and reports per-item failures", async () => {
  const trash = new Map([
    ["trash-1", { originalCollection: "nilai", originalId: "grade-1", data: {} }],
  ]);
  const actor = {
    uid: "admin-1",
    db: {
      collection: (name) => {
        assert.equal(name, "sampah");
        return {
          doc: (id) => ({
            get: async () => {
              const record = trash.get(id);
              return { exists: Boolean(record), data: () => record };
            },
            delete: async () => trash.delete(id),
          }),
        };
      },
    },
  };

  const result = await permanentlyDeleteTrashEntries(["trash-1", "missing"], actor);
  assert.equal(result.deleted, 1);
  assert.equal(trash.size, 0);
  assert.deepEqual(result.failures, [{
    trashId: "missing",
    error: "Data kotak sampah tidak ditemukan.",
  }]);
  await assert.rejects(permanentlyDeleteTrashEntries([], actor), /Pilih 1–200 data/);
});
