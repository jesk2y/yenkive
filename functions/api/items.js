import { getSession, requireAdmin } from "../../functions-lib/auth.js";
import { deleteItem, getItem, listItems, setItem } from "../../functions-lib/db.js";
import {
  getQueryParams,
  jsonResponse,
  methodNotAllowed,
  readJsonBody,
} from "../../functions-lib/http.js";

const PUBLIC_READ_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
};

const NO_STORE_CACHE_HEADERS = {
  "Cache-Control": "no-store",
};

export function sanitizePublicDoc(doc) {
  if (!doc || typeof doc !== "object" || !doc.data || typeof doc.data !== "object") {
    return doc;
  }
  const nextData = { ...doc.data };
  delete nextData.secretPassword;

  if (nextData.isSecret) {
    delete nextData.videoUrl;
    if (Array.isArray(nextData.mediaItems)) {
      nextData.mediaItems = nextData.mediaItems.map((item) => {
        if (!item || typeof item !== "object") return item;
        if (item.type === "video") {
          const copy = { ...item };
          delete copy.url;
          return copy;
        }
        return item;
      });
    }
  }

  return { ...doc, data: nextData };
}

async function handleRead(request, params, env) {
  const isAdmin = Boolean(getSession(request, env));
  const noCache = isAdmin || params.has("_ts") || params.get("nocache") === "1";
  const cacheHeaders = noCache ? NO_STORE_CACHE_HEADERS : PUBLIC_READ_CACHE_HEADERS;
  const id = params.get("id");
  if (!id) {
    const page = await listItems({
      size: params.get("size"),
      after: params.get("after"),
      channel: params.get("channel"),
      env,
    });
    const documents = isAdmin
      ? page.documents
      : (page.documents || []).map(sanitizePublicDoc);
    return jsonResponse(200, { ...page, documents }, cacheHeaders);
  }

  const doc = await getItem(id, env);
  if (!doc && id === "__site_menus__") {
    return jsonResponse(
      200,
      { id: "__site_menus__", data: null },
      cacheHeaders
    );
  }
  if (!doc) {
    return jsonResponse(404, { error: "항목을 찾을 수 없습니다." });
  }
  return jsonResponse(200, isAdmin ? doc : sanitizePublicDoc(doc), cacheHeaders);
}

async function handleSave(request, env) {
  const body = await readJsonBody(request);
  return jsonResponse(200, await setItem(body?.id, body?.data, env));
}

async function handleDelete(request, params, env) {
  const id = params.get("id") || (await readJsonBody(request))?.id;
  return jsonResponse(200, await deleteItem(id, env));
}

const WRITE_HANDLERS = {
  POST: (request, _params, env) => handleSave(request, env),
  PUT: (request, _params, env) => handleSave(request, env),
  DELETE: handleDelete,
};

export async function onRequest(context) {
  const { request, env } = context;
  try {
    const params = getQueryParams(request);

    if (request.method === "GET") {
      return await handleRead(request, params, env);
    }

    const writeHandler = WRITE_HANDLERS[request.method];
    if (!writeHandler) {
      return methodNotAllowed(["GET", ...Object.keys(WRITE_HANDLERS)]);
    }

    const auth = requireAdmin(request, env);
    if (auth.response) return auth.response;

    return await writeHandler(request, params, env);
  } catch (err) {
    console.error("[functions/api/items] error:", err);
    return jsonResponse(err?.statusCode || 500, {
      error: err?.message || "데이터 처리 중 오류가 발생했습니다.",
    });
  }
}
