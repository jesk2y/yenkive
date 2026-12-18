export const PAGE_LOAD_TIMEOUT_MS = 3500;
export const PAGE_LOADER_EAGER_LIMIT = 12;

export const VIEW_BG_ASSETS = {
  home: ["/assets/home/wallpaper-main.png", "/assets/home/wallpaper-dock.png"],
  igChannel: ["/assets/ig-channel-bg.jpeg"],
};

const LOADED_URLS_STORAGE_KEY = "yenkive_loaded_assets_v1";
const FONTS_READY_STORAGE_KEY = "yenkive_fonts_ready_v1";
const MAX_PERSISTED_URLS = 200;

const loadedUrlCache = new Set();
let fontsReadyCached = false;

function hydrateSessionCache() {
  if (typeof sessionStorage === "undefined") return;
  try {
    const raw = sessionStorage.getItem(LOADED_URLS_STORAGE_KEY);
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (const u of list) {
          if (typeof u === "string" && u.trim()) loadedUrlCache.add(u.trim());
        }
      }
    }
    if (sessionStorage.getItem(FONTS_READY_STORAGE_KEY) === "1") {
      fontsReadyCached = true;
    }
  } catch {
    // ignore storage errors
  }
}

function persistLoadedUrl(url) {
  if (!url) return;
  loadedUrlCache.add(url);
  if (typeof sessionStorage === "undefined") return;
  try {
    const list = Array.from(loadedUrlCache).slice(-MAX_PERSISTED_URLS);
    sessionStorage.setItem(LOADED_URLS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

function persistFontsReady() {
  fontsReadyCached = true;
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(FONTS_READY_STORAGE_KEY, "1");
  } catch {
    // ignore storage errors
  }
}

hydrateSessionCache();

export function resetPageLoaderCache() {
  loadedUrlCache.clear();
  fontsReadyCached = false;
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.removeItem(LOADED_URLS_STORAGE_KEY);
      sessionStorage.removeItem(FONTS_READY_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
}

export function markAssetUrlLoaded(url) {
  if (typeof url === "string" && url.trim()) {
    persistLoadedUrl(url.trim());
  }
}

export function isAssetUrlCached(url) {
  return typeof url === "string" && loadedUrlCache.has(url.trim());
}

/**
 * 요소 및 하위 인라인 스타일에서 CSS background-image URL을 추출합니다.
 */
export function extractCssBackgroundUrls(containerEl, extraBgUrls = []) {
  const urls = new Set();
  for (const u of extraBgUrls || []) {
    if (typeof u === "string" && u.trim()) urls.add(u.trim());
  }

  const collectFromBgStr = (bgStr) => {
    if (typeof bgStr !== "string" || !bgStr.includes("url(")) return;
    const regex = /url\(\s*['"]?([^'")]+)['"]?\s*\)/g;
    let match;
    while ((match = regex.exec(bgStr)) !== null) {
      const candidate = (match[1] || "").trim();
      if (candidate && !candidate.startsWith("data:")) {
        urls.add(candidate);
      }
    }
  };

  if (containerEl) {
    collectFromBgStr(containerEl.style?.backgroundImage);
    if (typeof containerEl.querySelectorAll === "function") {
      containerEl.querySelectorAll("[style*='background']").forEach((el) => {
        collectFromBgStr(el.style?.backgroundImage || el.style?.background);
      });
    }
  }

  return Array.from(urls);
}

/**
 * 현재 뷰포트에 보이거나 상단에 위치한 <img> 요소를 선별합니다.
 * loading="lazy"로 인한 화면 밖 이미지 무한 대기를 방지하고,
 * 뷰포트 내 lazy 이미지는 즉시 로딩되도록 eager로 승격합니다.
 */
export function collectViewportImages(containerEl, viewportEl = null) {
  if (!containerEl || typeof containerEl.querySelectorAll !== "function") {
    return [];
  }

  const allImgs = Array.from(containerEl.querySelectorAll("img")).filter((img) => {
    const rawSrc =
      typeof img.getAttribute === "function" ? img.getAttribute("src") : img.src;
    return Boolean(rawSrc && String(rawSrc).trim());
  });
  if (allImgs.length === 0) return [];

  const viewportRect =
    viewportEl && typeof viewportEl.getBoundingClientRect === "function"
      ? viewportEl.getBoundingClientRect()
      : null;
  const fallbackBottom =
    typeof window !== "undefined" && Number.isFinite(window.innerHeight) && window.innerHeight > 0
      ? window.innerHeight
      : 900;
  const visibleBottom =
    viewportRect && viewportRect.height > 0 ? viewportRect.bottom : fallbackBottom;
  const visibleTop = viewportRect && viewportRect.height > 0 ? viewportRect.top : 0;

  const selected = [];
  for (let i = 0; i < allImgs.length; i += 1) {
    const img = allImgs[i];
    const loadingAttr =
      typeof img.getAttribute === "function"
        ? img.getAttribute("loading")
        : img.loading;
    const isLazy = String(loadingAttr || "").toLowerCase() === "lazy";

    let inViewport = false;
    if (typeof img.getBoundingClientRect === "function") {
      const rect = img.getBoundingClientRect();
      const hasLayout = rect.width > 0 || rect.height > 0;
      if (hasLayout) {
        inViewport = rect.top < visibleBottom + 160 && rect.bottom >= visibleTop - 80;
      } else {
        inViewport = i < PAGE_LOADER_EAGER_LIMIT;
      }
    } else {
      inViewport = !isLazy || i < PAGE_LOADER_EAGER_LIMIT;
    }

    if (!isLazy || inViewport) {
      if (isLazy) {
        try {
          img.loading = "eager";
        } catch {
          // ignore readonly mocks
        }
      }
      selected.push(img);
    }
  }

  return selected;
}

function getImgUrl(img) {
  return (
    (typeof img?.getAttribute === "function" ? img.getAttribute("src") : "") ||
    img?.currentSrc ||
    img?.src ||
    ""
  ).trim();
}

function isImgImmediatelyLoaded(img) {
  if (!img) return true;
  if (img.complete && img.naturalWidth > 0) {
    const url = getImgUrl(img);
    if (url) persistLoadedUrl(url);
    return true;
  }
  return false;
}

function waitForImgElement(img) {
  if (!img) return Promise.resolve();
  const url = getImgUrl(img);
  const decodeSafely = () => {
    if (url) persistLoadedUrl(url);
    return typeof img.decode === "function" ? img.decode().catch(() => {}) : Promise.resolve();
  };

  if (img.complete) {
    return img.naturalWidth > 0 ? decodeSafely() : Promise.resolve();
  }

  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    img.addEventListener?.("load", () => decodeSafely().finally(done), { once: true });
    img.addEventListener?.("error", done, { once: true });
  });
}

function preloadImageUrl(url, ImageCtor = typeof Image !== "undefined" ? Image : null) {
  if (!url) return Promise.resolve();
  if (loadedUrlCache.has(url)) return Promise.resolve();
  if (!ImageCtor) {
    persistLoadedUrl(url);
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let settled = false;
    const done = (markLoaded = false) => {
      if (settled) return;
      settled = true;
      if (markLoaded) persistLoadedUrl(url);
      resolve();
    };
    const img = new ImageCtor();
    const finishWithDecode = () => {
      if (typeof img.decode === "function") {
        img.decode().then(
          () => done(true),
          () => done(true)
        );
      } else {
        done(true);
      }
    };
    img.onload = finishWithDecode;
    img.onerror = () => done(false);
    img.src = url;
    if (img.complete && img.naturalWidth > 0) {
      finishWithDecode();
    }
  });
}

function waitForFonts({
  fontsApi = typeof document !== "undefined" ? document.fonts : null,
  fontSpecs = [],
} = {}) {
  if (!fontsApi || fontsReadyCached) {
    return Promise.resolve();
  }
  const tasks = [];
  if (typeof fontsApi.load === "function") {
    for (const spec of fontSpecs || []) {
      tasks.push(fontsApi.load(spec).catch(() => {}));
    }
  }
  if (fontsApi.ready && typeof fontsApi.ready.then === "function") {
    tasks.push(
      fontsApi.ready
        .then(() => {
          persistFontsReady();
        })
        .catch(() => {})
    );
  } else {
    persistFontsReady();
  }
  return Promise.all(tasks);
}

function collectViewportVideoThumbs(containerEl, viewportEl = null) {
  if (!containerEl || typeof containerEl.querySelectorAll !== "function") {
    return [];
  }
  const allVideos = Array.from(containerEl.querySelectorAll("video")).filter((v) => {
    if (!v || v.hidden) return false;
    const rawSrc = typeof v.getAttribute === "function" ? v.getAttribute("src") : v.src;
    if (!rawSrc || !String(rawSrc).trim()) return false;
    const isThumb =
      v.dataset?.rnVideoThumb === "1" ||
      (String(v.getAttribute?.("preload") || v.preload || "").toLowerCase() === "metadata" &&
        !v.hasAttribute?.("autoplay"));
    return isThumb;
  });
  if (allVideos.length === 0) return [];

  const viewportRect =
    viewportEl && typeof viewportEl.getBoundingClientRect === "function"
      ? viewportEl.getBoundingClientRect()
      : null;
  const fallbackBottom =
    typeof window !== "undefined" && Number.isFinite(window.innerHeight) && window.innerHeight > 0
      ? window.innerHeight
      : 900;
  const visibleBottom =
    viewportRect && viewportRect.height > 0 ? viewportRect.bottom : fallbackBottom;

  return allVideos.filter((v, idx) => {
    if (typeof v.getBoundingClientRect !== "function") return idx < PAGE_LOADER_EAGER_LIMIT;
    const rect = v.getBoundingClientRect();
    const hasLayout = rect.width > 0 || rect.height > 0;
    return hasLayout ? rect.top < visibleBottom + 160 : idx < PAGE_LOADER_EAGER_LIMIT;
  });
}

function waitForVideoThumbReady(video) {
  if (!video) return Promise.resolve();
  if (video.readyState >= 2) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    video.addEventListener?.("loadeddata", done, { once: true });
    video.addEventListener?.("loadedmetadata", done, { once: true });
    video.addEventListener?.("error", done, { once: true });
  });
}

/**
 * 현재 화면의 모든 뷰포트 이미지·배경 이미지·웹폰트가 이미 캐시되어
 * 로딩 오버레이 없이 즉시 표시 가능한지 동기적으로 판별합니다.
 */
export function arePageAssetsImmediatelyReady(
  containerEl,
  {
    viewportEl = null,
    bgUrls = [],
    fontsApi = typeof document !== "undefined" ? document.fonts : null,
  } = {}
) {
  const fontsOk =
    !fontsApi || fontsReadyCached || fontsApi.status === "loaded";
  if (!fontsOk) return false;

  const allBgUrls = extractCssBackgroundUrls(containerEl, bgUrls);
  for (const url of allBgUrls) {
    if (!loadedUrlCache.has(url)) return false;
  }

  const imgs = collectViewportImages(containerEl, viewportEl);
  for (const img of imgs) {
    if (!isImgImmediatelyLoaded(img)) return false;
  }

  const videoThumbs = collectViewportVideoThumbs(containerEl, viewportEl);
  for (const video of videoThumbs) {
    if (!(video.readyState >= 2)) return false;
  }

  return true;
}

/**
 * 현재 화면의 뷰포트 이미지 + 영상 썸네일 + CSS 배경 이미지 + 웹폰트가 모두 준비될 때까지 대기합니다.
 * 지연·에러 시에도 timeoutMs 내에 반드시 완료됩니다.
 */
export function waitForPageAssetsReady(
  containerEl,
  {
    viewportEl = null,
    bgUrls = [],
    fontSpecs = [],
    timeoutMs = PAGE_LOAD_TIMEOUT_MS,
    ImageCtor = typeof Image !== "undefined" ? Image : null,
    fontsApi = typeof document !== "undefined" ? document.fonts : null,
  } = {}
) {
  const imgs = collectViewportImages(containerEl, viewportEl);
  const videoThumbs = collectViewportVideoThumbs(containerEl, viewportEl);
  const allBgUrls = extractCssBackgroundUrls(containerEl, bgUrls);

  const allReady = Promise.all([
    ...imgs.map((img) => waitForImgElement(img)),
    ...videoThumbs.map((video) => waitForVideoThumbReady(video)),
    ...allBgUrls.map((url) => preloadImageUrl(url, ImageCtor)),
    waitForFonts({ fontsApi, fontSpecs }),
  ]);

  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return allReady.then(() => ({ timedOut: false }));
  }

  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ timedOut: true });
    }, timeoutMs);

    allReady.then(
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ timedOut: false });
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ timedOut: false });
      }
    );
  });
}

/**
 * 공통 페이지 로딩 오버레이(.page-loading-overlay) 상태 컨트롤러를 생성합니다.
 */
export function createPageLoaderController({
  overlayEl,
  getContainerEl,
  getViewportEl = () => null,
  timeoutMs = PAGE_LOAD_TIMEOUT_MS,
} = {}) {
  let token = 0;
  let hideTimer = null;
  let isVisible = Boolean(overlayEl && !overlayEl.hidden);

  const clearHideTimer = () => {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  };

  const show = () => {
    if (!overlayEl) return;
    clearHideTimer();
    token += 1;
    isVisible = true;
    overlayEl.hidden = false;
    overlayEl.classList?.remove("is-hidden");
  };

  const hideNow = () => {
    if (!overlayEl) return;
    clearHideTimer();
    token += 1;
    isVisible = false;
    overlayEl.classList?.add("is-hidden");
    overlayEl.hidden = true;
  };

  const fadeOut = (expectedToken) => {
    if (!overlayEl || expectedToken !== token) return;
    if (overlayEl.hidden) {
      isVisible = false;
      return;
    }
    const startFade = () => {
      if (expectedToken !== token) return;
      overlayEl.classList?.add("is-hidden");
      let finished = false;
      const finish = () => {
        if (finished || expectedToken !== token) return;
        finished = true;
        clearHideTimer();
        isVisible = false;
        overlayEl.hidden = true;
      };
      overlayEl.addEventListener?.("transitionend", finish, { once: true });
      clearHideTimer();
      hideTimer = setTimeout(finish, 300);
    };

    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(startFade);
    } else {
      startFade();
    }
  };

  /**
   * 화면 DOM이 새로 그려진 직후 호출:
   * - 모든 리소스가 이미 캐시 완료 상태면 오버레이를 띄우지 않고(이미 떠 있으면 즉시 페이드아웃) 번쩍임 방지
   * - 로딩이 필요한 리소스가 있으면 오버레이를 유지/표시하고 완료 또는 타임아웃 후 페이드아웃
   */
  const waitAndReveal = ({
    bgUrls = [],
    fontSpecs = [],
    forceInstantCheck = true,
    skipMediaWait = false,
    readyPromise = null,
  } = {}) => {
    if (!overlayEl) return Promise.resolve({ skipped: true, timedOut: false });

    const hasReadyPromise = Boolean(readyPromise && typeof readyPromise.then === "function");

    if (skipMediaWait && !hasReadyPromise) {
      if (isVisible && !overlayEl.hidden) {
        const currentToken = ++token;
        fadeOut(currentToken);
      } else {
        hideNow();
      }
      return Promise.resolve({ skipped: true, timedOut: false });
    }

    const containerEl = getContainerEl?.();
    const viewportEl = getViewportEl?.();

    if (
      !hasReadyPromise &&
      forceInstantCheck &&
      arePageAssetsImmediatelyReady(containerEl, { viewportEl, bgUrls })
    ) {
      if (isVisible && !overlayEl.hidden) {
        const currentToken = ++token;
        fadeOut(currentToken);
      } else {
        hideNow();
      }
      return Promise.resolve({ skipped: true, timedOut: false });
    }

    show();
    const myToken = token;
    const assetsWait = skipMediaWait
      ? Promise.resolve({ timedOut: false })
      : waitForPageAssetsReady(containerEl, {
          viewportEl,
          bgUrls,
          fontSpecs,
          timeoutMs,
        });
    const extraWait = hasReadyPromise
      ? Promise.race([
          Promise.resolve(readyPromise).catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, timeoutMs)),
        ])
      : Promise.resolve();

    return Promise.all([assetsWait, extraWait]).then(([result]) => {
      if (myToken === token) {
        fadeOut(myToken);
      }
      return { skipped: false, ...result };
    });
  };

  return {
    show,
    hideNow,
    waitAndReveal,
    isVisible: () => isVisible,
  };
}
