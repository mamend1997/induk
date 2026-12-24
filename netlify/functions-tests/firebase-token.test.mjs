import assert from "node:assert/strict";
import { test } from "node:test";
import { FirebaseTokenVerificationError, verifyFirebaseIdToken } from "../functions/firebase-token.mjs";

test("rejects malformed Firebase ID tokens without fetching certificates", async () => {
  let fetchCalled = false;
  await assert.rejects(
    verifyFirebaseIdToken("not-a-jwt", "buku-induk-digital-9a0fb", async () => {
      fetchCalled = true;
    }),
    (error) => error instanceof FirebaseTokenVerificationError
      && error.status === 401
      && error.code === "auth/invalid-id-token",
  );
  assert.equal(fetchCalled, false);
});

test("reports certificate fetch failures as temporary server errors", async () => {
  await assert.rejects(
    verifyFirebaseIdToken(
      "eyJhbGciOiJSUzI1NiIsImtpZCI6InRlc3QifQ.eyJzdWIiOiJ1c2VyIn0.signature",
      "buku-induk-digital-9a0fb",
      async () => { throw new Error("network unavailable"); },
    ),
    (error) => error instanceof FirebaseTokenVerificationError
      && error.status === 503
      && error.code === "auth/certificate-fetch-failed",
  );
});
