import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { ListObjectsV2Command, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createR2Client, getR2Config, isR2Configured } from "../api/_lib/r2.js";
import { loadProjectEnv } from "./_lib/env.mjs";
import { getMimeType } from "./_lib/mime.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const R2_UPLOAD_DIR = path.join(ROOT_DIR, "r2-upload");
const DRY_RUN = process.argv.includes("--dry-run");
const IGNORED_NAMES = new Set([".ds_store", "thumbs.db", ".gitkeep", "desktop.ini"]);
const CACHE_CONTROL = "public, max-age=31536000, immutable";

async function collectImageFiles(dir, baseDir = dir) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const results = [];
  for (const entry of entries) {
    if (IGNORED_NAMES.has(entry.name.toLowerCase())) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectImageFiles(fullPath, baseDir)));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if ([".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext)) {
        if (!entry.name.includes("_thumb")) {
          const key = path.relative(baseDir, fullPath).split(path.sep).join("/");
          results.push({ fullPath, key });
        }
      }
    }
  }
  return results;
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function main() {
  await loadProjectEnv(ROOT_DIR);
  console.log("기존 이미지 썸네일 일괄 생성 및 변환 작업 시작...");

  const useR2 = isR2Configured();
  const cfg = getR2Config();
  let client = null;

  if (useR2) {
    client = createR2Client(cfg);
    console.log(`Cloudflare R2 버킷(${cfg.bucketName})에서 이미지 목록을 조회합니다...`);
  } else {
    console.log(`로컬 폴더(${R2_UPLOAD_DIR})에서 이미지 목록을 조회합니다...`);
  }

  let imageFiles = [];

  if (useR2 && client) {
    try {
      let continuationToken;
      const objects = [];
      do {
        const res = await client.send(
          new ListObjectsV2Command({
            Bucket: cfg.bucketName,
            Prefix: "uploads/",
            ContinuationToken: continuationToken,
          })
        );
        if (res.Contents) objects.push(...res.Contents);
        continuationToken = res.NextContinuationToken;
      } while (continuationToken);

      for (const obj of objects) {
        const key = obj.Key;
        const ext = path.extname(key).toLowerCase();
        if ([".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext) && !key.includes("_thumb")) {
          // Check if thumb already exists
          const thumbKey = key.replace(new RegExp(`${ext}$`, "i"), `_thumb${ext}`);
          const thumbExists = objects.some((o) => o.Key === thumbKey);
          if (!thumbExists) {
            imageFiles.push({ key, remote: true });
          }
        }
      }
    } catch (err) {
      console.error("R2 목록 조회 중 오류:", err);
    }
  }

  // Also collect local files
  const localFiles = await collectImageFiles(R2_UPLOAD_DIR);
  for (const f of localFiles) {
    const ext = path.extname(f.key);
    const thumbKey = f.key.replace(new RegExp(`${ext}$`, "i"), `_thumb${ext}`);
    const thumbPath = path.join(R2_UPLOAD_DIR, thumbKey);
    if (!fs.existsSync(thumbPath)) {
      if (!imageFiles.some((item) => item.key === f.key)) {
        imageFiles.push({ fullPath: f.fullPath, key: f.key, remote: false });
      }
    }
  }

  console.log(`총 ${imageFiles.length}개의 처리할 원본 이미지를 발견했습니다.`);

  if (DRY_RUN) {
    console.log("[DRY RUN] 대상 파일 목록:");
    imageFiles.forEach((f) => console.log(`  - ${f.key}`));
    return;
  }

  let processed = 0;
  for (const [index, file] of imageFiles.entries()) {
    const prefix = `[${index + 1}/${imageFiles.length}]`;
    try {
      let buffer;
      const ext = path.extname(file.key);
      const thumbKey = file.key.replace(new RegExp(`${ext}$`, "i"), `_thumb${ext}`);

      if (file.remote && useR2 && client) {
        const res = await client.send(
          new GetObjectCommand({ Bucket: cfg.bucketName, Key: file.key })
        );
        buffer = await streamToBuffer(res.Body);
      } else if (file.fullPath) {
        buffer = await fsp.readFile(file.fullPath);
      } else {
        continue;
      }

      const thumbBuffer = await sharp(buffer)
        .rotate()
        .resize(600, 600, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();

      if (useR2 && client) {
        await client.send(
          new PutObjectCommand({
            Bucket: cfg.bucketName,
            Key: thumbKey,
            Body: thumbBuffer,
            ContentType: "image/jpeg",
            CacheControl: CACHE_CONTROL,
          })
        );
      }

      const localThumbPath = path.join(R2_UPLOAD_DIR, thumbKey);
      await fsp.mkdir(path.dirname(localThumbPath), { recursive: true });
      await fsp.writeFile(localThumbPath, thumbBuffer);

      processed += 1;
      console.log(`${prefix} 썸네일 생성 완료: ${thumbKey}`);
    } catch (err) {
      console.error(`${prefix} 썸네일 생성 실패 (${file.key}):`, err?.message || err);
    }
  }

  console.log(`\n썸네일 일괄 생성 완료! 총 ${processed}개 생성됨.`);
}

main().catch((err) => {
  console.error("썸네일 생성 스크립트 실행 오류:", err);
  process.exit(1);
});
