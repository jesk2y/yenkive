import { safeEqual } from "../../functions-lib/auth.js";
import { getItem } from "../../functions-lib/db.js";
import {
  jsonResponse,
  methodNotAllowed,
  readJsonBody,
} from "../../functions-lib/http.js";

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method !== "POST") {
    return methodNotAllowed(["POST"]);
  }

  try {
    const body = await readJsonBody(request);
    const id = String(body?.id || "").trim();
    const password = String(body?.password || "").trim();

    if (!id) {
      return jsonResponse(400, { error: "영상 ID가 필요합니다." });
    }

    const doc = await getItem(id, env);
    if (!doc) {
      return jsonResponse(404, { error: "항목을 찾을 수 없습니다." });
    }

    const d = doc.data || {};
    if (d.isSecret) {
      const expected = String(d.secretPassword || "").trim();
      if (!password || !expected || !safeEqual(password, expected)) {
        return jsonResponse(401, { error: "비밀번호가 올바르지 않습니다." });
      }
    }

    return jsonResponse(200, {
      ok: true,
      videoUrl: d.videoUrl || "",
      mediaItems: Array.isArray(d.mediaItems) ? d.mediaItems : undefined,
    });
  } catch (err) {
    console.error("[functions/api/verify-video] error:", err);
    return jsonResponse(err?.statusCode || 500, {
      error: err?.message || "비밀번호 확인 중 오류가 발생했습니다.",
    });
  }
}
