import {
  applyWidestMediaRatio,
  assignDateRouteSlugs,
  escapeHtml,
  findPostByRouteParam,
  isSafeHttpUrl,
  normalizeMediaItems,
  resolveCoverImage,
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

function renderRednoteCardHtml(post) {
  const thumbHtml = post.cover
    ? `<img src="${escapeHtml(post.cover)}" alt="${escapeHtml(post.title)}" loading="lazy" />`
    : post.videoUrl
      ? `<video src="${escapeHtml(post.videoUrl)}" muted playsinline preload="metadata"></video>`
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
            <img src="${escapeHtml(post.avatar)}" alt="" />
            <span>${escapeHtml(post.author)}</span>
          </span>
        </div>
      </div>
    </article>
  `;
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

  let mediaHtml = "";
  if (current) {
    const navHtml = `
      ${multi ? `<span class="ig-media-counter">${idx + 1}/${slides.length}</span>` : ""}
      ${showPrev ? `<button type="button" class="ig-carousel-nav prev" data-rn-slide="-1" aria-label="이전 미디어">‹</button>` : ""}
      ${showNext ? `<button type="button" class="ig-carousel-nav next" data-rn-slide="1" aria-label="다음 미디어">›</button>` : ""}
    `;

    if (current.type === "video") {
      mediaHtml = `
        <div class="rn-detail-media is-video">
          <video id="rn-detail-video" src="${escapeHtml(current.url)}" poster="${escapeHtml(current.thumbUrl || post.cover)}" controls playsinline muted autoplay loop></video>
          ${navHtml}
        </div>
      `;
    } else {
      mediaHtml = `
        <div class="rn-detail-media is-photo">
          <img src="${escapeHtml(current.url)}" alt="${escapeHtml(post.title)}" />
          ${navHtml}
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
      <img src="${escapeHtml(post.avatar)}" alt="${escapeHtml(post.author)}" />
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

  if (current?.type === "image") {
    const rnMediaEl = els.grid.querySelector(".rn-detail-media.is-photo");
    const photoUrls = slides.filter((s) => s.type === "image").map((s) => s.url);
    if (rnMediaEl && photoUrls.length) {
      applyWidestMediaRatio(rnMediaEl, photoUrls);
    }
  }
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
        renderRednoteView(ctx);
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
    runWithTransition(() => {
      renderGrid();
    }, 180);
    return true;
  }

  return false;
}
