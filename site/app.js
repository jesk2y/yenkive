import { SITE_CONFIG } from "./config.js";
import {
  COLLECTION_NAME,
  DEMO_ITEMS,
  detectPlatformLabel,
  escapeHtml,
  extractYouTubeId,
  findPostByRouteParam,
  formatDate,
  getMenuIconSvg,
  getNaruClient,
  getQueryParam,
  getYouTubeEmbedUrl,
  initInteractionGuards,
  isDirectVideoFile,
  isSafeHttpUrl,
  isSystemDoc,
  loadSiteMenus,
  readCachedMenus,
  resolveCoverImage,
  tryAutoplayVideoWithSound,
} from "./shared.js";
import {
  VIEW_BG_ASSETS,
  createPageLoaderController,
} from "./modules/page-loader.js";
import { createVideoWakeLockController } from "./modules/wake-lock.js";

const loadedModules = {
  home: null,
  instagram: null,
  setlog: null,
  rednote: null,
  photos: null,
  videos: null,
  musics: null,
};

const boundModules = {
  instagram: false,
  musics: false,
};

const MODULE_LOADERS = {
  home: () => import("./modules/home.js"),
  instagram: () => import("./modules/instagram.js"),
  setlog: () => import("./modules/setlog.js"),
  rednote: () => import("./modules/rednote.js"),
  photos: () => import("./modules/photos.js"),
  videos: () => import("./modules/videos.js"),
  musics: () => import("./modules/musics.js"),
};

async function ensureModule(name) {
  if (!MODULE_LOADERS[name]) return null;
  if (!loadedModules[name]) {
    loadedModules[name] = await MODULE_LOADERS[name]();
  }
  return loadedModules[name];
}

function getPageDataset() {
  const ds = document.body?.dataset || {};
  return {
    page: String(ds.page || "").trim().toLowerCase(),
    album: String(ds.album || "").trim(),
    videoSub: String(ds.videoSub || "").trim(),
    igView: String(ds.igView || "").trim().toLowerCase(),
  };
}

function resolvePageScope() {
  const { page } = getPageDataset();
  if (page) return page;

  const cleanPath = (window.location.pathname || "/")
    .replace(/\/index\.html$/i, "")
    .replace(/^\/+|\/+$/g, "");
  const segments = cleanPath ? cleanPath.split("/").map((s) => s.toLowerCase()) : [];
  const first = segments[0] === "video" ? "videos" : segments[0] || "home";
  return first;
}

const CURRENT_PAGE_SCOPE = resolvePageScope();

function isRouteWithinCurrentPage(tab, snsPlatform = null) {
  if (CURRENT_PAGE_SCOPE === "home") return tab === "home";
  if (CURRENT_PAGE_SCOPE === "musics") return tab === "musics";
  if (CURRENT_PAGE_SCOPE === "photos") return tab === "photos";
  if (CURRENT_PAGE_SCOPE === "videos") return tab === "videos";
  if (CURRENT_PAGE_SCOPE === "instagram") {
    return tab === "sns" && snsPlatform === "instagram";
  }
  if (CURRENT_PAGE_SCOPE === "rednote") {
    return tab === "sns" && snsPlatform === "rednote";
  }
  if (CURRENT_PAGE_SCOPE === "setlog") {
    return tab === "sns" && snsPlatform === "setlog";
  }
  return tab === CURRENT_PAGE_SCOPE;
}

function navigateToPage(targetPath) {
  if (window.location.protocol === "file:") return false;
  window.location.assign(targetPath);
  return true;
}

const ASSET_VERSION = "20261218-4";

const PAGE_STYLESHEETS = {
  home: "/styles/home.css",
  instagram: "/styles/instagram.css",
  setlog: "/styles/setlog.css",
  rednote: "/styles/rednote.css",
  photos: "/styles/photos.css",
  videos: "/styles/videos.css",
  musics: "/styles/musics.css",
};

function ensurePageStylesheet(name) {
  const cssPath = PAGE_STYLESHEETS[name];
  if (!cssPath || typeof document === "undefined" || !document.head) return;
  const links = document.querySelectorAll('link[rel="stylesheet"]');
  for (const link of links) {
    const href = link.getAttribute("href") || "";
    if (href === cssPath || href.startsWith(`${cssPath}?`)) return;
  }
  const el = document.createElement("link");
  el.rel = "stylesheet";
  el.href = `${cssPath}?v=${ASSET_VERSION}`;
  document.head.appendChild(el);
}

async function ensureModulesForPage(scope, snsPlatform = null) {
  const needed = [];
  if (scope === "home") {
    needed.push("home");
    ensurePageStylesheet("home");
  } else if (scope === "musics") {
    needed.push("musics");
    ensurePageStylesheet("musics");
  } else if (scope === "photos") {
    needed.push("photos");
    ensurePageStylesheet("photos");
  } else if (scope === "videos") {
    needed.push("videos");
    ensurePageStylesheet("videos");
  } else if (scope === "instagram" || (scope === "sns" && snsPlatform === "instagram")) {
    needed.push("instagram", "setlog");
    ensurePageStylesheet("instagram");
  } else if (scope === "rednote" || (scope === "sns" && snsPlatform === "rednote")) {
    needed.push("rednote");
    ensurePageStylesheet("rednote");
  } else if (scope === "setlog" || (scope === "sns" && snsPlatform === "setlog")) {
    needed.push("setlog");
    ensurePageStylesheet("setlog");
  }

  await Promise.all(needed.map((name) => ensureModule(name)));

  if (loadedModules.musics && !boundModules.musics) {
    boundModules.musics = true;
    loadedModules.musics.bindMusicEvents(ctx);
  }
  if (loadedModules.instagram && !boundModules.instagram) {
    boundModules.instagram = true;
    loadedModules.instagram.bindInstagramEvents(ctx);
  }
}

function formatAudioTimeFallback(sec) {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function getPhotoAlbumsSafe(menus) {
  if (loadedModules.photos) return loadedModules.photos.getPhotoAlbums(menus);
  return menus?.submenus?.photos || [];
}

function getVideoSectionsSafe(menus) {
  if (loadedModules.videos) return loadedModules.videos.getVideoSectionsList(menus);
  return menus?.submenus?.videos || [{ id: "lives", label: "lives" }, { id: "mv", label: "mv" }];
}

function detachChatLogScroll() {
  loadedModules.setlog?.detachChatLogScroll?.();
}

function closeReelViewer(context, options) {
  loadedModules.instagram?.closeReelViewer?.(context, options);
}

const PROFILE_AVATAR =
  SITE_CONFIG.profile?.photoUrl ||
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 200' fill='%23333'><rect width='100%' height='100%' fill='%23222'/><circle cx='100' cy='80' r='35' fill='%23888'/><path d='M40 170c0-33 27-60 60-60s60 27 60 60z' fill='%23888'/></svg>";

const PAGE_SIZE = 10;
const CHANNEL_FETCH_SIZE = 100;

const state = {
  naru: null,
  admin: null,
  menus: readCachedMenus(),
  // 채널별 데이터 캐시: Map<channelKey, { items: [], nextCursor: string|null, hasMore: boolean, loadedAll: boolean, loadingPromise: Promise|null }>
  channelCache: new Map(),
  // 모든 캐시에서 중복 없이 합친 참조 목록 (단건 검색 등)
  itemsById: new Map(),
  visibleCount: PAGE_SIZE,
  renderedCount: 0,
  hasMoreInView: false,
  isLoadingMore: false,
  userScrolled: false,
  viewKey: "",
  activeTab: "home",
  customSubFilter: "all",
  mediaType: "all",
  category: "all",
  tag: "",
  selectedAlbumId: null,
  albumSort: "desc",
  videoSort: "desc",
  selectedSnsPlatform: null,
  enteredSnsFromHome: false,
  igSubTab: "feed", // "feed" | "reels"
  igChannelOpen: false,
  selectedIgPostId: null,
  selectedIgReelId: null,
  selectedRnPostId: null,
  rnSlideIndex: 0,
  videoSubTab: "lives",
  videoYear: "all",
  currentMusicId: null,
  musicPlaying: false,
  musicProgress: 0,
  igCarouselIndex: {},
  selectedItem: null,
  selectedImageIndex: 0,
  pendingSecretDoc: null,
  playingVideoId: null,
  unlockedVideoIds: new Set(),
  lightboxPhotos: [],
  lightboxIndex: 0,
  lightboxRenderToken: 0,
  storyHighlight: null,
  storyIndex: 0,
  storyFeedOpen: false,
  clipLimitSec: 2,
  navTimer: null,
  navProgressTimer: null,
};

const els = {
  brandHomeLink: document.getElementById("brand-home-link"),
  waMain: document.getElementById("wa-main"),
  waAppbar: document.getElementById("wa-appbar"),
  centerTitleWrap: document.getElementById("center-title-wrap"),
  centerPageTitle: document.getElementById("center-page-title"),
  navBackBtn: document.getElementById("nav-back-btn"),
  albumSortBtn: document.getElementById("album-sort-btn"),
  emptyUploadBtn: document.getElementById("empty-upload-btn"),
  banner: document.getElementById("status-banner"),
  videosChrome: document.getElementById("videos-chrome"),
  videosSubnav: document.getElementById("videos-subnav"),
  navProgress: document.getElementById("nav-progress"),
  navLoader: document.getElementById("nav-loader"),
  pageLoadingOverlay: document.getElementById("page-loading-overlay"),
  activeTagBar: document.getElementById("active-tag-bar"),
  activeTagBtn: document.getElementById("active-tag-btn"),
  grid: document.getElementById("archive-grid"),
  infiniteSentinel: document.getElementById("infinite-sentinel"),
  emptyState: document.getElementById("empty-state"),
  emptyDesc: document.getElementById("empty-desc"),
  modal: document.getElementById("detail-modal"),
  modalDialog: document.getElementById("modal-dialog"),
  modalAvatar: document.getElementById("modal-avatar"),
  modalDatePill: document.getElementById("modal-date-pill"),
  modalSender: document.getElementById("modal-sender"),
  modalTime: document.getElementById("modal-time"),
  modalStage: document.getElementById("modal-stage"),
  modalMeta: document.getElementById("modal-meta"),
  modalTitle: document.getElementById("modal-title"),
  modalDesc: document.getElementById("modal-desc"),
  modalThumbs: document.getElementById("modal-thumbs"),
  modalActions: document.getElementById("modal-actions"),
  modalClose: document.getElementById("modal-close"),
  lightbox: document.getElementById("photo-lightbox"),
  lightboxClose: document.getElementById("lightbox-close"),
  lightboxImg: document.getElementById("lightbox-img"),
  lightboxVideo: document.getElementById("lightbox-video"),
  lightboxPrev: document.getElementById("lightbox-prev"),
  lightboxNext: document.getElementById("lightbox-next"),
  storyModal: document.getElementById("story-modal"),
  storyShell: document.querySelector("#story-modal .story-shell"),
  storyBars: document.getElementById("story-bars"),
  storyAvatar: document.getElementById("story-avatar"),
  storyTitle: document.getElementById("story-title"),
  storyDate: document.getElementById("story-date"),
  storyMusic: document.getElementById("story-music"),
  storyMuteBtn: document.getElementById("story-mute-btn"),
  storyGridBtn: document.getElementById("story-grid-btn"),
  storyClose: document.getElementById("story-close"),
  storyStage: document.getElementById("story-stage"),
  storyFeedView: document.getElementById("story-feed-view"),
  storyImg: document.getElementById("story-img"),
  storyVideo: document.getElementById("story-video"),
  storyLoader: document.getElementById("story-loader"),
  storyPrev: document.getElementById("story-prev"),
  storyNext: document.getElementById("story-next"),
  storyCaption: document.getElementById("story-caption"),
  reelsModal: document.getElementById("reels-modal"),
  reelsClose: document.getElementById("reels-close"),
  reelsStage: document.getElementById("reels-stage"),
  reelsAccount: document.getElementById("reels-account"),
  reelsMusic: document.getElementById("reels-music"),
  reelsCaption: document.getElementById("reels-caption"),
  reelsMuteBtn: document.getElementById("reels-mute-btn"),
  clipModal: document.getElementById("clip-modal"),
  clipClose: document.getElementById("clip-close"),
  clipTitle: document.getElementById("clip-title"),
  clipSub: document.getElementById("clip-sub"),
  clipVideo: document.getElementById("clip-video"),
  clipTimer: document.getElementById("clip-timer"),
  clipCaption: document.getElementById("clip-caption"),
  scMiniPlayer: document.getElementById("sc-mini-player"),
  scMiniOpenLyrics: document.getElementById("sc-mini-open-lyrics"),
  scMiniProgressTrack: document.getElementById("sc-mini-progress-track"),
  scMiniProgressFill: document.getElementById("sc-mini-progress-fill"),
  scMiniCoverImg: document.getElementById("sc-mini-cover-img"),
  scMiniTitle: document.getElementById("sc-mini-title"),
  scMiniSub: document.getElementById("sc-mini-sub"),
  scMiniPrev: document.getElementById("sc-mini-prev"),
  scMiniToggle: document.getElementById("sc-mini-toggle"),
  scMiniNext: document.getElementById("sc-mini-next"),
  scMiniClose: document.getElementById("sc-mini-close"),
  scAudio: document.getElementById("sc-audio"),
  scLyricsModal: document.getElementById("sc-lyrics-modal"),
  scLyricsClose: document.getElementById("sc-lyrics-close"),
  scLyricsCoverImg: document.getElementById("sc-lyrics-cover-img"),
  scLyricsTitle: document.getElementById("sc-lyrics-title"),
  scLyricsArtist: document.getElementById("sc-lyrics-artist"),
  scLyricsBody: document.getElementById("sc-lyrics-body"),
  scLyricsProgressTrack: document.getElementById("sc-lyrics-progress-track"),
  scLyricsProgressFill: document.getElementById("sc-lyrics-progress-fill"),
  scLyricsCurTime: document.getElementById("sc-lyrics-cur-time"),
  scLyricsDurTime: document.getElementById("sc-lyrics-dur-time"),
  scLyricsPrev: document.getElementById("sc-lyrics-prev"),
  scLyricsToggle: document.getElementById("sc-lyrics-toggle"),
  scLyricsNext: document.getElementById("sc-lyrics-next"),
  secretModal: document.getElementById("secret-video-modal"),
  secretForm: document.getElementById("secret-video-form"),
  secretPwInput: document.getElementById("secret-video-pw"),
  secretError: document.getElementById("secret-video-error"),
  secretCancelBtn: document.getElementById("secret-video-cancel"),
};

function formatShortDate(dateStr) {
  if (!dateStr) return "";
  const formatted = formatDate(dateStr);
  return formatted.length === 10 ? formatted.slice(2) : formatted;
}

function showBanner(html, type = "") {
  if (!els.banner) return;
  els.banner.innerHTML = html;
  els.banner.className = `notice-banner ${type}`.trim();
  els.banner.hidden = false;
}

function hideBanner() {
  if (!els.banner) return;
  els.banner.hidden = true;
}

/* =========================================================
   Channel-based Data Loading & Client Cache
   ========================================================= */
function getCacheEntry(channelKey) {
  const key = String(channelKey || "all").toLowerCase();
  if (!state.channelCache.has(key)) {
    state.channelCache.set(key, {
      items: [],
      itemIds: new Set(),
      nextCursor: null,
      hasMore: false,
      loadedOnce: false,
      loadedAll: false,
      loadingPromise: null,
    });
  }
  return state.channelCache.get(key);
}

function addDocsToCache(channelKey, docs) {
  const entry = getCacheEntry(channelKey);
  let added = 0;
  for (const doc of docs || []) {
    if (!doc || !doc.id || isSystemDoc(doc)) continue;
    state.itemsById.set(doc.id, doc);
    if (!entry.itemIds.has(doc.id)) {
      entry.itemIds.add(doc.id);
      entry.items.push(doc);
      added += 1;
    }
  }
  return added;
}

function getItemsForChannel(channelKey) {
  const key = String(channelKey || "all").toLowerCase();
  const entry = state.channelCache.get(key);
  if (entry && entry.items.length > 0) return entry.items;

  // sns 메뉴로 미리 불러온 데이터가 있으면 instagram/setlog/rednote 캐시에도 활용
  if (["instagram", "setlog", "rednote"].includes(key)) {
    const snsEntry = state.channelCache.get("sns");
    if (snsEntry && snsEntry.items.length > 0) {
      return snsEntry.items;
    }
  }
  return entry ? entry.items : [];
}

function hasMoreForChannel(channelKey) {
  const entry = state.channelCache.get(String(channelKey || "all").toLowerCase());
  return Boolean(entry?.hasMore);
}

function resolveChannelKeyForCurrentView() {
  if (state.activeTab === "home") {
    return state.tag ? "all" : null;
  }
  if (state.activeTab === "sns") {
    return state.selectedSnsPlatform || "sns";
  }
  if (state.activeTab === "photos") return "photos";
  if (state.activeTab === "videos") return "videos";
  if (state.activeTab === "musics") return "musics";
  return state.activeTab || "all";
}

async function fetchChannelData(channelKey, { loadAll = false } = {}) {
  if (!channelKey) return;
  const key = String(channelKey).toLowerCase();
  const entry = getCacheEntry(key);

  if (entry.loadedAll || (entry.loadedOnce && !loadAll)) {
    return;
  }
  if (entry.loadingPromise) {
    await entry.loadingPromise;
    if (!loadAll || entry.loadedAll) return;
  }

  const naru = state.naru || (await getNaruClient());
  state.naru = naru;

  if (!naru) {
    addDocsToCache(key, DEMO_ITEMS);
    entry.loadedOnce = true;
    entry.loadedAll = true;
    entry.hasMore = false;
    showBanner(
      `<span><strong>미리보기 모드:</strong> 현재 로컬 파일로 열려 있어 샘플 아카이브가 표시됩니다.</span>`
    );
    return;
  }

  const run = async () => {
    try {
      const collection = naru.collection(COLLECTION_NAME);
      const apiChannel = key === "all" ? undefined : key;

      if (!entry.loadedOnce) {
        const firstPage = await collection.list({
          size: CHANNEL_FETCH_SIZE,
          channel: apiChannel,
        });
        addDocsToCache(key, firstPage.documents || []);
        entry.nextCursor = firstPage.nextCursor || null;
        entry.hasMore = Boolean(firstPage.nextCursor);
        entry.loadedOnce = true;
        if (!entry.hasMore) entry.loadedAll = true;
      }

      if (loadAll) {
        let guard = 0;
        while (entry.hasMore && guard < 100) {
          const page = await collection.list({
            size: CHANNEL_FETCH_SIZE,
            after: entry.nextCursor,
            channel: apiChannel,
          });
          addDocsToCache(key, page.documents || []);
          entry.nextCursor = page.nextCursor || null;
          entry.hasMore = Boolean(page.nextCursor);
          guard += 1;
        }
        if (!entry.hasMore) entry.loadedAll = true;
      }

      // sns 전체 로드 시 하위 채널 캐시에도 미리 분배해 재요청 방지
      if (key === "sns" && entry.loadedAll) {
        for (const sub of ["instagram", "setlog", "rednote"]) {
          const subEntry = getCacheEntry(sub);
          const matched = entry.items.filter((doc) => {
            const d = doc.data || {};
            return (
              String(d.channel || "").toLowerCase() === sub ||
              String(d.category || "").toLowerCase() === sub
            );
          });
          addDocsToCache(sub, matched);
          subEntry.loadedOnce = true;
          subEntry.loadedAll = true;
          subEntry.hasMore = false;
        }
      }

      hideBanner();
    } catch (err) {
      console.error(`채널(${key}) 데이터 로드 실패:`, err);
      entry.hasMore = false;
      showBanner(
        `<span><strong>DB 연결 확인 필요:</strong> 데이터를 불러오지 못했습니다.</span>`,
        "error"
      );
    }
  };

  entry.loadingPromise = run();
  try {
    await entry.loadingPromise;
  } finally {
    entry.loadingPromise = null;
  }
}

function resolveSelectedSnsPostRoute() {
  if (state.activeTab !== "sns") return false;
  if (state.selectedSnsPlatform === "instagram" && state.selectedIgPostId && loadedModules.instagram) {
    const matched = findPostByRouteParam(
      loadedModules.instagram.getInstagramPosts(getItemsForChannel("instagram")),
      state.selectedIgPostId
    );
    if (matched) {
      state.selectedIgPostId = matched.id;
      syncUrlPath("replace");
      return true;
    }
    return false;
  }
  if (state.selectedSnsPlatform === "instagram" && state.selectedIgReelId && loadedModules.instagram) {
    const matched = findPostByRouteParam(
      loadedModules.instagram.getInstagramReels(getItemsForChannel("instagram")),
      state.selectedIgReelId
    );
    if (matched) {
      state.selectedIgReelId = matched.id;
      syncUrlPath("replace");
      return true;
    }
    return false;
  }
  if (state.selectedSnsPlatform === "rednote" && state.selectedRnPostId && loadedModules.rednote) {
    const matched = findPostByRouteParam(
      loadedModules.rednote.getRednotePosts(getItemsForChannel("rednote")),
      state.selectedRnPostId
    );
    if (matched) {
      state.selectedRnPostId = matched.id;
      syncUrlPath("replace");
      return true;
    }
    return false;
  }
  return false;
}

async function ensureCurrentRouteDataLoaded() {
  const chKey = resolveChannelKeyForCurrentView();
  if (!chKey) return;

  // 날짜순 정렬·카운트·역방향 스크롤의 정확성을 위해 해당 채널 데이터 전체 로드 (채널 단위라 가볍고 빠름)
  await fetchChannelData(chKey, { loadAll: true });

  // 날짜 슬러그 또는 기존 ID로 진입한 SNS 개별 게시물 해석 및 정규 URL 반영
  if (resolveSelectedSnsPostRoute()) {
    return;
  }

  // 개별 게시물 URL 직접 접속 시 목록 페이지네이션에 없거나 채널 캐시에 누락됐으면 단건 조회(/api/items?id=...)로 보완
  const targetDocId =
    state.activeTab === "sns" && state.selectedSnsPlatform === "instagram"
      ? state.selectedIgPostId || state.selectedIgReelId
      : state.activeTab === "sns" && state.selectedSnsPlatform === "rednote"
        ? state.selectedRnPostId
        : null;

  if (!targetDocId) return;

  const cachedDoc = state.itemsById.get(targetDocId);
  if (cachedDoc && !isSystemDoc(cachedDoc)) {
    addDocsToCache(chKey, [cachedDoc]);
    if (resolveSelectedSnsPostRoute()) {
      return;
    }
  }

  if (state.naru) {
    try {
      const doc = await state.naru.collection(COLLECTION_NAME).get(targetDocId);
      if (doc && !isSystemDoc(doc)) {
        addDocsToCache(chKey, [doc]);
        resolveSelectedSnsPostRoute();
      }
    } catch {
      // ignore 404 or transient lookup error and fall back safely on render
    }
  }
}

/* =========================================================
   Navigation, URL Routing & App Bar
   ========================================================= */
let inPageHistoryDepth = 0;

function getActiveSubmenuHeader() {
  if (state.activeTab === "photos" && state.selectedAlbumId) {
    const album = getPhotoAlbumsSafe(state.menus).find((a) => a.id === state.selectedAlbumId);
    const titleHtml =
      album && loadedModules.photos
        ? loadedModules.photos.renderAlbumLabelHtml(album, true)
        : escapeHtml(album?.label || "Photos");
    return {
      titleHtml,
      showSort: true,
    };
  }
  if (state.activeTab === "sns" && state.selectedSnsPlatform) {
    if (state.selectedSnsPlatform === "instagram" && state.selectedIgPostId) {
      return { titleHtml: "Posts", showSort: false };
    }
    if (state.selectedSnsPlatform === "instagram" && state.igChannelOpen) {
      return { titleHtml: "", showSort: false };
    }
    if (state.selectedSnsPlatform === "rednote" && state.selectedRnPostId) {
      return { titleHtml: "Rednote", showSort: false };
    }
    if (state.selectedSnsPlatform === "setlog") {
      return {
        titleHtml:
          '<span class="setlog-title-badge" aria-label="Setlog"><img class="setlog-title-emoji" src="https://cdn.jsdelivr.net/npm/emoji-datasource-apple/img/apple/64/1f98b.png" alt="" width="22" height="22" decoding="async" draggable="false" /></span>',
        showSort: false,
      };
    }
    const sub = (state.menus?.submenus?.sns || []).find(
      (s) => s.id === state.selectedSnsPlatform
    );
    return {
      titleHtml: escapeHtml(sub?.label || state.selectedSnsPlatform),
      showSort: false,
    };
  }
  return null;
}

function buildCurrentRoutePath() {
  if (state.activeTab === "home") return "/";
  if (state.activeTab === "sns") {
    if (!state.selectedSnsPlatform) return "/";
    if (state.selectedSnsPlatform === "instagram") {
      if (state.selectedIgPostId) {
        const matched = loadedModules.instagram
          ? findPostByRouteParam(
              loadedModules.instagram.getInstagramPosts(getItemsForChannel("instagram")),
              state.selectedIgPostId
            )
          : null;
        const routeSlug = matched?.slug || state.selectedIgPostId;
        return `/instagram/${encodeURIComponent(routeSlug)}`;
      }
      if (state.selectedIgReelId) {
        const matched = loadedModules.instagram
          ? findPostByRouteParam(
              loadedModules.instagram.getInstagramReels(getItemsForChannel("instagram")),
              state.selectedIgReelId
            )
          : null;
        const routeSlug = matched?.slug || state.selectedIgReelId;
        return `/instagram/reels/${encodeURIComponent(routeSlug)}`;
      }
      if (state.igChannelOpen) {
        return "/instagram/channel";
      }
      if (state.igSubTab === "reels") {
        return "/instagram/reels";
      }
      return "/instagram";
    }
    if (state.selectedSnsPlatform === "rednote" && state.selectedRnPostId) {
      const matched = loadedModules.rednote
        ? findPostByRouteParam(
            loadedModules.rednote.getRednotePosts(getItemsForChannel("rednote")),
            state.selectedRnPostId
          )
        : null;
      const routeSlug = matched?.slug || state.selectedRnPostId;
      return `/rednote/${encodeURIComponent(routeSlug)}`;
    }
    return `/${encodeURIComponent(state.selectedSnsPlatform)}`;
  }
  if (state.activeTab === "photos") {
    return state.selectedAlbumId
      ? `/photos/${encodeURIComponent(state.selectedAlbumId)}`
      : "/photos";
  }
  if (state.activeTab === "videos") {
    const firstVideoId = getVideoSectionsSafe(state.menus)[0]?.id || "lives";
    return state.videoSubTab && state.videoSubTab !== firstVideoId
      ? `/videos/${encodeURIComponent(state.videoSubTab)}`
      : "/videos";
  }
  if (state.activeTab === "musics") return "/musics";
  return `/${encodeURIComponent(state.activeTab)}`;
}

function syncUrlPath(mode = "push") {
  if (window.location.protocol === "file:") return;
  const targetPath = buildCurrentRoutePath();
  const currentPath = window.location.pathname.replace(/\/+$/, "") || "/";

  if (currentPath === targetPath) return;
  if (state.activeTab === "home" && currentPath === "/") return;
  try {
    if (mode === "replace") {
      history.replaceState({ inPageDepth: inPageHistoryDepth }, "", targetPath);
    } else {
      inPageHistoryDepth += 1;
      history.pushState({ inPageDepth: inPageHistoryDepth }, "", targetPath);
    }
  } catch {
    // ignore history errors
  }
}

function navigateBackWithinPage(fallbackAction) {
  if (window.location.protocol !== "file:" && inPageHistoryDepth > 0) {
    history.back();
    return true;
  }
  fallbackAction?.();
  return false;
}

function navigateBackFromOverlay() {
  if (window.location.protocol !== "file:" && inPageHistoryDepth > 0) {
    history.back();
    return true;
  }
  syncUrlPath("replace");
  return false;
}

const SORT_ARROW_DESC_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="m18 13-6 6-6-6"/></svg>`;
const SORT_ARROW_ASC_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></svg>`;

function renderSortButton(direction) {
  if (!els.albumSortBtn) return;
  const isDesc = direction !== "asc";
  els.albumSortBtn.hidden = false;
  els.albumSortBtn.innerHTML = isDesc ? SORT_ARROW_DESC_SVG : SORT_ARROW_ASC_SVG;
  els.albumSortBtn.setAttribute(
    "aria-label",
    isDesc ? "최신순 (오래된순으로 전환)" : "오래된순 (최신순으로 전환)"
  );
  els.albumSortBtn.title = isDesc ? "최신순" : "오래된순";
}

const MOBILE_CHROME_MEDIA_QUERY =
  window.__yenkiveTheme?.MOBILE_CHROME_MEDIA_QUERY || "(pointer: coarse)";

function syncMobileThemeChrome({
  isHomeScreen = false,
  isDarkTab = false,
  isIgChannel = false,
  isSetlogPage = false,
} = {}) {
  if (typeof window !== "undefined" && window.__yenkiveTheme?.applyChromeTheme) {
    window.__yenkiveTheme.applyChromeTheme({
      isHomeScreen,
      isDarkTab,
      isIgChannel,
      isSetlogPage,
    });
  }
}

function updateDocumentTitle() {
  document.title = "yenkive";
}

function updateAppBar() {
  const isHomeScreen = state.activeTab === "home" && !state.tag;
  const isIgChannel =
    state.activeTab === "sns" &&
    state.selectedSnsPlatform === "instagram" &&
    Boolean(state.igChannelOpen) &&
    !state.selectedIgPostId &&
    !state.selectedIgReelId;
  const isSetlogPage =
    state.activeTab === "sns" && state.selectedSnsPlatform === "setlog";
  const isPhotosPage = state.activeTab === "photos";
  const isSelfiePage =
    state.activeTab === "photos" && state.selectedAlbumId === "selfie";
  const isPhotosHome =
    state.activeTab === "photos" && !state.selectedAlbumId;
  const isRednotePage =
    state.activeTab === "sns" && state.selectedSnsPlatform === "rednote";
  const isInstagramPage =
    state.activeTab === "sns" &&
    state.selectedSnsPlatform === "instagram" &&
    !isIgChannel;
  document.body.classList.toggle("is-home-screen", isHomeScreen);
  document.body.classList.toggle("is-ig-channel", isIgChannel);
  document.body.classList.toggle("is-setlog-page", isSetlogPage);
  document.body.classList.toggle("is-photos-page", isPhotosPage);
  document.body.classList.toggle("is-selfie-page", isSelfiePage);
  document.body.classList.toggle("is-photos-home", isPhotosHome);
  document.body.classList.toggle("is-rednote-page", isRednotePage);
  document.body.classList.toggle("is-instagram-page", isInstagramPage);
  if (!isHomeScreen) {
    loadedModules.home?.stopHomeCalendarAutoRefresh?.();
  }
  if (state.activeTab !== "musics" && (state.currentMusicId || state.musicPlaying)) {
    loadedModules.musics?.stopMusicPlayer?.(ctx);
  }

  const activeTabObj = (state.menus?.tabs || []).find((t) => t.id === state.activeTab);
  const isDarkTab =
    !isHomeScreen &&
    (activeTabObj
      ? activeTabObj.theme === "dark"
      : state.activeTab === "videos" || state.activeTab === "musics");
  document.body.classList.toggle("is-dark-theme", isDarkTab);

  syncMobileThemeChrome({ isHomeScreen, isDarkTab, isIgChannel, isSetlogPage });
  updateDocumentTitle();
  videoWakeLock.sync();

  if (state.activeTab === "home") {
    els.waAppbar.hidden = true;
    els.waAppbar.classList.remove("has-bottom-divider");
    return;
  }

  const showSnsDivider =
    state.activeTab === "sns" &&
    state.selectedSnsPlatform === "rednote" &&
    !isIgChannel;
  els.waAppbar.hidden = false;
  els.waAppbar.classList.add("has-center-title");
  els.waAppbar.classList.toggle("has-bottom-divider", showSnsDivider);

  if (state.activeTab === "videos") {
    els.navBackBtn.hidden = false;
    els.centerPageTitle.textContent = "Videos";
    renderSortButton(state.videoSort);
    return;
  }

  const submenu = getActiveSubmenuHeader();
  if (submenu) {
    els.navBackBtn.hidden = false;
    els.centerPageTitle.innerHTML = submenu.titleHtml;
    if (submenu.showSort) {
      renderSortButton(state.albumSort);
    } else {
      els.albumSortBtn.hidden = true;
    }
    return;
  }

  els.navBackBtn.hidden = false;
  els.albumSortBtn.hidden = true;
  els.centerPageTitle.textContent = activeTabObj?.label || state.activeTab;
}

const pageLoader = createPageLoaderController({
  overlayEl: els.pageLoadingOverlay,
  getContainerEl: () => els.grid,
  getViewportEl: () => els.waMain,
});
const videoWakeLock = createVideoWakeLockController();
let userNavigationSeq = 0;

function isLazyFeedView() {
  if (state.activeTab === "home" && !state.tag) return false;
  if (state.activeTab === "sns") {
    if (state.selectedSnsPlatform === "setlog") return false;
    if (state.selectedSnsPlatform === "instagram") {
      if (state.igChannelOpen || state.selectedIgPostId || state.selectedIgReelId) {
        return false;
      }
      return true;
    }
    if (state.selectedSnsPlatform === "rednote") {
      return !state.selectedRnPostId;
    }
  }
  return true;
}

function getCurrentViewLoaderOptions() {
  const isHomeScreen = state.activeTab === "home" && !state.tag;
  if (isHomeScreen) {
    return {
      bgUrls: VIEW_BG_ASSETS.home,
      fontSpecs: ['400 16px "DungGeunMo"'],
    };
  }
  const isIgChannel =
    state.activeTab === "sns" &&
    state.selectedSnsPlatform === "instagram" &&
    Boolean(state.igChannelOpen) &&
    !state.selectedIgPostId &&
    !state.selectedIgReelId;
  if (isIgChannel) {
    return {
      bgUrls: VIEW_BG_ASSETS.igChannel,
      fontSpecs: [],
    };
  }
  return { bgUrls: [], fontSpecs: [], skipMediaWait: isLazyFeedView() };
}

function isCurrentChannelDataReady() {
  const chKey = resolveChannelKeyForCurrentView();
  if (!chKey) return true;
  return Boolean(state.channelCache.get(String(chKey).toLowerCase())?.loadedAll);
}

function runWithTransition(onReady, delayMs = 0) {
  if (state.navTimer) clearTimeout(state.navTimer);
  if (state.navProgressTimer) clearTimeout(state.navProgressTimer);

  if (els.navProgress) {
    els.navProgress.classList.remove("loading", "done");
    void els.navProgress.offsetWidth;
    els.navProgress.classList.add("loading");
  }

  const executeReady = () => {
    state.navTimer = null;
    if (els.navLoader) els.navLoader.hidden = true;
    els.grid.hidden = false;

    onReady();

    if (els.navProgress) {
      els.navProgress.classList.remove("loading");
      els.navProgress.classList.add("done");
      state.navProgressTimer = setTimeout(() => {
        els.navProgress.classList.remove("done");
        state.navProgressTimer = null;
      }, 180);
    }
  };

  if (delayMs > 0) {
    state.navTimer = setTimeout(executeReady, Math.min(delayMs, 60));
  } else {
    executeReady();
  }
}

function scrollMainToTop(behavior = "instant") {
  if (els.waMain) {
    els.waMain.scrollTo({ top: 0, behavior });
  }
}

function isChatLogViewActive() {
  return (
    state.activeTab === "sns" &&
    ((state.selectedSnsPlatform === "instagram" &&
      Boolean(state.igChannelOpen) &&
      !state.selectedIgPostId &&
      !state.selectedIgReelId) ||
      state.selectedSnsPlatform === "setlog")
  );
}

function clearGridForExit() {
  if (els.grid) {
    els.grid.innerHTML = "";
    els.grid.className = "chat-list";
  }
  if (els.emptyState) {
    els.emptyState.hidden = true;
  }
}

async function goBackFromSubmenu() {
  userNavigationSeq += 1;
  if (state.activeTab === "photos" && state.selectedAlbumId) {
    navigateBackWithinPage(() => {
      state.selectedAlbumId = null;
      updateAppBar();
      syncUrlPath("replace");
      scrollMainToTop("instant");
      runWithTransition(() => renderGrid(), 180);
    });
    return;
  }
  if (state.activeTab === "sns" && state.selectedSnsPlatform === "instagram" && state.selectedIgPostId) {
    navigateBackWithinPage(() => {
      state.selectedIgPostId = null;
      updateAppBar();
      syncUrlPath("replace");
      scrollMainToTop("instant");
      runWithTransition(() => renderGrid(), 180);
    });
    return;
  }
  if (state.activeTab === "sns" && state.selectedSnsPlatform === "instagram" && state.selectedIgReelId) {
    navigateBackWithinPage(() => {
      state.selectedIgReelId = null;
      state.igSubTab = "reels";
      updateAppBar();
      syncUrlPath("replace");
      scrollMainToTop("instant");
      runWithTransition(() => renderGrid(), 180);
    });
    return;
  }
  if (state.activeTab === "sns" && state.selectedSnsPlatform === "instagram" && state.igChannelOpen) {
    detachChatLogScroll();
    clearGridForExit();
    navigateBackWithinPage(() => {
      state.igChannelOpen = false;
      updateAppBar();
      syncUrlPath("replace");
      scrollMainToTop("instant");
      runWithTransition(() => renderGrid(), 0);
    });
    return;
  }
  if (state.activeTab === "sns" && state.selectedSnsPlatform === "rednote" && state.selectedRnPostId) {
    navigateBackWithinPage(() => {
      state.selectedRnPostId = null;
      state.rnSlideIndex = 0;
      updateAppBar();
      syncUrlPath("replace");
      scrollMainToTop("instant");
      runWithTransition(() => renderGrid(), 180);
    });
    return;
  }
  if (state.activeTab === "sns" && state.selectedSnsPlatform) {
    state.enteredSnsFromHome = false;
    await setActiveTab("home", { shouldScroll: true, withLoading: false });
    return;
  }
  if (state.activeTab !== "home") {
    await setActiveTab("home", { shouldScroll: true, withLoading: false });
  }
}

async function openHomeSnsApp(platform, { loadingMs = 300 } = {}) {
  userNavigationSeq += 1;
  if (!isRouteWithinCurrentPage("sns", platform)) {
    if (navigateToPage(`/${encodeURIComponent(platform)}`)) return;
  }
  detachChatLogScroll();
  closeReelViewer(ctx, { syncUrl: false });
  state.activeTab = "sns";
  state.selectedAlbumId = null;
  state.selectedSnsPlatform = platform;
  state.enteredSnsFromHome = true;
  state.selectedIgPostId = null;
  state.selectedIgReelId = null;
  state.selectedRnPostId = null;
  state.igSubTab = "feed";
  state.igChannelOpen = false;
  state.rnSlideIndex = 0;
  state.customSubFilter = "all";
  state.mediaType = "all";
  state.category = "all";
  state.tag = "";

  await ensureModulesForPage("sns", platform);
  updateAppBar();
  if (loadedModules.videos && els.videosChrome) {
    loadedModules.videos.renderVideosChrome(ctx);
  }
  syncUrlPath("push");
  scrollMainToTop("instant");

  const needsFetch = !isCurrentChannelDataReady();
  if (needsFetch) {
    pageLoader.show();
    if (els.navLoader) els.navLoader.hidden = true;
    els.emptyState.hidden = true;
  }
  try {
    await ensureCurrentRouteDataLoaded();
  } finally {
    runWithTransition(() => renderGrid(), 0);
  }
}

async function setActiveTab(
  tabKey,
  { shouldScroll = false, withLoading = false, loadingMs = 120, urlMode = "push" } = {}
) {
  userNavigationSeq += 1;
  const validTabs = (state.menus?.tabs || []).map((t) => t.id);
  const tab = validTabs.includes(tabKey) ? tabKey : "home";
  const inSubmenu =
    (tab === "photos" && Boolean(state.selectedAlbumId)) ||
    (tab === "sns" && Boolean(state.selectedSnsPlatform));
  const isSameLocation = state.activeTab === tab && !inSubmenu && !state.tag;
  if (withLoading && isSameLocation) {
    if (shouldScroll) scrollMainToTop("smooth");
    return;
  }

  if (!isRouteWithinCurrentPage(tab, null)) {
    const targetUrl = tab === "home" ? "/" : `/${encodeURIComponent(tab)}`;
    if (navigateToPage(targetUrl)) return;
  }

  const wasChatLog = isChatLogViewActive();
  detachChatLogScroll();
  if (wasChatLog) {
    clearGridForExit();
  }
  closeReelViewer(ctx, { syncUrl: false });
  state.activeTab = tab;
  state.tag = "";
  state.selectedAlbumId = null;
  state.selectedSnsPlatform = null;
  state.enteredSnsFromHome = false;
  state.selectedIgPostId = null;
  state.selectedIgReelId = null;
  state.selectedRnPostId = null;
  state.igSubTab = "feed";
  state.igChannelOpen = false;
  state.rnSlideIndex = 0;
  state.customSubFilter = "all";
  state.mediaType = tab === "photos" ? "photo" : tab === "videos" ? "video" : "all";
  state.category = "all";

  await ensureModulesForPage(tab, null);

  updateAppBar();
  if (loadedModules.videos && els.videosChrome) {
    loadedModules.videos.renderVideosChrome(ctx);
  }
  if (urlMode) syncUrlPath(urlMode);
  if (shouldScroll) scrollMainToTop("instant");

  if (withLoading) {
    const needsFetch = !isCurrentChannelDataReady();
    if (needsFetch) {
      pageLoader.show();
      if (els.navLoader) els.navLoader.hidden = true;
      els.emptyState.hidden = true;
    }
    try {
      await ensureCurrentRouteDataLoaded();
    } finally {
      runWithTransition(() => renderGrid(), 0);
    }
  } else {
    if (isCurrentChannelDataReady()) {
      renderGrid();
      return;
    }
    pageLoader.show();
    try {
      await ensureCurrentRouteDataLoaded();
    } finally {
      renderGrid();
    }
  }
}

/* =========================================================
   Common Views (Home, SNS Menu, Custom Tabs, List Items)
   ========================================================= */
function getCustomSnsItems(subId) {
  return getItemsForChannel(subId)
    .filter((doc) => {
      const d = doc.data || {};
      return (
        String(d.channel || "").toLowerCase() === subId.toLowerCase() ||
        String(d.category || "").toLowerCase() === subId.toLowerCase()
      );
    })
    .sort((a, b) =>
      -(String(a.data?.date || "").localeCompare(String(b.data?.date || "")) ||
        String(a.id).localeCompare(String(b.id)))
    );
}

function getCustomTabItems(tabId) {
  return getItemsForChannel(tabId)
    .filter((doc) => {
      const d = doc.data || {};
      const matchTab =
        String(d.channel || "").toLowerCase() === tabId.toLowerCase() ||
        String(d.category || "").toLowerCase() === tabId.toLowerCase();
      if (!matchTab) return false;
      if (state.customSubFilter !== "all") {
        return String(d.customSubmenu || "") === state.customSubFilter;
      }
      return true;
    })
    .sort((a, b) =>
      -(String(a.data?.date || "").localeCompare(String(b.data?.date || "")) ||
        String(a.id).localeCompare(String(b.id)))
    );
}

function getFilteredItems() {
  const allItems = getItemsForChannel("all");
  const filtered = allItems.filter((doc) => {
    const d = doc.data || {};
    if (state.mediaType !== "all" && (d.mediaType || "photo") !== state.mediaType) return false;
    if (state.category !== "all" && d.category !== state.category) return false;
    if (state.tag) {
      const tags = Array.isArray(d.tags) ? d.tags : [];
      if (!tags.some((t) => t.toLowerCase() === state.tag.toLowerCase())) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const da = String(a.data?.date || "");
    const db = String(b.data?.date || "");
    return -(da.localeCompare(db) || String(a.id).localeCompare(String(b.id)));
  });

  return filtered;
}

function renderSnsView({ append = false } = {}) {
  els.activeTagBar.hidden = true;
  els.emptyState.hidden = true;

  if (!state.selectedSnsPlatform) {
    detachChatLogScroll();
    updateInfiniteSentinel(false);
    els.grid.innerHTML = "";
    return;
  }
  if (state.selectedSnsPlatform === "instagram") {
    loadedModules.instagram?.renderInstagramView(ctx, { append });
    return;
  }
  if (state.selectedSnsPlatform === "setlog") {
    return loadedModules.setlog?.renderSetlogView(ctx, { append }) || null;
  }
  if (state.selectedSnsPlatform === "rednote") {
    detachChatLogScroll();
    loadedModules.rednote?.renderRednoteView(ctx, { append });
    return;
  }

  detachChatLogScroll();
  const customItems = getCustomSnsItems(state.selectedSnsPlatform);
  if (customItems.length === 0) {
    els.grid.innerHTML = "";
    els.emptyState.hidden = false;
    els.emptyDesc.textContent = "아직 등록된 항목이 없습니다.";
    state.renderedCount = 0;
    updateInfiniteSentinel(hasMoreForChannel(state.selectedSnsPlatform));
    return;
  }
  els.emptyState.hidden = true;
  renderListItems(customItems, { append });
}

function mediaTypeLabel(type) {
  if (type === "video") return "영상";
  if (type === "note") return "글";
  return "사진";
}

function avatarIconSvg(type) {
  if (type === "video") {
    return `<svg class="avatar-icon-svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7Z"/></svg>`;
  }
  if (type === "note") {
    return `<svg class="avatar-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>`;
  }
  return `<svg class="avatar-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5L5 20"/></svg>`;
}

function buildPreviewSnippet(d, imagesCount, isVideo) {
  if (d.description && d.description.trim()) return d.description.trim();
  if (isVideo) return `${detectPlatformLabel(d.videoUrl)} 영상을 보냈습니다`;
  if (imagesCount > 1) return `사진 ${imagesCount}장을 보냈습니다`;
  if (imagesCount === 1) return "사진을 보냈습니다";
  const tags = Array.isArray(d.tags) ? d.tags : [];
  if (tags.length > 0) return tags.map((t) => `#${t}`).join(" ");
  return d.category || "아카이브 항목";
}

function renderListItems(items, { append = false } = {}) {
  const start = append ? state.renderedCount : 0;
  const end = Math.min(items.length, state.visibleCount);
  const slice = items.slice(start, end);

  const html = slice
    .map((doc) => {
      const d = doc.data || {};
      const cover = resolveCoverImage(d);
      const imagesCount = Array.isArray(d.images) ? d.images.length : 0;
      const isVideo = d.mediaType === "video" || Boolean(d.videoUrl);
      const typeClass =
        d.mediaType === "note"
          ? "avatar-note"
          : isVideo
            ? "avatar-video"
            : "avatar-photo";

      const avatarHtml = cover
        ? `
          <img src="${escapeHtml(cover)}" alt="${escapeHtml(d.title || "")}" loading="lazy" decoding="async" />
          ${isVideo ? `<span class="avatar-play-dot" aria-hidden="true">▶</span>` : ""}
        `
        : avatarIconSvg(d.mediaType);

      const snippet = buildPreviewSnippet(d, imagesCount, isVideo);
      const kindTag = d.category || mediaTypeLabel(d.mediaType);

      let rightBadge = "";
      if (isVideo) rightBadge = `<span class="wa-count-badge video-badge">▶</span>`;
      else if (imagesCount > 1) rightBadge = `<span class="wa-count-badge">${imagesCount}</span>`;

      return `
        <article class="chat-row archive-card" data-id="${escapeHtml(doc.id)}" tabindex="0" role="button">
          <div class="chat-avatar ${cover ? "" : typeClass}">${avatarHtml}</div>
          <div class="chat-body">
            <div class="chat-top-line">
              <h3 class="chat-title">${escapeHtml(d.title || "제목 없음")}</h3>
              <span class="chat-date">${escapeHtml(formatShortDate(d.date))}</span>
            </div>
            <div class="chat-bottom-line">
              <p class="chat-preview">
                <span class="chat-check" aria-hidden="true">✓✓</span><span class="chat-kind-tag">[${escapeHtml(kindTag)}]</span>${escapeHtml(snippet)}
              </p>
              <div class="chat-right-meta">
                ${rightBadge}
                <span class="chat-chevron" aria-hidden="true">›</span>
              </div>
            </div>
          </div>
        </article>
      `;
    })
    .join("");

  if (append) {
    if (html) els.grid.insertAdjacentHTML("beforeend", html);
  } else {
    els.grid.className = "chat-list";
    els.grid.innerHTML = html;
  }
  state.renderedCount = end;
  updateInfiniteSentinel(end < items.length);
}

function renderCustomTabView(tabId, { append = false } = {}) {
  els.activeTagBar.hidden = true;
  const subs = state.menus?.submenus?.[tabId] || [];
  const items = getCustomTabItems(tabId);

  const subbarHtml =
    subs.length > 0
      ? `<div class="videos-year-bar custom-sub-bar">
          <button type="button" class="year-chip ${state.customSubFilter === "all" ? "active" : ""}" data-custom-sub="all">All</button>
          ${subs
            .map(
              (s) =>
                `<button type="button" class="year-chip ${state.customSubFilter === s.id ? "active" : ""}" data-custom-sub="${escapeHtml(s.id)}">${escapeHtml(s.label)}</button>`
            )
            .join("")}
        </div>`
      : "";

  if (items.length === 0) {
    els.grid.className = "custom-tab-view";
    els.grid.innerHTML = subbarHtml;
    els.emptyState.hidden = false;
    els.emptyDesc.textContent = "아직 등록된 항목이 없습니다.";
    state.renderedCount = 0;
    updateInfiniteSentinel(false);
    return;
  }

  els.emptyState.hidden = true;
  if (append && subs.length > 0) {
    const listWrap = els.grid.querySelector(".chat-list");
    const start = state.renderedCount;
    const end = Math.min(items.length, state.visibleCount);
    const slice = items.slice(start, end);
    if (listWrap && slice.length) {
      const tmp = document.createElement("div");
      const prevGrid = els.grid;
      els.grid = tmp;
      renderListItems(slice, { append: false });
      els.grid = prevGrid;
      listWrap.insertAdjacentHTML("beforeend", tmp.innerHTML);
    }
    state.renderedCount = end;
    updateInfiniteSentinel(end < items.length);
    return;
  }

  if (subs.length > 0) {
    const end = Math.min(items.length, state.visibleCount);
    const tmp = document.createElement("div");
    const prevGrid = els.grid;
    els.grid = tmp;
    renderListItems(items, { append: false });
    els.grid = prevGrid;
    els.grid.className = "custom-tab-view";
    els.grid.innerHTML = `${subbarHtml}<div class="chat-list">${tmp.innerHTML}</div>`;
    state.renderedCount = end;
    updateInfiniteSentinel(end < items.length);
    return;
  }

  renderListItems(items, { append });
}

function getCurrentViewKey() {
  return [
    state.activeTab,
    state.selectedAlbumId || "",
    state.albumSort,
    state.selectedSnsPlatform || "",
    state.igSubTab || "feed",
    state.igChannelOpen ? "1" : "0",
    state.selectedIgPostId || "",
    state.selectedIgReelId || "",
    state.selectedRnPostId || "",
    state.videoSubTab,
    state.videoYear,
    state.customSubFilter,
    state.tag,
  ].join("|");
}

function updateInfiniteSentinel(hasMore) {
  state.hasMoreInView = Boolean(hasMore);
  if (els.infiniteSentinel) {
    els.infiniteSentinel.hidden = !state.hasMoreInView;
  }
}

function renderActiveViewContent({ append = false } = {}) {
  if (state.activeTab === "photos") {
    loadedModules.photos?.renderPhotosView(ctx, { append });
    return;
  }
  if (state.activeTab === "videos") {
    loadedModules.videos?.renderVideosView(ctx, { append });
    return;
  }
  if (state.activeTab === "sns") {
    renderSnsView({ append });
    return;
  }
  if (state.activeTab === "musics") {
    loadedModules.musics?.renderMusicsView(ctx, { append });
    return;
  }
  if (state.activeTab === "home" && !state.tag) {
    loadedModules.home?.renderHomeView(ctx);
    return;
  }
  if (state.activeTab !== "home") {
    renderCustomTabView(state.activeTab, { append });
    return;
  }

  const items = getFilteredItems();
  if (state.tag) {
    els.activeTagBtn.textContent = `#${state.tag} ×`;
    els.activeTagBar.hidden = false;
  } else {
    els.activeTagBar.hidden = true;
  }

  if (items.length === 0) {
    els.grid.innerHTML = "";
    els.emptyState.hidden = false;
    els.emptyDesc.textContent = "이 메뉴에 표시할 항목이 아직 없습니다.";
    state.renderedCount = 0;
    updateInfiniteSentinel(false);
    return;
  }

  els.emptyState.hidden = true;
  renderListItems(items, { append });
}

function renderGrid({ append = false } = {}) {
  const nextKey = getCurrentViewKey();
  if (!append || nextKey !== state.viewKey) {
    state.viewKey = nextKey;
    state.visibleCount = PAGE_SIZE;
    state.renderedCount = 0;
    state.userScrolled = false;
    append = false;
  }

  let readyPromise = null;
  try {
    readyPromise = renderActiveViewContent({ append }) || null;
  } finally {
    if (!append) {
      els.grid.hidden = false;
      if (els.navLoader) els.navLoader.hidden = true;
      pageLoader.waitAndReveal({
        ...getCurrentViewLoaderOptions(),
        readyPromise,
      });
    }
  }
}

/* =========================================================
   Infinite Scroll (Downward Views)
   ========================================================= */
async function loadMoreForCurrentView() {
  if (
    state.isLoadingMore ||
    !state.hasMoreInView ||
    els.grid.hidden ||
    !els.infiniteSentinel
  ) {
    return;
  }
  state.isLoadingMore = true;
  const expectedKey = state.viewKey;
  const nextTarget = state.visibleCount + PAGE_SIZE;

  try {
    if (state.viewKey !== expectedKey) return;
    const prevCount = state.renderedCount;
    state.visibleCount = nextTarget;
    renderGrid({ append: true });
    if (state.activeTab === "videos" && loadedModules.videos && els.videosChrome) {
      loadedModules.videos.renderVideosChrome(ctx);
    }
    if (state.renderedCount === prevCount) {
      updateInfiniteSentinel(false);
    }
  } finally {
    state.isLoadingMore = false;
  }
}

function setupInfiniteScroll() {
  if (!els.infiniteSentinel || !els.waMain) return;

  const triggerIfNearBottom = () => {
    if (!state.hasMoreInView || state.isLoadingMore || els.grid.hidden) return;
    const remaining =
      els.waMain.scrollHeight - (els.waMain.scrollTop + els.waMain.clientHeight);
    if (remaining < 260) {
      loadMoreForCurrentView();
    }
  };

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (!state.userScrolled && state.renderedCount >= PAGE_SIZE) return;
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreForCurrentView();
        }
      },
      { root: els.waMain, rootMargin: "0px 0px 260px 0px", threshold: 0.01 }
    );
    observer.observe(els.infiniteSentinel);
  }

  let scrollTicking = false;
  els.waMain.addEventListener(
    "scroll",
    () => {
      if (els.waMain.scrollTop > 16) state.userScrolled = true;
      if (scrollTicking || !state.hasMoreInView || state.isLoadingMore) return;
      scrollTicking = true;
      requestAnimationFrame(() => {
        scrollTicking = false;
        if (state.userScrolled) triggerIfNearBottom();
      });
    },
    { passive: true }
  );

  els.waMain.addEventListener(
    "wheel",
    (e) => {
      if (e.deltaY > 0) {
        state.userScrolled = true;
        triggerIfNearBottom();
      }
    },
    { passive: true }
  );

  els.infiniteSentinel.addEventListener("click", () => {
    state.userScrolled = true;
    loadMoreForCurrentView();
  });
}

/* =========================================================
   Common Modals (Short Clip, Photo Lightbox, Secret Video, Detail Modal)
   ========================================================= */
function openShortClip({ title, sub, videoUrl, poster, caption, limitSec = null }) {
  if (!els.clipModal || !els.clipVideo) return;
  state.clipLimitSec = limitSec;
  const isSetlog = limitSec === 2;
  els.clipModal.classList.toggle("is-setlog-clip", isSetlog);

  if (els.clipTitle) els.clipTitle.textContent = title || "Video";
  if (els.clipSub) els.clipSub.textContent = sub || "";
  if (els.clipCaption) els.clipCaption.textContent = caption || "";
  if (els.clipTimer) els.clipTimer.textContent = limitSec ? `0:00 / 0:0${limitSec}` : "0:00";

  els.clipVideo.pause();
  els.clipVideo.muted = false;
  els.clipVideo.volume = 1;
  els.clipVideo.controls = !isSetlog;
  els.clipVideo.loop = true;
  els.clipVideo.poster = poster || "";
  els.clipVideo.src = videoUrl;
  els.clipVideo.currentTime = 0;
  els.clipModal.hidden = false;

  const playPromise = els.clipVideo.play();
  if (playPromise && typeof playPromise.catch === "function") {
    playPromise.catch(() => {
      els.clipVideo.muted = true;
      els.clipVideo.play().catch(() => {});
    });
  }
}

function closeShortClip() {
  if (!els.clipModal || !els.clipVideo) return;
  els.clipVideo.pause();
  els.clipVideo.removeAttribute("src");
  els.clipVideo.load();
  els.clipModal.hidden = true;
  videoWakeLock.sync();
}

function ensureLightboxLoader() {
  const stage = els.lightbox?.querySelector(".lightbox-stage");
  if (!stage) return null;
  let loader = stage.querySelector(".lightbox-loader");
  if (!loader) {
    loader = document.createElement("div");
    loader.className = "lightbox-loader";
    loader.hidden = true;
    loader.setAttribute("aria-hidden", "true");
    loader.innerHTML = `<div class="ios-spinner">${"<span></span>".repeat(12)}</div>`;
    stage.appendChild(loader);
  }
  return loader;
}

function renderLightbox() {
  const photos = state.lightboxPhotos;
  if (!photos.length) return;
  const idx = Math.max(0, Math.min(state.lightboxIndex, photos.length - 1));
  state.lightboxIndex = idx;
  const photo = photos[idx];
  const token = (state.lightboxRenderToken = (state.lightboxRenderToken || 0) + 1);
  const loader = ensureLightboxLoader();

  const isVideo = photo.type === "video" || Boolean(photo.videoUrl);
  if (isVideo && els.lightboxVideo) {
    els.lightboxImg.hidden = true;
    els.lightboxImg.style.visibility = "";
    els.lightboxImg.src = "";

    const videoEl = els.lightboxVideo;
    videoEl.pause();
    videoEl.removeAttribute("poster");
    videoEl.preload = "auto";
    videoEl.hidden = false;
    videoEl.style.visibility = "hidden";
    if (loader) loader.hidden = false;

    const revealVideo = () => {
      if (state.lightboxRenderToken !== token) return;
      if (loader) loader.hidden = true;
      videoEl.style.visibility = "";
      const p = videoEl.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
    };

    const onError = () => {
      if (state.lightboxRenderToken !== token) return;
      if (loader) loader.hidden = true;
      videoEl.style.visibility = "";
    };

    videoEl.addEventListener("loadeddata", revealVideo, { once: true });
    videoEl.addEventListener("error", onError, { once: true });
    videoEl.src = photo.videoUrl || photo.fullUrl || "";
    videoEl.currentTime = 0;
    videoEl.load();
    if (videoEl.readyState >= 2) {
      revealVideo();
    }
  } else {
    if (els.lightboxVideo) {
      els.lightboxVideo.pause();
      els.lightboxVideo.hidden = true;
      els.lightboxVideo.style.visibility = "";
      els.lightboxVideo.removeAttribute("poster");
      els.lightboxVideo.removeAttribute("src");
      els.lightboxVideo.load();
    }

    const imgEl = els.lightboxImg;
    const src = photo.fullUrl || photo.url || "";
    imgEl.hidden = false;
    imgEl.style.visibility = "hidden";
    imgEl.alt = photo.title || "Photo";
    if (loader) loader.hidden = false;

    const revealImg = () => {
      if (state.lightboxRenderToken !== token) return;
      const show = () => {
        if (state.lightboxRenderToken !== token) return;
        if (loader) loader.hidden = true;
        imgEl.style.visibility = "";
      };
      if (typeof imgEl.decode === "function") {
        imgEl.decode().then(show, show);
      } else {
        show();
      }
    };

    const onError = () => {
      if (state.lightboxRenderToken !== token) return;
      if (loader) loader.hidden = true;
      imgEl.style.visibility = "";
    };

    imgEl.addEventListener("load", revealImg, { once: true });
    imgEl.addEventListener("error", onError, { once: true });
    imgEl.src = src;
    if (imgEl.complete && imgEl.naturalWidth > 0) {
      revealImg();
    }
  }

  els.lightboxPrev.hidden = idx <= 0;
  els.lightboxNext.hidden = idx >= photos.length - 1;
}

function openLightbox(photos, index) {
  if (!els.lightbox || !photos || !photos.length) return;
  state.lightboxPhotos = photos;
  state.lightboxIndex = index;
  renderLightbox();
  els.lightbox.hidden = false;
}

function closeLightbox() {
  if (!els.lightbox) return;
  state.lightboxRenderToken = (state.lightboxRenderToken || 0) + 1;
  const loader = els.lightbox.querySelector(".lightbox-loader");
  if (loader) loader.hidden = true;
  els.lightbox.hidden = true;
  els.lightboxImg.src = "";
  els.lightboxImg.style.visibility = "";
  els.lightboxImg.hidden = false;
  if (els.lightboxVideo) {
    els.lightboxVideo.pause();
    els.lightboxVideo.hidden = true;
    els.lightboxVideo.style.visibility = "";
    els.lightboxVideo.removeAttribute("poster");
    els.lightboxVideo.removeAttribute("src");
    els.lightboxVideo.load();
  }
  state.lightboxPhotos = [];
  videoWakeLock.sync();
}

function openSecretVideoModal(doc) {
  if (!els.secretModal) return;
  state.pendingSecretDoc = doc;
  els.secretPwInput.value = "";
  els.secretError.hidden = true;
  els.secretError.textContent = "";
  els.secretModal.hidden = false;
  requestAnimationFrame(() => els.secretPwInput.focus());
}

function closeSecretVideoModal() {
  if (!els.secretModal) return;
  state.pendingSecretDoc = null;
  els.secretPwInput.value = "";
  els.secretError.hidden = true;
  els.secretError.textContent = "";
  els.secretModal.hidden = true;
}

function applyVideoRatioToWrap(wrap, width, height) {
  if (!wrap || !width || !height) return;
  const ratio = width / height;
  if (!Number.isFinite(ratio) || ratio <= 0) return;
  wrap.style.setProperty("--video-ratio", String(ratio));
  wrap.style.aspectRatio = `${width} / ${height}`;
  wrap.classList.toggle("vertical", height > width);
}

function renderModalStage() {
  const doc = state.selectedItem;
  if (!doc) return;
  const d = doc.data || {};
  const images = Array.isArray(d.images) ? d.images.filter(isSafeHttpUrl) : [];
  const ytId = extractYouTubeId(d.videoUrl);
  const directVideo = isDirectVideoFile(d.videoUrl);
  const mainBubble = els.modalStage.closest(".chat-bubble");
  const verticalClass = loadedModules.videos?.isVerticalVideoItem(state.menus, d) ? " vertical" : "";

  if (directVideo) {
    if (mainBubble) mainBubble.classList.add("has-media");
    els.modalStage.hidden = false;
    const poster = resolveCoverImage(d);
    els.modalStage.innerHTML = `
      <div class="video-embed-wrap is-direct-video${verticalClass}">
        <video controls autoplay playsinline preload="auto" ${poster ? `poster="${escapeHtml(poster)}"` : ""}>
          <source src="${escapeHtml(d.videoUrl)}" />
        </video>
      </div>
    `;
    const wrapEl = els.modalStage.querySelector(".video-embed-wrap");
    const videoEl = els.modalStage.querySelector("video");
    if (videoEl && wrapEl) {
      videoEl.addEventListener("loadedmetadata", () => {
        if (videoEl.videoWidth && videoEl.videoHeight) {
          applyVideoRatioToWrap(wrapEl, videoEl.videoWidth, videoEl.videoHeight);
        }
      });
    }
    if (videoEl) {
      tryAutoplayVideoWithSound(videoEl);
    }
    els.modalThumbs.hidden = true;
    return;
  }

  if (ytId) {
    if (mainBubble) mainBubble.classList.add("has-media");
    els.modalStage.hidden = false;
    els.modalStage.innerHTML = `
      <div class="video-embed-wrap${verticalClass}">
        <iframe
          src="${escapeHtml(getYouTubeEmbedUrl(ytId, { autoplay: true }))}"
          title="${escapeHtml(d.title || "YouTube Video")}"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          referrerpolicy="strict-origin-when-cross-origin"
          allowfullscreen
        ></iframe>
      </div>
    `;
    els.modalThumbs.hidden = true;
    return;
  }

  if (images.length > 0) {
    if (mainBubble) mainBubble.classList.add("has-media");
    els.modalStage.hidden = false;
    const idx = Math.max(0, Math.min(state.selectedImageIndex, images.length - 1));
    state.selectedImageIndex = idx;
    const showPrev = idx > 0;
    const showNext = idx < images.length - 1;

    els.modalStage.innerHTML = `
      <img src="${escapeHtml(images[idx])}" alt="${escapeHtml(d.title || "")}" decoding="async" />
      ${showPrev ? `<button type="button" class="stage-nav prev" id="stage-prev" aria-label="이전 사진">‹</button>` : ""}
      ${showNext ? `<button type="button" class="stage-nav next" id="stage-next" aria-label="다음 사진">›</button>` : ""}
      ${images.length > 1 ? `<span class="stage-counter">${idx + 1} / ${images.length}</span>` : ""}
    `;

    if (images.length > 1) {
      const prevBtn = document.getElementById("stage-prev");
      if (prevBtn) {
        prevBtn.onclick = () => {
          if (idx > 0) {
            state.selectedImageIndex = idx - 1;
            renderModalStage();
          }
        };
      }
      const nextBtn = document.getElementById("stage-next");
      if (nextBtn) {
        nextBtn.onclick = () => {
          if (idx < images.length - 1) {
            state.selectedImageIndex = idx + 1;
            renderModalStage();
          }
        };
      }

      els.modalThumbs.hidden = false;
      els.modalThumbs.innerHTML = images
        .map(
          (url, i) => `
          <button type="button" class="modal-thumb ${i === idx ? "active" : ""}" data-thumb-index="${i}">
            <img src="${escapeHtml(url)}" alt="미리보기 ${i + 1}" decoding="async" />
          </button>
        `
        )
        .join("");
    } else {
      els.modalThumbs.hidden = true;
    }
    return;
  }

  const cover = resolveCoverImage(d);
  if (cover && d.videoUrl) {
    if (mainBubble) mainBubble.classList.add("has-media");
    els.modalStage.hidden = false;
    els.modalStage.innerHTML = `<img src="${escapeHtml(cover)}" alt="${escapeHtml(d.title || "")}" decoding="async" />`;
    els.modalThumbs.hidden = true;
    return;
  }

  if (mainBubble) mainBubble.classList.remove("has-media");
  els.modalStage.hidden = true;
  els.modalStage.innerHTML = "";
  els.modalThumbs.hidden = true;
}

function openDocWithSecretCheck(doc) {
  if (!doc) return;
  const isLocked = Boolean(doc.data?.isSecret) && !state.unlockedVideoIds.has(doc.id);
  if (isLocked) {
    openSecretVideoModal(doc);
    return;
  }
  openModal(doc);
}

function isMinimalVideoDoc(doc) {
  const d = doc?.data || {};
  return (
    state.activeTab === "videos" ||
    String(d.channel || "").toLowerCase() === "videos" ||
    String(d.mediaType || "").toLowerCase() === "video" ||
    Boolean(d.videoUrl)
  );
}

function openModal(doc) {
  if (!els.modal) return;
  state.selectedItem = doc;
  state.selectedImageIndex = 0;

  const isMinimalVideo = isMinimalVideoDoc(doc);
  els.modal.classList.toggle("is-minimal-video-modal", isMinimalVideo);

  const d = doc.data || {};
  const cover = resolveCoverImage(d);

  els.modalAvatar.innerHTML = cover
    ? `<img src="${escapeHtml(cover)}" alt="" decoding="async" />`
    : avatarIconSvg(d.mediaType);

  els.modalTitle.textContent = d.title || "제목 없음";
  els.modalMeta.innerHTML = `
    <span>${escapeHtml(mediaTypeLabel(d.mediaType))}</span>
    <span>·</span>
    <span>${escapeHtml(d.category || "기타")}</span>
    ${d.sourceName ? `<span>·</span><span>${escapeHtml(d.sourceName)}</span>` : ""}
  `;

  els.modalDatePill.textContent = d.date ? formatDate(d.date) : SITE_CONFIG.siteTitle;
  els.modalSender.textContent = d.sourceName || d.category || SITE_CONFIG.siteTitle;
  els.modalTime.textContent = formatShortDate(d.date) || SITE_CONFIG.siteTitle;
  els.modalDesc.textContent = d.description || "";
  els.modalDesc.hidden = !d.description;

  const actions = [];
  if (isSafeHttpUrl(d.videoUrl)) {
    actions.push(
      `<a class="btn btn-primary btn-sm" href="${escapeHtml(d.videoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(detectPlatformLabel(d.videoUrl))}에서 보기 ↗</a>`
    );
  }
  if (isSafeHttpUrl(d.sourceUrl) && d.sourceUrl !== d.videoUrl) {
    actions.push(
      `<a class="btn btn-sm" href="${escapeHtml(d.sourceUrl)}" target="_blank" rel="noopener noreferrer">원본 출처 ↗</a>`
    );
  }
  const isRealDoc =
    Boolean(doc.id) &&
    !String(doc.id).startsWith("sample-") &&
    !String(doc.id).startsWith("demo-");
  if (state.admin && isRealDoc) {
    actions.push(
      `<a class="btn btn-primary btn-sm" href="/admin?edit=${encodeURIComponent(doc.id)}">수정하기</a>`
    );
  }
  actions.push(`<button type="button" class="btn btn-sm" id="copy-link-btn">링크 복사</button>`);

  els.modalActions.innerHTML = actions.join("");
  document.getElementById("copy-link-btn").onclick = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      document.getElementById("copy-link-btn").textContent = "복사 완료!";
    } catch {
      window.prompt("아래 링크를 복사하세요:", shareUrl);
    }
  };

  renderModalStage();
  els.modal.hidden = false;
}

function closeModal() {
  state.selectedItem = null;
  if (!els.modal) return;
  els.modal.hidden = true;
  els.modal.classList.remove("is-minimal-video-modal");
  if (els.modalStage) els.modalStage.innerHTML = "";
  videoWakeLock.sync();
}

function getAllKnownVideoById(id) {
  if (state.itemsById.has(id)) return state.itemsById.get(id);
  const videoSections = loadedModules.videos?.VIDEO_SECTIONS || {};
  for (const section of Object.values(videoSections)) {
    const found = section.samples.find((it) => it.id === id);
    if (found) return found;
  }
  return null;
}

/* =========================================================
   Shared Module Context
   ========================================================= */
const ctx = {
  state,
  els,
  PAGE_SIZE,
  PROFILE_AVATAR,
  useUnifiedPageLoader: true,
  syncVideoWakeLock: () => videoWakeLock.sync(),
  getItemsForChannel,
  hasMoreForChannel,
  updateInfiniteSentinel,
  updateAppBar,
  syncUrlPath,
  navigateBackFromOverlay,
  scrollMainToTop,
  runWithTransition,
  renderGrid,
  setActiveTab,
  openHomeSnsApp,
  openLightbox,
  openShortClip,
  openModal,
  openSecretVideoModal,
  getAllKnownVideoById,
};

/* =========================================================
   Grid Event Dispatcher
   ========================================================= */
async function handleGridInteraction(target, event) {
  if (loadedModules.home?.handleHomeInteraction(ctx, target, event)) return;
  if (loadedModules.musics?.handleMusicsInteraction(ctx, target, event)) return;

  if (loadedModules.instagram?.handleInstagramInteraction(ctx, target)) return;

  // Setlog 말풍선 인터랙션
  if (
    loadedModules.setlog &&
    target.closest('[data-chatlog-scope="setlog"]') &&
    loadedModules.setlog.handleChatLogInteraction(target, {
      getGroups: () => loadedModules.setlog.getSetlogGroups(getItemsForChannel("setlog")),
      openShortClip,
      openLightbox,
      limitSec: 2,
    })
  ) {
    return;
  }

  if (loadedModules.rednote?.handleRednoteInteraction(ctx, target)) return;
  if (loadedModules.photos?.handlePhotosInteraction(ctx, target)) return;

  const customSubBtn = target.closest("[data-custom-sub]");
  if (customSubBtn) {
    const nextSub = customSubBtn.dataset.customSub;
    if (state.customSubFilter !== nextSub) {
      state.customSubFilter = nextSub;
      renderGrid();
    }
    return;
  }

  if (loadedModules.videos?.handleVideosInteraction(ctx, target)) return;

  const card = target.closest(".archive-card");
  if (card) {
    const found = state.itemsById.get(card.dataset.id);
    if (found) openDocWithSecretCheck(found);
  }
}

/* =========================================================
   Route Parsing & Lifecycle
   ========================================================= */
function applyRouteFromLocation({ syncUrl = true } = {}) {
  const { page, album: pageAlbum, videoSub: pageVideoSub, igView: pageIgView } = getPageDataset();
  const rawPath = window.location.pathname || "/";
  const cleanPath = rawPath.replace(/\/index\.html$/i, "").replace(/^\/+|\/+$/g, "");
  const rawSegments = cleanPath ? cleanPath.split("/").map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  }) : [];

  const SNS_PLATFORMS = ["instagram", "rednote", "setlog"];
  const pageIsSnsPlatform = SNS_PLATFORMS.includes(page);
  const pageFallbackTab = pageIsSnsPlatform ? "sns" : page || "home";

  let first = (rawSegments[0] || (pageIsSnsPlatform ? page : pageFallbackTab)).toLowerCase();
  if (first === "video") first = "videos";
  const second = rawSegments[1] || "";
  const third = rawSegments[2] || "";

  const isTopLevelSnsPlatform = SNS_PLATFORMS.includes(first);
  const validTabs = (state.menus?.tabs || []).map((t) => t.id);
  const tab = isTopLevelSnsPlatform
    ? "sns"
    : validTabs.includes(first)
      ? first
      : validTabs.includes(pageFallbackTab)
        ? pageFallbackTab
        : "home";

  const wasChatLog = isChatLogViewActive();
  detachChatLogScroll();
  closeReelViewer(ctx, { syncUrl: false });
  state.activeTab = tab;
  state.selectedAlbumId = null;
  state.selectedSnsPlatform = null;
  state.enteredSnsFromHome = false;
  state.selectedIgPostId = null;
  state.selectedIgReelId = null;
  state.selectedRnPostId = null;
  state.igSubTab = "feed";
  state.igChannelOpen = false;
  state.rnSlideIndex = 0;
  state.customSubFilter = "all";

  const useDomSubFallback = window.location.protocol === "file:" || rawSegments.length === 0;

  if (tab === "photos") {
    state.mediaType = "photo";
    state.category = "all";
    const albumCandidate = second.toLowerCase() || (useDomSubFallback ? pageAlbum.toLowerCase() : "");
    const matchedAlbum = getPhotoAlbumsSafe(state.menus).find(
      (a) => a.id.toLowerCase() === albumCandidate
    );
    if (matchedAlbum) {
      state.selectedAlbumId = matchedAlbum.id;
    }
  } else if (tab === "sns") {
    state.mediaType = "all";
    state.category = "all";
    const platform = isTopLevelSnsPlatform ? first : pageIsSnsPlatform ? page : "";
    if (platform) {
      state.selectedSnsPlatform = platform;
      const igSecond = second || (useDomSubFallback ? pageIgView : "");
      if (platform === "instagram" && igSecond) {
        const lowerSecond = igSecond.toLowerCase();
        if (lowerSecond === "channel") {
          state.igChannelOpen = true;
        } else if (lowerSecond === "reels") {
          state.igSubTab = "reels";
          if (third) {
            state.selectedIgReelId = third;
          }
        } else {
          state.selectedIgPostId = igSecond;
        }
      } else if (platform === "rednote" && second) {
        state.selectedRnPostId = second;
      }
    }
  } else if (tab === "videos") {
    state.mediaType = "video";
    state.category = "all";
    const videoSubs = getVideoSectionsSafe(state.menus);
    const videoSubCandidate = second.toLowerCase() || (useDomSubFallback ? pageVideoSub.toLowerCase() : "");
    const matchedVideoSub = videoSubs.find((s) => s.id.toLowerCase() === videoSubCandidate);
    if (matchedVideoSub) {
      state.videoSubTab = matchedVideoSub.id;
    } else if (videoSubs[0]) {
      state.videoSubTab = videoSubs[0].id;
    }
  } else {
    state.mediaType = "all";
    state.category = "all";
  }

  if (wasChatLog && !isChatLogViewActive()) {
    clearGridForExit();
    scrollMainToTop("instant");
  }

  updateAppBar();
  if (loadedModules.videos && els.videosChrome) {
    loadedModules.videos.renderVideosChrome(ctx);
  }

  if (syncUrl) {
    syncUrlPath("replace");
  }
}

function updateAdminAccessUI() {
  const isAdmin = Boolean(state.admin);
  if (els.emptyUploadBtn) {
    els.emptyUploadBtn.hidden = !isAdmin;
    els.emptyUploadBtn.setAttribute("href", "/admin");
  }
  const homeAdminLink = els.grid?.querySelector(".home-dock-admin");
  if (homeAdminLink) {
    homeAdminLink.setAttribute("href", isAdmin ? "/admin" : "/login");
  }
}

async function initAuthSession() {
  state.naru = await getNaruClient();
  if (!state.naru) {
    state.admin = null;
    updateAdminAccessUI();
    return;
  }
  try {
    state.admin = await state.naru.auth.session();
  } catch (err) {
    console.warn("세션 조회 실패:", err);
    state.admin = null;
  }
  updateAdminAccessUI();
}

function bindEvents() {
  els.brandHomeLink?.addEventListener("click", (e) => {
    if (window.location.protocol === "file:") return;
    if (CURRENT_PAGE_SCOPE === "home" && state.activeTab === "home" && !state.tag) {
      e.preventDefault();
      scrollMainToTop("smooth");
      return;
    }
    if (els.modal && !els.modal.hidden) closeModal();
    if (els.lightbox && !els.lightbox.hidden) closeLightbox();
    if (els.clipModal && !els.clipModal.hidden) closeShortClip();
    if (els.storyModal && !els.storyModal.hidden) loadedModules.instagram?.closeStoryHighlight(ctx);
    if (els.scLyricsModal && !els.scLyricsModal.hidden) loadedModules.musics?.closeLyricsModal(ctx);
    if (els.reelsModal && !els.reelsModal.hidden) closeReelViewer(ctx, { syncUrl: false });
    if (els.secretModal && !els.secretModal.hidden) closeSecretVideoModal();
    // 다른 MPA 페이지에서는 <a href="/"> 기본 내비게이션으로 이동
  });

  els.videosSubnav?.addEventListener("click", (e) => {
    const btn = e.target.closest(".videos-subnav-btn[data-video-sub]");
    if (!btn) return;
    const nextSub = btn.dataset.videoSub;
    if (state.videoSubTab === nextSub) return;
    state.videoSubTab = nextSub;
    state.videoYear = "all";
    if (loadedModules.videos && els.videosChrome) {
      loadedModules.videos.renderVideosChrome(ctx);
    }
    syncUrlPath("push");
    scrollMainToTop("instant");
    runWithTransition(() => renderGrid(), 180);
  });

  window.addEventListener("popstate", async (e) => {
    inPageHistoryDepth = Number.isInteger(e?.state?.inPageDepth) ? e.state.inPageDepth : 0;
    applyRouteFromLocation({ syncUrl: false });
    await ensureModulesForPage(state.activeTab, state.selectedSnsPlatform);
    userNavigationSeq += 1;
    const hasPendingDetailSlug = Boolean(
      state.selectedIgPostId || state.selectedIgReelId || state.selectedRnPostId
    );
    if (isCurrentChannelDataReady() && !hasPendingDetailSlug) {
      renderGrid();
      return;
    }
    if (!isCurrentChannelDataReady()) {
      pageLoader.show();
    }
    try {
      await ensureCurrentRouteDataLoaded();
    } finally {
      renderGrid();
    }
  });

  if (typeof window.matchMedia === "function") {
    const mobileChromeMq = window.matchMedia(MOBILE_CHROME_MEDIA_QUERY);
    const handleViewportChromeChange = () => updateAppBar();
    if (typeof mobileChromeMq.addEventListener === "function") {
      mobileChromeMq.addEventListener("change", handleViewportChromeChange);
    } else if (typeof mobileChromeMq.addListener === "function") {
      mobileChromeMq.addListener(handleViewportChromeChange);
    }
  }

  els.navBackBtn?.addEventListener("click", goBackFromSubmenu);

  els.albumSortBtn?.addEventListener("click", () => {
    if (state.activeTab === "photos" && state.selectedAlbumId) {
      state.albumSort = state.albumSort === "desc" ? "asc" : "desc";
    } else if (state.activeTab === "videos") {
      state.videoSort = state.videoSort === "desc" ? "asc" : "desc";
    }
    updateAppBar();
    runWithTransition(() => renderGrid(), 180);
  });

  els.activeTagBtn?.addEventListener("click", () => {
    state.tag = "";
    updateAppBar();
    renderGrid();
  });

  els.grid?.addEventListener("click", (e) => {
    handleGridInteraction(e.target, e);
  });

  els.grid?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const interactive = e.target.closest(
      "[data-music-play], .ig-grid-cell, .ig-reel-cell, .setlog-media-bubble, .rn-card, .album-row, .photo-grid-item, .video-item-card, .archive-card"
    );
    if (!interactive) return;
    e.preventDefault();
    handleGridInteraction(interactive, null);
  });

  // Clip Player Events
  els.clipClose?.addEventListener("click", closeShortClip);
  els.clipModal?.addEventListener("click", (e) => {
    const t = e.target;
    if (
      t === els.clipModal ||
      t?.classList?.contains("clip-shell") ||
      t?.classList?.contains("clip-stage")
    ) {
      closeShortClip();
    }
  });
  els.clipVideo?.addEventListener("timeupdate", () => {
    const limit = state.clipLimitSec;
    const cur = els.clipVideo.currentTime || 0;
    const formatTime = loadedModules.musics?.formatAudioTime || formatAudioTimeFallback;
    if (limit) {
      if (cur >= limit) {
        els.clipVideo.currentTime = 0;
        const p = els.clipVideo.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      }
      const sec = Math.min(limit, Math.floor(cur));
      if (els.clipTimer) els.clipTimer.textContent = `0:0${sec} / 0:0${limit}`;
    } else {
      const dur = els.clipVideo.duration;
      if (els.clipTimer) {
        els.clipTimer.textContent =
          Number.isFinite(dur) && dur > 0
            ? `${formatTime(cur)} / ${formatTime(dur)}`
            : formatTime(cur);
      }
    }
  });

  // Lightbox Events (사진·영상 외부의 검은 공백 클릭 시에도 닫기)
  els.lightboxClose?.addEventListener("click", closeLightbox);
  els.lightbox?.addEventListener("click", (e) => {
    const t = e.target;
    if (
      t === els.lightbox ||
      t?.classList?.contains("lightbox-shell") ||
      t?.classList?.contains("lightbox-stage")
    ) {
      closeLightbox();
    }
  });
  els.lightboxPrev?.addEventListener("click", () => {
    if (state.lightboxIndex > 0) {
      state.lightboxIndex -= 1;
      renderLightbox();
    }
  });
  els.lightboxNext?.addEventListener("click", () => {
    if (state.lightboxIndex < state.lightboxPhotos.length - 1) {
      state.lightboxIndex += 1;
      renderLightbox();
    }
  });

  // Secret Video Password Modal Events
  els.secretCancelBtn?.addEventListener("click", closeSecretVideoModal);
  els.secretModal?.addEventListener("click", (e) => {
    if (e.target === els.secretModal) closeSecretVideoModal();
  });
  els.secretForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const doc = state.pendingSecretDoc;
    if (!doc) return;
    const inputPw = els.secretPwInput?.value.trim() || "";

    if (!inputPw) {
      if (els.secretError) {
        els.secretError.textContent = "비밀번호를 입력해 주세요.";
        els.secretError.hidden = false;
      }
      els.secretPwInput?.focus();
      return;
    }

    const submitBtn = els.secretForm.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    try {
      const res = await fetch("/api/verify-video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: doc.id, password: inputPw }),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (els.secretError) {
          els.secretError.textContent =
            payload?.error || "비밀번호가 올바르지 않습니다.";
          els.secretError.hidden = false;
        }
        if (els.secretPwInput) {
          els.secretPwInput.value = "";
          els.secretPwInput.focus();
        }
        return;
      }

      if (doc.data && typeof doc.data === "object") {
        if (payload.videoUrl) {
          doc.data.videoUrl = payload.videoUrl;
        }
        if (Array.isArray(payload.mediaItems)) {
          doc.data.mediaItems = payload.mediaItems;
        }
      }

      state.unlockedVideoIds.add(doc.id);
      loadedModules.videos?.unlockVideoCardInDom(ctx, doc.id);
      closeSecretVideoModal();
      const unlockedCard = els.grid?.querySelector(
        `.video-item-card[data-video-id="${CSS.escape(doc.id)}"]`
      );
      if (unlockedCard && loadedModules.videos) {
        loadedModules.videos.playVideoCardInline(ctx, unlockedCard, doc);
      } else {
        openModal(doc);
      }
    } catch {
      if (els.secretError) {
        els.secretError.textContent = "비밀번호 확인 중 오류가 발생했습니다.";
        els.secretError.hidden = false;
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // Detail Modal Events
  els.modalClose?.addEventListener("click", closeModal);
  els.modal?.addEventListener("click", (e) => {
    if (e.target === els.modal) closeModal();
  });
  els.modalThumbs?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-thumb-index]");
    if (!btn) return;
    state.selectedImageIndex = Number(btn.dataset.thumbIndex);
    renderModalStage();
  });

  // Global Keyboard Shortcuts
  window.addEventListener("keydown", (e) => {
    if (els.secretModal && !els.secretModal.hidden) {
      if (e.key === "Escape") closeSecretVideoModal();
      return;
    }
    if (els.scLyricsModal && !els.scLyricsModal.hidden) {
      if (e.key === "Escape") loadedModules.musics?.closeLyricsModal(ctx);
      return;
    }
    if (els.reelsModal && !els.reelsModal.hidden) {
      if (e.key === "Escape") closeReelViewer(ctx);
      return;
    }
    if (els.storyModal && !els.storyModal.hidden) {
      if (e.key === "Escape") loadedModules.instagram?.closeStoryHighlight(ctx);
      else if (!state.storyFeedOpen && e.key === "ArrowLeft") loadedModules.instagram?.stepStoryHighlight(ctx, -1);
      else if (!state.storyFeedOpen && e.key === "ArrowRight") loadedModules.instagram?.stepStoryHighlight(ctx, 1);
      return;
    }
    if (els.clipModal && !els.clipModal.hidden) {
      if (e.key === "Escape") closeShortClip();
      return;
    }
    if (els.lightbox && !els.lightbox.hidden) {
      if (e.key === "Escape") closeLightbox();
      else if (e.key === "ArrowLeft" && els.lightboxPrev && !els.lightboxPrev.hidden) {
        els.lightboxPrev.click();
      } else if (e.key === "ArrowRight" && els.lightboxNext && !els.lightboxNext.hidden) {
        els.lightboxNext.click();
      }
      return;
    }
    if (!els.modal || els.modal.hidden || !state.selectedItem) return;
    if (e.key === "Escape") {
      closeModal();
    } else if (e.key === "ArrowLeft") {
      document.getElementById("stage-prev")?.click();
    } else if (e.key === "ArrowRight") {
      document.getElementById("stage-next")?.click();
    }
  });
}

async function openItemFromQuery() {
  const storyDate = getQueryParam("storyDate");
  if (storyDate && state.activeTab === "sns" && state.selectedSnsPlatform === "instagram") {
    loadedModules.instagram?.openStoryHighlightByDate?.(ctx, storyDate);
  }
  const targetId = getQueryParam("item");
  if (!targetId) return;
  let found = getAllKnownVideoById(targetId);
  if (!found && state.naru) {
    try {
      const doc = await state.naru.collection(COLLECTION_NAME).get(targetId);
      if (doc) {
        found = doc;
        state.itemsById.set(doc.id, doc);
      }
    } catch {
      // ignore
    }
  }
  if (found) openDocWithSecretCheck(found);
}

async function init() {
  initInteractionGuards();
  videoWakeLock.init();
  applyRouteFromLocation({ syncUrl: false });
  if (window.location.protocol !== "file:") {
    inPageHistoryDepth = Number.isInteger(history.state?.inPageDepth)
      ? history.state.inPageDepth
      : 0;
    if (!Number.isInteger(history.state?.inPageDepth)) {
      try {
        history.replaceState({ inPageDepth: 0 }, "");
      } catch {
        // ignore history errors
      }
    }
  }
  bindEvents();
  setupInfiniteScroll();

  const initialNavSeq = userNavigationSeq;
  const isInitialHome = state.activeTab === "home" && !state.tag;
  let initialRendered = false;

  // 채널 모듈 동적 로드와 클라이언트·API 초기화를 병렬로 시작
  const modulePromise = ensureModulesForPage(state.activeTab, state.selectedSnsPlatform);

  if (isInitialHome) {
    // 홈 화면은 DB 데이터 없이 캐시 메뉴 + home 모듈 로드 직후 즉시 렌더
    await modulePromise;
    if (userNavigationSeq === initialNavSeq) {
      renderGrid();
      initialRendered = true;
    }
  }

  try {
    state.naru = await getNaruClient();
    const prevMenusJson = JSON.stringify(state.menus);

    const authPromise = initAuthSession();
    const menusPromise = loadSiteMenus(state.naru);
    const dataPromise = isInitialHome ? Promise.resolve() : ensureCurrentRouteDataLoaded();

    const [, , loadedMenus] = await Promise.all([
      modulePromise,
      dataPromise,
      menusPromise,
      authPromise,
    ]);
    const menusChanged = JSON.stringify(loadedMenus) !== prevMenusJson;
    state.menus = loadedMenus;

    if (userNavigationSeq === initialNavSeq) {
      if (menusChanged) {
        applyRouteFromLocation({ syncUrl: false });
        await ensureModulesForPage(state.activeTab, state.selectedSnsPlatform);
        await ensureCurrentRouteDataLoaded();
        renderGrid();
        initialRendered = true;
      } else if (!isInitialHome) {
        resolveSelectedSnsPostRoute();
        if (loadedModules.videos && els.videosChrome) {
          loadedModules.videos.renderVideosChrome(ctx);
        }
        updateAppBar();
        renderGrid();
        initialRendered = true;
      }
    }

    await openItemFromQuery();
  } catch (err) {
    console.error("초기화 오류:", err);
    pageLoader.hideNow();
  } finally {
    if (!initialRendered && userNavigationSeq === initialNavSeq) {
      try {
        await modulePromise;
        renderGrid();
      } catch {
        pageLoader.hideNow();
      }
    }
  }
}

init();
