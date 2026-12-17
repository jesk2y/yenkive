import { getSession } from "../../../functions-lib/auth.js";
import { jsonResponse, methodNotAllowed } from "../../../functions-lib/http.js";

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method !== "GET") {
    return methodNotAllowed(["GET"]);
  }

  const session = getSession(request, env);
  if (!session) {
    return jsonResponse(200, { authenticated: false });
  }
  return jsonResponse(200, { authenticated: true, id: session.id });
}
