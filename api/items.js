import { requireAdmin } from "./_lib/auth.js";
import { deleteItem, getItem, listItems, setItem } from "./_lib/db.js";
import {
  getQueryParams,
  methodNotAllowed,
  readJsonBody,
  sendJson,
} from "./_lib/http.js";

const PUBLIC_READ_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
};

async function handleRead(res, params) {
  const id = params.get("id");
  if (!id) {
    const page = await listItems({
      size: params.get("size"),
      after: params.get("after"),
      channel: params.get("channel"),
    });
    return sendJson(res, 200, page, PUBLIC_READ_CACHE_HEADERS);
  }

  const doc = await getItem(id);
  if (!doc && id === "__site_menus__") {
    return sendJson(
      res,
      200,
      { id: "__site_menus__", data: null },
      PUBLIC_READ_CACHE_HEADERS
    );
  }
  return doc
    ? sendJson(res, 200, doc, PUBLIC_READ_CACHE_HEADERS)
    : sendJson(res, 404, { error: "항목을 찾을 수 없습니다." });
}

async function handleSave(req, res) {
  const body = await readJsonBody(req);
  return sendJson(res, 200, await setItem(body?.id, body?.data));
}

async function handleDelete(req, res, params) {
  const id = params.get("id") || (await readJsonBody(req))?.id;
  return sendJson(res, 200, await deleteItem(id));
}

const WRITE_HANDLERS = {
  POST: (req, res) => handleSave(req, res),
  PUT: (req, res) => handleSave(req, res),
  DELETE: handleDelete,
};

export default async function handler(req, res) {
  try {
    const params = getQueryParams(req);

    if (req.method === "GET") return await handleRead(res, params);

    const writeHandler = WRITE_HANDLERS[req.method];
    if (!writeHandler) {
      return methodNotAllowed(res, ["GET", ...Object.keys(WRITE_HANDLERS)]);
    }
    if (!requireAdmin(req, res)) return;
    return await writeHandler(req, res, params);
  } catch (err) {
    console.error("[api/items] error:", err);
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || "데이터 처리 중 오류가 발생했습니다.",
    });
  }
}
