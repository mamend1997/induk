import assert from "node:assert/strict";
import { test } from "node:test";
import adminHandler, { validateOwnProfile, validateSchoolIdentity, validateStudentNis, validateSubject, validateUser } from "../functions/admin.mjs";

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

test("subject validation trims fields and generates a normalized name", () => {
  assert.deepEqual(validateSubject({
    nama: "  Bahasa Jawa  ",
    kategori: "Mulok",
    namaGuru: "  Ibu Guru  ",
  }), {
    nama: "Bahasa Jawa",
    namaNormalisasi: "bahasa jawa",
    kategori: "Mulok",
    namaGuru: "Ibu Guru",
  });
});

test("subject validation rejects unsupported categories and empty required fields", () => {
  assert.throws(() => validateSubject({ nama: "IPA", kategori: "Bawaan", namaGuru: "Guru" }), /Kategori mata pelajaran tidak valid/);
  assert.throws(() => validateSubject({ nama: " ", kategori: "Umum", namaGuru: "Guru" }), /Nama mata pelajaran wajib diisi/);
  assert.throws(() => validateSubject({ nama: "IPA", kategori: "Umum", namaGuru: " " }), /Nama guru wajib diisi/);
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
