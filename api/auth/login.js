import {
  buildSessionCookie,
  createSessionToken,
  verifyCredentials,
} from "../_lib/auth.js";
import { methodNotAllowed, readJsonBody, sendJson } from "../_lib/http.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return methodNotAllowed(res, ["POST"]);
  }

  try {
    const body = await readJsonBody(req);
    const result = verifyCredentials(body?.id, body?.password);
    if (!result.ok) {
      return sendJson(res, result.status, { error: result.error });
    }

    const token = createSessionToken(result.id);
    return sendJson(
      res,
      200,
      { authenticated: true, id: result.id },
      { "Set-Cookie": buildSessionCookie(token, req) }
    );
  } catch (err) {
    console.error("[auth/login] error:", err);
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || "로그인 처리 중 오류가 발생했습니다.",
    });
  }
}
