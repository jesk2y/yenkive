import fs from "node:fs/promises";
import fsp from "node:fs/promises";
import path from "node:path";

import { matchesChannelFilter, sanitizeDocData } from "./db.js";

const DEFAULT_STORE_FILE = path.resolve(process.cwd(), ".local-data", "items.json");

async function readStore(filePath) {
  try {
    const raw = await fsp.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function writeStore(filePath, store) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, JSON.stringify(store, null, 2), "utf8");
}

function compareEntriesDesc(a, b) {
  const ca = String(a.createdAt || "");
  const cb = String(b.createdAt || "");
  if (ca !== cb) return cb.localeCompare(ca);
  return String(b.id).localeCompare(String(a.id));
}

function isAfterCursor(entry, cursor) {
  const created = String(entry.createdAt || "");
  if (created < cursor.c) return true;
  return created === cursor.c && String(entry.id) < cursor.i;
}

export async function listLocalItems({
  limit,
  cursor,
  channel = "",
  excludeId,
  encodeCursor,
  filePath = DEFAULT_STORE_FILE,
}) {
  const store = await readStore(filePath);
  let entries = Object.values(store)
    .filter((entry) => entry && entry.id !== excludeId)
    .filter((entry) => matchesChannelFilter(entry.data, channel))
    .sort(compareEntriesDesc);

  if (cursor) {
    entries = entries.filter((entry) => isAfterCursor(entry, cursor));
  }

  const sliced = entries.slice(0, limit);
  const hasMore = entries.length > limit;
  const last = sliced[sliced.length - 1];

  return {
    documents: sliced.map((entry) => ({
      id: entry.id,
      data: sanitizeDocData(entry.data),
      createdAt: entry.createdAt,
    })),
    nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
  };
}

export async function getLocalItem(id, filePath = DEFAULT_STORE_FILE) {
  const store = await readStore(filePath);
  const entry = store[id];
  return entry ? { id: entry.id, data: sanitizeDocData(entry.data) } : null;
}

export async function setLocalItem(id, data, filePath = DEFAULT_STORE_FILE) {
  const store = await readStore(filePath);
  const now = new Date().toISOString();
  const existing = store[id];
  store[id] = {
    id,
    data,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await writeStore(filePath, store);
  return { id, data };
}

export async function deleteLocalItem(id, filePath = DEFAULT_STORE_FILE) {
  const store = await readStore(filePath);
  delete store[id];
  await writeStore(filePath, store);
  return { ok: true, id };
}
