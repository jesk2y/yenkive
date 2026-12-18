import { requireAdmin } from "./_lib/auth.js";
import { methodNotAllowed, readJsonBody, sendJson } from "./_lib/http.js";
import {
  MEDIA_CACHE_CONTROL,
  buildMediaKey,
  createPresignedUpload,
  isR2Configured,
  validateContentType,
} from "./_lib/r2.js";

function shouldUseLocalStorage() {
  return process.env.LOCAL_DEV_FALLBACK === "1" && !isR2Configured();
}

function createLocalUpload(filename, contentType) {
  const mime = validateContentType(contentType);
  const key = buildMediaKey(filename, mime);
  return {
    uploadUrl: `/api/local-upload?key=${encodeURIComponent(key)}`,
    publicUrl: `/r2-upload/${key}`,
    key,
    contentType: mime,
    cacheControl: MEDIA_CACHE_CONTROL,
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return methodNotAllowed(res, ["POST"]);
  }
  if (!requireAdmin(req, res)) return;

  try {
    const body = await readJsonBody(req);
    const filename = String(body?.filename || "file");
    const contentType = String(body?.contentType || "").trim();

    const result = shouldUseLocalStorage()
      ? createLocalUpload(filename, contentType)
      : await createPresignedUpload({ filename, contentType });
    return sendJson(res, 200, result);
  } catch (err) {
    console.error("[api/upload-url] error:", err);
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || "업로드 URL 생성 중 오류가 발생했습니다.",
    });
  }
}
