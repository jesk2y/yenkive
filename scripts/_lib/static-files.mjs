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

function parseRange(rangeHeader, size) {
  const match = String(rangeHeader || "").match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return null;

  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end && start < size ? { start, end } : null;
}

export async function serveFile(req, res, filePath, statusCode = 200) {
  const stat = await fsp.stat(filePath);
  const range = statusCode === 200 ? parseRange(req.headers?.range, stat.size) : null;

  res.setHeader("Content-Type", getMimeType(filePath));
  res.setHeader("Accept-Ranges", "bytes");

  if (range) {
    res.statusCode = 206;
    res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${stat.size}`);
    res.setHeader("Content-Length", range.end - range.start + 1);
    fs.createReadStream(filePath, range).pipe(res);
    return;
  }

  res.statusCode = statusCode;
  res.setHeader("Content-Length", stat.size);
  fs.createReadStream(filePath).pipe(res);
}

export async function serveFileIfExists(req, res, filePath, statusCode = 200) {
  if (!filePath || !(await statFile(filePath))) return false;
  await serveFile(req, res, filePath, statusCode);
  return true;
}

const DYNAMIC_ROUTE_FALLBACKS = [
  { pattern: /^\/sns\/instagram\/reels\/[^/]+\/?$/i, entry: path.join("sns", "instagram", "reels", "index.html") },
  { pattern: /^\/sns\/instagram\/[^/]+\/?$/i, entry: path.join("sns", "instagram", "index.html") },
  { pattern: /^\/sns\/rednote\/[^/]+\/?$/i, entry: path.join("sns", "rednote", "index.html") },
  { pattern: /^\/sns\/[^/]+\/?$/i, entry: path.join("sns", "index.html") },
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
