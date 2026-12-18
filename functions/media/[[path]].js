const ALLOWED_PREFIXES = ["uploads/"];
const MAX_CACHE_BYTES = 50 * 1024 * 1024; // 50 MB

const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const REVALIDATE_CACHE_CONTROL = "public, max-age=3600, must-revalidate";

const MIME_BY_EXT = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  flac: "audio/flac",
  opus: "audio/opus",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  json: "application/json",
  txt: "text/plain; charset=utf-8",
};

function withSecurityHeaders(headers, { cacheStatus, isRange }) {
  const next = new Headers(headers);
  next.set("X-Content-Type-Options", "nosniff");
  if (cacheStatus) {
    next.set("X-Cache", cacheStatus);
  }
  if (isRange !== undefined) {
    next.set("X-Cache-Range", isRange ? "1" : "0");
  }
  return next;
}

function errorResponse(status, message, extraHeaders = {}, meta = {}) {
  const headers = withSecurityHeaders(
    {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
    meta
  );
  return new Response(message, { status, headers });
}

export function resolveMediaKey(requestUrl, paramsPath) {
  let rawPath = "";
  if (Array.isArray(paramsPath)) {
    rawPath = paramsPath.join("/");
  } else if (typeof paramsPath === "string" && paramsPath.length > 0) {
    rawPath = paramsPath;
  } else {
    const pathname = new URL(requestUrl).pathname;
    rawPath = pathname.replace(/^\/media\/?/, "");
  }

  if (!rawPath) {
    return { ok: false, status: 400, message: "Missing media key" };
  }

  if (rawPath.includes("\\") || rawPath.includes("\0")) {
    return { ok: false, status: 403, message: "Forbidden media path" };
  }

  const rawSegments = rawPath.split("/");
  const decodedSegments = [];
  for (const seg of rawSegments) {
    if (!seg) {
      return { ok: false, status: 400, message: "Invalid empty path segment" };
    }
    let decoded;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      return { ok: false, status: 400, message: "Malformed URL encoding" };
    }
    if (
      !decoded ||
      decoded === "." ||
      decoded === ".." ||
      decoded.includes("/") ||
      decoded.includes("\\") ||
      decoded.includes("\0")
    ) {
      return { ok: false, status: 403, message: "Forbidden media path" };
    }
    decodedSegments.push(decoded);
  }

  const key = decodedSegments.join("/");
  const isAllowed = ALLOWED_PREFIXES.some((prefix) => key.startsWith(prefix));
  if (!isAllowed || key.endsWith("/")) {
    return { ok: false, status: 403, message: "Forbidden media prefix" };
  }

  return { ok: true, key };
}

export function resolveContentType(key, r2HttpMetadata) {
  const metaType = String(r2HttpMetadata?.contentType || "").trim();
  if (metaType) return metaType;
  const ext = String(key || "")
    .toLowerCase()
    .match(/\.([a-z0-9]{1,8})$/)?.[1];
  return (ext && MIME_BY_EXT[ext]) || "application/octet-stream";
}

export function resolveCacheControl(key) {
  const filename = String(key || "").split("/").pop() || "";
  const stem = filename.replace(/\.[^.]+$/, "");
  const hasHexHash = /(?:^|[^0-9a-f])[0-9a-f]{8,}(?:[^0-9a-f]|$)/i.test(stem);
  const hasTimestamp = /\d{10,}/.test(stem);
  return hasHexHash || hasTimestamp
    ? IMMUTABLE_CACHE_CONTROL
    : REVALIDATE_CACHE_CONTROL;
}

export function formatEtag(r2Object) {
  if (!r2Object) return null;
  if (r2Object.httpEtag) return r2Object.httpEtag;
  if (r2Object.etag) {
    const clean = String(r2Object.etag).replace(/^"+|"+$/g, "");
    return `"${clean}"`;
  }
  return null;
}

export function isIfNoneMatchSatisfied(ifNoneMatchHeader, etag) {
  if (!ifNoneMatchHeader || !etag) return false;
  const raw = String(ifNoneMatchHeader).trim();
  if (raw === "*") return true;
  const normalize = (val) => val.trim().replace(/^W\//i, "");
  const target = normalize(etag);
  return raw.split(",").some((candidate) => normalize(candidate) === target);
}

export function parseRangeHeader(rangeHeader, totalSize) {
  if (!rangeHeader) return { kind: "none" };
  if (!Number.isFinite(totalSize) || totalSize <= 0) {
    return { kind: "invalid" };
  }

  const match = /^bytes=([0-9]*)-([0-9]*)$/i.exec(String(rangeHeader).trim());
  if (!match) {
    return { kind: "invalid" };
  }

  const [, startStr, endStr] = match;
  if (startStr === "" && endStr === "") {
    return { kind: "invalid" };
  }

  if (startStr === "") {
    // Suffix byte range: bytes=-n
    const suffixLen = Number(endStr);
    if (!Number.isSafeInteger(suffixLen) || suffixLen <= 0) {
      return { kind: "invalid" };
    }
    const start = Math.max(0, totalSize - suffixLen);
    const end = totalSize - 1;
    return { kind: "valid", start, end };
  }

  const start = Number(startStr);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) {
    return { kind: "invalid" };
  }

  if (endStr === "") {
    // Open-ended byte range: bytes=a-
    return { kind: "valid", start, end: totalSize - 1 };
  }

  const endRaw = Number(endStr);
  if (!Number.isSafeInteger(endRaw) || endRaw < start) {
    return { kind: "invalid" };
  }

  return {
    kind: "valid",
    start,
    end: Math.min(endRaw, totalSize - 1),
  };
}

function buildNormalizedCacheKey(requestUrl) {
  const url = new URL(requestUrl);
  url.search = "";
  url.hash = "";
  return new Request(url.toString(), { method: "GET" });
}

function getCacheStore(env) {
  if (env?.MEDIA_CACHE) return env.MEDIA_CACHE;
  if (typeof caches !== "undefined" && caches?.default) return caches.default;
  return null;
}

function scheduleWaitUntil(context, promise) {
  if (typeof context?.waitUntil === "function") {
    context.waitUntil(promise);
  }
}

function buildObjectHeaders({ contentType, cacheControl, etag, contentLength }) {
  const headers = new Headers();
  headers.set("Content-Type", contentType);
  headers.set("Cache-Control", cacheControl);
  headers.set("Accept-Ranges", "bytes");
  headers.set("X-Content-Type-Options", "nosniff");
  if (etag) {
    headers.set("ETag", etag);
  }
  if (Number.isFinite(contentLength) && contentLength >= 0) {
    headers.set("Content-Length", String(contentLength));
  }
  return headers;
}

function notModifiedResponse({ etag, cacheControl, cacheStatus, isRange }) {
  const headers = new Headers();
  if (etag) headers.set("ETag", etag);
  headers.set("Cache-Control", cacheControl);
  headers.set("Accept-Ranges", "bytes");
  return new Response(null, {
    status: 304,
    headers: withSecurityHeaders(headers, { cacheStatus, isRange }),
  });
}

function rangeNotSatisfiableResponse(totalSize, { cacheStatus, isRange }) {
  const sizeStr = Number.isFinite(totalSize) && totalSize >= 0 ? String(totalSize) : "*";
  return errorResponse(
    416,
    "Range Not Satisfiable",
    {
      "Content-Range": `bytes */${sizeStr}`,
      "Accept-Ranges": "bytes",
    },
    { cacheStatus, isRange }
  );
}

async function cacheFullObjectInBackground(bucket, key, cache, cacheKey) {
  try {
    const fullObj = await bucket.get(key);
    if (!fullObj || !fullObj.body) return;
    if (!Number.isFinite(fullObj.size) || fullObj.size <= 0 || fullObj.size > MAX_CACHE_BYTES) {
      return;
    }
    const headers = buildObjectHeaders({
      contentType: resolveContentType(key, fullObj.httpMetadata),
      cacheControl: resolveCacheControl(key),
      etag: formatEtag(fullObj),
      contentLength: fullObj.size,
    });
    const fullRes = new Response(fullObj.body, { status: 200, headers });
    await cache.put(cacheKey, fullRes);
  } catch {
    // Cache write failures must never affect media streaming
  }
}

async function handleCacheHit(cachedRes, { request, method, rangeHeader }) {
  const isRange = Boolean(rangeHeader);
  const etag = cachedRes.headers.get("ETag");
  const cacheControl = cachedRes.headers.get("Cache-Control") || REVALIDATE_CACHE_CONTROL;

  if (isIfNoneMatchSatisfied(request.headers.get("If-None-Match"), etag)) {
    return notModifiedResponse({
      etag,
      cacheControl,
      cacheStatus: "HIT",
      isRange,
    });
  }

  if (method === "HEAD") {
    const headers = withSecurityHeaders(cachedRes.headers, {
      cacheStatus: "HIT",
      isRange: false,
    });
    headers.set("Accept-Ranges", "bytes");
    return new Response(null, { status: 200, headers });
  }

  if (!rangeHeader) {
    const headers = withSecurityHeaders(cachedRes.headers, {
      cacheStatus: "HIT",
      isRange: false,
    });
    headers.set("Accept-Ranges", "bytes");
    return new Response(cachedRes.body, { status: 200, headers });
  }

  const contentLengthRaw = cachedRes.headers.get("Content-Length");
  let totalSize = contentLengthRaw !== null ? Number(contentLengthRaw) : NaN;
  let fullBuffer = null;

  if (!Number.isFinite(totalSize)) {
    fullBuffer = await cachedRes.arrayBuffer();
    totalSize = fullBuffer.byteLength;
  }

  const parsed = parseRangeHeader(rangeHeader, totalSize);
  if (parsed.kind === "invalid") {
    return rangeNotSatisfiableResponse(totalSize, {
      cacheStatus: "HIT",
      isRange: true,
    });
  }

  if (!fullBuffer) {
    fullBuffer = await cachedRes.arrayBuffer();
  }

  const slice = fullBuffer.slice(parsed.start, parsed.end + 1);
  const headers = withSecurityHeaders(cachedRes.headers, {
    cacheStatus: "HIT",
    isRange: true,
  });
  headers.set("Accept-Ranges", "bytes");
  headers.set("Content-Range", `bytes ${parsed.start}-${parsed.end}/${totalSize}`);
  headers.set("Content-Length", String(slice.byteLength));

  return new Response(slice, { status: 206, headers });
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const method = String(request.method || "GET").toUpperCase();

  if (method !== "GET" && method !== "HEAD") {
    return errorResponse(405, "Method Not Allowed", {
      Allow: "GET, HEAD",
    });
  }

  const resolved = resolveMediaKey(request.url, params?.path);
  if (!resolved.ok) {
    return errorResponse(resolved.status, resolved.message);
  }
  const key = resolved.key;

  const bucket = env?.MEDIA_BUCKET;
  if (!bucket) {
    return errorResponse(503, "Media bucket binding is not configured");
  }

  const rangeHeader = request.headers.get("Range");
  const isRange = Boolean(rangeHeader);
  const cache = getCacheStore(env);
  const cacheKey = buildNormalizedCacheKey(request.url);

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached && cached.status === 200) {
        return await handleCacheHit(cached, { request, method, rangeHeader });
      }
    } catch {
      // Ignore cache lookup failure and fall back to R2
    }
  }

  if (method === "HEAD") {
    const headObj = await bucket.head(key);
    if (!headObj) {
      return errorResponse(404, "Not Found", {}, { cacheStatus: "MISS", isRange: false });
    }
    const etag = formatEtag(headObj);
    const cacheControl = resolveCacheControl(key);
    if (isIfNoneMatchSatisfied(request.headers.get("If-None-Match"), etag)) {
      return notModifiedResponse({
        etag,
        cacheControl,
        cacheStatus: "MISS",
        isRange: false,
      });
    }
    const headers = withSecurityHeaders(
      buildObjectHeaders({
        contentType: resolveContentType(key, headObj.httpMetadata),
        cacheControl,
        etag,
        contentLength: headObj.size,
      }),
      { cacheStatus: "MISS", isRange: false }
    );
    return new Response(null, { status: 200, headers });
  }

  if (isRange) {
    const headObj = await bucket.head(key);
    if (!headObj) {
      return errorResponse(404, "Not Found", {}, { cacheStatus: "MISS", isRange: true });
    }

    const etag = formatEtag(headObj);
    const cacheControl = resolveCacheControl(key);
    if (isIfNoneMatchSatisfied(request.headers.get("If-None-Match"), etag)) {
      return notModifiedResponse({
        etag,
        cacheControl,
        cacheStatus: "MISS",
        isRange: true,
      });
    }

    const parsed = parseRangeHeader(rangeHeader, headObj.size);
    if (parsed.kind === "invalid") {
      return rangeNotSatisfiableResponse(headObj.size, {
        cacheStatus: "MISS",
        isRange: true,
      });
    }

    const length = parsed.end - parsed.start + 1;
    const rangeObj = await bucket.get(key, {
      range: { offset: parsed.start, length },
    });
    if (!rangeObj) {
      return errorResponse(404, "Not Found", {}, { cacheStatus: "MISS", isRange: true });
    }

    const headers = withSecurityHeaders(
      buildObjectHeaders({
        contentType: resolveContentType(key, rangeObj.httpMetadata || headObj.httpMetadata),
        cacheControl,
        etag: formatEtag(rangeObj) || etag,
        contentLength: length,
      }),
      { cacheStatus: "MISS", isRange: true }
    );
    headers.set("Content-Range", `bytes ${parsed.start}-${parsed.end}/${headObj.size}`);

    if (cache && headObj.size > 0 && headObj.size <= MAX_CACHE_BYTES) {
      scheduleWaitUntil(context, cacheFullObjectInBackground(bucket, key, cache, cacheKey));
    }

    return new Response(rangeObj.body, { status: 206, headers });
  }

  const r2Obj = await bucket.get(key);
  if (!r2Obj) {
    return errorResponse(404, "Not Found", {}, { cacheStatus: "MISS", isRange: false });
  }

  const etag = formatEtag(r2Obj);
  const cacheControl = resolveCacheControl(key);
  if (isIfNoneMatchSatisfied(request.headers.get("If-None-Match"), etag)) {
    return notModifiedResponse({
      etag,
      cacheControl,
      cacheStatus: "MISS",
      isRange: false,
    });
  }

  const baseHeaders = buildObjectHeaders({
    contentType: resolveContentType(key, r2Obj.httpMetadata),
    cacheControl,
    etag,
    contentLength: r2Obj.size,
  });

  const response = new Response(r2Obj.body, {
    status: 200,
    headers: withSecurityHeaders(baseHeaders, { cacheStatus: "MISS", isRange: false }),
  });

  if (cache && r2Obj.size > 0 && r2Obj.size <= MAX_CACHE_BYTES) {
    const cacheable = new Response(response.clone().body, {
      status: 200,
      headers: baseHeaders,
    });
    scheduleWaitUntil(
      context,
      Promise.resolve()
        .then(() => cache.put(cacheKey, cacheable))
        .catch(() => {})
    );
  }

  return response;
}
