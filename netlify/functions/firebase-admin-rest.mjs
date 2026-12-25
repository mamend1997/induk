import { randomUUID } from "node:crypto";
import { importPKCS8, SignJWT } from "jose";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FIRESTORE_API = "https://firestore.googleapis.com/v1";
const IDENTITY_API = "https://identitytoolkit.googleapis.com/v1";
const STORAGE_API = "https://storage.googleapis.com/storage/v1";
const SERVER_TIMESTAMP = Symbol("server-timestamp");
const DELETE_FIELD = Symbol("delete-field");

export const FieldValue = {
  serverTimestamp: () => SERVER_TIMESTAMP,
  delete: () => DELETE_FIELD,
};

export class FirebaseRestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

class TimestampValue {
  constructor(value) {
    this.value = new Date(value);
  }

  toDate() {
    return this.value;
  }

  toMillis() {
    return this.value.getTime();
  }

  toJSON() {
    return this.value.toISOString();
  }
}

let cachedAccessToken;

function normalizeGoogleError(status, payload, service = "firebase") {
  const message = payload?.error?.message || `Google API request failed (${status}).`;
  const normalized = message.toUpperCase();
  if (normalized.includes("EMAIL_EXISTS")) return new FirebaseRestError(409, "auth/email-already-exists", message);
  if (normalized.includes("INVALID_PASSWORD")) return new FirebaseRestError(400, "auth/invalid-password", message);
  if (normalized.includes("USER_NOT_FOUND")) return new FirebaseRestError(404, "auth/user-not-found", message);
  if (status === 403 || normalized.includes("INSUFFICIENT_PERMISSION") || normalized.includes("PERMISSION_DENIED")) {
    return new FirebaseRestError(403, `${service}/insufficient-permission`, message);
  }
  return new FirebaseRestError(status, payload?.error?.status || "firebase/rest-error", message);
}

async function responseJson(response) {
  try { return await response.json(); }
  catch { return {}; }
}

async function getAccessToken(serviceAccount, fetchImpl) {
  if (cachedAccessToken?.email === serviceAccount.client_email
    && Date.now() < cachedAccessToken.expiresAt) {
    return cachedAccessToken.value;
  }

  const now = Math.floor(Date.now() / 1000);
  const key = await importPKCS8(serviceAccount.private_key, "RS256");
  const assertion = await new SignJWT({
    scope: "https://www.googleapis.com/auth/cloud-platform",
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(serviceAccount.client_email)
    .setSubject(serviceAccount.client_email)
    .setAudience(GOOGLE_TOKEN_URL)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  let response;
  try {
    response = await fetchImpl(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    });
  } catch (error) {
    throw new FirebaseRestError(503, "auth/credential-fetch-failed", `Tidak dapat meminta token layanan Google: ${error.message}`);
  }
  const payload = await responseJson(response);
  if (!response.ok || typeof payload.access_token !== "string") {
    throw normalizeGoogleError(response.status, payload);
  }

  cachedAccessToken = {
    email: serviceAccount.client_email,
    value: payload.access_token,
    expiresAt: Date.now() + Math.max((Number(payload.expires_in) || 3600) - 60, 60) * 1000,
  };
  return cachedAccessToken.value;
}

function encodeValue(value) {
  if (value === null) return { nullValue: "NULL_VALUE" };
  if (value === SERVER_TIMESTAMP || value === DELETE_FIELD) {
    throw new TypeError("Field transforms must be encoded as write transforms.");
  }
  if (value instanceof TimestampValue) return { timestampValue: value.value.toISOString() };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "number") {
    return Number.isSafeInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === "object") {
    const fields = Object.fromEntries(Object.entries(value)
      .filter(([, child]) => child !== undefined)
      .map(([key, child]) => [key, encodeValue(child)]));
    return { mapValue: { fields } };
  }
  throw new TypeError(`Unsupported Firestore value: ${typeof value}`);
}

function decodeValue(value) {
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("stringValue" in value) return value.stringValue;
  if ("timestampValue" in value) return new TimestampValue(value.timestampValue);
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(decodeValue);
  if ("mapValue" in value) return decodeFields(value.mapValue.fields || {});
  return undefined;
}

function decodeFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

function encodedWrite(reference, data, { merge = false, create = false, update = false, updateTime } = {}) {
  const fields = {};
  const fieldPaths = [];
  const updateTransforms = [];
  for (const [key, value] of Object.entries(data)) {
    fieldPaths.push(key);
    if (value === DELETE_FIELD) continue;
    if (value === SERVER_TIMESTAMP) {
      updateTransforms.push({ fieldPath: key, setToServerValue: "REQUEST_TIME" });
      continue;
    }
    fields[key] = encodeValue(value);
  }

  const write = {
    update: { name: reference.name, fields },
  };
  if (merge || update) write.updateMask = { fieldPaths };
  if (updateTransforms.length) write.updateTransforms = updateTransforms;
  if (create) write.currentDocument = { exists: false };
  else if (update) write.currentDocument = updateTime
    ? { updateTime }
    : { exists: true };
  if (!Object.keys(fields).length && !fieldPaths.length && !updateTransforms.length) {
    throw new TypeError("Firestore writes must contain at least one field.");
  }
  return write;
}

export function createDocumentSetWrite(reference, data) {
  return encodedWrite(reference, data);
}

class DocumentSnapshot {
  constructor(reference, document) {
    this.ref = reference;
    this.id = reference.id;
    this.exists = Boolean(document);
    this.updateTime = document?.updateTime;
    this._data = document ? decodeFields(document.fields) : undefined;
  }

  data() {
    return this._data;
  }
}

class QuerySnapshot {
  constructor(docs) {
    this.docs = docs;
    this.empty = docs.length === 0;
    this.size = docs.length;
  }
}

class DocumentReference {
  constructor(database, collection, id) {
    this.database = database;
    this.collection = collection;
    this.id = id;
    this.name = `${database.resourcePrefix}/${collection}/${encodeURIComponent(id)}`;
    this.url = `${database.documentsPath}/${collection}/${encodeURIComponent(id)}`;
  }

  async get() {
    return this.database.getDocument(this);
  }

  async set(data, options = {}) {
    return this.database.commit([encodedWrite(this, data, { merge: options.merge === true })]);
  }

  async update(data) {
    return this.database.commit([encodedWrite(this, data, { update: true })]);
  }

  async delete() {
    return this.database.commit([{ delete: this.name }]);
  }
}

class Query {
  constructor(database, collection, filters = [], maxResults) {
    this.database = database;
    this.collection = collection;
    this.filters = filters;
    this.maxResults = maxResults;
  }

  where(field, operator, value) {
    if (operator !== "==" && operator !== "in") {
      throw new TypeError(`Unsupported Firestore query operator: ${operator}`);
    }
    if (operator === "in" && (!Array.isArray(value) || value.length === 0 || value.length > 30)) {
      throw new TypeError("Firestore 'in' queries require between 1 and 30 values.");
    }
    return new Query(this.database, this.collection, [...this.filters, { field, operator, value }], this.maxResults);
  }

  limit(value) {
    return new Query(this.database, this.collection, this.filters, value);
  }

  async get() {
    return this.database.getQuery(this);
  }
}

class CollectionReference extends Query {
  doc(id = randomUUID()) {
    return new DocumentReference(this.database, this.collection, id);
  }
}

class FirestoreRest {
  constructor(projectId, serviceAccount, fetchImpl) {
    this.projectId = projectId;
    this.serviceAccount = serviceAccount;
    this.fetchImpl = fetchImpl;
    this.resourcePrefix = `projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
    this.documentsPath = `${FIRESTORE_API}/${this.resourcePrefix}`;
  }

  collection(name) {
    return new CollectionReference(this, name);
  }

  async request(url, options = {}) {
    const accessToken = await getAccessToken(this.serviceAccount, this.fetchImpl);
    let response;
    try {
      response = await this.fetchImpl.call(globalThis, url, {
        ...options,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...options.headers,
        },
      });
    } catch (error) {
      throw new FirebaseRestError(503, "firebase/network-error", `Tidak dapat menghubungi Firebase: ${error.message}`);
    }
    const payload = response.status === 204 ? {} : await responseJson(response);
    if (!response.ok) throw normalizeGoogleError(response.status, payload, "firestore");
    return payload;
  }

  async getDocument(reference, transaction) {
    const url = new URL(reference.url);
    if (transaction) url.searchParams.set("transaction", transaction);
    let document;
    try { document = await this.request(url); }
    catch (error) {
      if (error.status === 404) return new DocumentSnapshot(reference);
      throw error;
    }
    return new DocumentSnapshot(reference, document);
  }

  async getQuery(query, transaction) {
    if (!query.filters.length && !transaction) {
      const docs = [];
      let pageToken = "";
      do {
        const url = new URL(`${this.documentsPath}/${query.collection}`);
        url.searchParams.set("pageSize", "1000");
        if (pageToken) url.searchParams.set("pageToken", pageToken);
        const result = await this.request(url);
        for (const document of result.documents || []) {
          const id = decodeURIComponent(document.name.split("/").pop());
          docs.push(new DocumentSnapshot(new DocumentReference(this, query.collection, id), document));
        }
        pageToken = result.nextPageToken || "";
      } while (pageToken && (!query.maxResults || docs.length < query.maxResults));
      return new QuerySnapshot(query.maxResults ? docs.slice(0, query.maxResults) : docs);
    }

    const structuredQuery = { from: [{ collectionId: query.collection }] };
    if (query.filters.length === 1) {
      const filter = query.filters[0];
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: filter.field },
          op: filter.operator === "in" ? "IN" : "EQUAL",
          value: encodeValue(filter.value),
        },
      };
    } else if (query.filters.length > 1) {
      structuredQuery.where = {
        compositeFilter: {
          op: "AND",
          filters: query.filters.map((filter) => ({
            fieldFilter: {
              field: { fieldPath: filter.field },
              op: filter.operator === "in" ? "IN" : "EQUAL",
              value: encodeValue(filter.value),
            },
          })),
        },
      };
    }
    if (query.maxResults) structuredQuery.limit = query.maxResults;
    const body = { structuredQuery };
    if (transaction) body.transaction = transaction;
    const result = await this.request(`${this.documentsPath}:runQuery`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    const docs = (Array.isArray(result) ? result : [])
      .filter((item) => item.document)
      .map((item) => {
        const document = item.document;
        const id = decodeURIComponent(document.name.split("/").pop());
        return new DocumentSnapshot(new DocumentReference(this, query.collection, id), document);
      });
    return new QuerySnapshot(docs);
  }

  async commit(writes, transaction) {
    const body = { writes };
    if (transaction) body.transaction = transaction;
    return this.request(`${this.documentsPath}:commit`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async runTransaction(callback) {
    const begin = await this.request(`${this.documentsPath}:beginTransaction`, {
      method: "POST",
      body: JSON.stringify({ options: { readWrite: {} } }),
    });
    const transaction = new FirestoreTransaction(this, begin.transaction);
    try {
      const result = await callback(transaction);
      await this.commit(transaction.writes, begin.transaction);
      return result;
    } catch (error) {
      try {
        await this.request(`${this.documentsPath}:rollback`, {
          method: "POST",
          body: JSON.stringify({ transaction: begin.transaction }),
        });
      } catch (rollbackError) {
        console.error("Firestore REST transaction rollback failed", rollbackError);
      }
      throw error;
    }
  }
}

class FirestoreTransaction {
  constructor(database, id) {
    this.database = database;
    this.id = id;
    this.writes = [];
    this.reads = new Map();
  }

  async get(reference) {
    const snapshot = reference instanceof DocumentReference
      ? await this.database.getDocument(reference, this.id)
      : await this.database.getQuery(reference, this.id);
    if (snapshot instanceof DocumentSnapshot) this.reads.set(reference.name, snapshot);
    return snapshot;
  }

  set(reference, data, options = {}) {
    this.writes.push(encodedWrite(reference, data, { merge: options.merge === true }));
  }

  create(reference, data) {
    this.writes.push(encodedWrite(reference, data, { create: true }));
  }

  update(reference, data) {
    const previous = this.reads.get(reference.name);
    this.writes.push(encodedWrite(reference, data, {
      update: true,
      updateTime: previous?.updateTime,
    }));
  }

  delete(reference) {
    this.writes.push({ delete: reference.name });
  }
}

class FirebaseAuthRest {
  constructor(projectId, serviceAccount, fetchImpl) {
    this.projectId = projectId;
    this.serviceAccount = serviceAccount;
    this.fetchImpl = fetchImpl;
  }

  async request(action, body) {
    const token = await getAccessToken(this.serviceAccount, this.fetchImpl);
    const apiKey = process.env.VITE_FIREBASE_API_KEY;
    const isSignUp = action === "signUp";
    if (isSignUp && !apiKey) {
      throw new FirebaseRestError(503, "auth/api-key-not-configured", "VITE_FIREBASE_API_KEY belum diatur untuk pengelolaan pengguna.");
    }
    const url = isSignUp
      ? `${IDENTITY_API}/accounts:signUp?key=${encodeURIComponent(apiKey)}`
      : `${IDENTITY_API}/projects/${encodeURIComponent(this.projectId)}/accounts:${action}`;
    let response;
    try {
      response = await this.fetchImpl.call(globalThis, url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(isSignUp ? { ...body, targetProjectId: this.projectId } : body),
      });
    } catch (error) {
      throw new FirebaseRestError(503, "auth/network-error", `Tidak dapat menghubungi Firebase Authentication: ${error.message}`);
    }
    const payload = await responseJson(response);
    if (!response.ok) throw normalizeGoogleError(response.status, payload, "auth");
    return payload;
  }

  async getUser(uid) {
    const result = await this.request("lookup", { localId: [uid] });
    const user = result.users?.[0];
    if (!user) throw new FirebaseRestError(404, "auth/user-not-found", "Firebase Authentication user not found.");
    return {
      uid: user.localId,
      email: user.email || "",
      displayName: user.displayName || "",
      disabled: user.disabled === true,
    };
  }

  async createUser({ email, password, displayName, disabled }) {
    const result = await this.request("signUp", {
      email,
      password,
      displayName,
      disabled,
      returnSecureToken: false,
    });
    return {
      uid: result.localId,
      email: result.email || email,
      displayName: result.displayName || displayName,
      disabled: result.disabled === true || disabled === true,
    };
  }

  async updateUser(uid, changes) {
    const result = await this.request("update", {
      localId: uid,
      ...(changes.email !== undefined ? { email: changes.email } : {}),
      ...(changes.password !== undefined ? { password: changes.password } : {}),
      ...(changes.displayName !== undefined ? { displayName: changes.displayName } : {}),
      ...(changes.disabled !== undefined ? { disableUser: changes.disabled } : {}),
    });
    const user = result.users?.[0];
    return {
      uid: user?.localId || uid,
      email: user?.email || changes.email || "",
      displayName: user?.displayName || changes.displayName || "",
      disabled: user?.disabled === true,
    };
  }

  async deleteUser(uid) {
    await this.request("delete", { localId: uid });
  }
}

export function createFirebaseAdminServices({
  projectId,
  serviceAccount,
  fetchImpl = fetch,
}) {
  const db = new FirestoreRest(projectId, serviceAccount, fetchImpl);
  const auth = new FirebaseAuthRest(projectId, serviceAccount, fetchImpl);
  return {
    db,
    auth,
    async deleteStorageObject(bucket, objectPath) {
      const token = await getAccessToken(serviceAccount, fetchImpl);
      const url = `${STORAGE_API}/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}`;
      let response;
      try {
        response = await fetchImpl(url, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch (error) {
        throw new FirebaseRestError(503, "storage/network-error", `Tidak dapat menghubungi Google Cloud Storage: ${error.message}`);
      }
      if (response.status === 404) return;
      if (!response.ok) throw normalizeGoogleError(response.status, await responseJson(response));
    },
  };
}
