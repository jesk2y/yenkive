import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createR2Client, getR2Config } from "../api/_lib/r2.js";
import { loadProjectEnv } from "./_lib/env.mjs";
import { getMimeType } from "./_lib/mime.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const R2_UPLOAD_DIR = path.join(ROOT_DIR, "r2-upload");
const DRY_RUN = process.argv.includes("--dry-run");
const FORCE = process.argv.includes("--force");
const IGNORED_NAMES = new Set([".ds_store", "thumbs.db", ".gitkeep", "desktop.ini"]);
const CACHE_CONTROL = "public, max-age=31536000, immutable";

async function collectFiles(dir, baseDir = dir) {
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
      results.push(...(await collectFiles(fullPath, baseDir)));
    } else if (entry.isFile()) {
      const key = path.relative(baseDir, fullPath).split(path.sep).join("/");
      results.push({ fullPath, key });
    }
  }
  return results;
}

async function objectExists(client, bucket, key) {
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}

async function uploadFile(client, bucket, { fullPath, key }) {
  const stat = await fsp.stat(fullPath);
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: fs.createReadStream(fullPath),
      ContentLength: stat.size,
      ContentType: getMimeType(fullPath),
      CacheControl: CACHE_CONTROL,
    })
  );
}

function exitWith(message, code) {
  (code === 0 ? console.log : console.error)(message);
  process.exit(code);
}

await loadProjectEnv(ROOT_DIR);

const files = await collectFiles(R2_UPLOAD_DIR);
if (files.length === 0) {
  exitWith("r2-upload 폴더에 업로드할 파일이 없습니다.", 0);
}

if (DRY_RUN) {
  const list = files.map((f) => `  - ${f.key}`).join("\n");
  exitWith(`[DRY RUN] 총 ${files.length}개 파일이 다음 R2 경로로 업로드됩니다:\n${list}`, 0);
}

const cfg = getR2Config();
if (!cfg.accountId || !cfg.accessKeyId || !cfg.secretAccessKey || !cfg.bucketName) {
  exitWith(
    "오류: .env.local에 R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME을 먼저 입력해 주세요.",
    1
  );
}

const client = createR2Client(cfg);
let uploaded = 0;
let skipped = 0;

for (const [index, file] of files.entries()) {
  const prefix = `[${index + 1}/${files.length}]`;

  if (!FORCE && (await objectExists(client, cfg.bucketName, file.key))) {
    skipped += 1;
    console.log(`${prefix} 건너뜀 (이미 존재): ${file.key}`);
    continue;
  }

  await uploadFile(client, cfg.bucketName, file);
  uploaded += 1;
  console.log(`${prefix} 업로드 완료: ${file.key}`);
}

console.log(`\n완료! 총 ${files.length}개 중 ${uploaded}개 업로드, ${skipped}개 건너뜀.`);
