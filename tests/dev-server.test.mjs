import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { after, before, describe, it } from "node:test";

const PORT = 4187;
const BASE = `http://127.0.0.1:${PORT}`;
let server;

async function waitForServer(timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await fetch(`${BASE}/api/auth/session`);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  throw new Error("dev-server did not start in time");
}

const get = (pathname, headers = {}) =>
  fetch(`${BASE}${pathname}`, { redirect: "manual", headers });

const TEST_ADMIN_ID = "test-admin";
const TEST_ADMIN_PASSWORD = "test-admin-password-123";

before(async () => {
  server = spawn(process.execPath, ["scripts/dev-server.mjs"], {
    env: {
      ...process.env,
      PORT: String(PORT),
      ADMIN_ID: TEST_ADMIN_ID,
      ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
      AUTH_SECRET: "test-dev-server-auth-secret",
    },
    stdio: "ignore",
  });
  await waitForServer();
});

async function loginAndGetCookie() {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: TEST_ADMIN_ID, password: TEST_ADMIN_PASSWORD }),
  });
  assert.equal(res.status, 200);
  const setCookie = res.headers.get("set-cookie") || "";
  return setCookie.split(";")[0];
}

after(() => server?.kill());

describe("dev-server routing", () => {
  for (const pathname of ["/", "/login", "/photos", "/assets/instagram-icon.jpg"]) {
    it(`serves ${pathname}`, async () => {
      assert.equal((await get(pathname)).status, 200);
    });
  }

  it("serves lightweight login HTML on /login when unauthenticated without admin DOM or admin.js", async () => {
    const res = await get("/login");
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /data-page="login"/);
    assert.match(html, /id="login-form"/);
    assert.match(html, /<script type="module" src="\/login\.js"><\/script>/);
    assert.doesNotMatch(html, /id="admin-workspace"/);
    assert.doesNotMatch(html, /src="\/admin\.js"/);
  });

  it("redirects unauthenticated /admin to /login with 302 preserving query string", async () => {
    const res = await get("/admin");
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/login");
    assert.equal(res.headers.get("cache-control"), "no-store");

    const withQuery = await get("/admin?mode=manage&channel=photos");
    assert.equal(withQuery.status, 302);
    assert.equal(withQuery.headers.get("location"), "/login?mode=manage&channel=photos");
  });

  it("serves standalone /admin HTML and redirects /login to /admin with 302 when authenticated", async () => {
    const cookie = await loginAndGetCookie();

    const adminRes = await get("/admin", { cookie });
    assert.equal(adminRes.status, 200);
    const html = await adminRes.text();
    assert.match(html, /data-page="admin"/);
    assert.match(html, /id="admin-workspace"/);
    assert.match(html, /<script type="module" src="\/admin\.js"><\/script>/);
    assert.doesNotMatch(html, /id="login-form"/);
    assert.doesNotMatch(html, /src="\/login\.js"/);

    const loginRes = await get("/login", { cookie });
    assert.equal(loginRes.status, 302);
    assert.equal(loginRes.headers.get("location"), "/admin");
    assert.equal(loginRes.headers.get("cache-control"), "no-store");

    const loginQueryRes = await get("/login?edit=doc-1", { cookie });
    assert.equal(loginQueryRes.status, 302);
    assert.equal(loginQueryRes.headers.get("location"), "/admin?edit=doc-1");
  });

  it("returns the custom 404 page with a 404 status for missing routes and removed /sns paths", async () => {
    for (const missingPath of [
      "/definitely-missing-page",
      "/sns",
      "/sns/",
      "/sns/instagram",
      "/sns/rednote",
      "/sns/setlog",
    ]) {
      const res = await get(missingPath);
      assert.equal(res.status, 404, `${missingPath} should return 404`);
      assert.equal(res.headers.get("location"), null, `${missingPath} should not redirect`);
      assert.match(await res.text(), /페이지를 찾을 수 없습니다/);
    }
  });

  for (const [from, to] of [
    ["/login.html", "/login"],
    ["/admin.html", "/admin"],
    ["/home", "/"],
    ["/home/", "/"],
  ]) {
    it(`redirects ${from} to ${to} with 301`, async () => {
      const res = await get(from);
      assert.equal(res.status, 301);
      assert.equal(res.headers.get("location"), to);
    });
  }

  it("answers api routes as json", async () => {
    const res = await get("/api/auth/session");
    assert.deepEqual(await res.json(), { authenticated: false });
  });

  it("supports range requests, suffix ranges, 416, HEAD, and media Cache-Control for audio streaming", async () => {
    const res = await fetch(`${BASE}/styles/common.css`, { headers: { range: "bytes=0-9" } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("accept-ranges"), "bytes");
    assert.match(res.headers.get("content-range") || "", /^bytes 0-9\/\d+$/);
    assert.equal((await res.arrayBuffer()).byteLength, 10);

    // Suffix byte range: bytes=-16
    const suffixRes = await fetch(`${BASE}/styles/common.css`, { headers: { range: "bytes=-16" } });
    assert.equal(suffixRes.status, 206);
    assert.equal((await suffixRes.arrayBuffer()).byteLength, 16);

    // Out-of-bounds range returns 416 Range Not Satisfiable
    const invalidRes = await fetch(`${BASE}/styles/common.css`, {
      headers: { range: "bytes=999999999-" },
    });
    assert.equal(invalidRes.status, 416);
    assert.match(invalidRes.headers.get("content-range") || "", /^bytes \*\/\d+$/);

    // HEAD returns headers without body
    const headRes = await fetch(`${BASE}/styles/common.css`, { method: "HEAD" });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get("accept-ranges"), "bytes");
    assert.equal((await headRes.arrayBuffer()).byteLength, 0);

    // Uploaded audio in /r2-upload/ serves with Accept-Ranges, 206, and immutable Cache-Control
    const fs = await import("node:fs");
    const audioFiles = fs
      .readdirSync("r2-upload/uploads/audios")
      .filter((name) => name.endsWith(".mp3"));
    if (audioFiles.length > 0) {
      const audioRes = await fetch(`${BASE}/r2-upload/uploads/audios/${audioFiles[0]}`, {
        headers: { range: "bytes=0-1023" },
      });
      assert.equal(audioRes.status, 206);
      assert.equal(audioRes.headers.get("accept-ranges"), "bytes");
      assert.equal(audioRes.headers.get("cache-control"), "public, max-age=31536000, immutable");
      assert.equal((await audioRes.arrayBuffer()).byteLength, 1024);
    }
  });

  for (const [pathname, expectedPage, expectedModule] of [
    ["/", "home", "/modules/home.js"],
    ["/musics", "musics", "/modules/musics.js"],
    ["/photos", "photos", "/modules/photos.js"],
    ["/photos/portrait", "photos", "/modules/photos.js"],
    ["/photos/selfie", "photos", "/modules/photos.js"],
    ["/videos", "videos", "/modules/videos.js"],
    ["/videos/lives", "videos", "/modules/videos.js"],
    ["/videos/mv", "videos", "/modules/videos.js"],
    ["/instagram", "instagram", "/modules/instagram.js"],
    ["/instagram/reels", "instagram", "/modules/instagram.js"],
    ["/instagram/channel", "instagram", "/modules/instagram.js"],
    ["/rednote", "rednote", "/modules/rednote.js"],
    ["/setlog", "setlog", "/modules/setlog.js"],
  ]) {
    it(`serves direct MPA page ${pathname} with 200 and no redirect`, async () => {
      const res = await get(pathname);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("location"), null);
      const html = await res.text();
      assert.doesNotMatch(html, /window\.location\.replace/);
      assert.doesNotMatch(html, /\?route=/);
      assert.match(html, new RegExp(`data-page="${expectedPage}"`));
      assert.match(html, new RegExp(`<link rel="modulepreload" href="${expectedModule.replace("/", "\\/")}" \\/>`));
      assert.match(html, /<script type="module" src="\/app\.js"><\/script>/);
      if (pathname === "/instagram/channel") {
        assert.match(html, /<body class="is-ig-channel" data-page="instagram" data-ig-view="channel">/);
      } else if (pathname === "/instagram/reels") {
        assert.match(html, /<body data-page="instagram" data-ig-view="reels">/);
      }
    });
  }

  for (const [pathname, expectedPage] of [
    ["/instagram/20261210-sample-post", "instagram"],
    ["/instagram/2025-10-18", "instagram"],
    ["/instagram/2025-10-18-1", "instagram"],
    ["/instagram/reels/2026-11-10", "instagram"],
    ["/rednote/20261210-sample-note", "rednote"],
    ["/rednote/2025-10-18", "rednote"],
    ["/rednote/2025-10-18-2", "rednote"],
    ["/photos/custom-album", "photos"],
    ["/videos/custom-section", "videos"],
  ]) {
    it(`serves matching MPA channel HTML for dynamic route ${pathname} with 200`, async () => {
      const res = await get(pathname);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("location"), null);
      const html = await res.text();
      assert.match(html, new RegExp(`data-page="${expectedPage}"`));
      assert.match(html, /<script type="module" src="\/app\.js"><\/script>/);
    });
  }

  for (const cssPath of [
    "/styles/common.css",
    "/styles/home.css",
    "/styles/photos.css",
    "/styles/videos.css",
    "/styles/musics.css",
    "/styles/instagram.css",
    "/styles/rednote.css",
    "/styles/setlog.css",
    "/styles/login.css",
  ]) {
    it(`serves split stylesheet ${cssPath}`, async () => {
      const res = await get(cssPath);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type") || "", /text\/css/);
    });
  }

  for (const modulePath of [
    "/theme-init.js",
    "/login.js",
    "/modules/instagram.js",
    "/modules/setlog.js",
    "/modules/rednote.js",
    "/modules/photos.js",
    "/modules/videos.js",
    "/modules/musics.js",
    "/admin-modules/admin-nav.js",
    "/admin-modules/media-uploader.js",
    "/admin-modules/lyrics-modal.js",
    "/admin-modules/channel-forms.js",
  ]) {
    it(`serves split ES module ${modulePath}`, async () => {
      const res = await get(modulePath);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type") || "", /javascript/);
    });
  }
});
