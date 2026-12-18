import { getSession } from "../functions-lib/auth.js";

const STATIC_SNS_PLATFORMS = new Set(["instagram", "rednote", "setlog"]);
const STATIC_IG_SUBROUTES = new Set(["reels", "channel"]);
const STATIC_PHOTO_ALBUMS = new Set(["selfie", "portrait"]);
const STATIC_VIDEO_SECTIONS = new Set(["lives", "mv"]);

function redirectResponse(location, status = 302) {
  return new Response(null, {
    status,
    headers: {
      Location: location,
      "Cache-Control": "no-store",
    },
  });
}

export function resolveDynamicEntryPath(pathname) {
  const clean = String(pathname || "/").replace(/\/+$/, "") || "/";
  const lastSeg = clean.split("/").pop() || "";
  if (/\.[a-z0-9]{1,8}$/i.test(lastSeg)) return null;

  const parts = clean.slice(1).split("/").filter(Boolean);
  if (parts.length === 0) return null;
  const [p0, p1, p2] = parts.map((s) => s.toLowerCase());

  if (p0 === "sns") {
    if (parts.length === 4 && p1 === "instagram" && p2 === "reels") {
      return "/sns/instagram/reels/";
    }
    if (parts.length === 3 && p1 === "instagram" && !STATIC_IG_SUBROUTES.has(p2)) {
      return "/sns/instagram/";
    }
    if (parts.length === 3 && p1 === "rednote") {
      return "/sns/rednote/";
    }
    if (parts.length === 2 && !STATIC_SNS_PLATFORMS.has(p1)) {
      return "/sns/";
    }
    return null;
  }

  if (p0 === "photos" && parts.length === 2 && !STATIC_PHOTO_ALBUMS.has(p1)) {
    return "/photos/";
  }

  if (p0 === "videos" && parts.length === 2 && !STATIC_VIDEO_SECTIONS.has(p1)) {
    return "/videos/";
  }

  return null;
}

function withHtmlRevalidateHeader(response) {
  if (!response) return response;
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("text/html")) {
    return response;
  }
  const existing = response.headers.get("cache-control") || "";
  if (existing.toLowerCase().includes("no-store")) {
    return response;
  }
  const next = new Response(response.body, response);
  next.headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  return next;
}

async function fetchAssetEntry(context, entryPath) {
  const { request, env } = context;
  if (!env?.ASSETS?.fetch) {
    return context.next();
  }
  const targetUrl = new URL(entryPath, request.url);
  let res = await env.ASSETS.fetch(
    new Request(targetUrl.toString(), {
      method: request.method,
      headers: request.headers,
    })
  );
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location");
    if (loc) {
      const followUrl = new URL(loc, targetUrl);
      res = await env.ASSETS.fetch(
        new Request(followUrl.toString(), {
          method: request.method,
          headers: request.headers,
        })
      );
    }
  }
  return res;
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return context.next();
  }

  const url = new URL(request.url);
  const cleanPath = url.pathname.replace(/\/+$/, "") || "/";

  if (cleanPath === "/home") {
    return redirectResponse(`/${url.search}`, 301);
  }

  if (cleanPath === "/admin") {
    const session = getSession(request, env);
    if (!session) {
      return redirectResponse(`/login${url.search}`, 302);
    }
    return withHtmlRevalidateHeader(await context.next());
  }

  if (cleanPath === "/login") {
    const session = getSession(request, env);
    if (session) {
      return redirectResponse(`/admin${url.search}`, 302);
    }
    return withHtmlRevalidateHeader(await context.next());
  }

  const dynamicEntry = resolveDynamicEntryPath(cleanPath);
  if (dynamicEntry) {
    return withHtmlRevalidateHeader(await fetchAssetEntry(context, dynamicEntry));
  }

  return withHtmlRevalidateHeader(await context.next());
}
