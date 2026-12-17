import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { onRequest as loginHandler } from "../functions/api/auth/login.js";
import { onRequest as logoutHandler } from "../functions/api/auth/logout.js";
import { onRequest as sessionHandler } from "../functions/api/auth/session.js";
import { onRequest as itemsHandler } from "../functions/api/items.js";
import { onRequest as uploadUrlHandler } from "../functions/api/upload-url.js";
import { onRequest as aiSyncHandler } from "../functions/api/ai-sync.js";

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
    assert.match(
      data.uploadUrl,
      /^https:\/\/acc1234567890\.r2\.cloudflarestorage\.com\/yenkive-media\/uploads\/photos\//
    );
  });

  it("handles /api/ai-sync fallback timing without API key", async () => {
    const res = await aiSyncHandler({
      request: makeRequest("https://yenkive.pages.dev/api/ai-sync", {
        method: "POST",
        body: { lyrics: ["line 1", "line 2"], durationSec: 90 },
      }),
      env: {},
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.syncData.length, 2);
    assert.equal(data.syncData[0].time, 30);
    assert.equal(data.syncData[1].time, 60);
  });
});
