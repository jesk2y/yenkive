import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";
import { ensureSchema } from "../api/_lib/db.js";
import { loadProjectEnv } from "./_lib/env.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCAL_DB_FILE = path.join(ROOT_DIR, ".local-data", "items.json");
const LOCAL_MEDIA_PREFIXES = ["/r2-upload/", "/local-media/"];
const DRY_RUN = process.argv.includes("--dry-run");

function rewriteLocalMediaUrl(value, publicBaseUrl) {
  const prefix = LOCAL_MEDIA_PREFIXES.find((p) => value.startsWith(p));
  return prefix ? `${publicBaseUrl}/${value.slice(prefix.length)}` : null;
}

export function rewriteLocalMediaUrls(value, publicBaseUrl, stats = { count: 0 }) {
  if (typeof value === "string") {
    const rewritten = rewriteLocalMediaUrl(value, publicBaseUrl);
    if (rewritten === null) return value;
    stats.count += 1;
    return rewritten;
  }
  if (Array.isArray(value)) {
    return value.map((item) => rewriteLocalMediaUrls(item, publicBaseUrl, stats));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        rewriteLocalMediaUrls(v, publicBaseUrl, stats),
      ])
    );
  }
  return value;
}

function exitWith(message, code) {
  (code === 0 ? console.log : console.error)(message);
  process.exit(code);
}

async function readLocalEntries() {
  try {
    const store = JSON.parse(await fsp.readFile(LOCAL_DB_FILE, "utf8"));
    return Object.values(store || {}).filter((e) => e && e.id && e.data);
  } catch {
    return exitWith("로컬 DB(.local-data/items.json)에 미리 작성된 글이 없습니다.", 0);
  }
}

async function upsertEntry(sql, entry) {
  const createdAt = entry.createdAt || new Date().toISOString();
  const updatedAt = entry.updatedAt || createdAt;
  await sql`
    INSERT INTO items (id, data, created_at, updated_at)
    VALUES (${entry.id}, ${JSON.stringify(entry.data)}::jsonb, ${createdAt}::timestamptz, ${updatedAt}::timestamptz)
    ON CONFLICT (id)
    DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at
  `;
}

async function main() {
  await loadProjectEnv(ROOT_DIR);

  const entries = await readLocalEntries();
  if (entries.length === 0) exitWith("이관할 항목이 없습니다.", 0);

  const publicUrl = (process.env.R2_PUBLIC_URL || "").trim().replace(/\/+$/, "");
  if (!publicUrl) {
    exitWith("오류: .env.local에 R2_PUBLIC_URL(예: https://pub-xxxx.r2.dev)을 입력해 주세요.", 1);
  }

  const stats = { count: 0 };
  const transformed = entries.map((entry) => ({
    ...entry,
    data: rewriteLocalMediaUrls(entry.data, publicUrl, stats),
  }));

  if (DRY_RUN) {
    exitWith(
      `[DRY RUN] 총 ${transformed.length}개 항목 이관 예정 (로컬 미디어 URL ${stats.count}건 -> ${publicUrl}/... 로 변환)`,
      0
    );
  }

  const dbUrl = (process.env.DATABASE_URL || process.env.POSTGRES_URL || "").trim();
  if (!dbUrl) exitWith("오류: .env.local에 Neon DATABASE_URL을 입력해 주세요.", 1);

  const sql = neon(dbUrl);
  await ensureSchema(sql);

  for (const [index, entry] of transformed.entries()) {
    await upsertEntry(sql, entry);
    console.log(`[${index + 1}/${transformed.length}] 이관 완료: ${entry.id}`);
  }

  console.log(
    `\n완료! 총 ${transformed.length}개 항목을 Neon DB로 옮겼습니다. (미디어 URL ${stats.count}건 자동 변환)`
  );
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
