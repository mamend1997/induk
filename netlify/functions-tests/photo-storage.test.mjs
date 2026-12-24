import assert from "node:assert/strict";
import { test } from "node:test";
import photoStorageHandler from "../functions/photo-storage.mjs";

test("rejects methods other than POST", async () => {
  const response = await photoStorageHandler(new Request("http://localhost/.netlify/functions/photo-storage"));
  assert.equal(response.status, 405);
});

test("rejects malformed JSON before authenticating", async () => {
  const response = await photoStorageHandler(new Request("http://localhost/.netlify/functions/photo-storage", {
    method: "POST",
    body: "{",
  }));
  assert.equal(response.status, 400);
});

test("fails closed when Firebase Admin credentials are missing", async (context) => {
  const original = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  context.after(() => {
    if (original === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = original;
  });

  const response = await photoStorageHandler(new Request("http://localhost/.netlify/functions/photo-storage", {
    method: "POST",
    headers: { Authorization: "Bearer invalid" },
    body: JSON.stringify({ action: "read", photoId: "x".repeat(64) }),
  }));
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /FIREBASE_SERVICE_ACCOUNT_JSON/);
});
