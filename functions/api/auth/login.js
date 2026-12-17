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

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method !== "POST") {
    return methodNotAllowed(["POST"]);
  }

  try {
    const body = await readJsonBody(request);
    const result = verifyCredentials(body?.id, body?.password, env);
    if (!result.ok) {
      return jsonResponse(result.status, { error: result.error });
    }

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
