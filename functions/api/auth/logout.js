import { buildClearSessionCookie } from "../../../functions-lib/auth.js";
import { jsonResponse, methodNotAllowed } from "../../../functions-lib/http.js";

export async function onRequest(context) {
  const { request } = context;

  if (request.method !== "POST") {
    return methodNotAllowed(["POST"]);
  }

  return jsonResponse(
    200,
    { ok: true },
    { "Set-Cookie": buildClearSessionCookie(request) }
  );
}
