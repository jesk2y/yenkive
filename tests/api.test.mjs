import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  importProjectModule,
  invokeHandler,
  loginAsAdmin,
  useIsolatedWorkdir,
} from "./helpers.mjs";

let restoreWorkdir;
let handlers;
let cookie;

before(async () => {
  restoreWorkdir = useIsolatedWorkdir();
  handlers = {
    login: (await importProjectModule("api/auth/login.js")).default,
    logout: (await importProjectModule("api/auth/logout.js")).default,
    session: (await importProjectModule("api/auth/session.js")).default,
    items: (await importProjectModule("api/items.js")).default,
    upload: (await importProjectModule("api/upload-url.js")).default,
    directUpload: (await importProjectModule("api/upload.js")).default,
  };
  ({ cookie } = await loginAsAdmin());
});

after(() => restoreWorkdir());

const authed = (extra = {}) => ({ headers: { cookie }, ...extra });

describe("auth", () => {
  it("returns unauthenticated session without cookie", async () => {
    const res = await invokeHandler(handlers.session);
    assert.equal(res.json.authenticated, false);
  });

  it("rejects wrong password", async () => {
    const res = await invokeHandler(handlers.login, {
      method: "POST",
      body: { id: "yenkive", password: "wrong" },
    });
    assert.equal(res.status, 401);
  });

  it("issues an HttpOnly session cookie for valid credentials", async () => {
    const { res } = await loginAsAdmin();
    assert.equal(res.status, 200);
    assert.match(res.headers.get("set-cookie"), /yenkive_session=.*HttpOnly/);
  });

  it("recognises a valid session cookie", async () => {
    const res = await invokeHandler(handlers.session, authed());
    assert.deepEqual(res.json, { authenticated: true, id: "yenkive" });
  });

  it("clears the cookie on logout", async () => {
    const res = await invokeHandler(handlers.logout, authed({ method: "POST" }));
    assert.match(res.headers.get("set-cookie"), /Max-Age=0/);
  });

  it("refuses to fall back to default credentials outside local mode", async () => {
    const { verifyCredentials } = await importProjectModule("api/_lib/auth.js");
    delete process.env.LOCAL_DEV_FALLBACK;
    try {
      const result = verifyCredentials("yenkive", "123123");
      assert.equal(result.ok, false);
      assert.equal(result.status, 503);
    } finally {
      process.env.LOCAL_DEV_FALLBACK = "1";
    }
  });
});

describe("items api", () => {
  const save = (id, data) =>
    invokeHandler(handlers.items, authed({ method: "PUT", body: { id, data } }));

  it("blocks writes without login", async () => {
    const res = await invokeHandler(handlers.items, {
      method: "PUT",
      body: { id: "x", data: { title: "nope" } },
    });
    assert.equal(res.status, 401);
  });

  it("paginates with cursor and hides the menu document", async () => {
    await save("__site_menus__", { _system: "menus" });
    for (const id of ["test-1", "test-2", "test-3"]) {
      await save(id, { title: id });
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const first = await invokeHandler(handlers.items, { url: "/api/items?size=2" });
    assert.equal(first.json.documents.length, 2);
    assert.equal(
      first.headers.get("cache-control"),
      "public, s-maxage=60, stale-while-revalidate=300"
    );
    assert.ok(first.json.nextCursor);
    assert.ok(first.json.documents.every((d) => d.id !== "__site_menus__"));

    const second = await invokeHandler(handlers.items, {
      url: `/api/items?size=2&after=${encodeURIComponent(first.json.nextCursor)}`,
    });
    assert.equal(second.json.documents.length, 1);
    assert.equal(second.json.nextCursor, null);
  });

  it("reads the menu document by id", async () => {
    const res = await invokeHandler(handlers.items, { url: "/api/items?id=__site_menus__" });
    assert.equal(res.json.id, "__site_menus__");
    assert.equal(
      res.headers.get("cache-control"),
      "public, s-maxage=60, stale-while-revalidate=300"
    );
  });

  it("deletes an item and returns 404 afterwards", async () => {
    const del = await invokeHandler(
      handlers.items,
      authed({ method: "DELETE", url: "/api/items?id=test-2" })
    );
    assert.equal(del.status, 200);
    assert.equal(del.headers.get("cache-control"), "no-store");

    const res = await invokeHandler(handlers.items, { url: "/api/items?id=test-2" });
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("cache-control"), "no-store");
  });

  it("rejects unsupported methods", async () => {
    const res = await invokeHandler(handlers.items, authed({ method: "PATCH" }));
    assert.equal(res.status, 405);
  });

  it("filters items by channel query param including legacy category fallback", async () => {
    await save("ig-1", { channel: "instagram", category: "Instagram", igKind: "feed", date: "2026-02-01" });
    await save("ig-legacy", { category: "Instagram", igKind: "feed", date: "2026-02-02" });
    await save("sl-1", { channel: "setlog", category: "Setlog", setlogKind: "text", date: "2026-02-03" });
    await save("rn-1", { channel: "rednote", category: "Rednote", title: "Note", date: "2026-02-04" });
    await save("ph-1", { channel: "photos", category: "Selfie", mediaType: "photo", date: "2026-02-05" });
    await save("vd-1", { channel: "videos", category: "lives", mediaType: "video", date: "2026-02-06" });
    await save("mu-1", { channel: "musics", category: "Musics", title: "Track", date: "2026-02-07" });

    const ig = await invokeHandler(handlers.items, { url: "/api/items?channel=instagram&size=50" });
    assert.deepEqual(
      ig.json.documents.map((d) => d.id).sort(),
      ["ig-1", "ig-legacy"]
    );

    const sns = await invokeHandler(handlers.items, { url: "/api/items?channel=sns&size=50" });
    assert.deepEqual(
      sns.json.documents.map((d) => d.id).sort(),
      ["ig-1", "ig-legacy", "rn-1", "sl-1"]
    );

    const photos = await invokeHandler(handlers.items, { url: "/api/items?channel=photos&size=50" });
    assert.ok(photos.json.documents.some((d) => d.id === "ph-1"));
    assert.ok(!photos.json.documents.some((d) => d.id === "ig-1"));

    const musics = await invokeHandler(handlers.items, { url: "/api/items?channel=musics&size=50" });
    assert.deepEqual(musics.json.documents.map((d) => d.id), ["mu-1"]);
  });
});

describe("upload-url api", () => {
  const requestUpload = (filename, contentType) =>
    invokeHandler(handlers.upload, authed({ method: "POST", body: { filename, contentType } }));

  it("requires login", async () => {
    const res = await invokeHandler(handlers.upload, {
      method: "POST",
      body: { filename: "a.jpg", contentType: "image/jpeg" },
    });
    assert.equal(res.status, 401);
  });

  it("rejects non-media content types", async () => {
    const res = await requestUpload("bad.exe", "application/x-msdownload");
    assert.equal(res.status, 400);
  });

  for (const [filename, contentType, folder] of [
    ["pic.jpg", "image/jpeg", "photos"],
    ["clip.mp4", "video/mp4", "videos"],
    ["track.mp3", "audio/mpeg", "audios"],
  ]) {
    it(`routes ${contentType} into uploads/${folder}`, async () => {
      const res = await requestUpload(filename, contentType);
      assert.equal(res.status, 200);
      assert.ok(res.json.key.startsWith(`uploads/${folder}/`));
      assert.equal(res.json.publicUrl, `/r2-upload/${res.json.key}`);
      assert.equal(res.json.cacheControl, "public, max-age=31536000, immutable");
    });
  }
});

describe("direct upload api image optimization", () => {
  it("resizes images wider than 800px to 800px and converts all PNGs to JPG", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const { Readable } = await import("node:stream");
    const sharp = (await import("sharp")).default;

    const invokeBinaryUpload = async (buffer, contentType, filename) => {
      const req = Readable.from([buffer]);
      req.method = "POST";
      req.url = "/api/upload";
      req.headers = {
        cookie,
        "content-type": contentType,
        "x-file-name": encodeURIComponent(filename),
      };
      const headers = new Map();
      let status = 200;
      let rawBody = "";
      const res = {
        get statusCode() {
          return status;
        },
        set statusCode(v) {
          status = v;
        },
        setHeader(k, v) {
          headers.set(k.toLowerCase(), v);
        },
        end(chunk = "") {
          rawBody += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
        },
      };
      await handlers.directUpload(req, res);
      return { status, json: JSON.parse(rawBody) };
    };

    // 1) Wide PNG (1200x900) -> resized to 800x600 and converted to JPG
    const widePng = await sharp({
      create: { width: 1200, height: 900, channels: 4, background: { r: 20, g: 120, b: 220, alpha: 0.5 } },
    })
      .png()
      .toBuffer();
    const res1 = await invokeBinaryUpload(widePng, "image/png", "sample.png");
    assert.equal(res1.status, 200);
    assert.equal(res1.json.contentType, "image/jpeg");
    assert.match(res1.json.key, /\.jpg$/);
    const saved1 = fs.readFileSync(path.join(process.cwd(), "r2-upload", res1.json.key));
    const meta1 = await sharp(saved1).metadata();
    assert.equal(meta1.format, "jpeg");
    assert.equal(meta1.width, 800);
    assert.equal(meta1.height, 600);

    // 2) Small PNG (500x400) -> keeps size 500x400 and still converts to JPG
    const smallPng = await sharp({
      create: { width: 500, height: 400, channels: 4, background: { r: 255, g: 100, b: 100, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const res2 = await invokeBinaryUpload(smallPng, "image/png", "small.png");
    assert.equal(res2.status, 200);
    assert.equal(res2.json.contentType, "image/jpeg");
    assert.match(res2.json.key, /\.jpg$/);
    const saved2 = fs.readFileSync(path.join(process.cwd(), "r2-upload", res2.json.key));
    const meta2 = await sharp(saved2).metadata();
    assert.equal(meta2.format, "jpeg");
    assert.equal(meta2.width, 500);
    assert.equal(meta2.height, 400);

    // 3) Wide JPEG (1000x500) -> resized to 800x400
    const wideJpg = await sharp({
      create: { width: 1000, height: 500, channels: 3, background: { r: 30, g: 30, b: 30 } },
    })
      .jpeg()
      .toBuffer();
    const res3 = await invokeBinaryUpload(wideJpg, "image/jpeg", "wide.jpg");
    assert.equal(res3.status, 200);
    assert.equal(res3.json.contentType, "image/jpeg");
    const saved3 = fs.readFileSync(path.join(process.cwd(), "r2-upload", res3.json.key));
    const meta3 = await sharp(saved3).metadata();
    assert.equal(meta3.format, "jpeg");
    assert.equal(meta3.width, 800);
    assert.equal(meta3.height, 400);
  });
});
