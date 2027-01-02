import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { onRequest as loginHandler } from "../functions/api/auth/login.js";
import { onRequest as logoutHandler } from "../functions/api/auth/logout.js";
import { onRequest as sessionHandler } from "../functions/api/auth/session.js";
import {
  onRequest as itemsHandler,
  sanitizePublicDoc,
} from "../functions/api/items.js";
import { onRequest as uploadUrlHandler } from "../functions/api/upload-url.js";
import { onRequest as aiSyncHandler } from "../functions/api/ai-sync.js";
import { onRequest as verifyVideoHandler } from "../functions/api/verify-video.js";
import {
  onRequest as middlewareHandler,
  resolveDynamicEntryPath,
} from "../functions/_middleware.js";

const TEST_ENV = {
  ADMIN_ID: "yenkive",
  ADMIN_PASSWORD: "super-secret-password",
  AUTH_SECRET: "test-auth-secret-0123456789abcdef",
  R2_ACCOUNT_ID: "acc1234567890",
  R2_ACCESS_KEY_ID: "key123",
  R2_SECRET_ACCESS_KEY: "secret456",
  R2_BUCKET_NAME: "yenkive-media",
  R2_PUBLIC_URL: "https://pub-test.r2.dev/",
};

function makeRequest(url, { method = "GET", headers = {}, body } = {}) {
  const reqHeaders = new Headers(headers);
  let payload;
  if (body !== undefined) {
    payload = typeof body === "string" ? body : JSON.stringify(body);
    if (!reqHeaders.has("content-type")) {
      reqHeaders.set("content-type", "application/json");
    }
  }
  return new Request(url, { method, headers: reqHeaders, body: payload });
}

async function loginAndGetCookie(url = "https://yenkive.pages.dev/api/auth/login") {
  const res = await loginHandler({
    request: makeRequest(url, {
      method: "POST",
      body: { id: TEST_ENV.ADMIN_ID, password: TEST_ENV.ADMIN_PASSWORD },
    }),
    env: TEST_ENV,
  });
  const setCookie = res.headers.get("set-cookie") || "";
  const cookie = setCookie.split(";")[0];
  return { res, setCookie, cookie };
}

describe("Cloudflare Pages Functions auth", () => {
  it("returns unauthenticated session without cookie", async () => {
    const res = await sessionHandler({
      request: makeRequest("https://yenkive.pages.dev/api/auth/session"),
      env: TEST_ENV,
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { authenticated: false });
  });

  it("returns 503 when admin credentials are not configured", async () => {
    const res = await loginHandler({
      request: makeRequest("https://yenkive.pages.dev/api/auth/login", {
        method: "POST",
        body: { id: "yenkive", password: "123" },
      }),
      env: {},
    });
    assert.equal(res.status, 503);
  });

  it("rejects wrong password with 401", async () => {
    const res = await loginHandler({
      request: makeRequest("https://yenkive.pages.dev/api/auth/login", {
        method: "POST",
        body: { id: TEST_ENV.ADMIN_ID, password: "wrong" },
      }),
      env: TEST_ENV,
    });
    assert.equal(res.status, 401);
  });

  it("issues HttpOnly Secure cookie over HTTPS and recognizes session", async () => {
    const { res, setCookie, cookie } = await loginAndGetCookie();
    assert.equal(res.status, 200);
    assert.match(setCookie, /yenkive_session=.*HttpOnly/);
    assert.match(setCookie, /Secure/);

    const sessionRes = await sessionHandler({
      request: makeRequest("https://yenkive.pages.dev/api/auth/session", {
        headers: { cookie },
      }),
      env: TEST_ENV,
    });
    assert.equal(sessionRes.status, 200);
    assert.deepEqual(await sessionRes.json(), {
      authenticated: true,
      id: "yenkive",
    });
  });

  it("omits Secure attribute on local http:// requests", async () => {
    const { res, setCookie } = await loginAndGetCookie(
      "http://127.0.0.1:8788/api/auth/login"
    );
    assert.equal(res.status, 200);
    assert.match(setCookie, /HttpOnly/);
    assert.doesNotMatch(setCookie, /;\s*Secure/);
  });

  it("clears session cookie on logout", async () => {
    const res = await logoutHandler({
      request: makeRequest("https://yenkive.pages.dev/api/auth/logout", {
        method: "POST",
      }),
      env: TEST_ENV,
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("set-cookie") || "", /Max-Age=0/);
  });

  it("rate limits repeated failed login attempts per IP", async () => {
    const ipHeaders = { "cf-connecting-ip": "203.0.113.77" };
    for (let i = 0; i < 10; i += 1) {
      const failRes = await loginHandler({
        request: makeRequest("https://yenkive.pages.dev/api/auth/login", {
          method: "POST",
          headers: ipHeaders,
          body: { id: TEST_ENV.ADMIN_ID, password: "wrong" },
        }),
        env: TEST_ENV,
      });
      assert.equal(failRes.status, 401);
    }

    const blockedRes = await loginHandler({
      request: makeRequest("https://yenkive.pages.dev/api/auth/login", {
        method: "POST",
        headers: ipHeaders,
        body: { id: TEST_ENV.ADMIN_ID, password: TEST_ENV.ADMIN_PASSWORD },
      }),
      env: TEST_ENV,
    });
    assert.equal(blockedRes.status, 429);
    assert.ok(Number(blockedRes.headers.get("retry-after")) >= 1);
  });
});

describe("Cloudflare Pages Functions items & upload-url & ai-sync", () => {
  it("blocks unauthenticated writes to /api/items", async () => {
    const res = await itemsHandler({
      request: makeRequest("https://yenkive.pages.dev/api/items", {
        method: "PUT",
        body: { id: "test-1", data: { title: "hello" } },
      }),
      env: TEST_ENV,
    });
    assert.equal(res.status, 401);
  });

  it("rejects unsupported methods on /api/items with 405", async () => {
    const res = await itemsHandler({
      request: makeRequest("https://yenkive.pages.dev/api/items", {
        method: "PATCH",
      }),
      env: TEST_ENV,
    });
    assert.equal(res.status, 405);
    assert.match(res.headers.get("allow") || "", /GET/);
  });

  it("returns 503 on /api/items GET when DATABASE_URL is missing", async () => {
    const res = await itemsHandler({
      request: makeRequest("https://yenkive.pages.dev/api/items"),
      env: TEST_ENV,
    });
    assert.equal(res.status, 503);
  });

  it("generates R2 presigned upload URL for authenticated admin", async () => {
    const { cookie } = await loginAndGetCookie();

    const unauth = await uploadUrlHandler({
      request: makeRequest("https://yenkive.pages.dev/api/upload-url", {
        method: "POST",
        body: { filename: "pic.jpg", contentType: "image/jpeg" },
      }),
      env: TEST_ENV,
    });
    assert.equal(unauth.status, 401);

    const badMime = await uploadUrlHandler({
      request: makeRequest("https://yenkive.pages.dev/api/upload-url", {
        method: "POST",
        headers: { cookie },
        body: { filename: "script.exe", contentType: "application/octet-stream" },
      }),
      env: TEST_ENV,
    });
    assert.equal(badMime.status, 400);

    const ok = await uploadUrlHandler({
      request: makeRequest("https://yenkive.pages.dev/api/upload-url", {
        method: "POST",
        headers: { cookie },
        body: { filename: "sample.jpg", contentType: "image/jpeg" },
      }),
      env: TEST_ENV,
    });
    assert.equal(ok.status, 200);
    const data = await ok.json();
    assert.match(data.key, /^uploads\/photos\/.*\.jpg$/);
    assert.equal(data.publicUrl, `https://pub-test.r2.dev/${data.key}`);
    assert.equal(data.cacheControl, "public, max-age=31536000, immutable");
    assert.match(
      data.uploadUrl,
      /^https:\/\/acc1234567890\.r2\.cloudflarestorage\.com\/yenkive-media\/uploads\/photos\//
    );
  });

  it("blocks unauthenticated /api/ai-sync and allows authenticated admin fallback timing", async () => {
    const unauth = await aiSyncHandler({
      request: makeRequest("https://yenkive.pages.dev/api/ai-sync", {
        method: "POST",
        body: { lyrics: ["line 1", "line 2"], durationSec: 90 },
      }),
      env: TEST_ENV,
    });
    assert.equal(unauth.status, 401);

    const { cookie } = await loginAndGetCookie();
    const res = await aiSyncHandler({
      request: makeRequest("https://yenkive.pages.dev/api/ai-sync", {
        method: "POST",
        headers: { cookie },
        body: { lyrics: ["line 1", "line 2"], durationSec: 90 },
      }),
      env: TEST_ENV,
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const data = await res.json();
    assert.equal(data.syncData.length, 2);
    assert.equal(data.syncData[0].time, 30);
    assert.equal(data.syncData[1].time, 60);
  });

  it("strips secretPassword and secret videoUrl from public docs", () => {
    const secretDoc = {
      id: "vid-1",
      data: {
        channel: "videos",
        mediaType: "video",
        isSecret: true,
        secretPassword: "my-secret-pw",
        videoUrl: "https://youtu.be/secret123",
        coverUrl: "https://pub-test.r2.dev/thumb.jpg",
        mediaItems: [
          { type: "video", url: "https://pub-test.r2.dev/secret.mp4", thumbUrl: "https://pub-test.r2.dev/thumb.jpg" },
        ],
      },
    };
    const sanitized = sanitizePublicDoc(secretDoc);
    assert.equal("secretPassword" in sanitized.data, false);
    assert.equal("videoUrl" in sanitized.data, false);
    assert.equal(sanitized.data.coverUrl, "https://pub-test.r2.dev/thumb.jpg");
    assert.equal("url" in sanitized.data.mediaItems[0], false);
    assert.equal(sanitized.data.mediaItems[0].thumbUrl, "https://pub-test.r2.dev/thumb.jpg");

    const publicDoc = {
      id: "vid-2",
      data: {
        channel: "videos",
        mediaType: "video",
        isSecret: false,
        secretPassword: "",
        videoUrl: "https://youtu.be/public123",
      },
    };
    const sanitizedPublic = sanitizePublicDoc(publicDoc);
    assert.equal("secretPassword" in sanitizedPublic.data, false);
    assert.equal(sanitizedPublic.data.videoUrl, "https://youtu.be/public123");
  });

  it("validates /api/verify-video method and input", async () => {
    const methodRes = await verifyVideoHandler({
      request: makeRequest("https://yenkive.pages.dev/api/verify-video", {
        method: "GET",
      }),
      env: TEST_ENV,
    });
    assert.equal(methodRes.status, 405);

    const missingIdRes = await verifyVideoHandler({
      request: makeRequest("https://yenkive.pages.dev/api/verify-video", {
        method: "POST",
        body: { password: "123" },
      }),
      env: TEST_ENV,
    });
    assert.equal(missingIdRes.status, 400);

    const noDbRes = await verifyVideoHandler({
      request: makeRequest("https://yenkive.pages.dev/api/verify-video", {
        method: "POST",
        body: { id: "vid-1", password: "123" },
      }),
      env: TEST_ENV,
    });
    assert.equal(noDbRes.status, 503);
  });

  it("applies Cloudflare edge Cache-Control only to successful public GET /api/items and keeps no-store on auth/writes/errors", async () => {
    const { cookie } = await loginAndGetCookie();

    // Auth & upload & error responses must remain no-store
    const sessionRes = await sessionHandler({
      request: makeRequest("https://yenkive.pages.dev/api/auth/session", {
        headers: { cookie },
      }),
      env: TEST_ENV,
    });
    assert.equal(sessionRes.headers.get("cache-control"), "no-store");

    const uploadRes = await uploadUrlHandler({
      request: makeRequest("https://yenkive.pages.dev/api/upload-url", {
        method: "POST",
        headers: { cookie },
        body: { filename: "sample.jpg", contentType: "image/jpeg" },
      }),
      env: TEST_ENV,
    });
    assert.equal(uploadRes.headers.get("cache-control"), "no-store");

    const errorReadRes = await itemsHandler({
      request: makeRequest("https://yenkive.pages.dev/api/items"),
      env: TEST_ENV,
    });
    assert.equal(errorReadRes.status, 503);
    assert.equal(errorReadRes.headers.get("cache-control"), "no-store");

    // Mock Neon HTTP SQL endpoint to verify 200 GET /api/items and write responses
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body || "{}"));
      const query = String(body.query || "");
      if (query.includes("CREATE TABLE") || query.includes("CREATE INDEX") || query.includes("DELETE FROM")) {
        return new Response(JSON.stringify({ rows: [], fields: [], rowCount: 0 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (query.includes("INSERT INTO items")) {
        return new Response(
          JSON.stringify({
            rows: [["post-1", JSON.stringify({ title: "hello" })]],
            fields: [
              { name: "id", dataTypeID: 25 },
              { name: "data", dataTypeID: 3802 },
            ],
            rowCount: 1,
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (query.includes("WHERE id =")) {
        const idParam = body.params?.[0];
        const rows =
          idParam === "missing-id"
            ? []
            : [[idParam, JSON.stringify({ title: "hello" })]];
        return new Response(
          JSON.stringify({
            rows,
            fields: [
              { name: "id", dataTypeID: 25 },
              { name: "data", dataTypeID: 3802 },
            ],
            rowCount: rows.length,
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          rows: [
            [
              "post-1",
              JSON.stringify({ title: "hello" }),
              "2026-12-18T00:00:00.000Z",
            ],
          ],
          fields: [
            { name: "id", dataTypeID: 25 },
            { name: "data", dataTypeID: 3802 },
            { name: "created_at", dataTypeID: 1184 },
          ],
          rowCount: 1,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    try {
      const dbEnv = {
        ...TEST_ENV,
        DATABASE_URL: "postgresql://user:pass@ep-test.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
      };

      const listRes = await itemsHandler({
        request: makeRequest("https://yenkive.pages.dev/api/items?size=10"),
        env: dbEnv,
      });
      assert.equal(listRes.status, 200);
      assert.equal(
        listRes.headers.get("cache-control"),
        "public, s-maxage=60, stale-while-revalidate=300"
      );

      const getRes = await itemsHandler({
        request: makeRequest("https://yenkive.pages.dev/api/items?id=post-1"),
        env: dbEnv,
      });
      assert.equal(getRes.status, 200);
      assert.equal(
        getRes.headers.get("cache-control"),
        "public, s-maxage=60, stale-while-revalidate=300"
      );

      const notFoundRes = await itemsHandler({
        request: makeRequest("https://yenkive.pages.dev/api/items?id=missing-id"),
        env: dbEnv,
      });
      assert.equal(notFoundRes.status, 404);
      assert.equal(notFoundRes.headers.get("cache-control"), "no-store");

      const putRes = await itemsHandler({
        request: makeRequest("https://yenkive.pages.dev/api/items", {
          method: "PUT",
          headers: { cookie },
          body: { id: "post-1", data: { title: "hello" } },
        }),
        env: dbEnv,
      });
      assert.equal(putRes.status, 200);
      assert.equal(putRes.headers.get("cache-control"), "no-store");

      const delRes = await itemsHandler({
        request: makeRequest("https://yenkive.pages.dev/api/items?id=post-1", {
          method: "DELETE",
          headers: { cookie },
        }),
        env: dbEnv,
      });
      assert.equal(delRes.status, 200);
      assert.equal(delRes.headers.get("cache-control"), "no-store");
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe("Cloudflare Pages Functions _middleware auth & canonical redirects", () => {
  it("redirects /home to / with 301", async () => {
    let nextCalled = false;
    const res = await middlewareHandler({
      request: makeRequest("https://yenkive.pages.dev/home"),
      env: TEST_ENV,
      next: async () => {
        nextCalled = true;
        return new Response("ok");
      },
    });
    assert.equal(nextCalled, false);
    assert.equal(res.status, 301);
    assert.equal(res.headers.get("location"), "/");

    const slashRes = await middlewareHandler({
      request: makeRequest("https://yenkive.pages.dev/home/"),
      env: TEST_ENV,
      next: async () => new Response("ok"),
    });
    assert.equal(slashRes.status, 301);
    assert.equal(slashRes.headers.get("location"), "/");
  });

  it("redirects unauthenticated GET /admin to /login with 302 preserving query string", async () => {
    let nextCalled = false;
    const res = await middlewareHandler({
      request: makeRequest("https://yenkive.pages.dev/admin?mode=manage&channel=photos"),
      env: TEST_ENV,
      next: async () => {
        nextCalled = true;
        return new Response("admin");
      },
    });
    assert.equal(nextCalled, false);
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/login?mode=manage&channel=photos");
    assert.equal(res.headers.get("cache-control"), "no-store");
  });

  it("allows authenticated GET /admin and redirects authenticated GET /login to /admin with 302", async () => {
    const { cookie } = await loginAndGetCookie();

    let nextCalled = false;
    const adminRes = await middlewareHandler({
      request: makeRequest("https://yenkive.pages.dev/admin", { headers: { cookie } }),
      env: TEST_ENV,
      next: async () => {
        nextCalled = true;
        return new Response("admin-ok", { status: 200 });
      },
    });
    assert.equal(nextCalled, true);
    assert.equal(adminRes.status, 200);

    const loginRes = await middlewareHandler({
      request: makeRequest("https://yenkive.pages.dev/login?edit=doc-7", { headers: { cookie } }),
      env: TEST_ENV,
      next: async () => new Response("login-ok", { status: 200 }),
    });
    assert.equal(loginRes.status, 302);
    assert.equal(loginRes.headers.get("location"), "/admin?edit=doc-7");
    assert.equal(loginRes.headers.get("cache-control"), "no-store");
  });

  it("passes through unauthenticated GET /login, normal routes, and non-GET requests", async () => {
    const loginRes = await middlewareHandler({
      request: makeRequest("https://yenkive.pages.dev/login"),
      env: TEST_ENV,
      next: async () => new Response("login-ok", { status: 200 }),
    });
    assert.equal(loginRes.status, 200);

    const musicRes = await middlewareHandler({
      request: makeRequest("https://yenkive.pages.dev/musics"),
      env: TEST_ENV,
      next: async () => new Response("musics-ok", { status: 200 }),
    });
    assert.equal(musicRes.status, 200);

    const postRes = await middlewareHandler({
      request: makeRequest("https://yenkive.pages.dev/admin", { method: "POST" }),
      env: TEST_ENV,
      next: async () => new Response("post-ok", { status: 200 }),
    });
    assert.equal(postRes.status, 200);
  });

  it("never shadows static MPA directories (/instagram, /rednote, /setlog, reels, channel), leaves /sns as 404, and rewrites only dynamic slugs via ASSETS", async () => {
    for (const staticPath of [
      "/",
      "/instagram",
      "/instagram/",
      "/instagram/reels",
      "/instagram/channel",
      "/rednote",
      "/setlog",
      "/photos",
      "/photos/selfie",
      "/photos/portrait",
      "/videos",
      "/videos/lives",
      "/videos/mv",
      "/musics",
      "/styles/instagram.css",
      "/sns",
      "/sns/instagram",
      "/sns/rednote",
    ]) {
      assert.equal(resolveDynamicEntryPath(staticPath), null, `${staticPath} must not be rewritten by dynamic fallback`);
    }

    assert.equal(resolveDynamicEntryPath("/instagram/2025-10-18"), "/instagram/");
    assert.equal(resolveDynamicEntryPath("/instagram/reels/2026-11-10"), "/instagram/reels/");
    assert.equal(resolveDynamicEntryPath("/rednote/2025-10-18-1"), "/rednote/");
    assert.equal(resolveDynamicEntryPath("/photos/daily"), "/photos/");
    assert.equal(resolveDynamicEntryPath("/videos/behind"), "/videos/");

    // Static /instagram calls context.next() and adds HTML revalidate Cache-Control
    let nextCalled = false;
    let assetsCalled = false;
    const igStaticRes = await middlewareHandler({
      request: makeRequest("https://yenkive.pages.dev/instagram"),
      env: {
        ...TEST_ENV,
        ASSETS: {
          fetch: async () => {
            assetsCalled = true;
            return new Response("wrong", { status: 200 });
          },
        },
      },
      next: async () => {
        nextCalled = true;
        return new Response("<html>instagram</html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      },
    });
    assert.equal(nextCalled, true);
    assert.equal(assetsCalled, false);
    assert.equal(igStaticRes.headers.get("cache-control"), "public, max-age=0, must-revalidate");

    // Dynamic /instagram/2025-10-18 fetches /instagram/ via env.ASSETS.fetch
    const fetchedUrls = [];
    const dynRes = await middlewareHandler({
      request: makeRequest("https://yenkive.pages.dev/instagram/2025-10-18"),
      env: {
        ...TEST_ENV,
        ASSETS: {
          fetch: async (req) => {
            const u = new URL(req.url);
            fetchedUrls.push(u.pathname);
            return new Response("<html>ig-entry</html>", {
              status: 200,
              headers: { "content-type": "text/html; charset=utf-8" },
            });
          },
        },
      },
      next: async () => new Response("404", { status: 404 }),
    });
    assert.deepEqual(fetchedUrls, ["/instagram/"]);
    assert.equal(dynRes.status, 200);
    assert.equal(await dynRes.text(), "<html>ig-entry</html>");
    assert.equal(dynRes.headers.get("cache-control"), "public, max-age=0, must-revalidate");
  });
});
