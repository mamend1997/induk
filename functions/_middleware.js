import { createFirebaseAdminServices } from "../netlify/functions/firebase-admin-rest.mjs";

const SCHOOL_IDENTITY_COLLECTION = "konfigurasi";
const SCHOOL_IDENTITY_DOCUMENT = "identitasSekolah";
const CACHE_DURATION_MS = 30_000;

let cachedSchoolName = "";
let cachedUntil = 0;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[character]));
}

export function applySchoolMetadata(html, schoolName) {
  const name = String(schoolName || "").trim();
  if (!name) return html;
  const description = escapeHtml(`Buku Induk Digital ${name}`);
  return html
    .replace(/<meta name="description" content="[^"]*"\s*\/?>/i, `<meta name="description" content="${description}">`)
    .replace(/<meta property="og:description" content="[^"]*"\s*\/?>/i, `<meta property="og:description" content="${description}">`)
    .replace(/<meta name="twitter:description" content="[^"]*"\s*\/?>/i, `<meta name="twitter:description" content="${description}">`);
}

async function readSchoolName(env) {
  if (cachedUntil > Date.now()) return cachedSchoolName;
  const rawAccount = env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawAccount) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON belum diatur.");

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(rawAccount);
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON bukan JSON yang valid.");
  }

  const projectId = env.VITE_FIREBASE_PROJECT_ID || serviceAccount.project_id;
  if (!projectId || !serviceAccount.client_email || !serviceAccount.private_key
    || (serviceAccount.project_id && serviceAccount.project_id !== projectId)) {
    throw new Error("Konfigurasi service account untuk metadata sekolah tidak valid.");
  }

  const { db } = createFirebaseAdminServices({ projectId, serviceAccount });
  const snapshot = await db.collection(SCHOOL_IDENTITY_COLLECTION).doc(SCHOOL_IDENTITY_DOCUMENT).get();
  cachedSchoolName = snapshot.data()?.namaSekolah?.trim() || "";
  cachedUntil = Date.now() + CACHE_DURATION_MS;
  return cachedSchoolName;
}

export async function onRequest(context) {
  const response = await context.next();
  if (!response.headers.get("content-type")?.toLowerCase().includes("text/html")) return response;

  try {
    const schoolName = await readSchoolName(context.env);
    if (!schoolName) return response;

    const html = applySchoolMetadata(await response.text(), schoolName);
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    headers.delete("content-encoding");
    headers.delete("etag");
    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch (error) {
    console.error("Metadata pratinjau sekolah tidak dapat dimuat:", error);
    return response;
  }
}
