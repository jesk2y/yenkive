import { getSession } from "../_lib/auth.js";
import { methodNotAllowed, sendJson } from "../_lib/http.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return methodNotAllowed(res, ["GET"]);
  }

  const session = getSession(req);
  if (!session) {
    return sendJson(res, 200, { authenticated: false });
  }
  return sendJson(res, 200, { authenticated: true, id: session.id });
}
