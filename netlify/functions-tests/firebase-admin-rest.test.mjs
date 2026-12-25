import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { test } from "node:test";
import { importSPKI, jwtVerify } from "jose";
import { createDocumentSetWrite, createFirebaseAdminServices, FieldValue } from "../functions/firebase-admin-rest.mjs";

function createServiceAccount() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { format: "pem", type: "pkcs8" },
    publicKeyEncoding: { format: "pem", type: "spki" },
  });
  return {
    client_email: `worker-${randomUUID()}@example.test`,
    private_key: privateKey,
    publicKey,
  };
}

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("uses a Web Crypto service-account token to read Firestore documents", async () => {
  const account = createServiceAccount();
  const seen = [];
  const fetchImpl = async (input, options = {}) => {
    const url = String(input);
    if (url === "https://oauth2.googleapis.com/token") {
      const assertion = new URLSearchParams(options.body).get("assertion");
      const publicKey = await importSPKI(account.publicKey, "RS256");
      const { payload } = await jwtVerify(assertion, publicKey, {
        audience: "https://oauth2.googleapis.com/token",
        issuer: account.client_email,
        subject: account.client_email,
      });
      assert.match(payload.scope, /cloud-platform/);
      return response({ access_token: "test-access-token", expires_in: 3600 });
    }
    seen.push({ url, authorization: options.headers.Authorization });
    return response({
      name: "projects/test-project/databases/(default)/documents/users/teacher-1",
      updateTime: "2026-01-01T00:00:00.000000Z",
      fields: {
        aktif: { booleanValue: true },
        role: { stringValue: "Admin" },
        createdAt: { timestampValue: "2026-01-01T00:00:00.000000Z" },
      },
    });
  };

  const services = createFirebaseAdminServices({
    projectId: "test-project",
    serviceAccount: account,
    fetchImpl,
  });
  const snapshot = await services.db.collection("users").doc("teacher-1").get();

  assert.equal(snapshot.exists, true);
  assert.equal(snapshot.data().aktif, true);
  assert.equal(snapshot.data().role, "Admin");
  assert.equal(snapshot.data().createdAt.toMillis(), Date.parse("2026-01-01T00:00:00.000Z"));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].authorization, "Bearer test-access-token");
});

test("encodes Firestore in queries for batched field lookups", async () => {
  const account = createServiceAccount();
  let query;
  const fetchImpl = async (input, options = {}) => {
    if (String(input) === "https://oauth2.googleapis.com/token") {
      return response({ access_token: "test-access-token", expires_in: 3600 });
    }
    query = JSON.parse(options.body).structuredQuery;
    return response([]);
  };
  const services = createFirebaseAdminServices({
    projectId: "test-project",
    serviceAccount: account,
    fetchImpl,
  });

  await services.db.collection("siswa").where("nis", "in", ["001234", "005678"]).get();

  assert.deepEqual(query.where.fieldFilter, {
    field: { fieldPath: "nis" },
    op: "IN",
    value: { arrayValue: { values: [{ stringValue: "001234" }, { stringValue: "005678" }] } },
  });
});

test("encodes Firestore update masks, deletes, and server timestamps", async () => {
  const account = createServiceAccount();
  let commit;
  const fetchImpl = async (input, options = {}) => {
    if (String(input) === "https://oauth2.googleapis.com/token") {
      return response({ access_token: "test-access-token", expires_in: 3600 });
    }
    commit = JSON.parse(options.body);
    return response({ writeResults: [{}] });
  };
  const services = createFirebaseAdminServices({
    projectId: "test-project",
    serviceAccount: account,
    fetchImpl,
  });

  await services.db.collection("users").doc("teacher-1").update({
    aktif: true,
    updatedAt: FieldValue.serverTimestamp(),
    obsoleteField: FieldValue.delete(),
  });

  assert.equal(
    commit.writes[0].update.name,
    "projects/test-project/databases/(default)/documents/users/teacher-1",
  );
  assert.deepEqual(commit.writes[0].updateMask.fieldPaths, ["aktif", "updatedAt", "obsoleteField"]);
  assert.equal(commit.writes[0].update.fields.aktif.booleanValue, true);
  assert.deepEqual(commit.writes[0].updateTransforms, [
    { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" },
  ]);
  assert.deepEqual(commit.writes[0].currentDocument, { exists: true });
  assert.equal("obsoleteField" in commit.writes[0].update.fields, false);
});

test("encodes backup document writes with Firestore timestamps", () => {
  const services = createFirebaseAdminServices({
    projectId: "test-project",
    serviceAccount: createServiceAccount(),
    fetchImpl: async () => response({}),
  });
  const write = createDocumentSetWrite(
    services.db.collection("siswa").doc("student-1"),
    { nama: "Siswa", createdAt: new Date("2025-01-02T03:04:05.000Z") },
  );

  assert.deepEqual(write, {
    update: {
      name: "projects/test-project/databases/(default)/documents/siswa/student-1",
      fields: {
        nama: { stringValue: "Siswa" },
        createdAt: { timestampValue: "2025-01-02T03:04:05.000Z" },
      },
    },
  });
});

test("creates Auth users through the public sign-up endpoint with the target project", async (context) => {
  const account = createServiceAccount();
  const originalApiKey = process.env.VITE_FIREBASE_API_KEY;
  process.env.VITE_FIREBASE_API_KEY = "test-web-api-key";
  context.after(() => {
    if (originalApiKey === undefined) delete process.env.VITE_FIREBASE_API_KEY;
    else process.env.VITE_FIREBASE_API_KEY = originalApiKey;
  });

  let signUpRequest;
  const fetchImpl = async (input, options = {}) => {
    if (String(input) === "https://oauth2.googleapis.com/token") {
      return response({ access_token: "test-access-token", expires_in: 3600 });
    }
    signUpRequest = {
      url: String(input),
      body: JSON.parse(options.body),
      authorization: options.headers.Authorization,
    };
    return response({ localId: "new-user", email: "teacher@example.test", disabled: true });
  };
  const services = createFirebaseAdminServices({
    projectId: "test-project",
    serviceAccount: account,
    fetchImpl,
  });

  const user = await services.auth.createUser({
    email: "teacher@example.test",
    password: "secure-password",
    displayName: "Guru",
    disabled: true,
  });

  assert.equal(signUpRequest.url, "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=test-web-api-key");
  assert.equal(signUpRequest.body.targetProjectId, "test-project");
  assert.equal(signUpRequest.body.disabled, true);
  assert.equal(signUpRequest.authorization, "Bearer test-access-token");
  assert.deepEqual(user, {
    uid: "new-user",
    email: "teacher@example.test",
    displayName: "Guru",
    disabled: true,
  });
});

test("updates a Firebase Auth password without returning it", async () => {
  const account = createServiceAccount();
  let updateRequest;
  const fetchImpl = async (input, options = {}) => {
    if (String(input) === "https://oauth2.googleapis.com/token") {
      return response({ access_token: "test-access-token", expires_in: 3600 });
    }
    updateRequest = { url: String(input), body: JSON.parse(options.body) };
    return response({ users: [{ localId: "user-1", email: "teacher@example.test" }] });
  };
  const services = createFirebaseAdminServices({
    projectId: "test-project",
    serviceAccount: account,
    fetchImpl,
  });

  const result = await services.auth.updateUser("user-1", { password: "new-secure-password" });

  assert.equal(updateRequest.url, "https://identitytoolkit.googleapis.com/v1/projects/test-project/accounts:update");
  assert.deepEqual(updateRequest.body, { localId: "user-1", password: "new-secure-password" });
  assert.deepEqual(result, {
    uid: "user-1",
    email: "teacher@example.test",
    displayName: "",
    disabled: false,
  });
  assert.equal(Object.prototype.hasOwnProperty.call(result, "password"), false);
});

test("identifies Auth IAM permission failures for actionable handling", async () => {
  const account = createServiceAccount();
  const fetchImpl = async (input) => {
    if (String(input) === "https://oauth2.googleapis.com/token") {
      return response({ access_token: "test-access-token", expires_in: 3600 });
    }
    return response({ error: { message: "INSUFFICIENT_PERMISSION" } }, 403);
  };
  const services = createFirebaseAdminServices({
    projectId: "test-project",
    serviceAccount: account,
    fetchImpl,
  });

  await assert.rejects(
    services.auth.getUser("existing-user"),
    (error) => error.code === "auth/insufficient-permission" && error.status === 403,
  );
});
