import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { requireAdmin } from "./_lib/auth.js";
import { methodNotAllowed, sendJson } from "./_lib/http.js";
import {
  buildMediaKey,
  createR2Client,
  getR2Config,
  isR2Configured,
  validateContentType,
} from "./_lib/r2.js";

function shouldUseLocalStorage() {
  return process.env.LOCAL_DEV_FALLBACK === "1" && !isR2Configured();
}

const CACHE_CONTROL = "public, max-age=31536000, immutable";

async function uploadToR2(bucket, key, buffer, contentType) {
  const cfg = getR2Config();
  const client = createR2Client(cfg);
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      CacheControl: CACHE_CONTROL,
    })
  );
  return `${cfg.publicUrl}/${key}`;
}

async function saveLocalFile(key, buffer) {
  const rootDir = path.resolve(process.cwd());
  const dest = path.join(rootDir, "r2-upload", key);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await fsp.writeFile(dest, buffer);
  return `/r2-upload/${key}`;
}

function extractAudioCoverBuffer(buffer) {
  try {
    let jpegIdx = buffer.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
    if (jpegIdx !== -1) {
      const slice = buffer.slice(jpegIdx, jpegIdx + 500000);
      return { buffer: slice, contentType: "image/jpeg" };
    }
    let pngIdx = buffer.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    if (pngIdx !== -1) {
      const slice = buffer.slice(pngIdx, pngIdx + 500000);
      return { buffer: slice, contentType: "image/png" };
    }
  } catch {}
  return null;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return methodNotAllowed(res, ["POST"]);
  }
  if (!requireAdmin(req, res)) return;

  try {
    // Simple multipart or binary body parser for single file upload
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);
    const contentType = req.headers["content-type"] || "image/jpeg";
    const filename = decodeURIComponent(req.headers["x-file-name"] || "upload.jpg");

    const mime = validateContentType(contentType);
    const isImage = mime.startsWith("image/");
    const isAudio = mime.startsWith("audio/");

    let originalBuffer = buffer;
    let thumbBuffer = null;
    let finalContentType = mime;
    let coverUrl = "";

    if (isImage) {
      // Convert PNG to JPEG or optimize with sharp
      const image = sharp(buffer).rotate();
      const metadata = await image.metadata();

      if (mime === "image/png") {
        originalBuffer = await image.jpeg({ quality: 94 }).toBuffer();
        finalContentType = "image/jpeg";
      } else {
        originalBuffer = await image.toBuffer();
      }

      // Generate thumbnail (max 600x600)
      thumbBuffer = await sharp(buffer)
        .rotate()
        .resize(600, 600, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();
    } else if (isAudio) {
      const extracted = extractAudioCoverBuffer(buffer);
      if (extracted) {
        try {
          const img = sharp(extracted.buffer).rotate();
          const coverBuf = await img.jpeg({ quality: 90 }).toBuffer();
          const coverKey = buildMediaKey(filename + "_cover.jpg", "image/jpeg");
          if (shouldUseLocalStorage()) {
            coverUrl = await saveLocalFile(coverKey, coverBuf);
          } else {
            const cfg = getR2Config();
            coverUrl = await uploadToR2(cfg.bucketName, coverKey, coverBuf, "image/jpeg");
          }
        } catch {}
      }
    }

    const baseKey = buildMediaKey(filename, finalContentType);
    const ext = path.extname(baseKey);
    const thumbKey = baseKey.replace(new RegExp(`${ext}$`, "i"), `_thumb${ext}`);

    let url = "";
    let thumbUrl = "";

    if (shouldUseLocalStorage()) {
      url = await saveLocalFile(baseKey, originalBuffer);
      if (thumbBuffer) {
        thumbUrl = await saveLocalFile(thumbKey, thumbBuffer);
      }
    } else {
      const cfg = getR2Config();
      if (!cfg.bucketName) {
        throw new Error("Cloudflare R2 버킷이 설정되지 않았습니다.");
      }
      url = await uploadToR2(cfg.bucketName, baseKey, originalBuffer, finalContentType);
      if (thumbBuffer) {
        thumbUrl = await uploadToR2(cfg.bucketName, thumbKey, thumbBuffer, "image/jpeg");
      }
    }

    return sendJson(res, 200, {
      url,
      coverUrl,
      thumbUrl: thumbUrl || url,
      key: baseKey,
      contentType: finalContentType,
    });
  } catch (err) {
    console.error("[api/upload] error:", err);
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || "파일 업로드 및 썸네일 생성 중 오류가 발생했습니다.",
    });
  }
}
