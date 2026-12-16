import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { importProjectModule } from "./helpers.mjs";

describe("r2 helpers", () => {
  it("builds media keys by mime folder and keeps the extension", async () => {
    const { buildMediaKey, getMediaFolder } = await importProjectModule("api/_lib/r2.js");
    assert.equal(getMediaFolder("image/png"), "photos");
    assert.equal(getMediaFolder("text/plain"), "files");
    assert.match(buildMediaKey("Shot.JPEG", "image/jpeg"), /^uploads\/photos\/\d{8}-.+\.jpg$/);
    assert.match(buildMediaKey("noext", "audio/mpeg"), /\.mp3$/);
    assert.match(buildMediaKey("noext", "application/zip"), /\.bin$/);
  });

  it("creates a presigned R2 url without forcing checksum headers", async () => {
    const { createPresignedUpload } = await importProjectModule("api/_lib/r2.js");
    Object.assign(process.env, {
      R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
      R2_ACCESS_KEY_ID: "test-access-key",
      R2_SECRET_ACCESS_KEY: "test-secret-key",
      R2_BUCKET_NAME: "yenkive-media",
      R2_PUBLIC_URL: "https://pub-test123.r2.dev/",
    });

    try {
      const signed = await createPresignedUpload({
        filename: "concert.mp4",
        contentType: "video/mp4",
      });
      assert.match(
        signed.uploadUrl,
        /^https:\/\/0123456789abcdef0123456789abcdef\.r2\.cloudflarestorage\.com\/yenkive-media\/uploads\/videos\//
      );
      assert.ok(signed.uploadUrl.includes("X-Amz-Signature="));
      assert.ok(!signed.uploadUrl.includes("x-amz-checksum-crc32"));
      assert.ok(signed.publicUrl.startsWith("https://pub-test123.r2.dev/uploads/videos/"));
    } finally {
      for (const key of [
        "R2_ACCOUNT_ID",
        "R2_ACCESS_KEY_ID",
        "R2_SECRET_ACCESS_KEY",
        "R2_BUCKET_NAME",
        "R2_PUBLIC_URL",
      ]) {
        delete process.env[key];
      }
    }
  });
});

describe("sync-db url rewriting", () => {
  it("rewrites local media urls deeply and counts them", async () => {
    const { rewriteLocalMediaUrls } = await importProjectModule("scripts/sync-db.mjs");
    const stats = { count: 0 };
    const result = rewriteLocalMediaUrls(
      {
        coverUrl: "/r2-upload/uploads/photos/a.jpg",
        images: ["/r2-upload/uploads/photos/a.jpg", "https://external.example/b.jpg"],
        videoUrl: "/r2-upload/uploads/videos/c.mp4",
        audioUrl: "/local-media/uploads/audios/d.mp3",
      },
      "https://pub-demo.r2.dev",
      stats
    );

    assert.equal(stats.count, 4);
    assert.equal(result.coverUrl, "https://pub-demo.r2.dev/uploads/photos/a.jpg");
    assert.equal(result.images[1], "https://external.example/b.jpg");
    assert.equal(result.audioUrl, "https://pub-demo.r2.dev/uploads/audios/d.mp3");
  });
});

describe("local store", () => {
  it("sorts newest first and pages through a cursor", async () => {
    const os = await import("node:os");
    const path = await import("node:path");
    const fs = await import("node:fs");
    const { setLocalItem, listLocalItems } = await importProjectModule("api/_lib/local-store.js");
    const { encodeCursor, decodeCursor } = await importProjectModule("api/_lib/db.js");

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yenkive-store-"));
    const file = path.join(dir, "items.json");
    try {
      for (const id of ["a", "b", "c"]) {
        await setLocalItem(id, { title: id }, file);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }

      const page = await listLocalItems({ limit: 2, filePath: file, encodeCursor });
      assert.deepEqual(page.documents.map((d) => d.id), ["c", "b"]);

      const next = await listLocalItems({
        limit: 2,
        filePath: file,
        encodeCursor,
        cursor: decodeCursor(page.nextCursor),
      });
      assert.deepEqual(next.documents.map((d) => d.id), ["a"]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
