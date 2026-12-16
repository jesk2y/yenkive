import { escapeHtml, extractYear, formatDate, isSafeHttpUrl } from "../shared.js";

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

export function getAlbumPhotos(items, album, albumSort = "desc") {
  const fromDb = [];

  for (const doc of items || []) {
    const d = doc.data || {};
    const cat = String(d.category || "").trim().toLowerCase();
    const isPhoto = (d.mediaType || "photo") === "photo";
    if (!isPhoto || !album.categoryMatches.includes(cat)) continue;

    const urls = Array.isArray(d.images) ? d.images.filter(isSafeHttpUrl) : [];
    if (urls.length === 0 && isSafeHttpUrl(d.coverUrl)) {
      urls.push(d.coverUrl);
    }

    const batchCreatedAt = Number(d.batchCreatedAt) || 0;
    const baseOrder = Number.isFinite(Number(d.order)) ? Number(d.order) : null;

    urls.forEach((url, idx) => {
      const thumb =
        (Array.isArray(d.thumbs) && isSafeHttpUrl(d.thumbs[idx]) ? d.thumbs[idx] : "") ||
        (idx === 0 && isSafeHttpUrl(d.thumbUrl) ? d.thumbUrl : "") ||
        url;

      fromDb.push({
        id: `${doc.id}-${idx}`,
        docId: doc.id,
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
    const totalPhotosCount = albums.reduce(
      (acc, a) => acc + getAlbumPhotos(photoItems, a, state.albumSort).length,
      0
    );
    const rows = albums
      .map((album) => {
        const photos = getAlbumPhotos(photoItems, album, state.albumSort);
        const cover = photos[0]?.url || "";
        return `
          <article class="album-row" data-album-id="${escapeHtml(album.id)}" tabindex="0" role="button">
            <div class="album-thumb">
              ${cover ? `<img src="${escapeHtml(cover)}" alt="${escapeHtml(album.label)}" loading="lazy" />` : ""}
            </div>
            <div class="album-info">
              <h3 class="album-name">${renderAlbumLabelHtml(album, false)}</h3>
              <span class="album-count">${photos.length} Photos</span>
            </div>
            <span class="album-chevron" aria-hidden="true">›</span>
          </article>
        `;
      })
      .join("");

    els.grid.innerHTML = `
      <div class="album-list-header" style="padding: 12px 16px; font-weight: 600; font-size: 0.9rem; color: var(--text-muted);">전체 사진 ${totalPhotosCount}장</div>
      <div class="album-list">${rows}</div>
    `;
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

      return `
        <article class="photo-grid-item" data-photo-index="${start + offset}" tabindex="0" role="button">
          <div class="photo-grid-thumb">
            <img src="${escapeHtml(photo.url)}" alt="${escapeHtml(hideTitle ? photo.date || album.label : photo.title)}" loading="lazy" />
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
  state.renderedCount = end;
  updateInfiniteSentinel(end < photos.length || ctx.hasMoreForChannel("photos"));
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
