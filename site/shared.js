import { SITE_CONFIG } from "./config.js";

export const COLLECTION_NAME = "items";
export const MENU_DOC_ID = "__site_menus__";
const MENU_CACHE_KEY = "yenkive_site_menus_v1";
const MENU_CACHE_TS_KEY = "yenkive_site_menus_ts_v1";
export const MENU_CACHE_TTL_MS = 5 * 60 * 1000;

export const MENU_ICON_SVGS = {
  home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" /></svg>`,
  at: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" /><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" /></svg>`,
  camera: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z" /><circle cx="12" cy="13" r="4" /></svg>`,
  video: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="15" height="14" rx="2" /><path d="m17 10 5-3v10l-5-3Z" /></svg>`,
  music: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>`,
  star: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" /></svg>`,
  heart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z" /></svg>`,
  bookmark: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z" /></svg>`,
  folder: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2Z" /></svg>`,
  note: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></svg>`,
};

export function getMenuIconSvg(iconKey) {
  return MENU_ICON_SVGS[iconKey] || MENU_ICON_SVGS.folder;
}

export function getDefaultSiteMenus() {
  return {
    tabs: [
      { id: "home", label: "Home", icon: "home", builtIn: true, theme: "light" },
      { id: "sns", label: "Sns", icon: "at", builtIn: true, theme: "light" },
      { id: "photos", label: "Photos", icon: "camera", builtIn: true, theme: "light" },
      { id: "videos", label: "Videos", icon: "video", builtIn: true, theme: "dark" },
      { id: "musics", label: "Musics", icon: "music", builtIn: true, theme: "dark" },
    ],
    submenus: {
      photos: [
        { id: "selfie", label: "Selfie", hideTitle: true },
        { id: "portrait", label: "Portrait", hideTitle: false },
      ],
      videos: [
        { id: "lives", label: "lives", vertical: true },
        { id: "mv", label: "mv", vertical: false },
      ],
      sns: [
        { id: "instagram", label: "Instagram" },
        { id: "setlog", label: "Setlog" },
        { id: "rednote", label: "Rednote" },
      ],
    },
  };
}

export function isSystemDoc(doc) {
  return Boolean(doc && (doc.id === MENU_DOC_ID || doc.data?._system));
}

export function slugifyMenuId(label, prefix = "m") {
  const cleaned = String(label || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (cleaned && /^[a-z0-9_-]+$/.test(cleaned)) {
    return cleaned;
  }
  return `${prefix}-${Date.now().toString(36).slice(-5)}`;
}

export function normalizeSiteMenus(raw) {
  const def = getDefaultSiteMenus();
  if (!raw || typeof raw !== "object") return def;

  const tabs = Array.isArray(raw.tabs) && raw.tabs.length > 0
    ? raw.tabs
        .filter((t) => t && t.id && t.label)
        .map((t) => ({
          id: String(t.id),
          label: String(t.label),
          icon: MENU_ICON_SVGS[t.icon] ? t.icon : "folder",
          builtIn: Boolean(t.builtIn),
          theme: t.theme === "dark" ? "dark" : "light",
        }))
    : def.tabs;

  if (!tabs.some((t) => t.id === "home")) {
    tabs.unshift(def.tabs[0]);
  }

  const rawSubs = raw.submenus && typeof raw.submenus === "object" ? raw.submenus : {};
  const submenus = {};
  for (const key of Object.keys(def.submenus)) {
    const list = Array.isArray(rawSubs[key])
      ? rawSubs[key].filter((s) => s && s.id && s.label).map((s) => ({ ...s }))
      : def.submenus[key].map((s) => ({ ...s }));
    submenus[key] =
      key === "videos"
        ? list.filter((s) => String(s.id).toLowerCase() !== "etc")
        : list;
  }
  for (const key of Object.keys(rawSubs)) {
    if (submenus[key]) continue;
    if (Array.isArray(rawSubs[key])) {
      submenus[key] = rawSubs[key]
        .filter((s) => s && s.id && s.label)
        .map((s) => ({ ...s }));
    }
  }

  return { tabs, submenus };
}

export function readCachedMenus() {
  try {
    const raw = localStorage.getItem(MENU_CACHE_KEY);
    if (!raw) return getDefaultSiteMenus();
    return normalizeSiteMenus(JSON.parse(raw));
  } catch {
    return getDefaultSiteMenus();
  }
}

export function writeCachedMenus(menus) {
  try {
    localStorage.setItem(MENU_CACHE_KEY, JSON.stringify(menus));
    localStorage.setItem(MENU_CACHE_TS_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
}

export function isMenuCacheFresh(ttlMs = MENU_CACHE_TTL_MS) {
  try {
    if (!localStorage.getItem(MENU_CACHE_KEY)) return false;
    const ts = Number(localStorage.getItem(MENU_CACHE_TS_KEY) || 0);
    return Number.isFinite(ts) && ts > 0 && Date.now() - ts < ttlMs;
  } catch {
    return false;
  }
}

export async function loadSiteMenus(naru, { force = false } = {}) {
  if (!naru) return readCachedMenus();
  if (!force && isMenuCacheFresh()) {
    return readCachedMenus();
  }
  try {
    const doc = await naru.collection(COLLECTION_NAME).get(MENU_DOC_ID);
    if (doc?.data) {
      const normalized = normalizeSiteMenus(doc.data);
      writeCachedMenus(normalized);
      return normalized;
    }
  } catch (err) {
    // fallback to defaults/cache if not created yet or 404
    console.warn("메뉴 로드 실패, 캐시/기본값 사용:", err?.message || err);
  }
  return readCachedMenus();
}

export async function saveSiteMenus(adminClient, menus) {
  const normalized = normalizeSiteMenus(menus);
  await adminClient.collection(COLLECTION_NAME).set(MENU_DOC_ID, {
    _system: "menus",
    title: "__site_menus__",
    date: "1970-01-01",
    tabs: normalized.tabs,
    submenus: normalized.submenus,
  });
  writeCachedMenus(normalized);
  return normalized;
}

let guardsInitialized = false;

const ALLOWED_CONTEXT_SELECTOR = [
  "#photo-lightbox img",
  "#photo-lightbox video",
  "#story-modal img",
  "#story-modal video",
  "#clip-modal video",
  "#detail-modal .modal-stage img",
  "#detail-modal .modal-stage video",
  ".ig-post-detail .ig-post-media img",
  ".ig-post-detail .ig-post-media video",
  ".rn-detail-view .rn-detail-media img",
  ".rn-detail-view .rn-detail-media video",
  "input",
  "textarea",
].join(", ");

/**
 * 크게 연 사진·영상 뷰어(및 입력창) 외 우클릭 차단 및 텍스트 드래그 선택 방지
 */
export function initInteractionGuards() {
  if (guardsInitialized) return;
  guardsInitialized = true;

  document.addEventListener("contextmenu", (e) => {
    const target = e.target;
    if (
      target instanceof Element &&
      target.closest(ALLOWED_CONTEXT_SELECTOR)
    ) {
      return;
    }
    e.preventDefault();
  });

  document.addEventListener("selectstart", (e) => {
    const target = e.target;
    if (
      target instanceof Element &&
      target.closest("input, textarea, select, [contenteditable='true']")
    ) {
      return;
    }
    e.preventDefault();
  });
}

let cachedBackendClient = null;

async function apiJsonRequest(url, options = {}) {
  const { method = "GET", body, headers = {}, cache } = options;
  const fetchOptions = {
    method,
    credentials: "same-origin",
    headers: { ...headers },
  };
  if (cache) {
    fetchOptions.cache = cache;
  }
  if (body !== undefined) {
    fetchOptions.headers["Content-Type"] = "application/json";
    fetchOptions.body = JSON.stringify(body);
  }

  const res = await fetch(url, fetchOptions);
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const err = new Error(data?.error || `서버 요청 실패 (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function uploadBlobWithProgress(uploadUrl, file, contentType, onProgress, cacheControl = "") {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl, true);
    if (contentType) {
      xhr.setRequestHeader("Content-Type", contentType);
    }
    if (cacheControl) {
      xhr.setRequestHeader("Cache-Control", cacheControl);
    }

    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable && e.total > 0) {
        const pct = Math.min(99, Math.round((e.loaded / e.total) * 100));
        onProgress?.({ stage: `${pct}%`, loaded: e.loaded, total: e.total });
      }
    });

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.({ stage: "완료" });
        resolve();
      } else {
        reject(
          new Error(
            `R2 스토리지 업로드 실패 (${xhr.status}). 버킷 CORS 설정을 확인해 주세요.`
          )
        );
      }
    });

    xhr.addEventListener("error", () => {
      reject(
        new Error(
          "스토리지 업로드 네트워크 오류입니다. Cloudflare R2 버킷의 CORS 설정과 주소를 확인해 주세요."
        )
      );
    });

    xhr.addEventListener("abort", () => {
      reject(new Error("업로드가 취소되었습니다."));
    });

    xhr.send(file);
  });
}

function createCollectionHandle() {
  return {
    async list({ size = 30, after, channel, noCache = false } = {}) {
      const params = new URLSearchParams();
      if (size) params.set("size", String(size));
      if (after) params.set("after", String(after));
      if (channel && channel !== "all") params.set("channel", String(channel));
      if (noCache) params.set("_ts", String(Date.now()));
      const qs = params.toString();
      try {
        return await apiJsonRequest(
          `/api/items${qs ? `?${qs}` : ""}`,
          noCache ? { cache: "no-store" } : undefined
        );
      } catch (err) {
        try {
          const res = await fetch("/posts.json");
          if (res.ok) {
            const data = await res.json();
            const rawDocs = Array.isArray(data) ? data : (data.documents || Object.values(data));
            let docs = rawDocs.map((d) =>
              d.id && d.data ? d : { id: d.id || generateItemId(d.date), data: d }
            );
            if (channel && channel !== "all") {
              const ch = String(channel).toLowerCase();
              docs = docs.filter((doc) => {
                const dd = doc.data || {};
                const dc = String(dd.channel || "").toLowerCase();
                const dcat = String(dd.category || "").toLowerCase();
                if (ch === "sns") {
                  return ["instagram", "setlog", "rednote"].includes(dc) || ["instagram", "setlog", "rednote"].includes(dcat);
                }
                return dc === ch || dcat === ch;
              });
            }
            return {
              documents: docs,
              nextCursor: null,
            };
          }
        } catch {}
        throw err;
      }
    },
    async get(id, { noCache = false } = {}) {
      const params = new URLSearchParams({ id: String(id) });
      if (noCache) params.set("_ts", String(Date.now()));
      try {
        return await apiJsonRequest(
          `/api/items?${params.toString()}`,
          noCache ? { cache: "no-store" } : undefined
        );
      } catch (err) {
        if (err?.status === 404) return null;
        throw err;
      }
    },
    async set(id, data) {
      return apiJsonRequest("/api/items", {
        method: "PUT",
        body: { id: String(id), data },
      });
    },
    async delete(id) {
      const params = new URLSearchParams({ id: String(id) });
      return apiJsonRequest(`/api/items?${params.toString()}`, {
        method: "DELETE",
      });
    },
  };
}

function createAdminHandle(user) {
  return {
    user,
    collection() {
      return createCollectionHandle();
    },
    media: {
      async upload(file, { onProgress } = {}) {
        const contentType = file.type || "application/octet-stream";
        onProgress?.({ stage: "업로드 URL 준비 중..." });
        const signed = await apiJsonRequest("/api/upload-url", {
          method: "POST",
          body: {
            filename: file.name || "upload.bin",
            contentType,
            size: file.size || 0,
          },
        });
        if (!signed?.uploadUrl || !signed?.publicUrl) {
          throw new Error("업로드 URL을 발급받지 못했습니다.");
        }

        onProgress?.({ stage: "0%" });
        await uploadBlobWithProgress(
          signed.uploadUrl,
          file,
          signed.contentType || contentType,
          onProgress,
          signed.cacheControl || ""
        );
        return { url: signed.publicUrl, key: signed.key };
      },
    },
    async signOut() {
      await apiJsonRequest("/api/auth/logout", { method: "POST" });
    },
  };
}

/**
 * Vercel Serverless API 클라이언트를 초기화합니다.
 * file:// 로 직접 열면 null을 반환해 미리보기 모드로 동작합니다.
 */
export async function getBackendClient() {
  if (cachedBackendClient) return cachedBackendClient;
  if (window.location.protocol === "file:") {
    return null;
  }

  cachedBackendClient = {
    collection() {
      return createCollectionHandle();
    },
    auth: {
      async session() {
        const data = await apiJsonRequest("/api/auth/session");
        if (data?.authenticated) {
          return createAdminHandle({ id: data.id || "admin" });
        }
        return null;
      },
      async signIn({ id, password } = {}) {
        const data = await apiJsonRequest("/api/auth/login", {
          method: "POST",
          body: { id, password },
        });
        if (!data?.authenticated) {
          throw new Error("로그인에 실패했습니다.");
        }
        return createAdminHandle({ id: data.id || id });
      },
    },
  };

  return cachedBackendClient;
}

// 기존 import 호환용 별칭
export const getNaruClient = getBackendClient;

/**
 * YouTube URL에서 영상 ID를 추출합니다.
 */
export function extractYouTubeId(url) {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();

    if (host === "youtu.be") {
      const id = parsed.pathname.split("/").filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }

    if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "youtube-nocookie.com"
    ) {
      if (parsed.pathname === "/watch") {
        const id = parsed.searchParams.get("v");
        return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
      }
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (["embed", "shorts", "live", "v"].includes(parts[0]) && parts[1]) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function getYouTubeThumbnail(videoId) {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export function getYouTubeEmbedUrl(videoId, { autoplay = false } = {}) {
  const autoplayParam = autoplay ? "&autoplay=1" : "";
  return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&playsinline=1&modestbranding=1&showinfo=0&iv_load_policy=3${autoplayParam}`;
}

/**
 * 외부 URL의 플랫폼 이름을 보기 좋게 추론합니다.
 */
export function detectPlatformLabel(url) {
  if (!url) return "외부 링크";
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    if (host.includes("youtube") || host === "youtu.be") return "YouTube";
    if (host === "x.com" || host === "twitter.com") return "X (Twitter)";
    if (host.includes("instagram.com")) return "Instagram";
    if (host.includes("tiktok.com")) return "TikTok";
    if (host.includes("naver.com")) return "Naver";
    if (host.includes("weverse.io")) return "Weverse";
    if (host.includes("vimeo.com")) return "Vimeo";
    return host;
  } catch {
    return "외부 링크";
  }
}

/**
 * 안전한 URL인지 확인합니다 (http/https만 허용).
 */
export function isSafeHttpUrl(url) {
  if (!url) return false;
  const trimmed = String(url).trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * YYYY-MM-DD -> YYYY.MM.DD 형식 변환
 */
export function formatDate(dateStr) {
  if (!dateStr) return "";
  return String(dateStr).replaceAll("-", ".");
}

export function extractYear(dateStr) {
  if (!dateStr) return "";
  const match = String(dateStr).match(/^(\d{4})/);
  return match ? match[1] : "";
}

/**
 * 아카이브 항목에서 대표 썸네일 URL을 결정합니다.
 */
export const MUSIC_DEFAULT_COVER_DATA_URI = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 200' fill='%23181818'><rect width='100%' height='100%' fill='%23181818'/><g transform='translate(70,70)' stroke='%23666' stroke-width='1.5' fill='none'><path d='M5 13V2l11-2v11'/><circle cx='2' cy='13' r='3' fill='%23666'/><circle cx='13' cy='11' r='3' fill='%23666'/></g></svg>";

export function resolveCoverImage(item) {
  if (item.coverUrl && isSafeHttpUrl(item.coverUrl)) {
    return item.coverUrl;
  }
  if (Array.isArray(item.images) && item.images.length > 0) {
    const firstValid = item.images.find((u) => isSafeHttpUrl(u));
    if (firstValid) return firstValid;
  }
  if (item.videoUrl) {
    const ytId = extractYouTubeId(item.videoUrl);
    if (ytId) return getYouTubeThumbnail(ytId);
  }
  if (item.channel === "musics" || String(item.category || "").toLowerCase() === "musics" || String(item.category || "").toLowerCase() === "music") {
    return MUSIC_DEFAULT_COVER_DATA_URI;
  }
  return "";
}

/**
 * 문서 고유 ID 생성 (날짜 + 타임스탬프 + 랜덤)
 */
export function generateItemId(dateStr) {
  const cleanDate = (dateStr || new Date().toISOString().slice(0, 10)).replaceAll("-", "");
  const rand = Math.random().toString(36).slice(2, 8);
  return `${cleanDate}-${Date.now().toString(36)}-${rand}`;
}

/**
 * HTML 특수문자 이스케이프
 */
export function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * 이미지 URL에서 썸네일 URL을 유추하거나 반환합니다.
 */
export function getThumbUrl(url) {
  if (!url || typeof url !== "string") return url || "";
  if (url.includes("_thumb.")) return url;
  if (url.startsWith("data:") || url.startsWith("blob:")) return url;
  return url.replace(/(\.[a-z0-9]{1,8})(\?.*)?$/i, "_thumb$1$2");
}

export function isDirectVideoFile(url) {
  if (!isSafeHttpUrl(url)) return false;
  return /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(String(url).trim());
}

export function isYouTubeShortsUrl(url) {
  return /youtube\.com\/shorts\//i.test(String(url || ""));
}

/**
 * 문서 데이터에서 혼합 미디어(사진+영상) 슬라이드 배열을 정규화해 반환합니다.
 * 신규 mediaItems 배열이 있으면 우선 사용하고, 없으면 기존 images / videoUrl / coverUrl로 호환 생성합니다.
 */
export function normalizeMediaItems(d = {}) {
  if (Array.isArray(d.mediaItems) && d.mediaItems.length > 0) {
    return d.mediaItems
      .filter((item) => item && isSafeHttpUrl(item.url))
      .map((item) => ({
        type: item.type === "video" ? "video" : "image",
        url: item.url,
        thumbUrl: isSafeHttpUrl(item.thumbUrl) ? item.thumbUrl : item.type === "image" ? item.url : "",
        name: item.name || "",
      }));
  }

  const items = [];
  const images = Array.isArray(d.images) ? d.images.filter(isSafeHttpUrl) : [];
  const thumbs = Array.isArray(d.thumbs) ? d.thumbs.filter(isSafeHttpUrl) : [];
  const poster =
    (isSafeHttpUrl(d.thumbUrl) ? d.thumbUrl : "") ||
    thumbs[0] ||
    (isSafeHttpUrl(d.coverUrl) ? d.coverUrl : "") ||
    images[0] ||
    "";

  if (d.videoUrl && isSafeHttpUrl(d.videoUrl)) {
    items.push({
      type: "video",
      url: d.videoUrl,
      thumbUrl: poster,
      name: d.videoFileName || "",
    });
    // 영상 포스터와 중복되지 않는 추가 사진이 있으면 함께 포함
    images.forEach((imgUrl, idx) => {
      if (imgUrl !== poster) {
        items.push({
          type: "image",
          url: imgUrl,
          thumbUrl: thumbs[idx] || imgUrl,
          name: "",
        });
      }
    });
    return items;
  }

  if (images.length > 0) {
    return images.map((imgUrl, idx) => ({
      type: "image",
      url: imgUrl,
      thumbUrl: (idx === 0 && isSafeHttpUrl(d.thumbUrl) ? d.thumbUrl : "") || thumbs[idx] || imgUrl,
      name: "",
    }));
  }

  if (isSafeHttpUrl(d.coverUrl)) {
    return [
      {
        type: "image",
        url: d.coverUrl,
        thumbUrl: isSafeHttpUrl(d.thumbUrl) ? d.thumbUrl : d.coverUrl,
        name: "",
      },
    ];
  }

  return [];
}

/**
 * 배경 음악 메타데이터 포맷 (`뮤지션 · 음악 제목`)
 */
export function formatMusicLabel(artist, title) {
  const a = String(artist || "").trim();
  const t = String(title || "").trim();
  if (a && t) return `${a} · ${t}`;
  return a || t || "";
}

/**
 * 게시물 설정 날짜를 URL 슬러그용 YYYY-MM-DD 형식으로 정규화합니다.
 */
export function normalizePostDateSlug(dateStr) {
  const raw = String(dateStr || "").trim();
  if (!raw) return "";
  const sepMatch = raw.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (sepMatch) {
    const [, y, m, d] = sepMatch;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  const compactMatch = raw.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compactMatch) {
    const [, y, m, d] = compactMatch;
    return `${y}-${m}-${d}`;
  }
  return "";
}

/**
 * 현재 URL의 쿼리 파라미터 값을 안전하게 읽어옵니다.
 */
export function getQueryParam(name, search = typeof window !== "undefined" ? window.location?.search : "") {
  if (!name || !search) return "";
  try {
    return String(new URLSearchParams(search).get(name) || "").trim();
  } catch {
    return "";
  }
}

/**
 * 현재 URL의 날짜 쿼리 파라미터를 YYYY-MM-DD 형식으로 정규화해 반환합니다.
 */
export function getNormalizedQueryDate(name = "date", search = typeof window !== "undefined" ? window.location?.search : "") {
  return normalizePostDateSlug(getQueryParam(name, search));
}

/**
 * 게시물 배열에 설정 날짜 기반 URL 슬러그(slug)를 부여합니다.
 * - 하루에 1개면 YYYY-MM-DD
 * - 같은 날짜에 2개 이상이면 등록순으로 YYYY-MM-DD-1, YYYY-MM-DD-2, ...
 * - 날짜가 없으면 기존 id 사용
 */
export function assignDateRouteSlugs(posts) {
  if (!Array.isArray(posts) || posts.length === 0) return posts || [];

  const groupsByDate = new Map();
  for (const post of posts) {
    const dateKey = normalizePostDateSlug(post?.rawDate ?? post?.date);
    if (!dateKey) {
      post.slug = String(post?.id || "");
      continue;
    }
    if (!groupsByDate.has(dateKey)) {
      groupsByDate.set(dateKey, []);
    }
    groupsByDate.get(dateKey).push(post);
  }

  for (const [dateKey, group] of groupsByDate.entries()) {
    if (group.length === 1) {
      group[0].slug = dateKey;
      continue;
    }
    const ordered = [...group].sort((a, b) => {
      const ca = Date.parse(a?.createdAt || "") || 0;
      const cb = Date.parse(b?.createdAt || "") || 0;
      if (ca !== cb) return ca - cb;
      return String(a?.id || "").localeCompare(String(b?.id || ""));
    });
    ordered.forEach((post, idx) => {
      post.slug = `${dateKey}-${idx + 1}`;
    });
  }

  return posts;
}

/**
 * URL 파라미터(YYYY-MM-DD, YYYY-MM-DD-1, YYYYMMDD, YYYYMMDD-1, 또는 기존 문서 ID)로 게시물을 찾습니다.
 */
export function findPostByRouteParam(posts, param) {
  if (!Array.isArray(posts) || posts.length === 0) return null;
  const raw = String(param || "").trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  const byExactSlug = posts.find((p) => String(p?.slug || "").toLowerCase() === lower);
  if (byExactSlug) return byExactSlug;

  const byExactId = posts.find((p) => String(p?.id || "") === raw);
  if (byExactId) return byExactId;

  const dateParamMatch = raw.match(
    /^(\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d{8})(?:-(\d+))?$/
  );
  if (!dateParamMatch) return null;

  const dateKey = normalizePostDateSlug(dateParamMatch[1]);
  if (!dateKey) return null;

  const suffixNum = dateParamMatch[2] ? Number(dateParamMatch[2]) : null;
  const normalizedSlug = suffixNum ? `${dateKey}-${suffixNum}` : dateKey;

  const byNormalized = posts.find((p) => p?.slug === normalizedSlug);
  if (byNormalized) return byNormalized;

  // 같은 날 여러 개로 늘어나 -1/-2가 붙은 경우 날짜 단독 주소는 첫 번째(-1)로 연결
  if (suffixNum === null) {
    return posts.find((p) => p?.slug === `${dateKey}-1`) || null;
  }
  // 하루에 1개만 있는 경우 -1 요청도 해당 게시물로 연결
  if (suffixNum === 1) {
    return posts.find((p) => p?.slug === dateKey) || null;
  }

  return null;
}

const mediaRatioCache = new Map();

export function applyWidestMediaRatio(containerEl, imageUrls) {
  if (
    !containerEl ||
    !Array.isArray(imageUrls) ||
    imageUrls.length === 0 ||
    typeof Image === "undefined"
  ) {
    return;
  }

  const validUrls = imageUrls.filter(Boolean);
  if (validUrls.length === 0) return;

  const updateContainer = (ratios) => {
    const validRatios = ratios.filter((r) => Number.isFinite(r) && r > 0);
    if (validRatios.length === 0) return;
    const widest = Math.max(...validRatios);
    const finalRatio =
      validUrls.length === 1 ? widest : Math.max(0.5, Math.min(2.5, widest));
    containerEl.style.aspectRatio = String(finalRatio);
  };

  Promise.all(
    validUrls.map(
      (url) =>
        new Promise((resolve) => {
          if (mediaRatioCache.has(url)) {
            resolve(mediaRatioCache.get(url));
            return;
          }
          const img = new Image();
          img.onload = () => {
            const ratio =
              img.naturalWidth && img.naturalHeight
                ? img.naturalWidth / img.naturalHeight
                : 0;
            if (ratio > 0) mediaRatioCache.set(url, ratio);
            resolve(ratio);
          };
          img.onerror = () => resolve(0);
          img.src = url;
        })
    )
  ).then(updateContainer);
}

/**
 * 모바일/데스크톱 브라우저에서 소리가 켜진 상태로 자동재생을 먼저 시도하고,
 * 브라우저 자동재생 정책으로 거부된 경우에만 즉시 음소거로 폴백해 재생을 보장합니다.
 */
export function tryAutoplayVideoWithSound(videoEl, { onMuteChange } = {}) {
  if (!videoEl || typeof videoEl.play !== "function") {
    return Promise.resolve({ playing: false, muted: false });
  }

  videoEl.playsInline = true;
  videoEl.setAttribute?.("playsinline", "");
  videoEl.setAttribute?.("webkit-playsinline", "");
  videoEl.muted = false;
  try {
    videoEl.volume = 1;
  } catch {
    // 일부 모바일 브라우저에서 volume이 읽기 전용일 수 있음
  }
  onMuteChange?.(false);

  const attemptMutedFallback = () => {
    videoEl.muted = true;
    onMuteChange?.(true);
    try {
      const retry = videoEl.play();
      if (retry && typeof retry.then === "function") {
        return retry.then(
          () => ({ playing: true, muted: true }),
          () => {
            if (typeof videoEl.addEventListener === "function") {
              videoEl.addEventListener(
                "canplay",
                () => {
                  const p = videoEl.play();
                  if (p && typeof p.catch === "function") p.catch(() => {});
                },
                { once: true }
              );
            }
            return { playing: false, muted: true };
          }
        );
      }
      return Promise.resolve({ playing: true, muted: true });
    } catch {
      return Promise.resolve({ playing: false, muted: true });
    }
  };

  try {
    const playPromise = videoEl.play();
    if (playPromise && typeof playPromise.then === "function") {
      return playPromise.then(
        () => {
          const isMuted = Boolean(videoEl.muted);
          onMuteChange?.(isMuted);
          return { playing: true, muted: isMuted };
        },
        () => attemptMutedFallback()
      );
    }
    const isMuted = Boolean(videoEl.muted);
    onMuteChange?.(isMuted);
    return Promise.resolve({ playing: true, muted: isMuted });
  } catch {
    return attemptMutedFallback();
  }
}

/**
 * DB 미연결 시 기본 목록 (샘플 제거됨)
 */
export const DEMO_ITEMS = [];
