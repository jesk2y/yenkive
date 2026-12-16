import fsp from "node:fs/promises";
import path from "node:path";

function stripWrappingQuotes(value) {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

export async function loadEnvFile(rootDir, filename) {
  const fullPath = path.join(rootDir, filename);
  let content;
  try {
    content = await fsp.readFile(fullPath, "utf8");
  } catch {
    return;
  }

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    const value = stripWrappingQuotes(line.slice(eqIdx + 1).trim());
    if (key && !(key in process.env)) {
      process.env[key] = value;
    }
  }
}

export async function loadProjectEnv(rootDir) {
  await loadEnvFile(rootDir, ".env.local");
  await loadEnvFile(rootDir, ".env");
}
