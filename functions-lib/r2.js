import crypto from "node:crypto";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createHttpError } from "./http.js";

const PRESIGN_EXPIRES_SECONDS = 600;
export const MEDIA_CACHE_CONTROL = "public, max-age=31536000, immutable";

const FOLDER_BY_MIME_PREFIX = [
  ["image/", "photos"],
  ["video/", "videos"],
  ["audio/", "audios"],
];

const EXTENSION_BY_MIME = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
};

export function getR2Config(env = {}) {
  const read = (key) => String(env[key] || "").trim();
  return {
    accountId: read("R2_ACCOUNT_ID"),
    accessKeyId: read("R2_ACCESS_KEY_ID"),
    secretAccessKey: read("R2_SECRET_ACCESS_KEY"),
    bucketName: read("R2_BUCKET_NAME"),
    publicUrl: read("R2_PUBLIC_URL").replace(/\/+$/, ""),
  };
}

export function isR2Configured(env = {}) {
  const { accountId, accessKeyId, secretAccessKey, bucketName, publicUrl } =
    getR2Config(env);
  return Boolean(
    accountId && accessKeyId && secretAccessKey && bucketName && publicUrl
  );
}

export function createR2Client({ accountId, accessKeyId, secretAccessKey }) {
  return new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId, secretAccessKey },
  });
}

function normalizeMime(contentType) {
  return String(contentType || "").trim().toLowerCase();
}

export function getMediaFolder(contentType) {
  const mime = normalizeMime(contentType);
  const match = FOLDER_BY_MIME_PREFIX.find(([prefix]) =>
    mime.startsWith(prefix)
  );
  return match ? match[1] : "files";
}

function resolveExtension(filename, mime) {
  const fromName = String(filename || "")
    .toLowerCase()
    .match(/\.([a-z0-9]{1,8})$/)?.[1];
  if (fromName) return fromName === "jpeg" ? "jpg" : fromName;
  return EXTENSION_BY_MIME[mime] || "bin";
}

function formatUtcDate(date) {
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${date.getUTCFullYear()}${month}${day}`;
}

export function buildMediaKey(filename, contentType) {
  const mime = normalizeMime(contentType);
  const isThumb = /^thumbs?\//i.test(String(filename || "").trim());
  const folder =
    isThumb && mime.startsWith("image/") ? "thumbs" : getMediaFolder(mime);
  const ext = resolveExtension(filename, mime);
  const stamp = Date.now().toString(36);
  const rand = crypto.randomBytes(5).toString("hex");
  return `uploads/${folder}/${formatUtcDate(new Date())}-${stamp}-${rand}.${ext}`;
}

export function validateContentType(contentType) {
  const mime = normalizeMime(contentType);
  if (getMediaFolder(mime) === "files") {
    throw createHttpError(
      400,
      "이미지, 영상, 음원 파일만 업로드할 수 있습니다."
    );
  }
  return mime;
}

export async function createPresignedUpload({
  filename,
  contentType,
  env = {},
}) {
  const mime = validateContentType(contentType);

  if (!isR2Configured(env)) {
    throw createHttpError(
      503,
      "Cloudflare R2 환경변수(R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, R2_PUBLIC_URL)가 설정되지 않았습니다."
    );
  }

  const cfg = getR2Config(env);
  const client = createR2Client(cfg);

  const key = buildMediaKey(filename, mime);
  const command = new PutObjectCommand({
    Bucket: cfg.bucketName,
    Key: key,
    ContentType: mime,
    CacheControl: MEDIA_CACHE_CONTROL,
  });
  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: PRESIGN_EXPIRES_SECONDS,
  });

  return {
    uploadUrl,
    publicUrl: `${cfg.publicUrl}/${key}`,
    key,
    contentType: mime,
    cacheControl: MEDIA_CACHE_CONTROL,
  };
}
