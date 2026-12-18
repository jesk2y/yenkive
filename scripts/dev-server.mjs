import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectEnv } from "./_lib/env.mjs";
import {
  resolveDynamicRouteFallback,
  resolveStaticFile,
  safeResolve,
  serveFile,
  serveFileIfExists,
} from "./_lib/static-files.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_DIR = path.join(ROOT_DIR, "site");
const LOCAL_MEDIA_DIR = path.join(ROOT_DIR, "r2-upload");
const MEDIA_FOLDERS = ["photos", "videos", "audios"];
const MEDIA_URL_PREFIXES = ["/r2-upload/", "/local-media/", "/uploads/"];
const LOGIN_PAGE = path.join(SITE_DIR, "login", "index.html");
const ADMIN_PAGE = path.join(SITE_DIR, "admin", "index.html");
const NOT_FOUND_PAGE = path.join(SITE_DIR, "404.html");
const PORT = Number(process.env.PORT || 4000);

await loadProjectEnv(ROOT_DIR);
process.env.LOCAL_DEV_FALLBACK = "1";

const { default: loginHandler } = await import("../api/auth/login.js");
const { default: logoutHandler } = await import("../api/auth/logout.js");
const { default: sessionHandler } = await import("../api/auth/session.js");
const { default: itemsHandler } = await import("../api/items.js");
const { default: uploadUrlHandler } = await import("../api/upload-url.js");
const { default: uploadHandler } = await import("../api/upload.js");
const { default: aiSyncHandler } = await import("../api/ai-sync.js");
const { getSession, requireAdmin } = await import("../api/_lib/auth.js");
const { sendJson } = await import("../api/_lib/http.js");

const API_ROUTES = new Map([
  ["/api/auth/login", loginHandler],
  ["/api/auth/logout", logoutHandler],
  ["/api/auth/session", sessionHandler],
  ["/api/items", itemsHandler],
  ["/api/upload-url", uploadUrlHandler],
  ["/api/upload", uploadHandler],
  ["/api/ai-sync", aiSyncHandler],
]);

const REDIRECTS = new Map([
  ["/login.html", { to: "/login", status: 301 }],
  ["/admin.html", { to: "/admin", status: 301 }],
  ["/home", { to: "/", status: 301 }],
  ["/home/", { to: "/", status: 301 }],
]);

for (const folder of MEDIA_FOLDERS) {
  await fsp.mkdir(path.join(LOCAL_MEDIA_DIR, "uploads", folder), { recursive: true });
}

function redirect(res, location, status = 302) {
  res.statusCode = status;
  res.setHeader("Location", location);
  res.setHeader("Cache-Control", "no-store");
  res.end();
}

function sendNotFound(res) {
  res.statusCode = 404;
  res.end("Not Found");
}

async function handleLocalUpload(req, res, url) {
  if (req.method !== "PUT") {
    return sendJson(res, 405, { error: "PUT 메서드만 허용됩니다." });
  }
  if (!requireAdmin(req, res)) return;

  const key = url.searchParams.get("key") || "";
  const dest = key.includes("..") ? null : safeResolve(LOCAL_MEDIA_DIR, key);
  if (!key || !dest) {
    return sendJson(res, 400, { error: "유효하지 않은 파일 경로입니다." });
  }

  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await new Promise((resolve, reject) => {
    const ws = fs.createWriteStream(dest);
    req.pipe(ws);
    ws.on("finish", resolve);
    ws.on("error", reject);
    req.on("error", reject);
  });

  res.statusCode = 200;
  res.end("OK");
}

const MEDIA_CACHE_CONTROL = "public, max-age=31536000, immutable";

async function handleMediaRequest(req, res, pathname) {
  const prefix = MEDIA_URL_PREFIXES.find((p) => pathname.startsWith(p));
  let rel = decodeURIComponent(pathname.slice(prefix.length));
  if (prefix === "/uploads/") {
    rel = "uploads/" + rel;
  }
  const served = await serveFileIfExists(req, res, safeResolve(LOCAL_MEDIA_DIR, rel), 200, {
    cacheControl: MEDIA_CACHE_CONTROL,
  });
  if (!served) sendNotFound(res);
}

async function handlePostsJsonRequest(req, res) {
  const itemsFile = path.join(ROOT_DIR, ".local-data", "items.json");
  try {
    const content = await fsp.readFile(itemsFile, "utf8");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.statusCode = 200;
    res.end(content);
    return;
  } catch {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.statusCode = 200;
    res.end(JSON.stringify([]));
    return;
  }
}

async function handleSiteRequest(req, res, pathname) {
  const staticFile = await resolveStaticFile(SITE_DIR, pathname);
  if (staticFile) return serveFile(req, res, staticFile);

  const dynamicEntry = resolveDynamicRouteFallback(SITE_DIR, pathname);
  if (dynamicEntry && (await serveFileIfExists(req, res, dynamicEntry, 200))) {
    return;
  }

  if (await serveFileIfExists(req, res, NOT_FOUND_PAGE, 404)) return;
  sendNotFound(res);
}

async function routeRequest(req, res) {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const { pathname } = url;

  if (REDIRECTS.has(pathname)) {
    const { to, status } = REDIRECTS.get(pathname);
    return redirect(res, `${to}${url.search}`, status);
  }
  if (pathname === "/admin" || pathname === "/admin/") {
    if (!getSession(req)) {
      return redirect(res, `/login${url.search}`, 302);
    }
    return serveFile(req, res, ADMIN_PAGE);
  }
  if (pathname === "/login" || pathname === "/login/") {
    if (getSession(req)) {
      return redirect(res, `/admin${url.search}`, 302);
    }
    return serveFile(req, res, LOGIN_PAGE);
  }
  if (pathname === "/api/local-upload") {
    return handleLocalUpload(req, res, url);
  }
  if (pathname === "/posts.json") {
    return handlePostsJsonRequest(req, res);
  }
  if (API_ROUTES.has(pathname)) {
    return API_ROUTES.get(pathname)(req, res);
  }
  if (MEDIA_URL_PREFIXES.some((p) => pathname.startsWith(p))) {
    return handleMediaRequest(req, res, pathname);
  }
  return handleSiteRequest(req, res, pathname);
}

const server = http.createServer(async (req, res) => {
  try {
    await routeRequest(req, res);
  } catch (err) {
    console.error("[dev-server] error:", err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err?.message || "Internal Server Error" });
    }
  }
});

server.listen(PORT, "0.0.0.0", () => {
  const dbMode = process.env.DATABASE_URL
    ? "Neon DB"
    : "로컬 JSON (.local-data/items.json)";
  const r2Mode = process.env.R2_BUCKET_NAME
    ? "Cloudflare R2 직접 업로드"
    : "로컬 R2 폴더 (r2-upload/uploads/{photos,videos,audios})";
  console.log(`\n  yen.kive 로컬 서버 실행 중: http://localhost:${PORT}`);
  console.log(`  - DB: ${dbMode}`);
  console.log(`  - 미디어: ${r2Mode}\n`);
});
