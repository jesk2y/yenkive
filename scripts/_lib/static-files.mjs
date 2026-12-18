import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { getMimeType } from "./mime.mjs";

export function safeResolve(baseDir, relPath) {
  const normalized = path.normalize(relPath).replace(/^([/\\])+/, "");
  const resolved = path.resolve(baseDir, normalized);
  return resolved.startsWith(baseDir) ? resolved : null;
}

async function statFile(filePath) {
  try {
    const stat = await fsp.stat(filePath);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

export function parseRange(rangeHeader, size) {
  if (!rangeHeader) return null;
  const raw = String(rangeHeader).trim();
  if (!/^bytes=/i.test(raw)) return null;
  const match = raw.match(/^bytes=(\d*)-(\d*)$/i);
  if (!match) return raw.includes(",") ? null : { invalid: true };
  if (!Number.isFinite(size) || size <= 0) return { invalid: true };

  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return { invalid: true };

  let start;
  let end;
  if (!startStr) {
    // Suffix byte range: bytes=-500 -> last 500 bytes
    const suffixLength = Number(endStr);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      return { invalid: true };
    }
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(startStr);
    end = endStr ? Math.min(Number(endStr), size - 1) : size - 1;
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= size ||
    start > end
  ) {
    return { invalid: true };
  }

  return { start, end };
}

function pipeRangeStream(filePath, res, rangeOptions) {
  const stream = rangeOptions
    ? fs.createReadStream(filePath, rangeOptions)
    : fs.createReadStream(filePath);
  const cleanup = () => {
    if (!stream.destroyed) stream.destroy();
  };
  res.on?.("close", cleanup);
  stream.on("error", () => {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end("Internal Server Error");
    } else if (!res.writableEnded) {
      res.end();
    }
  });
  stream.pipe(res);
}

export async function serveFile(
  req,
  res,
  filePath,
  statusCode = 200,
  { cacheControl = "" } = {}
) {
  const stat = await fsp.stat(filePath);
  const range = statusCode === 200 ? parseRange(req.headers?.range, stat.size) : null;

  res.setHeader("Content-Type", getMimeType(filePath));
  res.setHeader("Accept-Ranges", "bytes");
  if (cacheControl) {
    res.setHeader("Cache-Control", cacheControl);
  }

  if (range?.invalid) {
    res.statusCode = 416;
    res.setHeader("Content-Range", `bytes */${stat.size}`);
    res.setHeader("Content-Length", 0);
    res.end();
    return;
  }

  if (range) {
    res.statusCode = 206;
    res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${stat.size}`);
    res.setHeader("Content-Length", range.end - range.start + 1);
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    pipeRangeStream(filePath, res, range);
    return;
  }

  res.statusCode = statusCode;
  res.setHeader("Content-Length", stat.size);
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  pipeRangeStream(filePath, res);
}

export async function serveFileIfExists(
  req,
  res,
  filePath,
  statusCode = 200,
  options = {}
) {
  if (!filePath || !(await statFile(filePath))) return false;
  await serveFile(req, res, filePath, statusCode, options);
  return true;
}

const DYNAMIC_ROUTE_FALLBACKS = [
  { pattern: /^\/instagram\/reels\/[^/]+\/?$/i, entry: path.join("instagram", "reels", "index.html") },
  { pattern: /^\/instagram\/[^/]+\/?$/i, entry: path.join("instagram", "index.html") },
  { pattern: /^\/rednote\/[^/]+\/?$/i, entry: path.join("rednote", "index.html") },
  { pattern: /^\/photos\/[^/]+\/?$/i, entry: path.join("photos", "index.html") },
  { pattern: /^\/videos\/[^/]+\/?$/i, entry: path.join("videos", "index.html") },
];

export function resolveDynamicRouteFallback(siteDir, pathname) {
  const clean = decodeURIComponent(pathname || "/");
  // 확장자가 있는 정적 리소스 요청은 동적 HTML fallback 대상이 아님
  const lastSeg = clean.replace(/\/+$/, "").split("/").pop() || "";
  if (/\.[a-z0-9]{1,8}$/i.test(lastSeg)) return null;
  const matched = DYNAMIC_ROUTE_FALLBACKS.find((rule) => rule.pattern.test(clean));
  return matched ? safeResolve(siteDir, matched.entry) : null;
}

export function isSpaFallbackRoute(pathname) {
  const clean = decodeURIComponent(pathname || "/");
  const lastSeg = clean.replace(/\/+$/, "").split("/").pop() || "";
  if (/\.[a-z0-9]{1,8}$/i.test(lastSeg)) return false;
  return DYNAMIC_ROUTE_FALLBACKS.some((rule) => rule.pattern.test(clean));
}

export async function resolveStaticFile(siteDir, pathname) {
  const clean = decodeURIComponent(pathname || "/");
  const stripped = clean.replace(/^\/+|\/+$/g, "");
  const candidates = stripped
    ? [stripped, `${stripped}.html`, path.join(stripped, "index.html")]
    : ["index.html"];

  for (const rel of candidates) {
    const full = safeResolve(siteDir, rel);
    if (full && (await statFile(full))) return full;
  }
  return null;
}
