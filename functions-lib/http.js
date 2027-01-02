export function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function getQueryParams(request) {
  return new URL(request.url).searchParams;
}

export function jsonResponse(status, payload, extraHeaders = {}) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  for (const [key, value] of Object.entries(extraHeaders)) {
    if (value !== undefined && value !== null) {
      headers.set(key, String(value));
    }
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

export async function readJsonBody(request, maxBytes = 2 * 1024 * 1024) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > maxBytes) {
    throw createHttpError(413, "요청 데이터가 너무 큽니다.");
  }

  const raw = (await request.text()).trim();
  if (!raw) return {};

  const byteLength = new TextEncoder().encode(raw).length;
  if (byteLength > maxBytes) {
    throw createHttpError(413, "요청 데이터가 너무 큽니다.");
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw createHttpError(400, "올바른 JSON 형식이 아닙니다.");
  }
}

export function methodNotAllowed(allowedMethods) {
  return jsonResponse(
    405,
    {
      error: `허용되지 않은 HTTP 메서드입니다. (${allowedMethods.join(", ")})`,
    },
    { Allow: allowedMethods.join(", ") }
  );
}
