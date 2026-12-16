import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";

const PROJECT_ROOT = process.cwd();

export function useIsolatedWorkdir() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yenkive-test-"));
  process.chdir(tmpDir);
  process.env.LOCAL_DEV_FALLBACK = "1";
  for (const key of ["DATABASE_URL", "POSTGRES_URL", "ADMIN_ID", "ADMIN_PASSWORD"]) {
    delete process.env[key];
  }
  return () => {
    process.chdir(PROJECT_ROOT);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  };
}

export function importProjectModule(relativePath) {
  return import(pathToFileURL(path.join(PROJECT_ROOT, relativePath)).href);
}

export async function invokeHandler(
  handler,
  { method = "GET", url = "/", headers = {}, body } = {}
) {
  const payload =
    body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);

  const req = Readable.from(payload ? [Buffer.from(payload, "utf8")] : []);
  req.method = method;
  req.url = url;
  req.headers = { host: "localhost:4000", ...headers };

  const resHeaders = new Map();
  let text = "";
  const res = {
    statusCode: 200,
    headersSent: false,
    setHeader: (key, value) => resHeaders.set(String(key).toLowerCase(), value),
    getHeader: (key) => resHeaders.get(String(key).toLowerCase()),
    end(chunk = "") {
      text += chunk ? String(chunk) : "";
      this.headersSent = true;
    },
  };

  await handler(req, res);
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.statusCode, headers: resHeaders, text, json };
}

export async function loginAsAdmin() {
  const { default: loginHandler } = await importProjectModule("api/auth/login.js");
  const res = await invokeHandler(loginHandler, {
    method: "POST",
    body: { id: "yenkive", password: "123123" },
  });
  return { res, cookie: res.headers.get("set-cookie")?.split(";")[0] };
}
