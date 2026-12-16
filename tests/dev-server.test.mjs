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

const get = (pathname) => fetch(`${BASE}${pathname}`, { redirect: "manual" });

before(async () => {
  server = spawn(process.execPath, ["scripts/dev-server.mjs"], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: "ignore",
  });
  await waitForServer();
});

after(() => server?.kill());

describe("dev-server routing", () => {
  for (const pathname of ["/", "/login", "/admin", "/photos", "/assets/instagram-icon.jpg"]) {
    it(`serves ${pathname}`, async () => {
      assert.equal((await get(pathname)).status, 200);
    });
  }

  it("returns the custom 404 page with a 404 status", async () => {
    const res = await get("/definitely-missing-page");
    assert.equal(res.status, 404);
    assert.match(await res.text(), /페이지를 찾을 수 없습니다/);
  });

  for (const [from, to] of [
    ["/login.html", "/login"],
    ["/admin.html", "/admin"],
  ]) {
    it(`redirects ${from} to ${to}`, async () => {
      const res = await get(from);
      assert.equal(res.status, 302);
      assert.equal(res.headers.get("location"), to);
    });
  }

  it("answers api routes as json", async () => {
    const res = await get("/api/auth/session");
    assert.deepEqual(await res.json(), { authenticated: false });
  });

  it("supports range requests for media playback", async () => {
    const res = await fetch(`${BASE}/styles.css`, { headers: { range: "bytes=0-9" } });
    assert.equal(res.status, 206);
    assert.equal((await res.arrayBuffer()).byteLength, 10);
  });

  for (const pathname of [
    "/sns/instagram/20261210-sample-post",
    "/sns/instagram/2025-10-18",
    "/sns/instagram/2025-10-18-1",
    "/sns/instagram/channel",
    "/sns/instagram/reels",
    "/sns/instagram/reels/2026-11-10",
    "/sns/rednote/20261210-sample-note",
    "/sns/rednote/2025-10-18",
    "/sns/rednote/2025-10-18-2",
    "/?route=%2Fsns%2Finstagram%2F20261210-sample-post",
    "/?route=%2Fsns%2Finstagram%2Fchannel",
  ]) {
    it(`serves SPA shell for dynamic route ${pathname}`, async () => {
      const res = await get(pathname);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.match(html, /<script type="module" src="\/app\.js"><\/script>/);
    });
  }

  for (const modulePath of [
    "/modules/instagram.js",
    "/modules/setlog.js",
    "/modules/rednote.js",
    "/modules/photos.js",
    "/modules/videos.js",
    "/modules/musics.js",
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
