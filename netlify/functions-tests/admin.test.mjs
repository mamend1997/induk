import assert from "node:assert/strict";
import { test } from "node:test";
import adminHandler, { validateSubject } from "../functions/admin.mjs";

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
