import {
  escapeHtml,
  extractYouTubeId,
  formatDate,
  getYouTubeEmbedUrl,
  isDirectVideoFile,
  isSafeHttpUrl,
  isYouTubeShortsUrl,
  resolveCoverImage,
} from "../shared.js";

export const VIDEO_SECTIONS = {
  lives: {
    id: "lives",
    label: "lives",
    vertical: true,
    categoryMatches: ["lives", "live", "라이브", "인스타 라이브", "틱톡 라이브"],
    samples: [],
  },
  mv: {
    id: "mv",
    label: "mv",
    vertical: false,
    categoryMatches: ["mv", "music video", "뮤비", "뮤직비디오"],
    samples: [],
  },
};

const VIDEO_PLAY_SVG = `<svg class="live-play-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11.02-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z"/></svg>`;
const VIDEO_LOCK_SVG = `<span class="live-lock-badge" aria-label="비밀글"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg></span>`;

const VIDEO_LAYOUTS = {
  vertical: {
    gridClass: "lives-grid",
    cardClass: "live-card",
    thumbClass: "live-thumb",
    metaClass: "live-card-meta",
    subClass: "live-card-sub",
    showDuration: true,
  },
  horizontal: {
    gridClass: "videos-wide-list",
    cardClass: "wide-video-card",
    thumbClass: "wide-video-thumb",
    metaClass: "wide-video-meta",
    subClass: "wide-video-sub",
    showDuration: false,
  },
};

export function getVideoSectionsList(menus) {
  const subs = (menus?.submenus?.videos || []).filter(
    (sub) => sub && String(sub.id || "").toLowerCase() !== "etc"
  );
  return subs.map((sub) => {
    const base = VIDEO_SECTIONS[sub.id];
    const matches = new Set([
      sub.id.toLowerCase(),
      sub.label.toLowerCase(),
      ...(base?.categoryMatches || []),
    ]);
    const isVertical =
      typeof sub.vertical === "boolean"
        ? sub.vertical
        : Boolean(base?.vertical);

    return {
      id: sub.id,
      label: sub.label,
      vertical: isVertical,
      categoryMatches: Array.from(matches),
      samples: base ? base.samples : [],
    };
  });
}

export function getVideoSectionById(menus, subKey) {
  const list = getVideoSectionsList(menus);
  return list.find((s) => s.id === subKey) || list[0] || VIDEO_SECTIONS.lives;
}

export function isVerticalVideoItem(menus, d) {
  if (isYouTubeShortsUrl(d.videoUrl)) return true;
  if (d.aspect === "vertical") return true;
  if (d.aspect === "horizontal") return false;
  const cat = String(d.category || "").trim().toLowerCase();
  const verticalSection = getVideoSectionsList(menus).find(
    (s) => s.vertical && s.categoryMatches.includes(cat)
  );
  return Boolean(verticalSection);
}

function getVideoSubIconSvg(subId) {
  if (subId === "lives") {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2" /><path d="M16.24 7.76a6 6 0 0 1 0 8.49" /><path d="M7.76 16.24a6 6 0 0 1 0-8.49" /><path d="M19.07 4.93a10 10 0 0 1 0 14.14" /><path d="M4.93 19.07a10 10 0 0 1 0-14.14" /></svg>`;
  }
  if (subId === "mv") {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>`;
  }
  return `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11.02-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z" /></svg>`;
}

export function getSectionVideos(items, menus, subKey) {
  const section = getVideoSectionById(menus, subKey);
  const fromDb = (items || []).filter((doc) => {
    const d = doc.data || {};
    const isVideo = d.mediaType === "video" || Boolean(d.videoUrl);
    if (!isVideo) return false;
    const cat = String(d.category || "").trim().toLowerCase();
    return section.categoryMatches.includes(cat);
  });

  const list = fromDb.length > 0 ? fromDb.slice() : section.samples.slice();
  list.sort((a, b) => {
    const da = String(a.data?.date || "");
    const db = String(b.data?.date || "");
    return -(da.localeCompare(db) || String(a.id).localeCompare(String(b.id)));
  });

  return list;
}

export function renderVideosChrome(ctx) {
  const { state, els } = ctx;
  const isVideos = state.activeTab === "videos";
  els.videosChrome.hidden = !isVideos;
  if (!isVideos) return;

  const sections = getVideoSectionsList(state.menus);
  if (!sections.some((s) => s.id === state.videoSubTab) && sections[0]) {
    state.videoSubTab = sections[0].id;
  }

  if (els.videosSubnav) {
    els.videosSubnav.innerHTML = sections
      .map((sec) => {
        const active = sec.id === state.videoSubTab;
        return `
          <button type="button" class="videos-subnav-btn${active ? " active" : ""}" data-video-sub="${escapeHtml(sec.id)}" role="tab" aria-selected="${String(active)}">
            <span>${escapeHtml(sec.label)}</span>
          </button>
        `;
      })
      .join("");
  }
}

const YOUTUBE_THUMB_URL_RE = /^https?:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/[^/]+\//i;

function resolveVideoCardThumb(d) {
  const ytId = extractYouTubeId(d.videoUrl);
  const resolved = resolveCoverImage(d);
  if (ytId && (!resolved || YOUTUBE_THUMB_URL_RE.test(resolved))) {
    return {
      src: `https://img.youtube.com/vi/${ytId}/maxresdefault.jpg`,
      fallbackSrc: `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`,
    };
  }
  return {
    src: resolved,
    fallbackSrc: "",
  };
}

function renderVideoCardHtml(doc, layout, unlockedVideoIds) {
  const d = doc.data || {};
  const { src: cover, fallbackSrc } = resolveVideoCardThumb(d);
  const dateText = formatDate(d.date);
  const videoTitle = d.userTitle || (d.title && !d.title.startsWith("YouTube Video (") ? d.title : "");
  const metaText = videoTitle ? videoTitle : dateText;
  const isLocked = Boolean(d.isSecret) && !unlockedVideoIds.has(doc.id);
  const duration =
    layout.showDuration && d.duration
      ? `<span class="live-duration-badge">${escapeHtml(d.duration)}</span>`
      : "";
  const meta = metaText
    ? `<div class="${layout.metaClass}"><span class="${layout.subClass}">${escapeHtml(metaText)}</span></div>`
    : "";
  const fallbackAttrs = fallbackSrc
    ? ` data-fallback-src="${escapeHtml(fallbackSrc)}" onerror="if(this.dataset.fallbackSrc&amp;&amp;this.src!==this.dataset.fallbackSrc){this.src=this.dataset.fallbackSrc;this.removeAttribute('data-fallback-src');}"`
    : "";
  const image = cover
    ? `<img src="${escapeHtml(cover)}"${fallbackAttrs} alt="${escapeHtml(d.title || "")}" loading="lazy" decoding="async" />`
    : "";

  return `
    <article class="${layout.cardClass} video-item-card" data-video-id="${escapeHtml(doc.id)}" tabindex="0" role="button">
      <div class="${layout.thumbClass}${isLocked ? " is-secret-thumb" : ""}">
        ${image}
        ${isLocked ? `<div class="live-play-overlay">${VIDEO_LOCK_SVG}</div>` : ""}
        ${duration}
        ${meta}
      </div>
    </article>
  `;
}

export function renderVideosView(ctx, { append = false } = {}) {
  const { state, els, updateInfiniteSentinel } = ctx;
  els.activeTagBar.hidden = true;
  if (!append) renderVideosChrome(ctx);

  const videos = getSectionVideos(
    ctx.getItemsForChannel("videos"),
    state.menus,
    state.videoSubTab
  );
  if (state.videoSort === "asc") {
    videos.sort((a, b) => {
      const da = String(a.data?.date || "");
      const db = String(b.data?.date || "");
      return da.localeCompare(db) || String(a.id).localeCompare(String(b.id));
    });
  }

  if (videos.length === 0) {
    els.grid.className = "videos-empty-wrap";
    els.grid.innerHTML = "";
    els.emptyState.hidden = false;
    els.emptyDesc.textContent = "아직 등록된 영상이 없습니다.";
    state.renderedCount = 0;
    updateInfiniteSentinel(ctx.hasMoreForChannel("videos"));
    return;
  }
  els.emptyState.hidden = true;

  const layout = getVideoSectionById(state.menus, state.videoSubTab).vertical
    ? VIDEO_LAYOUTS.vertical
    : VIDEO_LAYOUTS.horizontal;
  const start = append ? state.renderedCount : 0;
  const end = Math.min(videos.length, state.visibleCount);
  const html = videos
    .slice(start, end)
    .map((doc) => renderVideoCardHtml(doc, layout, state.unlockedVideoIds))
    .join("");

  if (append) {
    if (html) els.grid.insertAdjacentHTML("beforeend", html);
  } else {
    els.grid.className = layout.gridClass;
    els.grid.innerHTML = html;
  }
  state.renderedCount = end;
  updateInfiniteSentinel(end < videos.length || ctx.hasMoreForChannel("videos"));
}

export function stopInlineVideo(ctx) {
  const { state, els } = ctx;
  const playingCard = els.grid?.querySelector(".video-item-card.is-playing");
  if (!playingCard) {
    state.playingVideoId = null;
    return;
  }
  const thumb = playingCard.querySelector(".live-thumb, .wide-video-thumb");
  if (thumb && thumb.dataset.restoreHtml) {
    thumb.innerHTML = thumb.dataset.restoreHtml;
    delete thumb.dataset.restoreHtml;
  }
  if (thumb) thumb.classList.remove("is-playing");
  playingCard.classList.remove("is-playing");
  state.playingVideoId = null;
}

export function playVideoCardInline(ctx, card, doc) {
  const { state } = ctx;
  if (!card || !doc) return;
  if (card.classList.contains("is-playing")) return;

  const thumb = card.querySelector(".live-thumb, .wide-video-thumb");
  if (!thumb) return;

  const d = doc.data || {};
  const ytId = extractYouTubeId(d.videoUrl);
  const directVideo = isDirectVideoFile(d.videoUrl);
  if (!ytId && !directVideo) {
    if (isSafeHttpUrl(d.videoUrl)) {
      window.open(d.videoUrl, "_blank", "noopener,noreferrer");
    }
    return;
  }

  stopInlineVideo(ctx);
  thumb.dataset.restoreHtml = thumb.innerHTML;

  if (ytId) {
    const embedUrl = `${getYouTubeEmbedUrl(ytId)}&autoplay=1`;
    thumb.innerHTML = `
      <iframe
        src="${escapeHtml(embedUrl)}"
        title="${escapeHtml(d.title || "YouTube Video")}"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        referrerpolicy="strict-origin-when-cross-origin"
        allowfullscreen
      ></iframe>
    `;
  } else {
    thumb.innerHTML = `
      <video src="${escapeHtml(d.videoUrl)}" controls autoplay playsinline></video>
    `;
  }

  card.classList.add("is-playing");
  thumb.classList.add("is-playing");
  state.playingVideoId = doc.id;
}

export function unlockVideoCardInDom(ctx, docId) {
  const card = ctx.els.grid.querySelector(
    `.video-item-card[data-video-id="${CSS.escape(docId)}"]`
  );
  if (!card) return;
  const thumb = card.querySelector(".is-secret-thumb");
  if (thumb) {
    thumb.classList.remove("is-secret-thumb");
    const overlay = thumb.querySelector(".live-play-overlay");
    if (overlay) {
      overlay.remove();
    }
  }
}

export function handleVideosInteraction(ctx, target) {
  const videoCard = target.closest(".video-item-card");
  if (!videoCard) return false;

  const found = ctx.getAllKnownVideoById(videoCard.dataset.videoId);
  if (!found) return true;
  const isLocked =
    Boolean(found.data?.isSecret) && !ctx.state.unlockedVideoIds.has(found.id);

  if (isLocked) {
    ctx.openSecretVideoModal(found);
    return true;
  }
  stopInlineVideo(ctx);
  ctx.openModal(found);
  return true;
}
