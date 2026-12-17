import {
  applyWidestMediaRatio,
  assignDateRouteSlugs,
  escapeHtml,
  findPostByRouteParam,
  isSafeHttpUrl,
  normalizeMediaItems,
  resolveCoverImage,
  tryAutoplayVideoWithSound,
} from "../shared.js";

export function getRednotePosts(items) {
  const seen = new Set();
  const fromDb = (items || [])
    .filter((doc) => {
      if (!doc || !doc.id || seen.has(doc.id)) return false;
      const d = doc.data || {};
      const match =
        d.channel === "rednote" || String(d.category || "").toLowerCase() === "rednote";
      if (match) seen.add(doc.id);
      return match;
    })
    .sort((a, b) => {
      const da = String(a.data?.date || "");
      const db = String(b.data?.date || "");
      return -(da.localeCompare(db) || String(a.id).localeCompare(String(b.id)));
    })
    .map((doc) => {
      const d = doc.data || {};
      const mediaItems = normalizeMediaItems(d);
      const images = mediaItems.filter((m) => m.type === "image").map((m) => m.url);
      const firstMedia = mediaItems[0] || null;
      const hasVideo = mediaItems.some((m) => m.type === "video") || Boolean(d.videoUrl);
      const cover =
        (isSafeHttpUrl(d.thumbUrl) ? d.thumbUrl : "") ||
        firstMedia?.thumbUrl ||
        (firstMedia?.type === "image" ? firstMedia.url : "") ||
        resolveCoverImage(d) ||
        images[0] ||
        "";
      return {
        id: doc.id,
        title: d.title || "Rednote",
        author: d.sourceName || "YEN",
        avatar: "/assets/rednote-profile.jpg",
        date: d.date || "",
        rawDate: d.date || "",
        createdAt: doc.createdAt || d.createdAt || "",
        type: firstMedia?.type === "video" || (hasVideo && images.length === 0) ? "video" : "photo",
        hasVideo,
        cover,
        images,
        mediaItems,
        videoUrl: d.videoUrl || mediaItems.find((m) => m.type === "video")?.url || "",
        body: d.description || "",
        tags: Array.isArray(d.tags) ? d.tags : [],
      };
    });

  return assignDateRouteSlugs(fromDb);
}

export function buildVideoFirstFrameSrc(url) {
  if (!url) return "";
  const trimmed = String(url).trim();
  if (!trimmed) return "";
  return trimmed.includes("#") ? trimmed : `${trimmed}#t=0.001`;
}

function renderRednoteCardHtml(post) {
  const thumbHtml = post.cover
    ? `<img src="${escapeHtml(post.cover)}" alt="${escapeHtml(post.title)}" loading="lazy" decoding="async"${post.videoUrl ? ` data-rn-video-fallback="${escapeHtml(post.videoUrl)}"` : ""} />`
    : post.videoUrl
      ? `<video src="${escapeHtml(buildVideoFirstFrameSrc(post.videoUrl))}" muted playsinline webkit-playsinline preload="metadata" data-rn-video-thumb="1"></video>`
      : "";

  return `
    <article class="rn-card" data-rn-post="${escapeHtml(post.id)}" tabindex="0" role="button">
      <div class="rn-card-media">
        ${thumbHtml}
        ${post.hasVideo ? `<span class="rn-video-pill" aria-label="영상">▶</span>` : ""}
      </div>
      <div class="rn-card-body">
        <h3 class="rn-card-title">${escapeHtml(post.title)}</h3>
        <div class="rn-card-footer">
          <span class="rn-author">
            <img src="${escapeHtml(post.avatar)}" alt="" loading="lazy" decoding="async" />
            <span>${escapeHtml(post.author)}</span>
          </span>
        </div>
      </div>
    </article>
  `;
}

function syncRednoteVideoPlayback(containerEl, activeIdx) {
  if (!containerEl || typeof containerEl.querySelectorAll !== "function") return;
  const slides = containerEl.querySelectorAll(".rn-carousel-slide");
  if (slides.length > 0) {
    slides.forEach((slideEl, i) => {
      const videoEl = slideEl.querySelector("video");
      if (!videoEl) return;
      if (i === activeIdx) {
        tryAutoplayVideoWithSound(videoEl);
      } else if (typeof videoEl.pause === "function") {
        videoEl.pause();
      }
    });
    return;
  }

  const singleVideo = containerEl.querySelector("video");
  if (singleVideo) {
    tryAutoplayVideoWithSound(singleVideo);
  }
}

export function updateRednoteCarouselSlide(rootEl, nextIdx) {
  if (!rootEl || typeof rootEl.querySelector !== "function") return false;
  const mediaEl = rootEl.querySelector("[data-rn-carousel]");
  const trackEl = mediaEl?.querySelector(".rn-carousel-track");
  if (!mediaEl || !trackEl) return false;

  const total = Number(mediaEl.dataset?.rnTotal) || 0;
  if (total <= 1) return false;

  const clamped = Math.max(0, Math.min(nextIdx, total - 1));
  mediaEl.dataset.rnIndex = String(clamped);
  trackEl.style.transform = `translate3d(-${clamped * 100}%, 0, 0)`;

  const counterEl = mediaEl.querySelector(".ig-media-counter");
  if (counterEl) counterEl.textContent = `${clamped + 1}/${total}`;

  const prevBtn = mediaEl.querySelector(".ig-carousel-nav.prev");
  const nextBtn = mediaEl.querySelector(".ig-carousel-nav.next");
  if (prevBtn) prevBtn.hidden = clamped <= 0;
  if (nextBtn) nextBtn.hidden = clamped >= total - 1;

  rootEl.querySelectorAll(".rn-detail-dot").forEach((dot, i) => {
    dot.classList.toggle("active", i === clamped);
  });

  syncRednoteVideoPlayback(mediaEl, clamped);
  return true;
}

function bindRednoteTouchSwipe(mediaEl, onStep) {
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

export function renderRednotePostDetail(ctx, postId) {
  const { state, els, updateAppBar } = ctx;
  const post = findPostByRouteParam(
    getRednotePosts(ctx.getItemsForChannel("rednote")),
    postId
  );
  if (!post) {
    state.selectedRnPostId = null;
    updateAppBar();
    renderRednoteView(ctx);
    return;
  }

  els.grid.className = "rn-detail-view";

  const slides =
    post.mediaItems?.length > 0
      ? post.mediaItems
      : post.videoUrl
        ? [{ type: "video", url: post.videoUrl, thumbUrl: post.cover }]
        : post.cover
          ? [{ type: "image", url: post.cover, thumbUrl: post.cover }]
          : [];

  const idx = Math.max(0, Math.min(state.rnSlideIndex, Math.max(0, slides.length - 1)));
  state.rnSlideIndex = idx;
  const current = slides[idx] || null;
  const multi = slides.length > 1;
  const showPrev = multi && idx > 0;
  const showNext = multi && idx < slides.length - 1;

  const renderSlideInner = (slide, isActive) => {
    if (slide.type === "video") {
      return `<video${isActive ? ' id="rn-detail-video"' : ""} src="${escapeHtml(slide.url)}" poster="${escapeHtml(slide.thumbUrl || post.cover)}" controls playsinline webkit-playsinline${isActive ? " autoplay" : ""} loop preload="${isActive ? "auto" : "metadata"}"></video>`;
    }
    return `<img src="${escapeHtml(slide.url)}" alt="${escapeHtml(post.title)}" loading="eager" decoding="async" />`;
  };

  let mediaHtml = "";
  if (multi) {
    const slidesHtml = slides
      .map(
        (slide, i) => `
          <div class="rn-carousel-slide${slide.type === "video" ? " is-video" : " is-photo"}" data-slide-idx="${i}">
            ${renderSlideInner(slide, i === idx)}
          </div>
        `
      )
      .join("");
    mediaHtml = `
      <div class="rn-detail-media is-photo is-carousel" data-rn-carousel="1" data-rn-total="${slides.length}" data-rn-index="${idx}">
        <div class="rn-carousel-track" style="transform: translate3d(-${idx * 100}%, 0, 0)">
          ${slidesHtml}
        </div>
        <span class="ig-media-counter">${idx + 1}/${slides.length}</span>
        <button type="button" class="ig-carousel-nav prev" data-rn-slide="-1" aria-label="이전 미디어"${showPrev ? "" : " hidden"}>‹</button>
        <button type="button" class="ig-carousel-nav next" data-rn-slide="1" aria-label="다음 미디어"${showNext ? "" : " hidden"}>›</button>
      </div>
    `;
  } else if (current) {
    if (current.type === "video") {
      mediaHtml = `
        <div class="rn-detail-media is-video">
          ${renderSlideInner(current, true)}
        </div>
      `;
    } else {
      mediaHtml = `
        <div class="rn-detail-media is-photo">
          ${renderSlideInner(current, true)}
        </div>
      `;
    }
  }

  const dotsHtml = multi
    ? `
      <div class="rn-detail-dots">
        ${slides
          .map((_, i) => `<span class="rn-detail-dot ${i === idx ? "active" : ""}"></span>`)
          .join("")}
      </div>
    `
    : "";

  const tagsHtml = (post.tags || [])
    .map((t) => `<span>#${escapeHtml(t)}</span>`)
    .join("");

  els.grid.innerHTML = `
    <div class="rn-detail-author">
      <img src="${escapeHtml(post.avatar)}" alt="${escapeHtml(post.author)}" decoding="async" />
      <span class="rn-detail-author-name">${escapeHtml(post.author)}</span>
    </div>
    ${mediaHtml}
    ${dotsHtml}
    <div class="rn-detail-body">
      <h2 class="rn-detail-title">${escapeHtml(post.title)}</h2>
      <p class="rn-detail-text">${escapeHtml(post.body)}</p>
      ${tagsHtml ? `<div class="rn-detail-tags">${tagsHtml}</div>` : ""}
      <div class="rn-detail-date">${escapeHtml(post.date)}</div>
    </div>
  `;

  const rnMediaEl = els.grid.querySelector?.(".rn-detail-media");
  if (rnMediaEl) {
    const ratioUrls = slides
      .map((s) => (s?.type === "image" ? s.url : s?.thumbUrl || ""))
      .filter(Boolean);
    if (ratioUrls.length > 0 && (multi || current?.type !== "video")) {
      applyWidestMediaRatio(rnMediaEl, ratioUrls);
    }

    syncRednoteVideoPlayback(rnMediaEl, idx);

    if (multi) {
      bindRednoteTouchSwipe(rnMediaEl, (delta) => {
        const next = Math.max(0, Math.min(state.rnSlideIndex + delta, slides.length - 1));
        if (next !== state.rnSlideIndex) {
          state.rnSlideIndex = next;
          updateRednoteCarouselSlide(els.grid, next);
        }
      });
    }
  }
}

function hydrateRednoteVideoThumbs(rootEl) {
  if (!rootEl || typeof rootEl.querySelectorAll !== "function") return;

  const bindVideoThumb = (videoEl) => {
    if (!videoEl || videoEl.dataset?.rnThumbBound === "1") return;
    if (videoEl.dataset) videoEl.dataset.rnThumbBound = "1";
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.setAttribute?.("muted", "");
    videoEl.setAttribute?.("playsinline", "");
    videoEl.setAttribute?.("webkit-playsinline", "");

    const markReady = () => {
      videoEl.classList?.add("is-thumb-ready");
      if (videoEl.readyState >= 1 && videoEl.currentTime === 0) {
        try {
          videoEl.currentTime = 0.001;
        } catch {
          // ignore seek errors before stream allows seeking
        }
      }
    };

    if (videoEl.readyState >= 2) {
      markReady();
      return;
    }
    videoEl.addEventListener?.("loadedmetadata", markReady, { once: true });
    videoEl.addEventListener?.("loadeddata", markReady, { once: true });
  };

  rootEl.querySelectorAll("video[data-rn-video-thumb]").forEach(bindVideoThumb);

  // 썸네일 이미지 로드 실패 시 영상 첫 프레임(#t=0.001)으로 안전 폴백
  rootEl.querySelectorAll("img[data-rn-video-fallback]").forEach((imgEl) => {
    if (imgEl.dataset?.rnFallbackBound === "1") return;
    if (imgEl.dataset) imgEl.dataset.rnFallbackBound = "1";
    imgEl.addEventListener?.(
      "error",
      () => {
        const videoUrl = imgEl.dataset?.rnVideoFallback;
        if (!videoUrl || typeof document === "undefined") return;
        const videoEl = document.createElement("video");
        videoEl.src = buildVideoFirstFrameSrc(videoUrl);
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.preload = "metadata";
        videoEl.dataset.rnVideoThumb = "1";
        imgEl.replaceWith?.(videoEl);
        bindVideoThumb(videoEl);
      },
      { once: true }
    );
  });
}

export function renderRednoteView(ctx, { append = false } = {}) {
  const { state, els, updateInfiniteSentinel } = ctx;
  if (state.selectedRnPostId) {
    updateInfiniteSentinel(false);
    renderRednotePostDetail(ctx, state.selectedRnPostId);
    return;
  }

  const posts = getRednotePosts(ctx.getItemsForChannel("rednote"));
  if (!append && posts.length === 0) {
    els.grid.innerHTML = "";
    els.emptyState.hidden = false;
    els.emptyDesc.textContent = "아직 등록된 Rednote 게시물이 없습니다.";
    state.renderedCount = 0;
    updateInfiniteSentinel(ctx.hasMoreForChannel("rednote"));
    return;
  }
  els.emptyState.hidden = true;
  const start = append ? state.renderedCount : 0;
  const end = Math.min(posts.length, state.visibleCount);
  const leftCards = [];
  const rightCards = [];

  for (let i = start; i < end; i += 1) {
    const html = renderRednoteCardHtml(posts[i]);
    if (i % 2 === 0) leftCards.push(html);
    else rightCards.push(html);
  }

  if (append) {
    const cols = els.grid.querySelectorAll(".rn-col");
    if (cols.length >= 2) {
      if (leftCards.length) cols[0].insertAdjacentHTML("beforeend", leftCards.join(""));
      if (rightCards.length) cols[1].insertAdjacentHTML("beforeend", rightCards.join(""));
    }
  } else {
    els.grid.className = "rn-view";
    els.grid.innerHTML = `
      <div class="rn-notice-bar">
        모든 게시물은 중국어 원문을 한국어로 번역해 기록되었습니다.
      </div>
      <div class="rn-masonry">
        <div class="rn-col">${leftCards.join("")}</div>
        <div class="rn-col">${rightCards.join("")}</div>
      </div>
    `;
  }
  hydrateRednoteVideoThumbs(els.grid);
  state.renderedCount = end;
  updateInfiniteSentinel(end < posts.length || ctx.hasMoreForChannel("rednote"));
}

export function handleRednoteInteraction(ctx, target) {
  const { state, updateAppBar, syncUrlPath, scrollMainToTop, runWithTransition, renderGrid } = ctx;

  const rnSlideBtn = target.closest("[data-rn-slide]");
  if (rnSlideBtn && state.selectedRnPostId) {
    const post = findPostByRouteParam(
      getRednotePosts(ctx.getItemsForChannel("rednote")),
      state.selectedRnPostId
    );
    const total = post?.mediaItems?.length || post?.images?.length || 0;
    if (total > 1) {
      const delta = Number(rnSlideBtn.dataset.rnSlide);
      const next = Math.max(0, Math.min(state.rnSlideIndex + delta, total - 1));
      if (next !== state.rnSlideIndex) {
        state.rnSlideIndex = next;
        if (!updateRednoteCarouselSlide(ctx.els?.grid, next)) {
          renderRednoteView(ctx);
        }
      }
    }
    return true;
  }

  const rnCard = target.closest("[data-rn-post]");
  if (rnCard) {
    state.selectedRnPostId = rnCard.dataset.rnPost;
    state.rnSlideIndex = 0;
    updateAppBar();
    syncUrlPath("push");
    scrollMainToTop("instant");
    renderGrid();
    return true;
  }

  return false;
}
