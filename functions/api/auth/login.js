import {
  buildSessionCookie,
  createSessionToken,
  verifyCredentials,
} from "../../../functions-lib/auth.js";
import {
  jsonResponse,
  methodNotAllowed,
  readJsonBody,
} from "../../../functions-lib/http.js";
import {
  checkRateLimit,
  clearRateLimit,
  getClientIp,
  recordRateLimitFailure,
} from "../../../functions-lib/rate-limit.js";

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method !== "POST") {
    return methodNotAllowed(["POST"]);
  }

  const rateKey = `login:${getClientIp(request)}`;
  const limit = checkRateLimit(rateKey);
  if (!limit.allowed) {
    return jsonResponse(
      429,
      { error: "로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요." },
      { "Retry-After": String(limit.retryAfterSec) }
    );
  }

  try {
    const body = await readJsonBody(request);
    const result = verifyCredentials(body?.id, body?.password, env);
    if (!result.ok) {
      if (result.status === 401) {
        recordRateLimitFailure(rateKey);
      }
      return jsonResponse(result.status, { error: result.error });
    }

    clearRateLimit(rateKey);
    const token = createSessionToken(result.id, env);
    return jsonResponse(
      200,
      { authenticated: true, id: result.id },
      { "Set-Cookie": buildSessionCookie(token, request) }
    );
  } catch (err) {
    console.error("[functions/api/auth/login] error:", err);
    return jsonResponse(err?.statusCode || 500, {
      error: err?.message || "로그인 처리 중 오류가 발생했습니다.",
    });
  }
}
