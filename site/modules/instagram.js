import {
  assignDateRouteSlugs,
  escapeHtml,
  extractYouTubeId,
  findPostByRouteParam,
  formatDate,
  formatMusicLabel,
  getYouTubeEmbedUrl,
  getYouTubeThumbnail,
  isSafeHttpUrl,
  isYouTubeShortsUrl,
  normalizeMediaItems,
  resolveCoverImage,
} from "../shared.js";
import {
  buildChatLogGroups,
  detachChatLogScroll,
  handleChatLogInteraction,
  renderChatLogView,
} from "./setlog.js";

const MUSIC_NOTE_SVG = `<svg class="ig-music-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>`;
const CHANNEL_BROADCAST_SVG = `<svg class="ig-channel-pill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/><circle cx="12" cy="11.5" r="2.2" fill="currentColor" stroke="none"/></svg>`;
const VOLUME_ON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
const VOLUME_OFF_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;

const STORY_PHOTO_DURATION_MS = 5000;
let storyProgressRaf = null;
let storyStartTs = 0;
let ytMessageListenerBound = false;
const pendingYtCovers = new WeakMap();

function registerYtIframeCover(iframeEl, coverEl) {
  if (!iframeEl || !coverEl) return;

  let revealed = false;
  const reveal = () => {
    if (revealed) return;
    revealed = true;
    coverEl.classList.add("is-ready");
  };

  const fallbackTimer = setTimeout(reveal, 2200);
  pendingYtCovers.set(iframeEl, {
    reveal: () => {
      clearTimeout(fallbackTimer);
      setTimeout(reveal, 220);
    },
  });

  const pingListening = () => {
    if (!iframeEl.contentWindow) return;
    try {
      iframeEl.contentWindow.postMessage(
        JSON.stringify({ event: "listening", channel: "widget" }),
        "*"
      );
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

function hydrateYouTubeEmbedCovers(rootEl) {
  if (!rootEl || typeof rootEl.querySelectorAll !== "function") return;
  rootEl.querySelectorAll("iframe[data-ig-yt-embed]").forEach((iframeEl) => {
    const coverEl = iframeEl.parentElement?.querySelector(".ig-yt-cover-mask");
    if (coverEl) registerYtIframeCover(iframeEl, coverEl);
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
    muteBtn.dataset.muted = String(videoEl.muted);
    muteBtn.innerHTML = videoEl.muted ? VOLUME_OFF_SVG : VOLUME_ON_SVG;
    muteBtn.setAttribute("aria-label", videoEl.muted ? "소리 켜기" : "소리 끄기");
    muteBtn.setAttribute("aria-pressed", String(videoEl.muted));
    return;
  }

  if (iframeEl) {
    const currentlyMuted = muteBtn.dataset.muted !== "false";
    const nextMuted = !currentlyMuted;
    if (nextMuted) {
      sendYouTubeIframeCommand(iframeEl, "mute");
    } else {
      sendYouTubeIframeCommand(iframeEl, "unMute");
      sendYouTubeIframeCommand(iframeEl, "setVolume", [100]);
      sendYouTubeIframeCommand(iframeEl, "playVideo");
    }
    muteBtn.dataset.muted = String(nextMuted);
    muteBtn.innerHTML = nextMuted ? VOLUME_OFF_SVG : VOLUME_ON_SVG;
    muteBtn.setAttribute("aria-label", nextMuted ? "소리 켜기" : "소리 끄기");
    muteBtn.setAttribute("aria-pressed", String(nextMuted));
  }
}

function isInstagramDoc(doc) {
  const d = doc?.data || {};
  return d.channel === "instagram" || String(d.category || "").toLowerCase() === "instagram";
}

export function getInstagramHighlights(items) {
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

    const slidesToAdd = [];
    if (mediaItems.length > 0) {
      for (const m of mediaItems) {
        slidesToAdd.push({
          type: m.type,
          date: formatDate(d.date),
          image: m.type === "image" ? m.url : m.thumbUrl || resolveCoverImage(d),
          videoUrl: m.type === "video" ? m.url : "",
          poster: m.thumbUrl || resolveCoverImage(d),
          caption: d.description || "",
          musicLabel,
        });
      }
    } else {
      const image = d.thumbUrl || resolveCoverImage(d);
      if (image || d.videoUrl) {
        slidesToAdd.push({
          type: d.videoUrl ? "video" : "image",
          date: formatDate(d.date),
          image,
          videoUrl: d.videoUrl || "",
          poster: image,
          caption: d.description || "",
          musicLabel,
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
        stories: [],
      });
    }
    const group = byGroup.get(id);
    for (const s of slidesToAdd) {
      if (!group.cover && (s.poster || s.image)) {
        group.cover = s.poster || s.image;
      }
      group.stories.push(s);
    }
  }

  return Array.from(byGroup.values()).sort((a, b) =>
    String(b.id).localeCompare(String(a.id))
  );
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

function buildInstagramYouTubeEmbedUrl(ytId) {
  const params = new URLSearchParams({
    rel: "0",
    autoplay: "1",
    mute: "1",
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

function buildMuteToggleBtnHtml() {
  return `
    <button type="button" class="ig-video-mute-btn" data-ig-mute-toggle="1" data-muted="true" aria-label="소리 켜기" aria-pressed="true">
      ${VOLUME_OFF_SVG}
    </button>
  `;
}

function renderInstagramArticleHtml(post, state) {
  const verifiedSvg = `<svg class="ig-verified" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2 14.9 4.2 18.5 4 19.6 7.4 22.5 9.6 21.5 13 22.5 16.4 19.6 18.6 18.5 22 14.9 21.8 12 24 9.1 21.8 5.5 22 4.4 18.6 1.5 16.4 2.5 13 1.5 9.6 4.4 7.4 5.5 4 9.1 4.2 12 2Zm-1.1 13.7 5.4-5.4-1.4-1.4-4 4-1.9-1.9-1.4 1.4 3.3 3.3Z"/></svg>`;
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

  const navHtml = `
    ${multi ? `<span class="ig-media-counter">${idx + 1}/${slides.length}</span>` : ""}
    ${showPrev ? `<button type="button" class="ig-carousel-nav prev" data-ig-slide="-1" data-ig-slide-post="${escapeHtml(post.id)}" aria-label="이전 미디어">‹</button>` : ""}
    ${showNext ? `<button type="button" class="ig-carousel-nav next" data-ig-slide="1" data-ig-slide-post="${escapeHtml(post.id)}" aria-label="다음 미디어">›</button>` : ""}
  `;

  let mediaHtml = "";
  if (currentSlide?.type === "video") {
    const ytId = currentSlide.youtubeId || extractYouTubeId(currentSlide.url);
    if (ytId) {
      const isVertical =
        post.isReel
          ? post.aspect !== "horizontal"
          : isYouTubeShortsUrl(currentSlide.url) || post.aspect === "vertical";
      const embedUrl = buildInstagramYouTubeEmbedUrl(ytId);
      mediaHtml = `
        <div class="ig-post-media is-video is-yt-embed${isVertical ? "" : " is-landscape"}">
          <iframe
            data-ig-yt-embed="${escapeHtml(ytId)}"
            src="${escapeHtml(embedUrl)}"
            title="${escapeHtml(post.caption || post.account || "Instagram Video")}"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          ></iframe>
          <div class="ig-yt-cover-mask" aria-hidden="true"></div>
          ${buildMuteToggleBtnHtml()}
          ${navHtml}
        </div>
      `;
    } else if (currentSlide.url) {
      mediaHtml = `
        <div class="ig-post-media is-video">
          <video src="${escapeHtml(currentSlide.url)}" poster="${escapeHtml(currentSlide.thumbUrl || post.poster || post.thumb || "")}" playsinline muted autoplay loop></video>
          ${buildMuteToggleBtnHtml()}
          ${navHtml}
        </div>
      `;
    }
  } else if (currentSlide) {
    mediaHtml = `
      <div class="ig-post-media" data-ig-photo="${escapeHtml(post.id)}">
        <img src="${escapeHtml(currentSlide.url)}" alt="${escapeHtml(post.caption || post.account)}" loading="lazy" />
        ${navHtml}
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
    <article class="ig-post">
      <div class="ig-post-header">
        <div class="ig-post-author">
          <div class="ig-author-avatar">
            <img src="${escapeHtml(post.avatar || "/assets/instagram-profile.jpg")}" alt="" />
          </div>
          <div class="ig-author-meta">
            <span class="ig-author-name">${escapeHtml(post.account)}${verifiedSvg}</span>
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
  hydrateYouTubeEmbedCovers(els.grid);
}

function buildIgHeaderHtml(highlights, activeSubTab) {
  const gridIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="1"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/></svg>`;
  const reelsIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><line x1="3" y1="8.5" x2="21" y2="8.5"/><line x1="8.5" y1="3" x2="11" y2="8.5"/><line x1="14" y1="3" x2="16.5" y2="8.5"/><polygon points="10 12 15.5 15 10 18 10 12" fill="currentColor" stroke="none"/></svg>`;

  const highlightsHtml = highlights
    .map(
      (h) => `
      <button type="button" class="ig-highlight-item" data-ig-highlight="${escapeHtml(h.id)}">
        <span class="ig-highlight-ring">
          <span class="ig-highlight-inner">
            <img src="${escapeHtml(h.cover)}" alt="${escapeHtml(h.label)}" />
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
        <span class="ig-channel-pill-label">🦋</span>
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

  // 1) 나비(🦋) 채널 화면: 스토리 아래 버튼으로 진입하며 Setlog과 동일한 채팅형 로그 + 역방향 무한스크롤 사용
  if (state.igChannelOpen) {
    closeReelViewer(ctx, { syncUrl: false });
    updateInfiniteSentinel(false);
    if (!append) {
      els.grid.className = "setlog-view ig-channel-log";
    }
    renderChatLogView({
      containerEl: els.grid,
      scrollEl: els.waMain,
      getGroups: () => getInstagramChannelGroups(ctx.getItemsForChannel("instagram")),
      isActiveView: () =>
        state.activeTab === "sns" &&
        state.selectedSnsPlatform === "instagram" &&
        Boolean(state.igChannelOpen) &&
        !state.selectedIgPostId &&
        !state.selectedIgReelId,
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
    });
    return;
  }

  const igItems = ctx.getItemsForChannel("instagram");
  const highlights = getInstagramHighlights(igItems);
  const activeSubTab =
    state.igSubTab === "reels" || state.selectedIgReelId ? "reels" : "feed";

  detachChatLogScroll();

  // 2) 릴스(Reels) 탭
  if (activeSubTab === "reels") {
    const reels = getInstagramReels(igItems);
    const start = append ? state.renderedCount : 0;
    const end = Math.min(reels.length, state.visibleCount);
    const slice = reels.slice(start, end);

    const playSvg = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11.02-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z"/></svg>`;
    const cellsHtml = slice
      .map(
        (reel) => `
        <article class="ig-reel-cell" data-ig-reel="${escapeHtml(reel.id)}" tabindex="0" role="button" aria-label="${escapeHtml(reel.caption || "Reels")}">
          ${reel.thumb ? `<img src="${escapeHtml(reel.thumb)}" alt="${escapeHtml(reel.caption || "Reels")}" loading="lazy" />` : ""}
          <span class="ig-reel-play-badge" aria-hidden="true">${playSvg}</span>
        </article>
      `
      )
      .join("");

    if (append) {
      const gridEl = els.grid.querySelector(".ig-reels-grid");
      if (gridEl && cellsHtml) {
        const existing = new Set(
          Array.from(gridEl.querySelectorAll("[data-ig-reel]")).map((el) => el.dataset.igReel)
        );
        const deduped = slice
          .filter((r) => !existing.has(r.id))
          .map(
            (reel) => `
            <article class="ig-reel-cell" data-ig-reel="${escapeHtml(reel.id)}" tabindex="0" role="button" aria-label="${escapeHtml(reel.caption || "Reels")}">
              ${reel.thumb ? `<img src="${escapeHtml(reel.thumb)}" alt="${escapeHtml(reel.caption || "Reels")}" loading="lazy" />` : ""}
              <span class="ig-reel-play-badge" aria-hidden="true">${playSvg}</span>
            </article>
          `
          )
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
        <img src="${escapeHtml(thumb)}" alt="${escapeHtml(post.caption || post.date || post.account)}" loading="lazy" />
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
function stopStoryTimers(els) {
  if (storyProgressRaf) {
    cancelAnimationFrame(storyProgressRaf);
    storyProgressRaf = null;
  }
  if (els.storyVideo) {
    els.storyVideo.onended = null;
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

  els.storyBars.innerHTML = h.stories
    .map(
      (_, i) =>
        `<span class="story-bar ${i < idx ? "done" : i === idx ? "active" : ""}"><span class="story-bar-fill" style="width:${i < idx ? "100%" : "0%"}"></span></span>`
    )
    .join("");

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

  const showPrev = idx > 0;
  if (els.storyPrev) els.storyPrev.hidden = !showPrev;
  if (els.storyPrevBtn) els.storyPrevBtn.hidden = !showPrev;
  if (els.storyNextBtn) els.storyNextBtn.hidden = false;

  const activeFill = els.storyBars.querySelectorAll(".story-bar-fill")[idx];
  const isVideo = s.type === "video" && Boolean(s.videoUrl);

  if (isVideo && els.storyVideo) {
    els.storyImg.hidden = true;
    els.storyImg.src = "";
    els.storyVideo.hidden = false;
    els.storyVideo.poster = s.poster || "";
    els.storyVideo.src = s.videoUrl;
    els.storyVideo.currentTime = 0;
    els.storyVideo.muted = false;
    els.storyVideo.loop = false;
    if (els.storyMuteBtn) {
      els.storyMuteBtn.hidden = false;
      updateStoryMuteIcon(els);
    }

    const playPromise = els.storyVideo.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        els.storyVideo.muted = true;
        updateStoryMuteIcon(els);
        els.storyVideo.play().catch(() => {});
      });
    }

    els.storyVideo.onended = () => {
      if (state.storyHighlight === h && state.storyIndex === idx) {
        stepStoryHighlight(ctx, 1);
      }
    };

    const tickVideo = () => {
      if (els.storyModal.hidden || state.storyHighlight !== h || state.storyIndex !== idx) {
        return;
      }
      const dur = els.storyVideo.duration;
      const cur = els.storyVideo.currentTime || 0;
      if (activeFill && Number.isFinite(dur) && dur > 0) {
        const pct = Math.min(100, Math.max(0, (cur / dur) * 100));
        activeFill.style.width = `${pct}%`;
      }
      storyProgressRaf = requestAnimationFrame(tickVideo);
    };
    storyProgressRaf = requestAnimationFrame(tickVideo);
  } else {
    if (els.storyVideo) {
      els.storyVideo.hidden = true;
      els.storyVideo.removeAttribute("src");
      els.storyVideo.load();
    }
    if (els.storyMuteBtn) els.storyMuteBtn.hidden = true;
    els.storyImg.hidden = false;
    els.storyImg.src = s.image || s.poster || "";
    els.storyImg.alt = s.caption || h.label;

    storyStartTs = performance.now();
    const tickPhoto = (now) => {
      if (els.storyModal.hidden || state.storyHighlight !== h || state.storyIndex !== idx) {
        return;
      }
      const elapsed = now - storyStartTs;
      const pct = Math.min(100, (elapsed / STORY_PHOTO_DURATION_MS) * 100);
      if (activeFill) {
        activeFill.style.width = `${pct}%`;
      }
      if (elapsed >= STORY_PHOTO_DURATION_MS) {
        stepStoryHighlight(ctx, 1);
        return;
      }
      storyProgressRaf = requestAnimationFrame(tickPhoto);
    };
    storyProgressRaf = requestAnimationFrame(tickPhoto);
  }
}

export function openStoryHighlight(ctx, highlightId) {
  const h = getInstagramHighlights(ctx.getItemsForChannel("instagram")).find(
    (item) => item.id === highlightId
  );
  if (!h) return;
  ctx.state.storyHighlight = h;
  ctx.state.storyIndex = 0;
  ctx.els.storyModal.hidden = false;
  renderStory(ctx);
}

export function closeStoryHighlight(ctx) {
  stopStoryTimers(ctx.els);
  ctx.els.storyModal.hidden = true;
  ctx.els.storyImg.src = "";
  if (ctx.els.storyVideo) {
    ctx.els.storyVideo.removeAttribute("src");
    ctx.els.storyVideo.load();
  }
  ctx.state.storyHighlight = null;
}

/* =========================================================
   Instagram Reels Viewer Modal (2.png Dark Full-Viewport 9:16 Player)
   ========================================================= */
export function openReelViewer(ctx, reel) {
  const { els } = ctx;
  if (!reel || !els?.reelsModal) return;

  const ytId = reel.youtubeId || extractYouTubeId(reel.videoUrl);
  if (els.reelsStage) {
    if (ytId) {
      const embedUrl = buildInstagramYouTubeEmbedUrl(ytId);
      els.reelsStage.innerHTML = `
        <iframe
          data-ig-yt-embed="${escapeHtml(ytId)}"
          src="${escapeHtml(embedUrl)}"
          title="${escapeHtml(reel.caption || reel.account || "Instagram Reel")}"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        ></iframe>
        <div class="ig-yt-cover-mask" aria-hidden="true"></div>
      `;
      hydrateYouTubeEmbedCovers(els.reelsStage);
    } else if (reel.videoUrl) {
      els.reelsStage.innerHTML = `
        <video src="${escapeHtml(reel.videoUrl)}" poster="${escapeHtml(reel.thumb || "")}" playsinline muted autoplay loop></video>
      `;
    } else {
      els.reelsStage.innerHTML = "";
    }
  }

  if (els.reelsAccount) els.reelsAccount.textContent = reel.account || "yena";
  if (els.reelsCaption) {
    els.reelsCaption.textContent = reel.caption || "";
    els.reelsCaption.hidden = !reel.caption;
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
  if (els.reelsMuteBtn) {
    els.reelsMuteBtn.dataset.muted = "true";
    els.reelsMuteBtn.innerHTML = VOLUME_OFF_SVG;
    els.reelsMuteBtn.setAttribute("aria-label", "소리 켜기");
    els.reelsMuteBtn.setAttribute("aria-pressed", "true");
    els.reelsMuteBtn.hidden = !ytId && !reel.videoUrl;
  }

  els.reelsModal.hidden = false;
}

export function closeReelViewer(ctx, { syncUrl = true } = {}) {
  const { state, els, syncUrlPath } = ctx;
  if (els?.reelsModal) {
    els.reelsModal.hidden = true;
  }
  if (els?.reelsStage) {
    els.reelsStage.innerHTML = "";
  }
  if (state?.selectedIgReelId) {
    state.selectedIgReelId = null;
    if (syncUrl && typeof syncUrlPath === "function") {
      syncUrlPath("push");
    }
  }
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

  // 0) 스토리 아래 🦋 채널 버튼 클릭 -> 채널 채팅 화면 진입
  const openChannelBtn = target.closest("[data-ig-open-channel]");
  if (openChannelBtn) {
    state.igChannelOpen = true;
    state.selectedIgPostId = null;
    state.selectedIgReelId = null;
    updateAppBar();
    syncUrlPath("push");
    scrollMainToTop("instant");
    runWithTransition(() => {
      renderGrid();
    }, 180);
    return true;
  }

  // 0-1) 포스트/릴스 영상 하단 음소거 토글 버튼
  const muteBtn = target.closest("[data-ig-mute-toggle]");
  if (muteBtn) {
    toggleMediaMuteInContainer(muteBtn.closest(".ig-post-media"), muteBtn);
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
      syncUrlPath("replace");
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

  // 5) 상세 피드 캐러셀 이전/다음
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
        renderInstagramView(ctx);
      }
    }
    return true;
  }

  // 6) 피드 그리드 셀 클릭 -> 날짜 기반 고유 URL(/sns/instagram/{date})로 이동
  const igCell = target.closest("[data-ig-post]");
  if (igCell) {
    state.selectedIgPostId = igCell.dataset.igPost;
    state.selectedIgReelId = null;
    updateAppBar();
    syncUrlPath("push");
    scrollMainToTop("instant");
    runWithTransition(() => {
      renderGrid();
    }, 180);
    return true;
  }

  return false;
}

export function bindInstagramEvents(ctx) {
  const { els } = ctx;
  els.storyClose?.addEventListener("click", () => closeStoryHighlight(ctx));
  els.storyModal?.addEventListener("click", (e) => {
    if (e.target === els.storyModal) closeStoryHighlight(ctx);
  });
  els.storyPrev?.addEventListener("click", () => stepStoryHighlight(ctx, -1));
  els.storyNext?.addEventListener("click", () => stepStoryHighlight(ctx, 1));
  els.storyPrevBtn?.addEventListener("click", () => stepStoryHighlight(ctx, -1));
  els.storyNextBtn?.addEventListener("click", () => stepStoryHighlight(ctx, 1));
  els.storyMuteBtn?.addEventListener("click", () => {
    if (!els.storyVideo) return;
    els.storyVideo.muted = !els.storyVideo.muted;
    updateStoryMuteIcon(els);
  });

  els.reelsClose?.addEventListener("click", () => closeReelViewer(ctx));
  els.reelsModal?.addEventListener("click", (e) => {
    if (e.target === els.reelsModal) closeReelViewer(ctx);
  });
  els.reelsMuteBtn?.addEventListener("click", () => {
    toggleMediaMuteInContainer(els.reelsStage, els.reelsMuteBtn);
  });
}
