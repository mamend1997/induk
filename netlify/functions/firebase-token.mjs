import { decodeProtectedHeader, importX509, jwtVerify } from "jose";

const CERTIFICATES_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const DEFAULT_CERTIFICATE_TTL_MS = 5 * 60 * 1000;
const MAX_CERTIFICATE_TTL_MS = 60 * 60 * 1000;

export class FirebaseTokenVerificationError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let cachedCertificates;
let certificatesExpireAt = 0;

async function getCertificates(fetchImpl, forceRefresh = false) {
  if (!forceRefresh && cachedCertificates && Date.now() < certificatesExpireAt) {
    return cachedCertificates;
  }

  let response;
  try {
    response = await fetchImpl(CERTIFICATES_URL, {
      headers: { Accept: "application/json" },
    });
  } catch (error) {
    throw new FirebaseTokenVerificationError(
      503,
      "auth/certificate-fetch-failed",
      `Tidak dapat mengambil sertifikat Firebase: ${error.message}`,
    );
  }
  if (!response.ok) {
    throw new FirebaseTokenVerificationError(
      503,
      "auth/certificate-fetch-failed",
      `Pengambilan sertifikat Firebase gagal (HTTP ${response.status}).`,
    );
  }

  let certificates;
  try { certificates = await response.json(); }
  catch {
    throw new FirebaseTokenVerificationError(503, "auth/invalid-certificate-response", "Respons sertifikat Firebase tidak valid.");
  }
  if (!certificates || typeof certificates !== "object" || Array.isArray(certificates)) {
    throw new FirebaseTokenVerificationError(503, "auth/invalid-certificate-response", "Respons sertifikat Firebase tidak valid.");
  }

  const maxAge = /(?:^|,)\s*max-age=(\d+)/i.exec(response.headers.get("cache-control") || "");
  const ttl = maxAge
    ? Math.min(Number(maxAge[1]) * 1000, MAX_CERTIFICATE_TTL_MS)
    : DEFAULT_CERTIFICATE_TTL_MS;
  cachedCertificates = certificates;
  certificatesExpireAt = Date.now() + Math.max(ttl, 1000);
  return cachedCertificates;
}

function invalidToken(message = "Token Firebase tidak valid.") {
  return new FirebaseTokenVerificationError(401, "auth/invalid-id-token", message);
}

export async function verifyFirebaseIdToken(token, projectId, fetchImpl = fetch) {
  if (typeof token !== "string" || token.length > 20000 || !projectId) {
    throw invalidToken();
  }

  let header;
  try { header = decodeProtectedHeader(token); }
  catch { throw invalidToken(); }
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    throw invalidToken("Header token Firebase tidak valid.");
  }

  let certificates = await getCertificates(fetchImpl);
  if (!certificates[header.kid]) certificates = await getCertificates(fetchImpl, true);
  const certificate = certificates[header.kid];
  if (typeof certificate !== "string") throw invalidToken("Kunci penandatangan token Firebase tidak dikenal.");

  try {
    const publicKey = await importX509(certificate, "RS256");
    const { payload } = await jwtVerify(token, publicKey, {
      algorithms: ["RS256"],
      audience: projectId,
      issuer: `https://securetoken.google.com/${projectId}`,
      requiredClaims: ["exp", "iat", "auth_time", "sub"],
      clockTolerance: 5,
    });
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 128
      || typeof payload.iat !== "number" || payload.iat > now + 60
      || typeof payload.auth_time !== "number" || payload.auth_time > now + 60) {
      throw invalidToken();
    }
    return { uid: payload.sub };
  } catch (error) {
    if (error instanceof FirebaseTokenVerificationError) throw error;
    if (error?.code === "ERR_JWT_EXPIRED") {
      throw new FirebaseTokenVerificationError(401, "auth/id-token-expired", "Sesi Firebase sudah berakhir.");
    }
    throw invalidToken();
  }
}
