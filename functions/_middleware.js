import { getSession } from "../functions-lib/auth.js";

function redirectResponse(location, status = 302) {
  return new Response(null, {
    status,
    headers: {
      Location: location,
      "Cache-Control": "no-store",
    },
  });
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return context.next();
  }

  const url = new URL(request.url);
  const cleanPath = url.pathname.replace(/\/+$/, "") || "/";

  if (cleanPath === "/home") {
    return redirectResponse(`/${url.search}`, 301);
  }

  if (cleanPath === "/admin") {
    const session = getSession(request, env);
    if (!session) {
      return redirectResponse(`/login${url.search}`, 302);
    }
    return context.next();
  }

  if (cleanPath === "/login") {
    const session = getSession(request, env);
    if (session) {
      return redirectResponse(`/admin${url.search}`, 302);
    }
    return context.next();
  }

  return context.next();
}
