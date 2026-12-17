import { escapeHtml, extractYear, formatDate, isSafeHttpUrl } from "../shared.js";

const probedVideoDurations = new Map();

export const PHOTO_ALBUMS = [
  {
    id: "selfie",
    label: "Selfie",
    emojiUrl: "",
    categoryMatches: ["selfie", "셀피"],
    samples: [],
  },
  {
    id: "portrait",
    label: "Portrait",
    emojiUrl: "",
    categoryMatches: ["portrait", "포트레이트"],
    samples: [],
  },
];

export function renderAlbumLabelHtml(album, forHeader = false) {
  if (album.emojiUrl) {
    const cls = forHeader ? "wa-page-title-emoji" : "album-emoji-icon";
    return `<img class="${cls}" src="${escapeHtml(album.emojiUrl)}" alt="${escapeHtml(album.label)}" />`;
  }
  return escapeHtml(album.label);
}

export function getPhotoAlbums(menus) {
  const subs = menus?.submenus?.photos || [];
  return subs.map((sub) => {
    const base = PHOTO_ALBUMS.find((a) => a.id === sub.id);
    const matches = new Set([
      sub.id.toLowerCase(),
      sub.label.toLowerCase(),
      ...(base?.categoryMatches || []),
    ]);
    return {
      id: sub.id,
      label: sub.label,
      emojiUrl: base?.emojiUrl || "",
      hideTitle: true,
      categoryMatches: Array.from(matches),
      samples: base ? base.samples : [],
    };
  });
}

export function formatVideoDurationDot(sec) {
  const num = Number(sec);
  const total = Number.isFinite(num) && num > 0 ? Math.max(1, Math.round(num)) : 0;
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, "0")}.${String(secs).padStart(2, "0")}`;
}

export function getAlbumPhotos(items, album, albumSort = "desc") {
  const fromDb = [];

  for (const doc of items || []) {
    const d = doc.data || {};
    const cat = String(d.category || "").trim().toLowerCase();
    if (!album.categoryMatches.includes(cat)) continue;

    const batchCreatedAt = Number(d.batchCreatedAt) || 0;
    const baseOrder = Number.isFinite(Number(d.order)) ? Number(d.order) : null;

    const firstVideoItem = Array.isArray(d.mediaItems)
      ? d.mediaItems.find((m) => m && m.type === "video" && isSafeHttpUrl(m.url))
      : null;
    const videoUrl = isSafeHttpUrl(d.videoUrl) ? d.videoUrl : firstVideoItem?.url || "";
    const isVideoDoc = d.mediaType === "video" || Boolean(videoUrl);

    if (isVideoDoc && videoUrl) {
      const poster =
        (isSafeHttpUrl(d.thumbUrl) ? d.thumbUrl : "") ||
        (firstVideoItem && isSafeHttpUrl(firstVideoItem.thumbUrl) ? firstVideoItem.thumbUrl : "") ||
        (Array.isArray(d.thumbs) && isSafeHttpUrl(d.thumbs[0]) ? d.thumbs[0] : "") ||
        (isSafeHttpUrl(d.coverUrl) ? d.coverUrl : "") ||
        (Array.isArray(d.images) && isSafeHttpUrl(d.images[0]) ? d.images[0] : "") ||
        "";
      const durationSec =
        Number(d.durationSec) ||
        Number(firstVideoItem?.durationSec) ||
        0;

      fromDb.push({
        id: `${doc.id}-v0`,
        docId: doc.id,
        type: "video",
        title: d.title || "Video",
        date: d.date || "",
        url: poster,
        poster,
        fullUrl: videoUrl,
        videoUrl,
        durationSec,
        batchCreatedAt,
        order: baseOrder !== null ? baseOrder * 1000 : null,
      });
      continue;
    }

    const isPhoto = (d.mediaType || "photo") === "photo";
    if (!isPhoto) continue;

    const urls = Array.isArray(d.images) ? d.images.filter(isSafeHttpUrl) : [];
    if (urls.length === 0 && isSafeHttpUrl(d.coverUrl)) {
      urls.push(d.coverUrl);
    }

    urls.forEach((url, idx) => {
      const thumb =
        (Array.isArray(d.thumbs) && isSafeHttpUrl(d.thumbs[idx]) ? d.thumbs[idx] : "") ||
        (idx === 0 && isSafeHttpUrl(d.thumbUrl) ? d.thumbUrl : "") ||
        url;

      fromDb.push({
        id: `${doc.id}-${idx}`,
        docId: doc.id,
        type: "image",
        title: urls.length > 1 ? `${d.title || "Photo"} (${idx + 1})` : d.title || "Photo",
        date: d.date || "",
        url: thumb,
        fullUrl: url,
        batchCreatedAt,
        order: baseOrder !== null ? baseOrder * 1000 + idx : null,
      });
    });
  }

  const list = (fromDb.length > 0 ? fromDb : album.samples).map((item) =>
    album.hideTitle ? { ...item, hideTitle: true } : { ...item }
  );

  list.sort((a, b) => {
    const da = String(a.date || "");
    const db = String(b.date || "");
    if (da !== db) {
      return albumSort === "desc" ? db.localeCompare(da) : da.localeCompare(db);
    }

    // 같은 날짜 내 배치 순서: 최신 배치가 먼저(desc) / 오래된 배치가 먼저(asc)
    const ba = a.batchCreatedAt || 0;
    const bb = b.batchCreatedAt || 0;
    if (ba !== bb) {
      return albumSort === "desc" ? bb - ba : ba - bb;
    }

    // 같은 배치 내에서는 사용자가 지정한 순서(order: 0, 1, 2...) 유지
    if (a.order !== null && b.order !== null && a.order !== b.order) {
      return a.order - b.order;
    }

    const idCmp = String(a.id).localeCompare(String(b.id));
    return albumSort === "desc" ? -idCmp : idCmp;
  });

  return list;
}

export function renderPhotosView(ctx, { append = false } = {}) {
  const { state, els, updateInfiniteSentinel, updateAppBar } = ctx;
  els.activeTagBar.hidden = true;
  els.emptyState.hidden = true;

  const photoItems = ctx.getItemsForChannel("photos");
  const albums = getPhotoAlbums(state.menus);

  if (!state.selectedAlbumId) {
    updateInfiniteSentinel(false);
    els.grid.className = "photos-albums-view";
    const cards = albums
      .map((album) => {
        const photos = getAlbumPhotos(photoItems, album, state.albumSort);
        const cover = photos[0]?.url || "";
        return `
          <article class="album-card album-row" data-album-id="${escapeHtml(album.id)}" tabindex="0" role="button" aria-label="${escapeHtml(album.label)} (${photos.length}장)">
            <div class="album-card-media">
              ${cover ? `<img src="${escapeHtml(cover)}" alt="${escapeHtml(album.label)}" loading="lazy" decoding="async" />` : `<div class="album-card-empty" aria-hidden="true"></div>`}
            </div>
            <div class="album-card-scrim" aria-hidden="true"></div>
            <div class="album-card-meta">
              <h3 class="album-card-name">${renderAlbumLabelHtml(album, false)}</h3>
              <span class="album-card-count">${photos.length}</span>
            </div>
          </article>
        `;
      })
      .join("");

    els.grid.innerHTML = `<div class="album-grid-2">${cards}</div>`;
    return;
  }

  const album = albums.find((a) => a.id === state.selectedAlbumId);
  if (!album) {
    state.selectedAlbumId = null;
    updateAppBar();
    renderPhotosView(ctx);
    return;
  }

  const photos = getAlbumPhotos(photoItems, album, state.albumSort);
  if (photos.length === 0) {
    els.grid.innerHTML = "";
    els.emptyState.hidden = false;
    els.emptyDesc.textContent = "아직 등록된 사진이 없습니다.";
    state.renderedCount = 0;
    updateInfiniteSentinel(ctx.hasMoreForChannel("photos"));
    return;
  }

  const start = append ? state.renderedCount : 0;
  const end = Math.min(photos.length, state.visibleCount);
  const slice = photos.slice(start, end);

  const hideTitle = Boolean(album.hideTitle);
  const cards = slice
    .map((photo, offset) => {
      const yearStr = extractYear(photo.date);
      const yearNum = Number(yearStr);
      const formattedDate = photo.date ? formatDate(photo.date) : "";
      const dateText =
        yearNum >= 2025 && formattedDate ? `${formattedDate}` : yearStr;

      const isVideo = photo.type === "video" || Boolean(photo.videoUrl);
      const durationLabel = isVideo ? formatVideoDurationDot(photo.durationSec) : "";
      const thumbMediaHtml = isVideo
        ? photo.url
          ? `<img src="${escapeHtml(photo.url)}" alt="${escapeHtml(hideTitle ? photo.date || album.label : photo.title)}" loading="lazy" decoding="async" />`
          : `<video src="${escapeHtml(photo.videoUrl)}#t=0.1" muted playsinline preload="metadata"></video>`
        : `<img src="${escapeHtml(photo.url)}" alt="${escapeHtml(hideTitle ? photo.date || album.label : photo.title)}" loading="lazy" decoding="async" />`;

      return `
        <article class="photo-grid-item${isVideo ? " is-video" : ""}" data-photo-index="${start + offset}" tabindex="0" role="button">
          <div class="photo-grid-thumb">
            ${thumbMediaHtml}
            ${isVideo ? `<span class="photo-video-duration"${!photo.durationSec ? ` data-probe-video-duration="${escapeHtml(photo.videoUrl)}"` : ""}>${escapeHtml(durationLabel)}</span>` : ""}
          </div>
          ${hideTitle ? "" : `<h3 class="photo-grid-title">${escapeHtml(photo.title)}</h3>`}
          <span class="photo-grid-date">${escapeHtml(dateText)}</span>
        </article>
      `;
    })
    .join("");

  if (append) {
    const gridEl = els.grid.querySelector(".photo-grid-3");
    if (gridEl && cards) gridEl.insertAdjacentHTML("beforeend", cards);
  } else {
    els.grid.className = "photos-grid-view";
    els.grid.innerHTML = `
      <div class="photo-grid-3">${cards}</div>
    `;
  }
  hydrateMissingVideoDurations(els.grid);
  state.renderedCount = end;
  updateInfiniteSentinel(end < photos.length || ctx.hasMoreForChannel("photos"));
}

function hydrateMissingVideoDurations(rootEl) {
  if (!rootEl || typeof rootEl.querySelectorAll !== "function" || typeof document === "undefined") {
    return;
  }
  rootEl.querySelectorAll("[data-probe-video-duration]").forEach((badge) => {
    const src = badge.dataset.probeVideoDuration;
    if (!src) return;
    delete badge.dataset.probeVideoDuration;
    if (probedVideoDurations.has(src)) {
      badge.textContent = probedVideoDurations.get(src);
      return;
    }
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.muted = true;
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 0) {
        const formatted = formatVideoDurationDot(probe.duration);
        probedVideoDurations.set(src, formatted);
        badge.textContent = formatted;
      }
      probe.removeAttribute("src");
      probe.load();
    };
    probe.src = src;
  });
}

export function handlePhotosInteraction(ctx, target) {
  const { state, updateAppBar, syncUrlPath, scrollMainToTop, runWithTransition, renderGrid, openLightbox } = ctx;

  const albumRow = target.closest(".album-row");
  if (albumRow) {
    state.selectedAlbumId = albumRow.dataset.albumId;
    updateAppBar();
    syncUrlPath("push");
    scrollMainToTop("instant");
    runWithTransition(() => {
      renderGrid();
    }, 220);
    return true;
  }

  const photoCard = target.closest(".photo-grid-item");
  if (photoCard && state.selectedAlbumId) {
    const album = getPhotoAlbums(state.menus).find((a) => a.id === state.selectedAlbumId);
    if (!album) return true;
    const photos = getAlbumPhotos(ctx.getItemsForChannel("photos"), album, state.albumSort);
    const idx = Number(photoCard.dataset.photoIndex || 0);
    openLightbox(photos, idx);
    return true;
  }

  return false;
}
