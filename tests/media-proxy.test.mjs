import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { onRequest as mediaHandler } from "../functions/media/[[path]].js";

function createMockR2Bucket(initialObjects = {}) {
  const store = new Map(Object.entries(initialObjects));
  const calls = [];

  return {
    calls,
    async head(key) {
      calls.push({ op: "head", key });
      const obj = store.get(key);
      if (!obj) return null;
      return {
        key,
        size: obj.data.byteLength,
        httpEtag: obj.httpEtag || `"etag-${key}"`,
        httpMetadata: obj.httpMetadata || {},
      };
    },
    async get(key, options = {}) {
      calls.push({ op: "get", key, options });
      const obj = store.get(key);
      if (!obj) return null;
      const total = obj.data.byteLength;
      let slice = obj.data;
      if (options?.range) {
        const offset = options.range.offset ?? 0;
        const length = options.range.length ?? total - offset;
        slice = obj.data.subarray(offset, offset + length);
      }
      return {
        key,
        size: total,
        httpEtag: obj.httpEtag || `"etag-${key}"`,
        httpMetadata: obj.httpMetadata || {},
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(slice));
            controller.close();
          },
        }),
      };
    },
  };
}

function createMockCache({ failPut = false } = {}) {
  const map = new Map();
  const putCalls = [];

  return {
    map,
    putCalls,
    async match(req) {
      const url = typeof req === "string" ? req : req.url;
      const cached = map.get(url);
      return cached ? cached.clone() : undefined;
    },
    async put(req, res) {
      const url = typeof req === "string" ? req : req.url;
      putCalls.push({ url, status: res.status, hasRangeReq: req.headers?.has("Range") });
      if (res.status === 206) {
        throw new TypeError("Partial response (status 206) cannot be cached");
      }
      if (failPut) {
        throw new Error("Simulated cache storage error");
      }
      const buf = await res.arrayBuffer();
      map.set(url, new Response(buf, { status: res.status, headers: res.headers }));
    },
  };
}

function makeContext({ url, method = "GET", headers = {}, bucket, cache, paramsPath }) {
  const pending = [];
  const request = new Request(url, { method, headers });
  const env = {
    ...(bucket ? { MEDIA_BUCKET: bucket } : {}),
    ...(cache ? { MEDIA_CACHE: cache } : {}),
  };
  return {
    pending,
    context: {
      request,
      env,
      params: paramsPath !== undefined ? { path: paramsPath } : {},
      waitUntil(promise) {
        pending.push(Promise.resolve(promise));
      },
    },
  };
}

describe("Cloudflare Pages R2 media proxy (/media/*)", () => {
  it("rejects empty paths, path traversal, and disallowed prefixes", async () => {
    const bucket = createMockR2Bucket();
    const cases = [
      { url: "https://yenkive.pages.dev/media/", paramsPath: [], status: 400 },
      { url: "https://yenkive.pages.dev/media/uploads/../secret.mp3", paramsPath: ["uploads", "..", "secret.mp3"], status: 403 },
      { url: "https://yenkive.pages.dev/media/uploads/%2e%2e/secret.mp3", paramsPath: ["uploads", "%2e%2e", "secret.mp3"], status: 403 },
      { url: "https://yenkive.pages.dev/media/private/secret.mp3", paramsPath: ["private", "secret.mp3"], status: 403 },
    ];

    for (const c of cases) {
      const { context } = makeContext({ url: c.url, bucket, paramsPath: c.paramsPath });
      const res = await mediaHandler(context);
      assert.equal(res.status, c.status);
      assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    }
  });

  it("returns 405 with Allow header for unsupported methods and 503 if binding missing", async () => {
    const bucket = createMockR2Bucket();
    const { context: postCtx } = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/audios/a.mp3",
      method: "POST",
      bucket,
      paramsPath: ["uploads", "audios", "a.mp3"],
    });
    const postRes = await mediaHandler(postCtx);
    assert.equal(postRes.status, 405);
    assert.equal(postRes.headers.get("Allow"), "GET, HEAD");
    assert.equal(postRes.headers.get("X-Content-Type-Options"), "nosniff");

    const { context: noBucketCtx } = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/audios/a.mp3",
      paramsPath: ["uploads", "audios", "a.mp3"],
    });
    const noBucketRes = await mediaHandler(noBucketCtx);
    assert.equal(noBucketRes.status, 503);
    assert.equal(noBucketRes.headers.get("X-Content-Type-Options"), "nosniff");
  });

  it("returns 404 for missing objects and supports HEAD, ETag, and If-None-Match (304)", async () => {
    const audioBytes = new TextEncoder().encode("0123456789");
    const bucket = createMockR2Bucket({
      "uploads/audios/cover-track.mp3": {
        data: audioBytes,
        httpEtag: '"abc-123"',
      },
    });
    const cache = createMockCache();

    const { context: notFoundCtx } = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/audios/missing.mp3",
      bucket,
      cache,
      paramsPath: ["uploads", "audios", "missing.mp3"],
    });
    const notFoundRes = await mediaHandler(notFoundCtx);
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundRes.headers.get("X-Content-Type-Options"), "nosniff");

    const { context: headCtx } = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/audios/cover-track.mp3",
      method: "HEAD",
      bucket,
      cache,
      paramsPath: ["uploads", "audios", "cover-track.mp3"],
    });
    const headRes = await mediaHandler(headCtx);
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get("Content-Length"), "10");
    assert.equal(headRes.headers.get("Content-Type"), "audio/mpeg");
    assert.equal(headRes.headers.get("ETag"), '"abc-123"');
    assert.equal(headRes.headers.get("Cache-Control"), "public, max-age=3600, must-revalidate");
    assert.equal(headRes.headers.get("X-Cache"), "MISS");
    assert.equal(headRes.headers.get("X-Cache-Range"), "0");
    assert.equal(await headRes.text(), "");

    const { context: condCtx } = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/audios/cover-track.mp3",
      headers: { "If-None-Match": '"abc-123"' },
      bucket,
      cache,
      paramsPath: ["uploads", "audios", "cover-track.mp3"],
    });
    const condRes = await mediaHandler(condCtx);
    assert.equal(condRes.status, 304);
    assert.equal(condRes.headers.get("ETag"), '"abc-123"');
    assert.equal(condRes.headers.get("X-Content-Type-Options"), "nosniff");
  });

  it("branches Cache-Control for hex hash / timestamp vs regular filenames and prefers R2 Content-Type", async () => {
    const bytes = new TextEncoder().encode("media-data");
    const bucket = createMockR2Bucket({
      "uploads/audios/20261210-mxh65uui-98dc68333b.mp3": {
        data: bytes,
        httpMetadata: { contentType: "audio/mp4" },
      },
      "uploads/photos/photo_1734500000123.jpg": {
        data: bytes,
      },
      "uploads/photos/avatar.webp": {
        data: bytes,
      },
    });

    const { context: hashCtx } = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/audios/20261210-mxh65uui-98dc68333b.mp3",
      bucket,
      paramsPath: ["uploads", "audios", "20261210-mxh65uui-98dc68333b.mp3"],
    });
    const hashRes = await mediaHandler(hashCtx);
    assert.equal(hashRes.headers.get("Content-Type"), "audio/mp4");
    assert.equal(hashRes.headers.get("Cache-Control"), "public, max-age=31536000, immutable");

    const { context: tsCtx } = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/photos/photo_1734500000123.jpg",
      bucket,
      paramsPath: ["uploads", "photos", "photo_1734500000123.jpg"],
    });
    const tsRes = await mediaHandler(tsCtx);
    assert.equal(tsRes.headers.get("Content-Type"), "image/jpeg");
    assert.equal(tsRes.headers.get("Cache-Control"), "public, max-age=31536000, immutable");

    const { context: plainCtx } = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/photos/avatar.webp",
      bucket,
      paramsPath: ["uploads", "photos", "avatar.webp"],
    });
    const plainRes = await mediaHandler(plainCtx);
    assert.equal(plainRes.headers.get("Content-Type"), "image/webp");
    assert.equal(plainRes.headers.get("Cache-Control"), "public, max-age=3600, must-revalidate");
  });

  it("normalizes cache key (ignoring query string) and serves MISS then HIT", async () => {
    const bytes = new TextEncoder().encode("hello-r2-cache");
    const bucket = createMockR2Bucket({
      "uploads/audios/20261210-a1b2c3d4.mp3": { data: bytes },
    });
    const cache = createMockCache();

    const first = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/audios/20261210-a1b2c3d4.mp3?v=1",
      bucket,
      cache,
      paramsPath: ["uploads", "audios", "20261210-a1b2c3d4.mp3"],
    });
    const res1 = await mediaHandler(first.context);
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get("X-Cache"), "MISS");
    assert.equal(res1.headers.get("X-Cache-Range"), "0");
    assert.equal(await res1.text(), "hello-r2-cache");
    await Promise.all(first.pending);

    assert.equal(cache.putCalls.length, 1);
    assert.equal(cache.putCalls[0].url, "https://yenkive.pages.dev/media/uploads/audios/20261210-a1b2c3d4.mp3");

    const second = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/audios/20261210-a1b2c3d4.mp3?v=2",
      bucket,
      cache,
      paramsPath: ["uploads", "audios", "20261210-a1b2c3d4.mp3"],
    });
    const res2 = await mediaHandler(second.context);
    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get("X-Cache"), "HIT");
    assert.equal(res2.headers.get("X-Cache-Range"), "0");
    assert.equal(await res2.text(), "hello-r2-cache");
    assert.equal(bucket.calls.length, 1);
  });

  it("handles initial Range MISS with partial R2 read + background full cache, then serves Range from cache HIT", async () => {
    const bytes = new TextEncoder().encode("0123456789");
    const bucket = createMockR2Bucket({
      "uploads/audios/20261210-deadbeef.mp3": { data: bytes },
    });
    const cache = createMockCache();

    const first = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/audios/20261210-deadbeef.mp3",
      headers: { Range: "bytes=0-1" },
      bucket,
      cache,
      paramsPath: ["uploads", "audios", "20261210-deadbeef.mp3"],
    });
    const res1 = await mediaHandler(first.context);
    assert.equal(res1.status, 206);
    assert.equal(res1.headers.get("Content-Range"), "bytes 0-1/10");
    assert.equal(res1.headers.get("Content-Length"), "2");
    assert.equal(res1.headers.get("X-Cache"), "MISS");
    assert.equal(res1.headers.get("X-Cache-Range"), "1");
    assert.equal(await res1.text(), "01");

    // Verify R2 was queried with partial range before waitUntil completes
    const rangeGetCall = bucket.calls.find((c) => c.op === "get" && c.options?.range);
    assert.deepEqual(rangeGetCall.options.range, { offset: 0, length: 2 });

    await Promise.all(first.pending);
    assert.equal(cache.putCalls.length, 1);
    assert.equal(cache.putCalls[0].status, 200);

    // Subsequent Range: bytes=6- (open-ended) from cache HIT
    const openEnd = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/audios/20261210-deadbeef.mp3",
      headers: { Range: "bytes=6-" },
      bucket,
      cache,
      paramsPath: ["uploads", "audios", "20261210-deadbeef.mp3"],
    });
    const res2 = await mediaHandler(openEnd.context);
    assert.equal(res2.status, 206);
    assert.equal(res2.headers.get("Content-Range"), "bytes 6-9/10");
    assert.equal(res2.headers.get("X-Cache"), "HIT");
    assert.equal(res2.headers.get("X-Cache-Range"), "1");
    assert.equal(await res2.text(), "6789");

    // Subsequent Range: bytes=-3 (suffix) from cache HIT
    const suffix = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/audios/20261210-deadbeef.mp3",
      headers: { Range: "bytes=-3" },
      bucket,
      cache,
      paramsPath: ["uploads", "audios", "20261210-deadbeef.mp3"],
    });
    const res3 = await mediaHandler(suffix.context);
    assert.equal(res3.status, 206);
    assert.equal(res3.headers.get("Content-Range"), "bytes 7-9/10");
    assert.equal(res3.headers.get("X-Cache"), "HIT");
    assert.equal(res3.headers.get("X-Cache-Range"), "1");
    assert.equal(await res3.text(), "789");
  });

  it("returns 416 Range Not Satisfiable for invalid or out-of-bounds ranges", async () => {
    const bytes = new TextEncoder().encode("0123456789");
    const bucket = createMockR2Bucket({
      "uploads/audios/20261210-deadbeef.mp3": { data: bytes },
    });
    const cache = createMockCache();

    for (const badRange of ["bytes=10-12", "bytes=5-2", "bytes=-0", "bytes=abc-def", "bytes=0-1,2-3"]) {
      const { context } = makeContext({
        url: "https://yenkive.pages.dev/media/uploads/audios/20261210-deadbeef.mp3",
        headers: { Range: badRange },
        bucket,
        cache,
        paramsPath: ["uploads", "audios", "20261210-deadbeef.mp3"],
      });
      const res = await mediaHandler(context);
      assert.equal(res.status, 416);
      assert.equal(res.headers.get("Content-Range"), "bytes */10");
      assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    }
  });

  it("skips caching for files over 50MB and streams normally even if cache.put fails", async () => {
    const smallBytes = new TextEncoder().encode("ok-stream");
    const largeSize = 51 * 1024 * 1024;
    const bucket = {
      async head(key) {
        if (key === "uploads/videos/large-12345678.mp4") {
          return { key, size: largeSize, httpEtag: '"large"', httpMetadata: {} };
        }
        return { key, size: smallBytes.byteLength, httpEtag: '"small"', httpMetadata: {} };
      },
      async get(key) {
        if (key === "uploads/videos/large-12345678.mp4") {
          return {
            key,
            size: largeSize,
            httpEtag: '"large"',
            httpMetadata: {},
            body: new ReadableStream({
              start(controller) {
                controller.enqueue(new Uint8Array([1, 2, 3]));
                controller.close();
              },
            }),
          };
        }
        return {
          key,
          size: smallBytes.byteLength,
          httpEtag: '"small"',
          httpMetadata: {},
          body: new ReadableStream({
            start(controller) {
              controller.enqueue(smallBytes);
              controller.close();
            },
          }),
        };
      },
    };

    const cache = createMockCache({ failPut: true });

    const largeCtx = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/videos/large-12345678.mp4",
      bucket,
      cache,
      paramsPath: ["uploads", "videos", "large-12345678.mp4"],
    });
    const largeRes = await mediaHandler(largeCtx.context);
    assert.equal(largeRes.status, 200);
    await Promise.all(largeCtx.pending);
    assert.equal(cache.putCalls.length, 0);

    const failPutCtx = makeContext({
      url: "https://yenkive.pages.dev/media/uploads/audios/20261210-12345678.mp3",
      bucket,
      cache,
      paramsPath: ["uploads", "audios", "20261210-12345678.mp3"],
    });
    const failPutRes = await mediaHandler(failPutCtx.context);
    assert.equal(failPutRes.status, 200);
    assert.equal(await failPutRes.text(), "ok-stream");
    await Promise.all(failPutCtx.pending);
  });
});
