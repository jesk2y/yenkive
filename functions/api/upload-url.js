import { requireAdmin } from "../../functions-lib/auth.js";
import {
  jsonResponse,
  methodNotAllowed,
  readJsonBody,
} from "../../functions-lib/http.js";
import { createPresignedUpload } from "../../functions-lib/r2.js";

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method !== "POST") {
    return methodNotAllowed(["POST"]);
  }

  const auth = requireAdmin(request, env);
  if (auth.response) return auth.response;

  try {
    const body = await readJsonBody(request);
    const filename = String(body?.filename || "file");
    const contentType = String(body?.contentType || "").trim();

    const result = await createPresignedUpload({ filename, contentType, env });
    return jsonResponse(200, result);
  } catch (err) {
    console.error("[functions/api/upload-url] error:", err);
    return jsonResponse(err?.statusCode || 500, {
      error: err?.message || "업로드 URL 생성 중 오류가 발생했습니다.",
    });
  }
}
