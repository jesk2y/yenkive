import crypto from "node:crypto";
import { sendJson } from "./http.js";

const COOKIE_NAME = "yenkive_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const LOCAL_DEV_ID = "yenkive";
const LOCAL_DEV_PASSWORD = "123123";

function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest();
}

function safeEqual(a, b) {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

function nowInSeconds() {
  return Math.floor(Date.now() / 1000);
}

export function getAuthConfig() {
  const isLocalFallback = process.env.LOCAL_DEV_FALLBACK === "1";
  const adminId =
    (process.env.ADMIN_ID || "").trim() || (isLocalFallback ? LOCAL_DEV_ID : "");
  const adminPassword =
    process.env.ADMIN_PASSWORD || (isLocalFallback ? LOCAL_DEV_PASSWORD : "");

  const configured = Boolean(adminId && adminPassword);
  const derivedSecret = crypto
    .createHash("sha256")
    .update(`yenkive-fallback-secret:${adminId}:${adminPassword}`)
    .digest("hex");
  const secret = process.env.AUTH_SECRET || (configured ? derivedSecret : "");

  return { adminId, adminPassword, secret, configured };
}

export function verifyCredentials(inputId, inputPassword) {
  const cfg = getAuthConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      status: 503,
      error:
        "서버에 관리자 계정 환경변수(ADMIN_ID, ADMIN_PASSWORD)가 설정되지 않았습니다.",
    };
  }

  const idMatch = safeEqual(String(inputId || "").trim(), cfg.adminId);
  const pwMatch = safeEqual(String(inputPassword || ""), cfg.adminPassword);
  if (!idMatch || !pwMatch) {
    return {
      ok: false,
      status: 401,
      error: "아이디 또는 비밀번호가 올바르지 않습니다.",
    };
  }
  return { ok: true, id: cfg.adminId };
}

function signPayload(payloadB64, secret) {
  return crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

export function createSessionToken(id) {
  const { secret } = getAuthConfig();
  if (!secret) {
    throw new Error("AUTH_SECRET가 설정되지 않았습니다.");
  }
  const iat = nowInSeconds();
  const payload = { sub: String(id), iat, exp: iat + SESSION_TTL_SECONDS };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  return `${payloadB64}.${signPayload(payloadB64, secret)}`;
}

function parseCookies(cookieHeader) {
  const cookies = {};
  for (const part of String(cookieHeader || "").split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key) cookies[key] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return cookies;
}

function decodeSessionPayload(token, secret) {
  const [payloadB64, sig] = String(token || "").split(".");
  if (!payloadB64 || !sig) return null;
  if (!safeEqual(sig, signPayload(payloadB64, secret))) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    );
    const isValid = payload?.sub && payload?.exp && payload.exp >= nowInSeconds();
    return isValid ? payload : null;
  } catch {
    return null;
  }
}

export function getSession(req) {
  const { secret } = getAuthConfig();
  if (!secret) return null;

  const token = parseCookies(req.headers?.cookie)[COOKIE_NAME];
  const payload = decodeSessionPayload(token, secret);
  return payload ? { authenticated: true, id: payload.sub } : null;
}

function isSecureRequest(req) {
  if (process.env.VERCEL === "1") return true;
  const proto = String(req.headers?.["x-forwarded-proto"] || "").toLowerCase();
  return proto === "https";
}

function buildCookie(value, maxAge, req) {
  const parts = [
    `${COOKIE_NAME}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (isSecureRequest(req)) parts.push("Secure");
  return parts.join("; ");
}

export function buildSessionCookie(token, req) {
  return buildCookie(encodeURIComponent(token), SESSION_TTL_SECONDS, req);
}

export function buildClearSessionCookie(req) {
  return buildCookie("", 0, req);
}

export function requireAdmin(req, res) {
  const session = getSession(req);
  if (!session) {
    sendJson(res, 401, { error: "관리자 로그인이 필요합니다." });
    return null;
  }
  return session;
}
