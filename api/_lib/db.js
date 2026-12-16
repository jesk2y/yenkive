import { neon } from "@neondatabase/serverless";
import { createHttpError } from "./http.js";
import {
  deleteLocalItem,
  getLocalItem,
  listLocalItems,
  setLocalItem,
} from "./local-store.js";

export const MENU_DOC_ID = "__site_menus__";

const MAX_DOC_ID_LENGTH = 128;
const DEFAULT_PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 100;

let cachedSql = null;
let schemaReady = false;

function getConnectionString() {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    ""
  ).trim();
}

function isLocalFallbackEnabled() {
  return !getConnectionString() || process.env.LOCAL_DEV_FALLBACK === "1";
}

export async function ensureSchema(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS idx_items_created_at_id
    ON items (created_at DESC, id DESC)
  `;
}

async function getSql() {
  const url = getConnectionString();
  if (!url) {
    throw createHttpError(
      503,
      "DATABASE_URL 환경변수가 설정되지 않았습니다. Vercel 프로젝트에서 Neon DB를 연결해 주세요."
    );
  }
  cachedSql ??= neon(url);
  if (!schemaReady) {
    await ensureSchema(cachedSql);
    schemaReady = true;
  }
  return cachedSql;
}

export function encodeCursor(createdAt, id) {
  const payload = { c: new Date(createdAt).toISOString(), i: String(id) };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(cursor) {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(String(cursor), "base64url").toString("utf8")
    );
    return parsed?.c && parsed?.i
      ? { c: String(parsed.c), i: String(parsed.i) }
      : null;
  } catch {
    return null;
  }
}

export function sanitizeDocData(data) {
  if (!data || typeof data !== "object") return data;
  const copy = { ...data };
  if (typeof copy.coverUrl === "string" && copy.coverUrl.includes("unsplash.com")) {
    copy.coverUrl = "";
  }
  if (Array.isArray(copy.images)) {
    copy.images = copy.images.map((img) => (typeof img === "string" && img.includes("unsplash.com") ? "" : img)).filter(Boolean);
  }
  return copy;
}

function rowToDoc(row) {
  const data = typeof row.data === "string" ? JSON.parse(row.data) : row.data;
  const doc = { id: row.id, data: sanitizeDocData(data) };
  if (row.created_at) {
    doc.createdAt = new Date(row.created_at).toISOString();
  }
  return doc;
}

function normalizeDocId(id) {
  const cleanId = String(id || "").trim();
  if (!cleanId || cleanId.length > MAX_DOC_ID_LENGTH) {
    throw createHttpError(400, "올바르지 않은 문서 ID입니다.");
  }
  return cleanId;
}

function normalizePageSize(size) {
  return Math.max(1, Math.min(MAX_PAGE_SIZE, Number(size) || DEFAULT_PAGE_SIZE));
}

export function normalizeChannelFilter(channel) {
  const clean = String(channel || "").trim().toLowerCase();
  if (!clean || clean === "all") return "";
  return clean;
}

export function matchesChannelFilter(data, channel) {
  const ch = normalizeChannelFilter(channel);
  if (!ch) return true;
  const d = data || {};
  const docChannel = String(d.channel || "").trim().toLowerCase();
  const docCategory = String(d.category || "").trim().toLowerCase();
  const docMediaType = String(d.mediaType || "").trim().toLowerCase();

  if (ch === "instagram") {
    return docChannel === "instagram" || docCategory === "instagram";
  }
  if (ch === "setlog") {
    return docChannel === "setlog" || docCategory === "setlog";
  }
  if (ch === "rednote") {
    return docChannel === "rednote" || docCategory === "rednote";
  }
  if (ch === "sns") {
    return (
      docChannel === "instagram" ||
      docChannel === "setlog" ||
      docChannel === "rednote" ||
      docCategory === "instagram" ||
      docCategory === "setlog" ||
      docCategory === "rednote"
    );
  }
  if (ch === "photos") {
    if (docChannel === "photos") return true;
    if (docChannel) return false;
    return (
      ["selfie", "portrait", "셀피", "포트레이트"].includes(docCategory) ||
      docMediaType === "photo"
    );
  }
  if (ch === "videos") {
    if (docChannel === "videos") return true;
    if (docChannel) return false;
    return (
      ["lives", "live", "mv", "etc", "라이브", "뮤비", "뮤직비디오", "기타"].includes(docCategory) ||
      docMediaType === "video"
    );
  }
  if (ch === "musics") {
    return (
      docChannel === "musics" ||
      ["musics", "music", "음악"].includes(docCategory)
    );
  }

  return docChannel === ch || docCategory === ch;
}

async function queryPage(sql, cursor, fetchLimit, channel) {
  const ch = normalizeChannelFilter(channel);
  const hasCursor = Boolean(cursor);
  const cursorC = cursor?.c || null;
  const cursorI = cursor?.i || null;

  if (!ch) {
    if (!hasCursor) {
      return sql`
        SELECT id, data, created_at
        FROM items
        WHERE id <> ${MENU_DOC_ID}
        ORDER BY created_at DESC, id DESC
        LIMIT ${fetchLimit}
      `;
    }
    return sql`
      SELECT id, data, created_at
      FROM items
      WHERE id <> ${MENU_DOC_ID}
        AND (
          created_at < ${cursorC}::timestamptz
          OR (created_at = ${cursorC}::timestamptz AND id < ${cursorI})
        )
      ORDER BY created_at DESC, id DESC
      LIMIT ${fetchLimit}
    `;
  }

  if (ch === "instagram" || ch === "setlog" || ch === "rednote") {
    if (!hasCursor) {
      return sql`
        SELECT id, data, created_at
        FROM items
        WHERE id <> ${MENU_DOC_ID}
          AND (
            LOWER(COALESCE(data->>'channel', '')) = ${ch}
            OR LOWER(COALESCE(data->>'category', '')) = ${ch}
          )
        ORDER BY created_at DESC, id DESC
        LIMIT ${fetchLimit}
      `;
    }
    return sql`
      SELECT id, data, created_at
      FROM items
      WHERE id <> ${MENU_DOC_ID}
        AND (
          LOWER(COALESCE(data->>'channel', '')) = ${ch}
          OR LOWER(COALESCE(data->>'category', '')) = ${ch}
        )
        AND (
          created_at < ${cursorC}::timestamptz
          OR (created_at = ${cursorC}::timestamptz AND id < ${cursorI})
        )
      ORDER BY created_at DESC, id DESC
      LIMIT ${fetchLimit}
    `;
  }

  if (ch === "sns") {
    if (!hasCursor) {
      return sql`
        SELECT id, data, created_at
        FROM items
        WHERE id <> ${MENU_DOC_ID}
          AND (
            LOWER(COALESCE(data->>'channel', '')) IN ('instagram', 'setlog', 'rednote')
            OR LOWER(COALESCE(data->>'category', '')) IN ('instagram', 'setlog', 'rednote')
          )
        ORDER BY created_at DESC, id DESC
        LIMIT ${fetchLimit}
      `;
    }
    return sql`
      SELECT id, data, created_at
      FROM items
      WHERE id <> ${MENU_DOC_ID}
        AND (
          LOWER(COALESCE(data->>'channel', '')) IN ('instagram', 'setlog', 'rednote')
          OR LOWER(COALESCE(data->>'category', '')) IN ('instagram', 'setlog', 'rednote')
        )
        AND (
          created_at < ${cursorC}::timestamptz
          OR (created_at = ${cursorC}::timestamptz AND id < ${cursorI})
        )
      ORDER BY created_at DESC, id DESC
      LIMIT ${fetchLimit}
    `;
  }

  if (ch === "photos") {
    if (!hasCursor) {
      return sql`
        SELECT id, data, created_at
        FROM items
        WHERE id <> ${MENU_DOC_ID}
          AND (
            LOWER(COALESCE(data->>'channel', '')) = 'photos'
            OR (
              COALESCE(data->>'channel', '') = ''
              AND (
                LOWER(COALESCE(data->>'category', '')) IN ('selfie', 'portrait', '셀피', '포트레이트')
                OR LOWER(COALESCE(data->>'mediaType', '')) = 'photo'
              )
            )
          )
        ORDER BY created_at DESC, id DESC
        LIMIT ${fetchLimit}
      `;
    }
    return sql`
      SELECT id, data, created_at
      FROM items
      WHERE id <> ${MENU_DOC_ID}
        AND (
          LOWER(COALESCE(data->>'channel', '')) = 'photos'
          OR (
            COALESCE(data->>'channel', '') = ''
            AND (
              LOWER(COALESCE(data->>'category', '')) IN ('selfie', 'portrait', '셀피', '포트레이트')
              OR LOWER(COALESCE(data->>'mediaType', '')) = 'photo'
            )
          )
        )
        AND (
          created_at < ${cursorC}::timestamptz
          OR (created_at = ${cursorC}::timestamptz AND id < ${cursorI})
        )
      ORDER BY created_at DESC, id DESC
      LIMIT ${fetchLimit}
    `;
  }

  if (ch === "videos") {
    if (!hasCursor) {
      return sql`
        SELECT id, data, created_at
        FROM items
        WHERE id <> ${MENU_DOC_ID}
          AND (
            LOWER(COALESCE(data->>'channel', '')) = 'videos'
            OR (
              COALESCE(data->>'channel', '') = ''
              AND (
                LOWER(COALESCE(data->>'category', '')) IN ('lives', 'live', 'mv', 'etc', '라이브', '뮤비', '뮤직비디오', '기타')
                OR LOWER(COALESCE(data->>'mediaType', '')) = 'video'
              )
            )
          )
        ORDER BY created_at DESC, id DESC
        LIMIT ${fetchLimit}
      `;
    }
    return sql`
      SELECT id, data, created_at
      FROM items
      WHERE id <> ${MENU_DOC_ID}
        AND (
          LOWER(COALESCE(data->>'channel', '')) = 'videos'
          OR (
            COALESCE(data->>'channel', '') = ''
            AND (
              LOWER(COALESCE(data->>'category', '')) IN ('lives', 'live', 'mv', 'etc', '라이브', '뮤비', '뮤직비디오', '기타')
              OR LOWER(COALESCE(data->>'mediaType', '')) = 'video'
            )
          )
        )
        AND (
          created_at < ${cursorC}::timestamptz
          OR (created_at = ${cursorC}::timestamptz AND id < ${cursorI})
        )
      ORDER BY created_at DESC, id DESC
      LIMIT ${fetchLimit}
    `;
  }

  if (ch === "musics") {
    if (!hasCursor) {
      return sql`
        SELECT id, data, created_at
        FROM items
        WHERE id <> ${MENU_DOC_ID}
          AND (
            LOWER(COALESCE(data->>'channel', '')) = 'musics'
            OR LOWER(COALESCE(data->>'category', '')) IN ('musics', 'music', '음악')
          )
        ORDER BY created_at DESC, id DESC
        LIMIT ${fetchLimit}
      `;
    }
    return sql`
      SELECT id, data, created_at
      FROM items
      WHERE id <> ${MENU_DOC_ID}
        AND (
          LOWER(COALESCE(data->>'channel', '')) = 'musics'
          OR LOWER(COALESCE(data->>'category', '')) IN ('musics', 'music', '음악')
        )
        AND (
          created_at < ${cursorC}::timestamptz
          OR (created_at = ${cursorC}::timestamptz AND id < ${cursorI})
        )
      ORDER BY created_at DESC, id DESC
      LIMIT ${fetchLimit}
    `;
  }

  if (!hasCursor) {
    return sql`
      SELECT id, data, created_at
      FROM items
      WHERE id <> ${MENU_DOC_ID}
        AND (
          LOWER(COALESCE(data->>'channel', '')) = ${ch}
          OR LOWER(COALESCE(data->>'category', '')) = ${ch}
        )
      ORDER BY created_at DESC, id DESC
      LIMIT ${fetchLimit}
    `;
  }
  return sql`
    SELECT id, data, created_at
    FROM items
    WHERE id <> ${MENU_DOC_ID}
      AND (
        LOWER(COALESCE(data->>'channel', '')) = ${ch}
        OR LOWER(COALESCE(data->>'category', '')) = ${ch}
      )
      AND (
        created_at < ${cursorC}::timestamptz
        OR (created_at = ${cursorC}::timestamptz AND id < ${cursorI})
      )
    ORDER BY created_at DESC, id DESC
    LIMIT ${fetchLimit}
  `;
}

export async function listItems({ size, after = null, channel = null } = {}) {
  const limit = normalizePageSize(size);
  const cursor = decodeCursor(after);
  const cleanChannel = normalizeChannelFilter(channel);

  if (isLocalFallbackEnabled()) {
    return listLocalItems({
      limit,
      cursor,
      channel: cleanChannel,
      excludeId: MENU_DOC_ID,
      encodeCursor,
    });
  }

  const sql = await getSql();
  const rows = await queryPage(sql, cursor, limit + 1, cleanChannel);
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows[pageRows.length - 1];

  return {
    documents: pageRows.map(rowToDoc),
    nextCursor: hasMore && last ? encodeCursor(last.created_at, last.id) : null,
  };
}

export async function getItem(id) {
  const cleanId = String(id || "").trim();
  if (!cleanId) return null;

  if (isLocalFallbackEnabled()) return getLocalItem(cleanId);

  const sql = await getSql();
  const rows = await sql`SELECT id, data FROM items WHERE id = ${cleanId} LIMIT 1`;
  return rows.length > 0 ? rowToDoc(rows[0]) : null;
}

export async function setItem(id, data) {
  const cleanId = normalizeDocId(id);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw createHttpError(400, "저장할 데이터 형식이 올바르지 않습니다.");
  }

  if (isLocalFallbackEnabled()) return setLocalItem(cleanId, data);

  const sql = await getSql();
  const rows = await sql`
    INSERT INTO items (id, data, updated_at)
    VALUES (${cleanId}, ${JSON.stringify(data)}::jsonb, NOW())
    ON CONFLICT (id)
    DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
    RETURNING id, data
  `;
  return rowToDoc(rows[0]);
}

export async function deleteItem(id) {
  const cleanId = String(id || "").trim();
  if (!cleanId) {
    throw createHttpError(400, "삭제할 문서 ID가 필요합니다.");
  }

  if (isLocalFallbackEnabled()) return deleteLocalItem(cleanId);

  const sql = await getSql();
  await sql`DELETE FROM items WHERE id = ${cleanId}`;
  return { ok: true, id: cleanId };
}
