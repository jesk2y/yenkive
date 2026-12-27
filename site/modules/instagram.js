import {
  applyWidestMediaRatio,
  assignDateRouteSlugs,
  escapeHtml,
  extractYouTubeId,
  findPostByRouteParam,
  formatDate,
  formatMusicLabel,
  getNormalizedQueryDate,
  getYouTubeThumbnail,
  isSafeHttpUrl,
  isYouTubeShortsUrl,
  normalizeMediaItems,
  normalizePostDateSlug,
  resolveCoverImage,
  tryAutoplayVideoWithSound,
} from "../shared.js";
import {
  buildChatLogGroups,
  detachChatLogScroll,
  handleChatLogInteraction,
  renderChatLogView,
} from "./setlog.js";
import { markAssetUrlLoaded } from "./page-loader.js";

const MUSIC_NOTE_SVG = `<svg class="ig-music-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>`;
const CHANNEL_BROADCAST_SVG = `<svg class="ig-channel-pill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/><circle cx="12" cy="11.5" r="2.2" fill="currentColor" stroke="none"/></svg>`;
const VOLUME_ON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
const VOLUME_OFF_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;
const PLAY_TRIANGLE_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>`;

const STORY_PHOTO_DURATION_MS = 5000;
const STORY_HOLD_PAUSE_DELAY_MS = 180;
export const STORY_ACTIVE_WINDOW_MS = 24 * 60 * 60 * 1000;
const IG_CHANNEL_BG_URL = "/assets/ig-channel-bg.jpeg";
let storyProgressRaf = null;
let storyStartTs = 0;
let storyPaused = false;
let storyElapsedBeforePause = 0;
let storyHoldTimer = null;
let storySuppressNextClick = false;
let storyRenderSeq = 0;
let storyMediaLoading = false;
let ytMessageListenerBound = false;
let igChannelBgReady = false;
let igChannelBgPromise = null;
const pendingYtCovers = new WeakMap();

export function ensureChannelBgLoaded() {
  if (typeof Image === "undefined") {
    igChannelBgReady = true;
    return Promise.resolve();
  }
  if (igChannelBgReady) {
    return new Promise((resolve) => {
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => resolve());
      } else {
        resolve();
      }
    });
  }
  if (!igChannelBgPromise) {
    igChannelBgPromise = new Promise((resolve) => {
      const img = new Image();
      const finish = () => {
        igChannelBgReady = true;
        markAssetUrlLoaded(IG_CHANNEL_BG_URL);
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        } else {
          resolve();
        }
      };
      img.onload = () => {
        if (typeof img.decode === "function") {
          img.decode().then(finish, finish);
        } else {
          finish();
        }
      };
      img.onerror = finish;
      img.src = IG_CHANNEL_BG_URL;
      if (img.complete && img.naturalWidth > 0) {
        if (typeof img.decode === "function") {
          img.decode().then(finish, finish);
        } else {
          finish();
        }
      }
    });
  }
  return igChannelBgPromise;
}

function setMuteButtonState(muteBtn, muted) {
  if (!muteBtn) return;
  const isMuted = Boolean(muted);
  muteBtn.dataset.muted = String(isMuted);
  muteBtn.innerHTML = isMuted ? VOLUME_OFF_SVG : VOLUME_ON_SVG;
  muteBtn.setAttribute?.("aria-label", isMuted ? "소리 켜기" : "소리 끄기");
  muteBtn.setAttribute?.("aria-pressed", String(isMuted));
}

function registerYtIframeCover(iframeEl, coverEl, muteBtn = null) {
  if (!iframeEl || !coverEl) return;

  let revealed = false;
  let playingConfirmed = false;
  const reveal = () => {
    if (revealed) return;
    revealed = true;
    coverEl.classList.add("is-ready");
  };

  const mutedAutoplayFallbackTimer = setTimeout(() => {
    if (playingConfirmed) return;
    // 모바일 브라우저 정책으로 소리 켜진 YouTube 자동재생이 막힌 경우 음소거 자동재생으로 즉시 폴백
    sendYouTubeIframeCommand(iframeEl, "mute");
    sendYouTubeIframeCommand(iframeEl, "playVideo");
    setMuteButtonState(muteBtn, true);
  }, 1100);

  const fallbackTimer = setTimeout(reveal, 2200);
  pendingYtCovers.set(iframeEl, {
    reveal: () => {
      playingConfirmed = true;
      clearTimeout(mutedAutoplayFallbackTimer);
      clearTimeout(fallbackTimer);
      setTimeout(reveal, 180);
    },
  });

  const pingListening = () => {
    if (!iframeEl.contentWindow) return;
    try {
      iframeEl.contentWindow.postMessage(
        JSON.stringify({ event: "listening", channel: "widget" }),
        "*"
      );
      sendYouTubeIframeCommand(iframeEl, "unMute");
      sendYouTubeIframeCommand(iframeEl, "setVolume", [100]);
      sendYouTubeIframeCommand(iframeEl, "playVideo");
    } catch {
      // ignore cross-origin postMessage errors
    }
  };

  iframeEl.addEventListener("load", () => {
    pingListening();
    setTimeout(pingListening, 180);
    setTimeout(pingListening, 450);
  });

  if (!ytMessageListenerBound && typeof window !== "undefined") {
    ytMessageListenerBound = true;
    window.addEventListener("message", (event) => {
      if (
        typeof event.origin === "string" &&
        !event.origin.includes("youtube.com") &&
        !event.origin.includes("youtube-nocookie.com")
      ) {
        return;
      }
      let payload = event.data;
      if (typeof payload === "string") {
        try {
          payload = JSON.parse(payload);
        } catch {
          return;
        }
      }
      if (!payload || typeof payload !== "object") return;
      const isPlaying =
        (payload.event === "onStateChange" && payload.info === 1) ||
        (payload.event === "infoDelivery" && payload.info?.playerState === 1);
      if (!isPlaying) return;

      document.querySelectorAll("iframe[data-ig-yt-embed]").forEach((frame) => {
        if (frame.contentWindow === event.source) {
          const entry = pendingYtCovers.get(frame);
          if (entry) {
            entry.reveal();
            pendingYtCovers.delete(frame);
          }
        }
      });
    });
  }
}

function hydrateYouTubeEmbedCovers(rootEl, fallbackMuteBtn = null) {
  if (!rootEl || typeof rootEl.querySelectorAll !== "function") return;
  rootEl.querySelectorAll("iframe[data-ig-yt-embed]").forEach((iframeEl) => {
    const coverEl = iframeEl.parentElement?.querySelector(".ig-yt-cover-mask");
    const muteBtn =
      fallbackMuteBtn ||
      iframeEl.closest?.(".ig-carousel-slide, .ig-post-media")?.querySelector("[data-ig-mute-toggle]") ||
      null;
    if (coverEl) registerYtIframeCover(iframeEl, coverEl, muteBtn);
  });
}

function toggleMediaMuteInContainer(containerEl, muteBtn) {
  if (!containerEl || !muteBtn) return;
  const videoEl = containerEl.querySelector("video");
  const iframeEl = containerEl.querySelector("iframe[data-ig-yt-embed]");

  if (videoEl) {
    videoEl.muted = !videoEl.muted;
    if (!videoEl.muted) {
      videoEl.volume = 1;
      const p = videoEl.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
    }
    setMuteButtonState(muteBtn, videoEl.muted);
    return;
  }

  if (iframeEl) {
    const currentlyMuted = muteBtn.dataset.muted === "true";
    const nextMuted = !currentlyMuted;
    if (nextMuted) {
      sendYouTubeIframeCommand(iframeEl, "mute");
    } else {
      sendYouTubeIframeCommand(iframeEl, "unMute");
      sendYouTubeIframeCommand(iframeEl, "setVolume", [100]);
      sendYouTubeIframeCommand(iframeEl, "playVideo");
    }
    setMuteButtonState(muteBtn, nextMuted);
  }
}

function isInstagramDoc(doc) {
  const d = doc?.data || {};
  return d.channel === "instagram" || String(d.category || "").toLowerCase() === "instagram";
}

export function resolveStoryTimestampMs(doc) {
  const d = doc?.data || {};
  const candidates = [doc?.createdAt, d.createdAt, d.batchCreatedAt];
  for (const val of candidates) {
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      return val;
    }
    if (typeof val === "string" && val.trim()) {
      const parsed = Date.parse(val);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  if (typeof d.date === "string" && d.date.trim()) {
    const raw = d.date.trim().replace(/\./g, "-");
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00+09:00` : raw;
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export function isHighlightActive(latestTimestampMs, nowMs = Date.now()) {
  if (!Number.isFinite(latestTimestampMs) || latestTimestampMs <= 0) return false;
  return nowMs - latestTimestampMs < STORY_ACTIVE_WINDOW_MS;
}

export function getInstagramHighlights(items, { nowMs = Date.now() } = {}) {
  const byGroup = new Map();
  const seen = new Set();

  const docs = (items || [])
    .filter((doc) => {
      if (!doc || !doc.id || seen.has(doc.id)) return false;
      const d = doc.data || {};
      const match =
        isInstagramDoc(doc) &&
        typeof d.igKind === "string" &&
        d.igKind.startsWith("highlight-");
      if (match) seen.add(doc.id);
      return match;
    })
    .sort((a, b) => {
      const da = String(a.data?.date || "");
      const db = String(b.data?.date || "");
      if (da !== db) return da.localeCompare(db);
      const oa = Number.isFinite(Number(a.data?.order)) ? Number(a.data.order) : 0;
      const ob = Number.isFinite(Number(b.data?.order)) ? Number(b.data.order) : 0;
      if (oa !== ob) return oa - ob;
      const ca = Date.parse(a.createdAt || a.data?.createdAt || 0) || 0;
      const cb = Date.parse(b.createdAt || b.data?.createdAt || 0) || 0;
      if (ca !== cb) return ca - cb;
      return String(a.id).localeCompare(String(b.id));
    });

  for (const doc of docs) {
    const d = doc.data || {};
    const mediaItems = normalizeMediaItems(d);
    const id = String(d.igKind).replace(/^highlight-/, "").trim() || "story";
    const musicLabel = formatMusicLabel(d.musicArtist, d.musicTitle);
    const docTs = resolveStoryTimestampMs(doc);

    const slidesToAdd = [];
    if (mediaItems.length > 0) {
      for (const m of mediaItems) {
        slidesToAdd.push({
          type: m.type,
          date: formatDate(d.date),
          rawDate: d.date || "",
          image: m.type === "image" ? m.url : m.thumbUrl || resolveCoverImage(d),
          videoUrl: m.type === "video" ? m.url : "",
          poster: m.thumbUrl || resolveCoverImage(d),
          caption: d.description || "",
          musicLabel,
          timestampMs: docTs,
        });
      }
    } else {
      const image = d.thumbUrl || resolveCoverImage(d);
      if (image || d.videoUrl) {
        slidesToAdd.push({
          type: d.videoUrl ? "video" : "image",
          date: formatDate(d.date),
          rawDate: d.date || "",
          image,
          videoUrl: d.videoUrl || "",
          poster: image,
          caption: d.description || "",
          musicLabel,
          timestampMs: docTs,
        });
      }
    }

    if (slidesToAdd.length === 0) continue;

    if (!byGroup.has(id)) {
      const firstSlide = slidesToAdd[0];
      byGroup.set(id, {
        id,
        label: id,
        cover: firstSlide.poster || firstSlide.image || "",
        latestTimestampMs: docTs,
        isActive: false,
        stories: [],
      });
    }
    const group = byGroup.get(id);
    if (docTs > group.latestTimestampMs) {
      group.latestTimestampMs = docTs;
    }
    for (const s of slidesToAdd) {
      if (!group.cover && (s.poster || s.image)) {
        group.cover = s.poster || s.image;
      }
      group.stories.push(s);
    }
  }

  return Array.from(byGroup.values())
    .map((group) => ({
      ...group,
      isActive: isHighlightActive(group.latestTimestampMs, nowMs),
    }))
    .sort((a, b) => String(b.id).localeCompare(String(a.id)));
}

export function getInstagramPosts(items) {
  const seen = new Set();
  const fromDb = (items || [])
    .filter((doc) => {
      if (!doc || !doc.id || seen.has(doc.id)) return false;
      const d = doc.data || {};
      const match = isInstagramDoc(doc) && (!d.igKind || d.igKind === "feed");
      if (match) seen.add(doc.id);
      return match;
    })
    .sort((a, b) => {
      const da = String(a.data?.date || "");
      const db = String(b.data?.date || "");
      if (da !== db) return db.localeCompare(da);
      return String(b.id).localeCompare(String(a.id));
    })
    .map((doc) => {
      const d = doc.data || {};
      const mediaItems = normalizeMediaItems(d);
      const images = mediaItems.filter((m) => m.type === "image").map((m) => m.url);
      const firstMedia = mediaItems[0] || null;
      const hasVideo = mediaItems.some((m) => m.type === "video") || Boolean(d.videoUrl);
      const thumbs = Array.isArray(d.thumbs) ? d.thumbs.filter(isSafeHttpUrl) : [];
      const gridThumb =
        (isSafeHttpUrl(d.thumbUrl) ? d.thumbUrl : "") ||
        firstMedia?.thumbUrl ||
        thumbs[0] ||
        resolveCoverImage(d) ||
        images[0] ||
        "";

      return {
        id: doc.id,
        account: d.sourceName || "yena",
        location: d.location || "",
        musicArtist: d.musicArtist || "",
        musicTitle: d.musicTitle || "",
        musicLabel: formatMusicLabel(d.musicArtist, d.musicTitle),
        avatar: "/assets/instagram-profile.jpg",
        date: formatDate(d.date),
        rawDate: d.date || "",
        createdAt: doc.createdAt || d.createdAt || "",
        type:
          mediaItems.length === 1 && firstMedia?.type === "video"
            ? "video"
            : hasVideo && images.length === 0
              ? "video"
              : "photo",
        hasVideo,
        poster: gridThumb,
        gridThumb,
        videoUrl: d.videoUrl || mediaItems.find((m) => m.type === "video")?.url || "",
        images,
        mediaItems,
        caption: String(d.description || "").trim(),
        tags: Array.isArray(d.tags) ? d.tags.map((t) => `#${t.replace(/^#/, "")}`) : [],
      };
    });

  return assignDateRouteSlugs(fromDb);
}

export function getInstagramReels(items) {
  const seen = new Set();
  const reels = (items || [])
    .filter((doc) => {
      if (!doc || !doc.id || seen.has(doc.id)) return false;
      const d = doc.data || {};
      const match = isInstagramDoc(doc) && d.igKind === "reels";
      if (match) seen.add(doc.id);
      return match;
    })
    .sort((a, b) => {
      const da = String(a.data?.date || "");
      const db = String(b.data?.date || "");
      if (da !== db) return db.localeCompare(da);
      return String(b.id).localeCompare(String(a.id));
    })
    .map((doc) => {
      const d = doc.data || {};
      const ytId = extractYouTubeId(d.videoUrl) || d.youtubeId || "";
      const thumb =
        (isSafeHttpUrl(d.thumbUrl) ? d.thumbUrl : "") ||
        (isSafeHttpUrl(d.coverUrl) ? d.coverUrl : "") ||
        (ytId ? getYouTubeThumbnail(ytId) : "");
      return {
        id: doc.id,
        account: d.sourceName || "yena",
        avatar: "/assets/instagram-profile.jpg",
        location: d.location || "",
        date: formatDate(d.date),
        rawDate: d.date || "",
        createdAt: doc.createdAt || d.createdAt || "",
        videoUrl: d.videoUrl || "",
        youtubeId: ytId,
        aspect: d.aspect || "vertical",
        thumb,
        caption: String(d.description || "").trim(),
        musicLabel: formatMusicLabel(d.musicArtist, d.musicTitle),
        tags: Array.isArray(d.tags) ? d.tags.map((t) => `#${t.replace(/^#/, "")}`) : [],
      };
    });

  return assignDateRouteSlugs(reels);
}

export function getInstagramChannelGroups(items) {
  const seen = new Set();
  const docs = (items || []).filter((doc) => {
    if (!doc || !doc.id || seen.has(doc.id)) return false;
    const d = doc.data || {};
    const match = isInstagramDoc(doc) && d.igKind === "channel";
    if (match) seen.add(doc.id);
    return match;
  });

  return buildChatLogGroups(docs, {
    idPrefix: "igch",
    defaultDateLabel: "🦋",
    defaultKindFn: (d) =>
      d.igChannelKind || (d.videoUrl ? "video" : d.images?.length || d.coverUrl ? "photo" : "text"),
  });
}

export function buildInstagramYouTubeEmbedUrl(ytId, { muted = false } = {}) {
  const params = new URLSearchParams({
    rel: "0",
    autoplay: "1",
    mute: muted ? "1" : "0",
    playsinline: "1",
    controls: "0",
    loop: "1",
    playlist: ytId,
    modestbranding: "1",
    iv_load_policy: "3",
    disablekb: "1",
    fs: "0",
    enablejsapi: "1",
  });
  if (
    typeof window !== "undefined" &&
    (window.location?.protocol === "http:" || window.location?.protocol === "https:")
  ) {
    params.set("origin", window.location.origin);
  }
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytId)}?${params.toString()}`;
}

function sendYouTubeIframeCommand(iframe, func, args = []) {
  if (!iframe?.contentWindow) return;
  try {
    iframe.contentWindow.postMessage(
      JSON.stringify({ event: "command", func, args }),
      "*"
    );
  } catch {
    // ignore cross-origin postMessage errors
  }
}

function buildMuteToggleBtnHtml(muted = false) {
  const isMuted = Boolean(muted);
  return `
    <button type="button" class="ig-video-mute-btn" data-ig-mute-toggle="1" data-muted="${String(isMuted)}" aria-label="${isMuted ? "소리 켜기" : "소리 끄기"}" aria-pressed="${String(isMuted)}">
      ${isMuted ? VOLUME_OFF_SVG : VOLUME_ON_SVG}
    </button>
  `;
}

function buildInstagramSlideInnerHtml(slide, post, isActive) {
  if (!slide) return "";
  if (slide.type === "video") {
    const ytId = slide.youtubeId || extractYouTubeId(slide.url);
    if (ytId) {
      const embedUrl = buildInstagramYouTubeEmbedUrl(ytId, { muted: false });
      return `
        <iframe
          data-ig-yt-embed="${escapeHtml(ytId)}"
          src="${escapeHtml(embedUrl)}"
          title="${escapeHtml(post.caption || post.account || "Instagram Video")}"
          allow="autoplay; accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerpolicy="strict-origin-when-cross-origin"
        ></iframe>
        <div class="ig-yt-cover-mask" aria-hidden="true"></div>
        ${buildMuteToggleBtnHtml(false)}
      `;
    }
    if (slide.url) {
      return `
        <video src="${escapeHtml(slide.url)}" poster="${escapeHtml(slide.thumbUrl || post.poster || post.thumb || "")}" playsinline webkit-playsinline${isActive ? " autoplay" : ""} loop preload="${isActive ? "auto" : "metadata"}"></video>
        ${buildMuteToggleBtnHtml(false)}
      `;
    }
    return "";
  }
  return `<img src="${escapeHtml(slide.url)}" alt="${escapeHtml(post.caption || post.account)}" loading="eager" decoding="async" />`;
}

function renderInstagramArticleHtml(post, state) {
  const slides =
    post.mediaItems?.length > 0
      ? post.mediaItems
      : post.videoUrl || post.youtubeId
        ? [
            {
              type: "video",
              url: post.videoUrl,
              youtubeId: post.youtubeId || "",
              thumbUrl: post.poster || post.thumb || "",
            },
          ]
        : (post.images || []).map((url) => ({ type: "image", url, thumbUrl: url }));

  const idx = Math.max(
    0,
    Math.min(state.igCarouselIndex[post.id] || 0, Math.max(0, slides.length - 1))
  );
  state.igCarouselIndex[post.id] = idx;
  const currentSlide = slides[idx] || null;
  const multi = slides.length > 1;
  const showPrev = multi && idx > 0;
  const showNext = multi && idx < slides.length - 1;

  const navHtml = multi
    ? `
      <span class="ig-media-counter">${idx + 1}/${slides.length}</span>
      <button type="button" class="ig-carousel-nav prev" data-ig-slide="-1" data-ig-slide-post="${escapeHtml(post.id)}" aria-label="이전 미디어"${showPrev ? "" : " hidden"}>‹</button>
      <button type="button" class="ig-carousel-nav next" data-ig-slide="1" data-ig-slide-post="${escapeHtml(post.id)}" aria-label="다음 미디어"${showNext ? "" : " hidden"}>›</button>
    `
    : "";

  let mediaHtml = "";
  if (multi) {
    const slidesHtml = slides
      .map((slide, i) => {
        const isVideo = slide?.type === "video";
        const ytId = isVideo ? slide.youtubeId || extractYouTubeId(slide.url) : "";
        return `
          <div class="ig-carousel-slide${isVideo ? " is-video" : ""}${ytId ? " is-yt-embed" : ""}" data-slide-idx="${i}">
            ${buildInstagramSlideInnerHtml(slide, post, i === idx)}
          </div>
        `;
      })
      .join("");

    mediaHtml = `
      <div class="ig-post-media is-carousel" data-ig-carousel="${escapeHtml(post.id)}" data-ig-total="${slides.length}" data-ig-index="${idx}">
        <div class="ig-carousel-track" style="transform: translate3d(-${idx * 100}%, 0, 0)">
          ${slidesHtml}
        </div>
        ${navHtml}
      </div>
    `;
  } else if (currentSlide?.type === "video") {
    const ytId = currentSlide.youtubeId || extractYouTubeId(currentSlide.url);
    if (ytId) {
      const isVertical =
        post.isReel
          ? post.aspect !== "horizontal"
          : isYouTubeShortsUrl(currentSlide.url) || post.aspect === "vertical";
      mediaHtml = `
        <div class="ig-post-media is-video is-yt-embed${isVertical ? "" : " is-landscape"}">
          ${buildInstagramSlideInnerHtml(currentSlide, post, true)}
        </div>
      `;
    } else if (currentSlide.url) {
      mediaHtml = `
        <div class="ig-post-media is-video">
          ${buildInstagramSlideInnerHtml(currentSlide, post, true)}
        </div>
      `;
    }
  } else if (currentSlide) {
    mediaHtml = `
      <div class="ig-post-media" data-ig-photo="${escapeHtml(post.id)}">
        ${buildInstagramSlideInnerHtml(currentSlide, post, true)}
      </div>
    `;
  }

  const dotsBarHtml = multi
    ? `
      <div class="ig-dots-bar">
        <div class="ig-dots">${slides
          .map((_, i) => `<span class="ig-dot ${i === idx ? "active" : ""}"></span>`)
          .join("")}</div>
      </div>
    `
    : "";

  const subMetaParts = [];
  if (post.musicLabel) {
    subMetaParts.push(
      `<span class="ig-author-music">${MUSIC_NOTE_SVG}<span>${escapeHtml(post.musicLabel)}</span></span>`
    );
  }
  if (post.location) {
    subMetaParts.push(`<span class="ig-author-loc">${escapeHtml(post.location)}</span>`);
  }

  return `
    <article class="ig-post" data-ig-post-article="${escapeHtml(post.id)}">
      <div class="ig-post-header">
        <div class="ig-post-author">
          <div class="ig-author-avatar">
            <img src="${escapeHtml(post.avatar || "/assets/instagram-profile.jpg")}" alt="" decoding="async" />
          </div>
          <div class="ig-author-meta">
            <span class="ig-author-name">${escapeHtml(post.account)}</span>
            ${subMetaParts.join("")}
          </div>
        </div>
      </div>

      ${mediaHtml}
      ${dotsBarHtml}

      <div class="ig-post-body">
        <p class="ig-caption"><strong>${escapeHtml(post.account)}</strong>${escapeHtml(post.caption || "")}</p>
        ${post.tags?.length ? `<div class="ig-tags">${post.tags.map(escapeHtml).join(" ")}</div>` : ""}
        <span class="ig-date">${escapeHtml(post.date)}</span>
      </div>
    </article>
  `;
}

function syncActiveSlidePlayback(containerEl, activeIdx) {
  if (!containerEl || typeof containerEl.querySelectorAll !== "function") return;
  const slides = containerEl.querySelectorAll(".ig-carousel-slide");
  if (slides.length > 0) {
    slides.forEach((slideEl, i) => {
      const videoEl = slideEl.querySelector("video");
      const iframeEl = slideEl.querySelector("iframe[data-ig-yt-embed]");
      const muteBtn = slideEl.querySelector("[data-ig-mute-toggle]");
      if (i === activeIdx) {
        if (videoEl) {
          tryAutoplayVideoWithSound(videoEl, {
            onMuteChange: (muted) => setMuteButtonState(muteBtn, muted),
          });
        }
        if (iframeEl) {
          sendYouTubeIframeCommand(iframeEl, "playVideo");
        }
      } else {
        if (videoEl && typeof videoEl.pause === "function") videoEl.pause();
        if (iframeEl) sendYouTubeIframeCommand(iframeEl, "pauseVideo");
      }
    });
    return;
  }

  const singleVideo = containerEl.querySelector("video");
  if (singleVideo) {
    const muteBtn = containerEl.querySelector("[data-ig-mute-toggle]");
    tryAutoplayVideoWithSound(singleVideo, {
      onMuteChange: (muted) => setMuteButtonState(muteBtn, muted),
    });
  }
}

export function updateInstagramCarouselSlide(rootEl, postId, nextIdx) {
  if (!rootEl || typeof rootEl.querySelector !== "function") return false;
  const articleEl = Array.from(rootEl.querySelectorAll("[data-ig-post-article]")).find(
    (el) => el.dataset?.igPostArticle === postId
  );
  if (!articleEl) return false;
  const mediaEl = articleEl.querySelector("[data-ig-carousel]");
  const trackEl = mediaEl?.querySelector(".ig-carousel-track");
  if (!mediaEl || !trackEl) return false;

  const total = Number(mediaEl.dataset?.igTotal) || 0;
  if (total <= 1) return false;

  const clamped = Math.max(0, Math.min(nextIdx, total - 1));
  mediaEl.dataset.igIndex = String(clamped);
  trackEl.style.transform = `translate3d(-${clamped * 100}%, 0, 0)`;

  const counterEl = mediaEl.querySelector(".ig-media-counter");
  if (counterEl) counterEl.textContent = `${clamped + 1}/${total}`;

  const prevBtn = mediaEl.querySelector(".ig-carousel-nav.prev");
  const nextBtn = mediaEl.querySelector(".ig-carousel-nav.next");
  if (prevBtn) prevBtn.hidden = clamped <= 0;
  if (nextBtn) nextBtn.hidden = clamped >= total - 1;

  articleEl.querySelectorAll(".ig-dot").forEach((dot, i) => {
    dot.classList.toggle("active", i === clamped);
  });

  syncActiveSlidePlayback(mediaEl, clamped);
  return true;
}

function bindCarouselTouchSwipe(mediaEl, onStep) {
  if (!mediaEl || typeof mediaEl.addEventListener !== "function") return;
  let startX = 0;
  let startY = 0;
  let tracking = false;

  mediaEl.addEventListener(
    "touchstart",
    (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
    },
    { passive: true }
  );

  mediaEl.addEventListener(
    "touchend",
    (e) => {
      if (!tracking || !e.changedTouches || !e.changedTouches.length) return;
      tracking = false;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        onStep(dx < 0 ? 1 : -1);
      }
    },
    { passive: true }
  );
}

function hydrateInstagramPostMedia(rootEl, posts, state) {
  if (!rootEl || typeof rootEl.querySelectorAll !== "function") return;
  hydrateYouTubeEmbedCovers(rootEl);

  for (const post of posts || []) {
    const articleEl = Array.from(rootEl.querySelectorAll("[data-ig-post-article]")).find(
      (el) => el.dataset?.igPostArticle === post.id
    );
    if (!articleEl) continue;

    const mediaEl = articleEl.querySelector(".ig-post-media");
    if (!mediaEl) continue;

    const slides =
      post.mediaItems?.length > 0
        ? post.mediaItems
        : (post.images || []).map((url) => ({ type: "image", url }));
    const imageUrls = slides
      .map((s) => (s?.type === "image" ? s.url : s?.thumbUrl || ""))
      .filter(Boolean);
    if (imageUrls.length > 0 && (slides.length > 1 || slides[0]?.type !== "video")) {
      applyWidestMediaRatio(mediaEl, imageUrls);
    }

    const activeIdx = state.igCarouselIndex[post.id] || 0;
    syncActiveSlidePlayback(mediaEl, activeIdx);

    if (slides.length > 1 && mediaEl.dataset?.igCarousel) {
      bindCarouselTouchSwipe(mediaEl, (delta) => {
        const curr = state.igCarouselIndex[post.id] || 0;
        const next = Math.max(0, Math.min(curr + delta, slides.length - 1));
        if (next !== curr) {
          state.igCarouselIndex[post.id] = next;
          updateInstagramCarouselSlide(rootEl, post.id, next);
        }
      });
    }
  }
}

export function renderInstagramPostFeed(ctx, focusPostId) {
  const { state, els } = ctx;
  els.grid.className = "ig-post-detail";
  const igPosts = getInstagramPosts(ctx.getItemsForChannel("instagram"));

  const targetPost = findPostByRouteParam(igPosts, focusPostId);
  const orderedPosts = targetPost ? [targetPost] : [];

  if (orderedPosts.length === 0) {
    els.grid.innerHTML = "";
    els.emptyState.hidden = false;
    els.emptyDesc.textContent = "게시물을 찾을 수 없습니다.";
    return;
  }

  els.emptyState.hidden = true;
  els.grid.innerHTML = orderedPosts
    .map((post) => renderInstagramArticleHtml(post, state))
    .join("");
  hydrateInstagramPostMedia(els.grid, orderedPosts, state);
}

function buildIgHeaderHtml(highlights, activeSubTab) {
  const gridIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="1"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/></svg>`;
  const reelsIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><line x1="3" y1="8.5" x2="21" y2="8.5"/><line x1="8.5" y1="3" x2="11" y2="8.5"/><line x1="14" y1="3" x2="16.5" y2="8.5"/><polygon points="10 12 15.5 15 10 18 10 12" fill="currentColor" stroke="none"/></svg>`;

  const highlightsHtml = highlights
    .map(
      (h) => `
      <button type="button" class="ig-highlight-item" data-ig-highlight="${escapeHtml(h.id)}">
        <span class="ig-highlight-ring${h.isActive ? "" : " is-inactive"}">
          <span class="ig-highlight-inner">
            <img src="${escapeHtml(h.cover)}" alt="${escapeHtml(h.label)}" loading="lazy" decoding="async" />
          </span>
        </span>
        <span class="ig-highlight-label">${escapeHtml(h.label)}</span>
      </button>
    `
    )
    .join("");

  return `
    ${highlightsHtml ? `<div class="ig-highlights-bar" aria-label="스토리 하이라이트">${highlightsHtml}</div>` : ""}
    <div class="ig-channel-bar">
      <button type="button" class="ig-channel-pill-btn" data-ig-open-channel="1" aria-label="🦋 채널 열기">
        ${CHANNEL_BROADCAST_SVG}
        <span class="ig-channel-pill-label">
          <img
            class="ig-channel-pill-butterfly"
            src="/assets/favicon.png?v=2"
            alt="🦋"
            decoding="async"
            draggable="false"
          />
        </span>
      </button>
    </div>
    <div class="ig-tabs-bar" role="tablist" aria-label="Instagram 탭">
      <button type="button" class="ig-tab-btn ${activeSubTab === "feed" ? "active" : ""}" data-ig-subtab="feed" role="tab" aria-selected="${String(activeSubTab === "feed")}" aria-label="게시물">
        ${gridIconSvg}
      </button>
      <button type="button" class="ig-tab-btn ${activeSubTab === "reels" ? "active" : ""}" data-ig-subtab="reels" role="tab" aria-selected="${String(activeSubTab === "reels")}" aria-label="릴스">
        ${reelsIconSvg}
      </button>
    </div>
  `;
}

export function renderInstagramView(ctx, { append = false } = {}) {
  const { state, els, updateInfiniteSentinel, PAGE_SIZE } = ctx;
  if (state.selectedIgPostId) {
    closeReelViewer(ctx, { syncUrl: false });
    detachChatLogScroll();
    updateInfiniteSentinel(false);
    renderInstagramPostFeed(ctx, state.selectedIgPostId);
    return;
  }

  // 1) 나비(🦋) 채널 화면: 배경 사진이 완전히 자리잡은 뒤 채팅형 로그 + 역방향 무한스크롤 렌더링
  if (state.igChannelOpen) {
    closeReelViewer(ctx, { syncUrl: false });
    updateInfiniteSentinel(false);
    const isChannelActive = () =>
      state.activeTab === "sns" &&
      state.selectedSnsPlatform === "instagram" &&
      Boolean(state.igChannelOpen) &&
      !state.selectedIgPostId &&
      !state.selectedIgReelId;

    const mountChannelChat = () => {
      if (!isChannelActive()) return;
      if (!append) {
        els.grid.className = "setlog-view ig-channel-log";
      }
      renderChatLogView({
        containerEl: els.grid,
        scrollEl: els.waMain,
        getGroups: () => getInstagramChannelGroups(ctx.getItemsForChannel("instagram")),
        isActiveView: isChannelActive,
        scope: "ig-channel",
        clipBadge: "",
        emptyText: "아직 🦋 채널에 등록된 기록이 없습니다.",
        emptyEl: els.emptyState,
        emptyDescEl: els.emptyDesc,
        onCountChange: (count) => {
          state.renderedCount = count;
        },
        pageSize: PAGE_SIZE,
        stateRef: state,
        append,
        targetDateKey: getNormalizedQueryDate("date"),
      });
    };

    if (!append && !ctx.useUnifiedPageLoader && !igChannelBgReady && typeof Image !== "undefined") {
      detachChatLogScroll();
      els.grid.className = "setlog-view ig-channel-log";
      els.grid.innerHTML = "";
      els.emptyState.hidden = true;
      ensureChannelBgLoaded().then(mountChannelChat);
      return;
    }

    mountChannelChat();
    return;
  }

  const igItems = ctx.getItemsForChannel("instagram");
  const highlights = getInstagramHighlights(igItems);
  const activeSubTab =
    state.igSubTab === "reels" || state.selectedIgReelId ? "reels" : "feed";

  if (!append && !igChannelBgReady && typeof Image !== "undefined") {
    ensureChannelBgLoaded();
  }

  detachChatLogScroll();

  // 2) 릴스(Reels) 탭
  if (activeSubTab === "reels") {
    const reels = getInstagramReels(igItems);
    const start = append ? state.renderedCount : 0;
    const end = Math.min(reels.length, state.visibleCount);
    const slice = reels.slice(start, end);

    const playSvg = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11.02-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z"/></svg>`;
    const renderReelCell = (reel) => {
      const thumbHtml = reel.thumb
        ? `<img src="${escapeHtml(reel.thumb)}" alt="${escapeHtml(reel.caption || "Reels")}" loading="lazy" decoding="async" />`
        : reel.videoUrl && !reel.youtubeId
          ? `<video src="${escapeHtml(reel.videoUrl)}#t=0.1" muted playsinline preload="metadata"></video>`
          : "";
      return `
        <article class="ig-reel-cell" data-ig-reel="${escapeHtml(reel.id)}" tabindex="0" role="button" aria-label="${escapeHtml(reel.caption || "Reels")}">
          ${thumbHtml}
          <span class="ig-reel-play-badge" aria-hidden="true">${playSvg}</span>
        </article>
      `;
    };
    const cellsHtml = slice.map(renderReelCell).join("");

    if (append) {
      const gridEl = els.grid.querySelector(".ig-reels-grid");
      if (gridEl && cellsHtml) {
        const existing = new Set(
          Array.from(gridEl.querySelectorAll("[data-ig-reel]")).map((el) => el.dataset.igReel)
        );
        const deduped = slice
          .filter((r) => !existing.has(r.id))
          .map(renderReelCell)
          .join("");
        if (deduped) gridEl.insertAdjacentHTML("beforeend", deduped);
      }
      state.renderedCount = end;
      updateInfiniteSentinel(end < reels.length || ctx.hasMoreForChannel("instagram"));
      return;
    }

    els.grid.className = "ig-view";
    els.emptyState.hidden = true;
    els.grid.innerHTML = `
      ${buildIgHeaderHtml(highlights, "reels")}
      ${
        reels.length > 0
          ? `<div class="ig-reels-grid">${cellsHtml}</div>`
          : `<div class="ig-tab-empty">아직 등록된 릴스가 없습니다.</div>`
      }
    `;
    state.renderedCount = end;
    updateInfiniteSentinel(end < reels.length || ctx.hasMoreForChannel("instagram"));

    if (state.selectedIgReelId) {
      const targetReel = findPostByRouteParam(reels, state.selectedIgReelId);
      if (targetReel) {
        openReelViewer(ctx, targetReel);
      }
    } else {
      closeReelViewer(ctx, { syncUrl: false });
    }
    return;
  }

  closeReelViewer(ctx, { syncUrl: false });

  // 3) 피드 그리드 탭 (중복/누락 방지 보장)
  const posts = getInstagramPosts(igItems);
  const start = append ? state.renderedCount : 0;
  const end = Math.min(posts.length, state.visibleCount);
  const slice = posts.slice(start, end);

  const multiIconSvg = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18 3H8a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Zm-12 5H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-1H8a3 3 0 0 1-3-3V8Z"/></svg>`;
  const videoIconSvg = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11.02-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z"/></svg>`;

  const renderCell = (post) => {
    const thumb = post.gridThumb || post.poster || post.images?.[0] || "";
    const slideCount = post.mediaItems?.length || post.images?.length || 0;
    const isMulti = slideCount > 1;
    let indicator = "";
    if (isMulti) {
      indicator = `<span class="ig-cell-indicator" aria-label="여러 미디어">${multiIconSvg}</span>`;
    } else if (post.type === "video" || post.hasVideo) {
      indicator = `<span class="ig-cell-indicator" aria-label="영상">${videoIconSvg}</span>`;
    }

    return `
      <article class="ig-grid-cell" data-ig-post="${escapeHtml(post.id)}" tabindex="0" role="button" aria-label="${escapeHtml(post.caption || post.date || post.account)}">
        <img src="${escapeHtml(thumb)}" alt="${escapeHtml(post.caption || post.date || post.account)}" loading="lazy" decoding="async" />
        ${indicator}
      </article>
    `;
  };

  if (append) {
    const gridEl = els.grid.querySelector(".ig-grid-3");
    if (gridEl) {
      const existingIds = new Set(
        Array.from(gridEl.querySelectorAll("[data-ig-post]")).map((el) => el.dataset.igPost)
      );
      const freshHtml = slice
        .filter((post) => !existingIds.has(post.id))
        .map(renderCell)
        .join("");
      if (freshHtml) {
        gridEl.insertAdjacentHTML("beforeend", freshHtml);
      }
    }
    state.renderedCount = end;
    updateInfiniteSentinel(end < posts.length || ctx.hasMoreForChannel("instagram"));
    return;
  }

  els.grid.className = "ig-view";
  els.emptyState.hidden = true;

  els.grid.innerHTML = `
    ${buildIgHeaderHtml(highlights, "feed")}
    ${
      posts.length > 0
        ? `<div class="ig-grid-3">${slice.map(renderCell).join("")}</div>`
        : `<div class="ig-tab-empty">아직 등록된 Instagram 게시물이 없습니다.</div>`
    }
  `;
  state.renderedCount = end;
  updateInfiniteSentinel(end < posts.length || ctx.hasMoreForChannel("instagram"));
}

/* =========================================================
   Instagram Story Highlight Viewer (Video + Dynamic Progress + Prev/Next)
   ========================================================= */
export const STORY_PRELOAD_RADIUS = 1;
const storyPreloadCache = new Map();

/**
 * 현재 보고 있는 스토리(activeIndex)와 바로 앞/뒤(±radius) 인덱스 범위만 반환합니다.
 */
export function getStoryPreloadWindow(stories, activeIndex, radius = STORY_PRELOAD_RADIUS) {
  if (!Array.isArray(stories) || stories.length === 0) return [];
  const clamped = Math.max(0, Math.min(activeIndex, stories.length - 1));
  const start = Math.max(0, clamped - radius);
  const end = Math.min(stories.length - 1, clamped + radius);
  const indices = [];
  for (let i = start; i <= end; i += 1) {
    indices.push(i);
  }
  return indices;
}

export function clearStoryPreloadCache() {
  for (const img of storyPreloadCache.values()) {
    try {
      img.onload = null;
      img.onerror = null;
      img.src = "";
    } catch {
      // ignore
    }
  }
  storyPreloadCache.clear();
}

/**
 * 현재 스토리와 바로 앞/뒤 스토리(±1)의 이미지/포스터만 선로딩하고
 * 범위를 벗어난 리소스는 즉시 해제해 iOS Safari 메모리 누적 및 버벅임을 방지합니다.
 * (영상 이웃 슬라이드는 하드웨어 디코더 점유를 막기 위해 poster 이미지만 선로딩)
 */
export function syncStoryPreloadWindow(
  stories,
  activeIndex,
  { ImageCtor = typeof Image !== "undefined" ? Image : null, radius = STORY_PRELOAD_RADIUS } = {}
) {
  const windowIndices = getStoryPreloadWindow(stories, activeIndex, radius);
  const keepUrls = new Set();

  for (const i of windowIndices) {
    const slide = stories[i];
    if (!slide) continue;
    const url =
      slide.type === "video"
        ? slide.poster || ""
        : slide.image || slide.poster || "";
    if (url) keepUrls.add(url);
  }

  for (const [url, img] of storyPreloadCache.entries()) {
    if (!keepUrls.has(url)) {
      try {
        img.onload = null;
        img.onerror = null;
        img.src = "";
      } catch {
        // ignore
      }
      storyPreloadCache.delete(url);
    }
  }

  if (!ImageCtor) return Array.from(keepUrls);

  for (const i of windowIndices) {
    if (i === activeIndex) continue;
    const slide = stories[i];
    if (!slide) continue;
    const url =
      slide.type === "video"
        ? slide.poster || ""
        : slide.image || slide.poster || "";
    if (!url || storyPreloadCache.has(url)) continue;
    try {
      const img = new ImageCtor();
      img.decoding = "async";
      img.src = url;
      storyPreloadCache.set(url, img);
    } catch {
      // ignore preload error
    }
  }

  return Array.from(keepUrls);
}

function setStorySpinnerVisible(els, visible) {
  if (els?.storyLoader) {
    els.storyLoader.hidden = !visible;
  }
}

function setStoryMediaLoading(els, loading) {
  storyMediaLoading = Boolean(loading);
  els?.storyStage?.classList?.toggle("is-media-loading", storyMediaLoading);
  setStorySpinnerVisible(els, storyMediaLoading);
}

function clearStoryMediaHandlers(els) {
  if (els?.storyImg) {
    els.storyImg.onload = null;
    els.storyImg.onerror = null;
  }
  if (els?.storyVideo) {
    els.storyVideo.oncanplay = null;
    els.storyVideo.onplaying = null;
    els.storyVideo.onwaiting = null;
    els.storyVideo.onerror = null;
    els.storyVideo.onended = null;
  }
}

function stopStoryTimers(els) {
  storyRenderSeq += 1;
  if (storyProgressRaf) {
    cancelAnimationFrame(storyProgressRaf);
    storyProgressRaf = null;
  }
  if (storyHoldTimer) {
    clearTimeout(storyHoldTimer);
    storyHoldTimer = null;
  }
  storyPaused = false;
  storyElapsedBeforePause = 0;
  clearStoryMediaHandlers(els);
  setStoryMediaLoading(els, false);
  if (els?.storyImg?.style) {
    els.storyImg.style.visibility = "";
  }
  if (els?.storyVideo) {
    if (els.storyVideo.style) {
      els.storyVideo.style.visibility = "";
    }
    els.storyVideo.pause();
  }
}

function updateStoryMuteIcon(els) {
  if (!els.storyMuteBtn || !els.storyVideo) return;
  els.storyMuteBtn.innerHTML = els.storyVideo.muted ? VOLUME_OFF_SVG : VOLUME_ON_SVG;
  els.storyMuteBtn.setAttribute(
    "aria-label",
    els.storyVideo.muted ? "소리 켜기" : "소리 끄기"
  );
}

function pauseStoryPlayback(ctx) {
  const { els } = ctx;
  if (storyPaused || els?.storyModal?.hidden) return;
  storyPaused = true;
  if (els.storyVideo && !els.storyVideo.hidden) {
    els.storyVideo.pause();
  } else if (!storyMediaLoading && storyStartTs > 0) {
    storyElapsedBeforePause = Math.max(0, performance.now() - storyStartTs);
  }
}

function resumeStoryPlayback(ctx) {
  const { els } = ctx;
  if (!storyPaused || els?.storyModal?.hidden) return;
  storyPaused = false;
  if (els.storyVideo && !els.storyVideo.hidden) {
    const p = els.storyVideo.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } else if (!storyMediaLoading) {
    storyStartTs = performance.now() - storyElapsedBeforePause;
  }
}

export function stepStoryHighlight(ctx, delta) {
  const { state } = ctx;
  const h = state.storyHighlight;
  if (!h || !h.stories?.length) return;

  const nextIdx = state.storyIndex + delta;
  if (nextIdx < 0) {
    state.storyIndex = 0;
    renderStory(ctx);
    return;
  }
  if (nextIdx >= h.stories.length) {
    closeStoryHighlight(ctx);
    return;
  }

  state.storyIndex = nextIdx;
  renderStory(ctx);
}

export function renderStory(ctx) {
  const { state, els } = ctx;
  const h = state.storyHighlight;
  if (!h || !h.stories?.length) return;

  stopStoryTimers(els);

  const idx = Math.max(0, Math.min(state.storyIndex, h.stories.length - 1));
  state.storyIndex = idx;
  const s = h.stories[idx];

  const totalStories = h.stories.length;
  els.storyBars.classList?.toggle("is-dense", totalStories > 25 && totalStories <= 50);
  els.storyBars.classList?.toggle("is-ultra-dense", totalStories > 50);

  const highlightKey = String(h.id || "");
  const existingBars =
    els.storyBars.dataset?.highlightId === highlightKey
      ? els.storyBars.querySelectorAll(".story-bar")
      : [];

  if (existingBars.length === totalStories && totalStories > 0) {
    existingBars.forEach((barEl, i) => {
      barEl.classList?.toggle("done", i < idx);
      barEl.classList?.toggle("active", i === idx);
      const fillEl = barEl.querySelector?.(".story-bar-fill");
      if (fillEl?.style) {
        fillEl.style.width = i < idx ? "100%" : "0%";
      }
    });
  } else {
    els.storyBars.innerHTML = h.stories
      .map(
        (_, i) =>
          `<span class="story-bar ${i < idx ? "done" : i === idx ? "active" : ""}"><span class="story-bar-fill" style="width:${i < idx ? "100%" : "0%"}"></span></span>`
      )
      .join("");
    if (els.storyBars.dataset) {
      els.storyBars.dataset.highlightId = highlightKey;
    }
  }

  els.storyAvatar.src = h.cover || s.poster || s.image || "/assets/instagram-profile.jpg";
  els.storyTitle.textContent = `${h.label}`;
  els.storyDate.textContent = s.date || "";

  if (els.storyMusic) {
    if (s.musicLabel) {
      els.storyMusic.innerHTML = `${MUSIC_NOTE_SVG}<span>${escapeHtml(s.musicLabel)}</span>`;
      els.storyMusic.hidden = false;
    } else {
      els.storyMusic.innerHTML = "";
      els.storyMusic.hidden = true;
    }
  }

  els.storyCaption.textContent = s.caption || "";
  els.storyCaption.hidden = !s.caption;

  if (els.storyPrev) els.storyPrev.hidden = false;
  if (els.storyNext) els.storyNext.hidden = false;

  const renderSeq = ++storyRenderSeq;
  const activeFill = els.storyBars.querySelectorAll(".story-bar-fill")[idx];
  if (activeFill?.style) {
    activeFill.style.width = "0%";
  }
  const isVideo = s.type === "video" && Boolean(s.videoUrl);
  const isCurrentStory = () =>
    renderSeq === storyRenderSeq &&
    !els.storyModal.hidden &&
    state.storyHighlight === h &&
    state.storyIndex === idx;

  if (isVideo && els.storyVideo) {
    els.storyImg.hidden = true;
    els.storyImg.src = "";
    if (els.storyImg.style) els.storyImg.style.visibility = "hidden";

    // 기존 영상 잔상을 즉시 숨기고 버퍼를 비운 뒤 로딩 스피너 표시
    els.storyVideo.hidden = false;
    if (els.storyVideo.style) els.storyVideo.style.visibility = "hidden";
    setStoryMediaLoading(els, true);
    els.storyVideo.pause();
    els.storyVideo.removeAttribute("src");
    els.storyVideo.load();

    els.storyVideo.preload = "auto";
    els.storyVideo.poster = s.poster || "";
    els.storyVideo.muted = false;
    els.storyVideo.loop = false;
    if (els.storyMuteBtn) {
      els.storyMuteBtn.hidden = false;
      updateStoryMuteIcon(els);
    }

    let videoProgressStarted = false;
    const startVideoProgress = () => {
      if (videoProgressStarted || !isCurrentStory()) return;
      videoProgressStarted = true;
      const tickVideo = () => {
        if (!isCurrentStory()) return;
        if (!storyPaused) {
          const dur = els.storyVideo.duration;
          const cur = els.storyVideo.currentTime || 0;
          if (activeFill && Number.isFinite(dur) && dur > 0) {
            const pct = Math.min(100, Math.max(0, (cur / dur) * 100));
            activeFill.style.width = `${pct}%`;
          }
        }
        storyProgressRaf = requestAnimationFrame(tickVideo);
      };
      if (typeof requestAnimationFrame === "function") {
        storyProgressRaf = requestAnimationFrame(tickVideo);
      }
    };

    const handleVideoReady = () => {
      if (!isCurrentStory()) return;
      if (els.storyVideo.style) els.storyVideo.style.visibility = "";
      setStoryMediaLoading(els, false);
      if (storyPaused) {
        els.storyVideo.pause();
      }
      startVideoProgress();
    };

    els.storyVideo.oncanplay = handleVideoReady;
    els.storyVideo.onplaying = handleVideoReady;
    els.storyVideo.onwaiting = () => {
      if (isCurrentStory()) {
        setStorySpinnerVisible(els, true);
      }
    };
    els.storyVideo.onerror = handleVideoReady;
    els.storyVideo.onended = () => {
      if (isCurrentStory() && !storyPaused) {
        stepStoryHighlight(ctx, 1);
      }
    };

    els.storyVideo.src = s.videoUrl;
    els.storyVideo.currentTime = 0;

    const playPromise = els.storyVideo.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        if (!isCurrentStory()) return;
        els.storyVideo.muted = true;
        updateStoryMuteIcon(els);
        const mutedPlay = els.storyVideo.play();
        if (mutedPlay && typeof mutedPlay.catch === "function") {
          mutedPlay.catch(() => {});
        }
      });
    }
    ctx.syncVideoWakeLock?.();

    if (Number(els.storyVideo.readyState) >= 3) {
      handleVideoReady();
    }
  } else {
    if (els.storyVideo) {
      els.storyVideo.hidden = true;
      if (els.storyVideo.style) els.storyVideo.style.visibility = "hidden";
      els.storyVideo.removeAttribute("src");
      els.storyVideo.load();
    }
    if (els.storyMuteBtn) els.storyMuteBtn.hidden = true;

    const imgSrc = s.image || s.poster || "";
    els.storyImg.hidden = false;
    els.storyImg.decoding = "async";
    els.storyImg.loading = "eager";
    els.storyImg.alt = s.caption || h.label;
    ctx.syncVideoWakeLock?.();

    let photoReadyHandled = false;
    const startPhotoProgress = () => {
      if (!isCurrentStory()) return;
      storyStartTs = performance.now() - storyElapsedBeforePause;
      const tickPhoto = (now) => {
        if (!isCurrentStory()) return;
        if (!storyPaused) {
          const elapsed = now - storyStartTs;
          const pct = Math.min(100, (elapsed / STORY_PHOTO_DURATION_MS) * 100);
          if (activeFill) {
            activeFill.style.width = `${pct}%`;
          }
          if (elapsed >= STORY_PHOTO_DURATION_MS) {
            stepStoryHighlight(ctx, 1);
            return;
          }
        }
        storyProgressRaf = requestAnimationFrame(tickPhoto);
      };
      if (typeof requestAnimationFrame === "function") {
        storyProgressRaf = requestAnimationFrame(tickPhoto);
      }
    };

    const handlePhotoReady = () => {
      if (photoReadyHandled || !isCurrentStory()) return;
      photoReadyHandled = true;
      if (els.storyImg.style) els.storyImg.style.visibility = "";
      setStoryMediaLoading(els, false);
      startPhotoProgress();
    };

    if (!imgSrc) {
      els.storyImg.src = "";
      handlePhotoReady();
    } else {
      // 기존 이미지를 즉시 숨기고 새 이미지가 완전히 로드된 뒤 표시 및 진행 바 시작
      if (els.storyImg.style) els.storyImg.style.visibility = "hidden";
      setStoryMediaLoading(els, true);
      if (els.storyImg.getAttribute?.("src") !== imgSrc) {
        els.storyImg.removeAttribute?.("src");
      }
      els.storyImg.onload = handlePhotoReady;
      els.storyImg.onerror = handlePhotoReady;
      els.storyImg.src = imgSrc;

      if (els.storyImg.complete && Number(els.storyImg.naturalWidth) > 0) {
        handlePhotoReady();
      }
    }
  }

  // 현재 스토리 기준 바로 앞/뒤(±1)만 선로딩하고 나머지 범위는 메모리 해제
  syncStoryPreloadWindow(h.stories, idx);
}

export function findStoryHighlightByDate(highlights, dateKey) {
  const targetKey = normalizePostDateSlug(dateKey);
  if (!targetKey || !Array.isArray(highlights)) return null;
  for (const h of highlights) {
    const idx = (h?.stories || []).findIndex(
      (s) => normalizePostDateSlug(s?.date) === targetKey
    );
    if (idx !== -1) {
      return { highlight: h, index: idx };
    }
  }
  return null;
}

const STORY_MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function parseStoryYearMonth(story) {
  const src = String(story?.rawDate || story?.date || "").trim();
  const match = src.match(/^(\d{4})[-./](\d{1,2})/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (year >= 1900 && month >= 1 && month <= 12) {
      return {
        key: year * 100 + month,
        label: `${STORY_MONTH_NAMES[month - 1]} ${year}`,
      };
    }
  }
  const ts = Number(story?.timestampMs);
  if (Number.isFinite(ts) && ts > 0) {
    const d = new Date(ts);
    const year = d.getFullYear();
    const month = d.getMonth() + 1;
    return {
      key: year * 100 + month,
      label: `${STORY_MONTH_NAMES[month - 1]} ${year}`,
    };
  }
  return { key: 0, label: "Other" };
}

export function buildStoryFeedSections(stories) {
  if (!Array.isArray(stories) || stories.length === 0) return [];
  const sectionMap = new Map();

  stories.forEach((story, origIdx) => {
    const { key, label } = parseStoryYearMonth(story);
    if (!sectionMap.has(key)) {
      sectionMap.set(key, { key, label, items: [] });
    }
    sectionMap.get(key).items.push({ story, origIdx });
  });

  const sections = Array.from(sectionMap.values()).sort((a, b) => b.key - a.key);
  for (const section of sections) {
    section.items.sort((a, b) => {
      const da = String(a.story?.rawDate || a.story?.date || "").replaceAll(".", "-");
      const db = String(b.story?.rawDate || b.story?.date || "").replaceAll(".", "-");
      if (da !== db) return db.localeCompare(da);
      const ta = Number(a.story?.timestampMs) || 0;
      const tb = Number(b.story?.timestampMs) || 0;
      if (ta !== tb) return tb - ta;
      return b.origIdx - a.origIdx;
    });
  }

  return sections;
}

function setStoryFeedModeUi(els, active) {
  const shell = els?.storyShell || els?.storyModal?.querySelector?.(".story-shell");
  shell?.classList?.toggle("is-story-feed-mode", Boolean(active));
  if (els?.storyGridBtn) {
    els.storyGridBtn.classList?.toggle("is-active", Boolean(active));
    els.storyGridBtn.setAttribute?.("aria-pressed", active ? "true" : "false");
    els.storyGridBtn.setAttribute?.(
      "aria-label",
      active ? "스토리 뷰어로 돌아가기" : "스토리 피드 보기"
    );
  }
  if (els?.storyFeedView) {
    els.storyFeedView.hidden = !active;
    if (!active) {
      els.storyFeedView.innerHTML = "";
    }
  }
}

export function renderStoryFeedView(ctx) {
  const { state, els } = ctx;
  const h = state.storyHighlight;
  if (!h || !h.stories?.length || !els?.storyFeedView) return;

  stopStoryTimers(els);
  if (els.storyVideo) {
    els.storyVideo.hidden = true;
    els.storyVideo.removeAttribute("src");
    els.storyVideo.load();
  }

  state.storyFeedOpen = true;
  setStoryFeedModeUi(els, true);

  const currentIdx = Math.max(0, Math.min(state.storyIndex || 0, h.stories.length - 1));
  const sections = buildStoryFeedSections(h.stories);

  els.storyFeedView.innerHTML = sections
    .map((section) => {
      const cardsHtml = section.items
        .map(({ story, origIdx }) => {
          const isCurrent = origIdx === currentIdx;
          const isVideo = story.type === "video" && Boolean(story.videoUrl);
          const thumbUrl = story.poster || story.image || "";
          const mediaHtml = thumbUrl
            ? `<img src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(story.caption || h.label)}" loading="lazy" decoding="async" />`
            : `<video src="${escapeHtml(story.videoUrl)}#t=0.1" muted playsinline preload="metadata"></video>`;
          const videoBadge = isVideo
            ? `<span class="story-feed-video-badge" aria-hidden="true">${PLAY_TRIANGLE_SVG}</span>`
            : "";
          return `
            <button type="button" class="story-feed-card${isCurrent ? " is-current-story" : ""}" data-story-feed-idx="${origIdx}" aria-label="${escapeHtml(story.date || h.label)} 스토리 보기">
              ${mediaHtml}
              ${videoBadge}
            </button>
          `;
        })
        .join("");

      return `
        <section class="story-feed-section" aria-label="${escapeHtml(section.label)}">
          <h3 class="story-feed-month">${escapeHtml(section.label)}</h3>
          <div class="story-feed-grid">
            ${cardsHtml}
          </div>
        </section>
      `;
    })
    .join("");

  const focusCard = () => {
    const activeCard = els.storyFeedView?.querySelector?.(
      `[data-story-feed-idx="${currentIdx}"]`
    );
    activeCard?.scrollIntoView?.({ block: "center", behavior: "auto" });
  };

  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(focusCard);
  } else {
    focusCard();
  }
}

export function closeStoryFeedView(ctx, { targetIndex } = {}) {
  const { state, els } = ctx;
  state.storyFeedOpen = false;
  setStoryFeedModeUi(els, false);
  if (Number.isInteger(targetIndex)) {
    state.storyIndex = targetIndex;
  }
  renderStory(ctx);
}

export function openStoryHighlight(ctx, highlightId) {
  const h = getInstagramHighlights(ctx.getItemsForChannel("instagram")).find(
    (item) => item.id === highlightId
  );
  if (!h) return;
  ctx.state.storyHighlight = h;
  ctx.state.storyIndex = 0;
  ctx.state.storyFeedOpen = false;
  setStoryFeedModeUi(ctx.els, false);
  ctx.els.storyModal.hidden = false;
  renderStory(ctx);
}

export function openStoryHighlightByDate(ctx, dateKey) {
  const matched = findStoryHighlightByDate(
    getInstagramHighlights(ctx.getItemsForChannel("instagram")),
    dateKey
  );
  if (!matched) return false;
  ctx.state.storyHighlight = matched.highlight;
  ctx.state.storyIndex = matched.index;
  ctx.state.storyFeedOpen = false;
  setStoryFeedModeUi(ctx.els, false);
  ctx.els.storyModal.hidden = false;
  renderStory(ctx);
  return true;
}

export function closeStoryHighlight(ctx) {
  stopStoryTimers(ctx.els);
  clearStoryPreloadCache();
  ctx.state.storyFeedOpen = false;
  setStoryFeedModeUi(ctx.els, false);
  ctx.els.storyModal.hidden = true;
  ctx.els.storyImg.src = "";
  if (ctx.els.storyVideo) {
    ctx.els.storyVideo.removeAttribute("src");
    ctx.els.storyVideo.load();
  }
  if (ctx.els.storyBars?.dataset) {
    delete ctx.els.storyBars.dataset.highlightId;
  }
  ctx.state.storyHighlight = null;
  ctx.syncVideoWakeLock?.();
}

/* =========================================================
   Instagram Reels Viewer Modal (2.png Dark Full-Viewport 9:16 Player)
   ========================================================= */
let reelsProgressRaf = null;
let reelsSeeking = false;
let reelsYtPaused = false;
let reelsYtDuration = 0;
let reelsYtCurrentTime = 0;
let reelsYtMessageCleanup = null;

function getReelsProgressElements() {
  if (typeof document === "undefined") return {};
  return {
    wrap: document.getElementById("reels-progress-wrap"),
    fill: document.getElementById("reels-progress-fill"),
    thumb: document.getElementById("reels-progress-thumb"),
  };
}

function updateReelsProgressUi(ratio) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const pct = (clamped * 100).toFixed(2);
  const { wrap, fill, thumb } = getReelsProgressElements();
  if (fill) fill.style.width = `${pct}%`;
  if (thumb) thumb.style.left = `${pct}%`;
  if (wrap) wrap.setAttribute("aria-valuenow", String(Math.round(clamped * 100)));
}

function stopReelsProgressTracking() {
  if (reelsProgressRaf !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(reelsProgressRaf);
  }
  reelsProgressRaf = null;
  if (typeof reelsYtMessageCleanup === "function") {
    reelsYtMessageCleanup();
    reelsYtMessageCleanup = null;
  }
  reelsSeeking = false;
  reelsYtPaused = false;
  reelsYtDuration = 0;
  reelsYtCurrentTime = 0;
  updateReelsProgressUi(0);
}

function startReelsProgressTracking(reelsStage) {
  stopReelsProgressTracking();
  if (!reelsStage) return;

  const videoEl = reelsStage.querySelector?.("video");
  if (videoEl) {
    const syncVideoProgress = () => {
      if (!reelsSeeking && Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
        updateReelsProgressUi(videoEl.currentTime / videoEl.duration);
      }
    };
    videoEl.addEventListener?.("timeupdate", syncVideoProgress);
    videoEl.addEventListener?.("loadedmetadata", syncVideoProgress);
    if (typeof requestAnimationFrame === "function") {
      const tick = () => {
        if (!videoEl.isConnected) return;
        syncVideoProgress();
        reelsProgressRaf = requestAnimationFrame(tick);
      };
      reelsProgressRaf = requestAnimationFrame(tick);
    }
    return;
  }

  const iframe = reelsStage.querySelector?.("iframe[data-ig-yt-embed]");
  if (iframe && typeof window !== "undefined") {
    const sendListening = () => {
      try {
        iframe.contentWindow?.postMessage(
          JSON.stringify({ event: "listening", id: "reels-player" }),
          "*"
        );
      } catch {
        // ignore
      }
    };
    const onMessage = (e) => {
      if (typeof e.data !== "string" || !e.data.startsWith("{")) return;
      try {
        const msg = JSON.parse(e.data);
        const info = msg?.info;
        if (!info || typeof info !== "object") return;
        if (Number.isFinite(info.duration) && info.duration > 0) {
          reelsYtDuration = info.duration;
        }
        if (Number.isFinite(info.currentTime) && info.currentTime >= 0) {
          reelsYtCurrentTime = info.currentTime;
        }
        if (typeof info.playerState === "number") {
          reelsYtPaused = info.playerState === 2;
        }
        if (!reelsSeeking && reelsYtDuration > 0) {
          updateReelsProgressUi(reelsYtCurrentTime / reelsYtDuration);
        }
      } catch {
        // ignore
      }
    };
    window.addEventListener("message", onMessage);
    iframe.addEventListener?.("load", sendListening, { once: true });
    sendListening();
    reelsYtMessageCleanup = () => {
      window.removeEventListener("message", onMessage);
    };
  }
}

export function openReelViewer(ctx, reel) {
  const { els } = ctx;
  if (!reel || !els?.reelsModal) return;

  stopReelsProgressTracking();

  const ytId = reel.youtubeId || extractYouTubeId(reel.videoUrl);
  if (els.reelsMuteBtn) {
    setMuteButtonState(els.reelsMuteBtn, false);
    els.reelsMuteBtn.hidden = !ytId && !reel.videoUrl;
  }

  if (els.reelsStage) {
    if (ytId) {
      const embedUrl = buildInstagramYouTubeEmbedUrl(ytId, { muted: false });
      els.reelsStage.innerHTML = `
        <iframe
          data-ig-yt-embed="${escapeHtml(ytId)}"
          src="${escapeHtml(embedUrl)}"
          title="${escapeHtml(reel.caption || reel.account || "Instagram Reel")}"
          allow="autoplay; accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerpolicy="strict-origin-when-cross-origin"
        ></iframe>
        <div class="ig-yt-cover-mask" aria-hidden="true"></div>
      `;
      hydrateYouTubeEmbedCovers(els.reelsStage, els.reelsMuteBtn);
    } else if (reel.videoUrl) {
      els.reelsStage.innerHTML = `
        <video src="${escapeHtml(reel.videoUrl)}" poster="${escapeHtml(reel.thumb || "")}" playsinline webkit-playsinline autoplay loop preload="auto"></video>
      `;
    } else {
      els.reelsStage.innerHTML = "";
    }
  }

  if (els.reelsAccount) els.reelsAccount.textContent = reel.account || "yena";
  if (els.reelsCaption) {
    const caption = String(reel.caption || "").trim();
    const dateText = normalizePostDateSlug(reel.rawDate || reel.date || "");
    if (caption && dateText) {
      els.reelsCaption.innerHTML = `<span class="reels-caption-text">${escapeHtml(caption)}</span><span class="reels-caption-date">${escapeHtml(dateText)}</span>`;
      els.reelsCaption.hidden = false;
    } else if (caption) {
      els.reelsCaption.innerHTML = `<span class="reels-caption-text">${escapeHtml(caption)}</span>`;
      els.reelsCaption.hidden = false;
    } else if (dateText) {
      els.reelsCaption.innerHTML = `<span class="reels-caption-date">${escapeHtml(dateText)}</span>`;
      els.reelsCaption.hidden = false;
    } else {
      els.reelsCaption.innerHTML = "";
      els.reelsCaption.hidden = true;
    }
  }
  if (els.reelsMusic) {
    if (reel.musicLabel) {
      els.reelsMusic.innerHTML = `${MUSIC_NOTE_SVG}<span>${escapeHtml(reel.musicLabel)}</span>`;
      els.reelsMusic.hidden = false;
    } else {
      els.reelsMusic.innerHTML = "";
      els.reelsMusic.hidden = true;
    }
  }

  els.reelsModal.hidden = false;
  startReelsProgressTracking(els.reelsStage);

  if (!ytId && reel.videoUrl && els.reelsStage?.querySelector) {
    const videoEl = els.reelsStage.querySelector("video");
    if (videoEl) {
      tryAutoplayVideoWithSound(videoEl, {
        onMuteChange: (muted) => setMuteButtonState(els.reelsMuteBtn, muted),
      });
    }
  }
}

export function closeReelViewer(ctx, { syncUrl = true } = {}) {
  const { state, els, syncUrlPath, navigateBackFromOverlay } = ctx;
  stopReelsProgressTracking();
  if (els?.reelsModal) {
    els.reelsModal.hidden = true;
  }
  if (els?.reelsStage) {
    els.reelsStage.innerHTML = "";
  }
  if (state?.selectedIgReelId) {
    state.selectedIgReelId = null;
    if (syncUrl) {
      if (typeof navigateBackFromOverlay === "function") {
        navigateBackFromOverlay();
      } else if (typeof syncUrlPath === "function") {
        syncUrlPath("replace");
      }
    }
  }
  ctx.syncVideoWakeLock?.();
}

export function handleInstagramInteraction(ctx, target) {
  const {
    state,
    updateAppBar,
    syncUrlPath,
    scrollMainToTop,
    runWithTransition,
    renderGrid,
    openLightbox,
    openShortClip,
    openModal,
  } = ctx;

  // 0) 스토리 아래 🦋 채널 버튼 클릭 -> 즉시 채널 뷰 및 로더를 동기 마운트해 검은 빈 화면 깜빡임 방지
  const openChannelBtn = target.closest("[data-ig-open-channel]");
  if (openChannelBtn) {
    detachChatLogScroll();
    state.igChannelOpen = true;
    state.selectedIgPostId = null;
    state.selectedIgReelId = null;
    updateAppBar();
    syncUrlPath("push");
    scrollMainToTop("instant");
    renderGrid();
    return true;
  }

  // 0-1) 포스트/릴스 영상 하단 음소거 토글 버튼
  const muteBtn = target.closest("[data-ig-mute-toggle]");
  if (muteBtn) {
    toggleMediaMuteInContainer(
      muteBtn.closest(".ig-carousel-slide, .ig-post-media"),
      muteBtn
    );
    return true;
  }

  // 1) 인스타 내부 탭 전환 (피드 / 릴스)
  const subtabBtn = target.closest("[data-ig-subtab]");
  if (subtabBtn) {
    const nextTab = subtabBtn.dataset.igSubtab === "reels" ? "reels" : "feed";
    if (state.igSubTab !== nextTab) {
      state.igSubTab = nextTab;
      state.visibleCount = ctx.PAGE_SIZE;
      state.renderedCount = 0;
      syncUrlPath("push");
      scrollMainToTop("instant");
      renderGrid();
    }
    return true;
  }

  // 2) 🦋 채널 말풍선 사진/영상 인터랙션 (setlog.js 공용 핸들러 재사용)
  if (target.closest('[data-chatlog-scope="ig-channel"]')) {
    return handleChatLogInteraction(target, {
      getGroups: () => getInstagramChannelGroups(ctx.getItemsForChannel("instagram")),
      openShortClip,
      openLightbox,
      limitSec: null,
    });
  }

  // 3) 하이라이트 열기
  const highlightBtn = target.closest("[data-ig-highlight]");
  if (highlightBtn) {
    openStoryHighlight(ctx, highlightBtn.dataset.igHighlight);
    return true;
  }

  // 4) 릴스 카드 클릭 -> 검은 배경 9:16 릴스 뷰어 오픈 (2.png 스타일)
  const reelCell = target.closest("[data-ig-reel]");
  if (reelCell) {
    const reel = getInstagramReels(ctx.getItemsForChannel("instagram")).find(
      (r) => r.id === reelCell.dataset.igReel
    );
    if (reel) {
      state.selectedIgReelId = reel.id;
      state.selectedIgPostId = null;
      state.igSubTab = "reels";
      syncUrlPath("push");
      openReelViewer(ctx, reel);
    }
    return true;
  }

  // 5) 상세 피드 캐러셀 이전/다음 (전체 리렌더 없이 부드럽게 슬라이드만 전환)
  const igSlideBtn = target.closest("[data-ig-slide]");
  if (igSlideBtn) {
    const postId = igSlideBtn.dataset.igSlidePost;
    const delta = Number(igSlideBtn.dataset.igSlide);
    const post = getInstagramPosts(ctx.getItemsForChannel("instagram")).find(
      (p) => p.id === postId
    );
    const total = post?.mediaItems?.length || post?.images?.length || 0;
    if (post && total > 1) {
      const curr = state.igCarouselIndex[postId] || 0;
      const next = Math.max(0, Math.min(curr + delta, total - 1));
      if (next !== curr) {
        state.igCarouselIndex[postId] = next;
        if (!updateInstagramCarouselSlide(ctx.els?.grid, postId, next)) {
          renderInstagramView(ctx);
        }
      }
    }
    return true;
  }

  // 6) 피드 그리드 셀 클릭 -> 사용자 탭 제스처를 유지한 채 즉시 렌더링해 영상 소리 켜진 자동재생 보장
  const igCell = target.closest("[data-ig-post]");
  if (igCell) {
    state.selectedIgPostId = igCell.dataset.igPost;
    state.selectedIgReelId = null;
    updateAppBar();
    syncUrlPath("push");
    scrollMainToTop("instant");
    renderGrid();
    return true;
  }

  return false;
}

export function bindInstagramEvents(ctx) {
  const { els } = ctx;
  els.storyClose?.addEventListener("click", () => closeStoryHighlight(ctx));
  els.storyGridBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (ctx.state.storyFeedOpen) {
      closeStoryFeedView(ctx);
    } else {
      renderStoryFeedView(ctx);
    }
  });
  els.storyFeedView?.addEventListener("click", (e) => {
    const card = e.target?.closest?.("[data-story-feed-idx]");
    if (!card) return;
    const idx = Number(card.dataset.storyFeedIdx);
    if (Number.isInteger(idx)) {
      closeStoryFeedView(ctx, { targetIndex: idx });
    }
  });
  els.storyModal?.addEventListener("click", (e) => {
    if (e.target === els.storyModal) closeStoryHighlight(ctx);
  });
  const bindStoryTapZone = (tapEl, delta) => {
    if (!tapEl) return;
    const cancelHold = () => {
      if (storyHoldTimer) {
        clearTimeout(storyHoldTimer);
        storyHoldTimer = null;
      }
      if (storyPaused) {
        storySuppressNextClick = true;
        resumeStoryPlayback(ctx);
      }
    };

    tapEl.addEventListener("pointerdown", () => {
      storySuppressNextClick = false;
      if (storyHoldTimer) clearTimeout(storyHoldTimer);
      storyHoldTimer = setTimeout(() => {
        storyHoldTimer = null;
        pauseStoryPlayback(ctx);
      }, STORY_HOLD_PAUSE_DELAY_MS);
    });
    tapEl.addEventListener("pointerup", cancelHold);
    tapEl.addEventListener("pointercancel", cancelHold);
    tapEl.addEventListener("pointerleave", cancelHold);
    tapEl.addEventListener("click", () => {
      if (storySuppressNextClick) {
        storySuppressNextClick = false;
        return;
      }
      stepStoryHighlight(ctx, delta);
    });
  };

  bindStoryTapZone(els.storyPrev, -1);
  bindStoryTapZone(els.storyNext, 1);
  els.storyMuteBtn?.addEventListener("click", () => {
    if (!els.storyVideo) return;
    els.storyVideo.muted = !els.storyVideo.muted;
    updateStoryMuteIcon(els);
  });

  els.reelsClose?.addEventListener("click", (e) => {
    e.stopPropagation();
    closeReelViewer(ctx);
  });
  els.reelsModal?.addEventListener("click", (e) => {
    if (e.target === els.reelsModal) closeReelViewer(ctx);
  });
  els.reelsMuteBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleMediaMuteInContainer(els.reelsStage, els.reelsMuteBtn);
  });

  els.reelsStage?.addEventListener("click", (e) => {
    if (e.target?.closest?.("#reels-progress-wrap, #reels-close, #reels-mute-btn")) return;
    const videoEl = els.reelsStage.querySelector?.("video");
    if (videoEl) {
      if (videoEl.paused) {
        videoEl.play?.().catch(() => {});
      } else {
        videoEl.pause?.();
      }
      return;
    }
    const iframe = els.reelsStage.querySelector?.("iframe[data-ig-yt-embed]");
    if (iframe) {
      reelsYtPaused = !reelsYtPaused;
      sendYouTubeIframeCommand(iframe, reelsYtPaused ? "pauseVideo" : "playVideo");
    }
  });

  const { wrap: progressWrap } = getReelsProgressElements();
  if (progressWrap) {
    const computeRatioFromClientX = (clientX) => {
      const track = progressWrap.querySelector(".reels-progress-track") || progressWrap;
      const rect = track.getBoundingClientRect();
      if (!rect.width) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    const seekToRatio = (ratio) => {
      updateReelsProgressUi(ratio);
      const videoEl = els.reelsStage?.querySelector?.("video");
      if (videoEl && Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
        videoEl.currentTime = ratio * videoEl.duration;
        return;
      }
      const iframe = els.reelsStage?.querySelector?.("iframe[data-ig-yt-embed]");
      if (iframe && reelsYtDuration > 0) {
        const targetSec = ratio * reelsYtDuration;
        reelsYtCurrentTime = targetSec;
        sendYouTubeIframeCommand(iframe, "seekTo", [targetSec, true]);
      }
    };

    progressWrap.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      reelsSeeking = true;
      progressWrap.classList.add("is-seeking");
      progressWrap.setPointerCapture?.(e.pointerId);
      seekToRatio(computeRatioFromClientX(e.clientX));
    });

    progressWrap.addEventListener("pointermove", (e) => {
      e.stopPropagation();
      if (!reelsSeeking) return;
      seekToRatio(computeRatioFromClientX(e.clientX));
    });

    const endSeek = (e) => {
      e.stopPropagation();
      if (!reelsSeeking) return;
      reelsSeeking = false;
      progressWrap.classList.remove("is-seeking");
      if (e.pointerId !== undefined) {
        try {
          progressWrap.releasePointerCapture?.(e.pointerId);
        } catch {
          // ignore
        }
      }
      seekToRatio(computeRatioFromClientX(e.clientX));
    };

    progressWrap.addEventListener("pointerup", endSeek);
    progressWrap.addEventListener("pointercancel", endSeek);
    progressWrap.addEventListener("click", (e) => {
      e.stopPropagation();
    });
  }
}
