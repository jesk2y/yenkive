import { escapeHtml, formatDate, isSafeHttpUrl, resolveCoverImage } from "../shared.js";

const DEFAULT_PAGE_SIZE = 10;

let activeScrollCleanup = null;

/**
 * 문서 목록을 날짜별 채팅 그룹으로 변환합니다. (과거 → 최신 오름차순)
 * Setlog 및 Instagram 🦋 채널이 공용으로 사용합니다.
 */
export function buildChatLogGroups(docs, { idPrefix = "sl", defaultDateLabel = "Setlog", defaultKindFn } = {}) {
  if (!Array.isArray(docs) || docs.length === 0) return [];

  const sorted = docs.slice().sort((a, b) => {
    const da = String(a.data?.date || "");
    const db = String(b.data?.date || "");
    if (da !== db) return da.localeCompare(db);

    const ca = Date.parse(a.createdAt || a.data?.createdAt || 0) || 0;
    const cb = Date.parse(b.createdAt || b.data?.createdAt || 0) || 0;
    if (ca !== cb) return ca - cb;
    return String(a.id || "").localeCompare(String(b.id || ""));
  });

  const map = new Map();
  for (const doc of sorted) {
    const d = doc.data || {};
    const dateLabel = formatDate(d.date) || defaultDateLabel;
    if (!map.has(dateLabel)) {
      map.set(dateLabel, { id: `${idPrefix}-${dateLabel}`, dateLabel, messages: [] });
    }
    const msgs = map.get(dateLabel).messages;
    const origIdx = msgs.length;

    const kind = defaultKindFn
      ? defaultKindFn(d)
      : d.setlogKind || (d.videoUrl ? "video" : d.images?.length ? "photo" : "text");
    const cover =
      (isSafeHttpUrl(d.thumbUrl) ? d.thumbUrl : "") ||
      resolveCoverImage(d);
    const fullPhotoUrl =
      (Array.isArray(d.images) && d.images.find(isSafeHttpUrl)) ||
      (isSafeHttpUrl(d.coverUrl) ? d.coverUrl : "") ||
      cover;

    if (kind === "video") {
      msgs.push({
        origIdx,
        kind: "video",
        title: d.title || "영상",
        date: dateLabel,
        poster: cover,
        videoUrl: d.videoUrl || "",
        caption: d.description || "",
        showAvatar: d.setlogShowAvatar !== false,
      });
    } else if (kind === "photo") {
      msgs.push({
        origIdx,
        kind: "photo",
        title: d.title || "Photo",
        date: d.date || "",
        url: cover || fullPhotoUrl,
        fullUrl: fullPhotoUrl || cover,
        caption: d.description || "",
        isReply: Boolean(d.setlogIsReply),
        showAvatar: d.setlogShowAvatar !== false,
      });
    } else {
      msgs.push({
        origIdx,
        kind: "text",
        text: d.description || d.title || "",
        showAvatar: d.setlogShowAvatar !== false,
      });
    }
  }

  return Array.from(map.values());
}

export function getSetlogGroups(items) {
  const docs = (items || []).filter((doc) => {
    const d = doc.data || {};
    return d.channel === "setlog" || String(d.category || "").toLowerCase() === "setlog";
  });
  return buildChatLogGroups(docs, { idPrefix: "sl", defaultDateLabel: "Setlog" });
}

export function countChatLogMessages(groups) {
  return (groups || []).reduce((acc, g) => acc + (g.messages?.length || 0), 0);
}

export function sliceRecentChatLogGroups(groups, limit) {
  const totalCount = countChatLogMessages(groups);
  const skipCount = Math.max(0, totalCount - limit);
  let skipped = 0;
  const sliced = [];

  for (const g of groups) {
    const len = g.messages.length;
    if (skipped + len <= skipCount) {
      skipped += len;
      continue;
    }
    const startIdx = Math.max(0, skipCount - skipped);
    skipped += startIdx;
    sliced.push({
      ...g,
      messages: g.messages.slice(startIdx),
    });
  }

  return { visibleGroups: sliced, totalCount, hasOlder: totalCount > limit };
}

export function buildChatLogGroupsHtml(groups, { scope = "setlog", clipBadge = "0:02" } = {}) {
  const pinkAvatarHtml = `
    <span class="setlog-pink-avatar" aria-hidden="true">
      <img src="/assets/instagram-profile.jpg" alt="" />
    </span>
  `;

  return groups
    .map((group) => {
      const rowsHtml = group.messages
        .map((msg) => {
          const idx = msg.origIdx;
          const avatarSlot = `<div class="setlog-avatar-slot">${msg.showAvatar ? pinkAvatarHtml : ""}</div>`;

          if (msg.kind === "text") {
            return `
              <div class="setlog-msg-row">
                ${avatarSlot}
                <div class="setlog-bubble">${escapeHtml(msg.text)}</div>
              </div>
            `;
          }
          if (msg.kind === "photo") {
            const replyClass = msg.isReply ? " is-reply" : "";
            return `
              <div class="setlog-msg-row">
                ${avatarSlot}
                <div class="setlog-media-bubble photo${replyClass}" data-chatlog-scope="${escapeHtml(scope)}" data-setlog-photo="${escapeHtml(group.id)}:${idx}" tabindex="0" role="button">
                  <img src="${escapeHtml(msg.url)}" alt="${escapeHtml(msg.title)}" loading="lazy" />
                </div>
              </div>
            `;
          }

          const thumbHtml = msg.poster
            ? `<img src="${escapeHtml(msg.poster)}" alt="${escapeHtml(msg.title)}" loading="lazy" />`
            : `<video src="${escapeHtml(msg.videoUrl)}#t=0.1" muted playsinline preload="metadata"></video>`;

          return `
            <div class="setlog-msg-row">
              ${avatarSlot}
              <div class="setlog-media-bubble video" data-chatlog-scope="${escapeHtml(scope)}" data-setlog-video="${escapeHtml(group.id)}:${idx}" tabindex="0" role="button" aria-label="${escapeHtml(msg.title)} 영상 재생">
                ${thumbHtml}
                <div class="setlog-video-play">
                  <span class="setlog-play-circle" aria-hidden="true">▶</span>
                </div>
                ${clipBadge ? `<span class="setlog-clip-badge">${escapeHtml(clipBadge)}</span>` : ""}
              </div>
            </div>
          `;
        })
        .join("");

      return `
        <div class="setlog-date-divider">${escapeHtml(group.dateLabel)}</div>
        ${rowsHtml}
      `;
    })
    .join("");
}

export function detachChatLogScroll() {
  if (typeof activeScrollCleanup === "function") {
    activeScrollCleanup();
    activeScrollCleanup = null;
  }
}

/**
 * 공용 채팅형 로그 렌더링 + 역방향 무한스크롤 컨트롤러
 * - 가장 최근 항목이 맨 아래에 위치하며 진입 시 맨 아래에서 시작
 * - 위로 스크롤 시 pageSize(10) 단위로 과거 기록을 불러오며 스크롤 위치 유지
 */
export function renderChatLogView({
  containerEl,
  scrollEl,
  getGroups,
  isActiveView,
  scope = "setlog",
  clipBadge = "0:02",
  emptyText = "아직 등록된 기록이 없습니다.",
  emptyEl = null,
  emptyDescEl = null,
  onCountChange = null,
  pageSize = DEFAULT_PAGE_SIZE,
  stateRef,
  append = false,
}) {
  const allGroups = getGroups();
  if (!append && allGroups.length === 0) {
    detachChatLogScroll();
    containerEl.innerHTML = "";
    if (emptyEl) {
      emptyEl.hidden = false;
      if (emptyDescEl) emptyDescEl.textContent = emptyText;
    } else {
      containerEl.innerHTML = `<div class="chatlog-empty">${escapeHtml(emptyText)}</div>`;
    }
    onCountChange?.(0);
    return;
  }

  if (emptyEl) emptyEl.hidden = true;

  if (!append) {
    stateRef.visibleCount = pageSize;
  }

  const { visibleGroups, totalCount } = sliceRecentChatLogGroups(
    allGroups,
    stateRef.visibleCount
  );
  const groupsHtml = buildChatLogGroupsHtml(visibleGroups, { scope, clipBadge });

  if (append && scrollEl) {
    const prevScrollHeight = scrollEl.scrollHeight;
    const prevScrollTop = scrollEl.scrollTop;

    containerEl.innerHTML = groupsHtml;
    onCountChange?.(Math.min(totalCount, stateRef.visibleCount));

    const newScrollHeight = scrollEl.scrollHeight;
    scrollEl.scrollTop = prevScrollTop + (newScrollHeight - prevScrollHeight);
    return;
  }

  detachChatLogScroll();
  containerEl.innerHTML = groupsHtml;
  onCountChange?.(Math.min(totalCount, stateRef.visibleCount));

  let autoPinBottom = true;
  let isLoadingOlder = false;

  const handleScroll = () => {
    if (!scrollEl || !isActiveView()) {
      detachChatLogScroll();
      return;
    }

    const distFromBottom =
      scrollEl.scrollHeight - (scrollEl.scrollTop + scrollEl.clientHeight);
    if (distFromBottom > 40) {
      autoPinBottom = false;
    }

    const currentTotal = countChatLogMessages(getGroups());
    if (
      !autoPinBottom &&
      !isLoadingOlder &&
      scrollEl.scrollTop < 120 &&
      stateRef.visibleCount < currentTotal
    ) {
      isLoadingOlder = true;
      stateRef.visibleCount += pageSize;
      renderChatLogView({
        containerEl,
        scrollEl,
        getGroups,
        isActiveView,
        scope,
        clipBadge,
        emptyText,
        emptyEl,
        emptyDescEl,
        onCountChange,
        pageSize,
        stateRef,
        append: true,
      });
      requestAnimationFrame(() => {
        isLoadingOlder = false;
      });
    }
  };

  const scrollToBottom = () => {
    if (!autoPinBottom || !scrollEl || !isActiveView()) return;
    scrollEl.scrollTop = scrollEl.scrollHeight;
  };

  activeScrollCleanup = () => {
    scrollEl?.removeEventListener("scroll", handleScroll);
  };

  requestAnimationFrame(() => {
    scrollToBottom();
    requestAnimationFrame(() => {
      scrollToBottom();
      scrollEl?.removeEventListener("scroll", handleScroll);
      scrollEl?.addEventListener("scroll", handleScroll, { passive: true });
    });
  });

  containerEl.querySelectorAll("img, video").forEach((media) => {
    media.addEventListener("load", scrollToBottom, { once: true });
    media.addEventListener("loadedmetadata", scrollToBottom, { once: true });
  });
}

export function renderSetlogView(ctx, { append = false } = {}) {
  const { state, els, updateInfiniteSentinel, PAGE_SIZE } = ctx;
  updateInfiniteSentinel(false);

  if (!append) {
    els.grid.className = "setlog-view";
  }

  renderChatLogView({
    containerEl: els.grid,
    scrollEl: els.waMain,
    getGroups: () => getSetlogGroups(ctx.getItemsForChannel("setlog")),
    isActiveView: () =>
      state.activeTab === "sns" && state.selectedSnsPlatform === "setlog",
    scope: "setlog",
    clipBadge: "0:02",
    emptyText: "아직 등록된 Setlog 기록이 없습니다.",
    emptyEl: els.emptyState,
    emptyDescEl: els.emptyDesc,
    onCountChange: (count) => {
      state.renderedCount = count;
    },
    pageSize: PAGE_SIZE,
    stateRef: state,
    append,
  });
}

export function handleChatLogInteraction(target, { getGroups, openShortClip, openLightbox, limitSec = 2 }) {
  const setlogVideo = target.closest("[data-setlog-video]");
  if (setlogVideo) {
    const [groupId, msgIdx] = setlogVideo.dataset.setlogVideo.split(":");
    const group = getGroups().find((g) => g.id === groupId);
    const msg = group?.messages?.[Number(msgIdx)];
    if (msg) {
      openShortClip({
        title: msg.title,
        sub: msg.date,
        videoUrl: msg.videoUrl,
        poster: msg.poster,
        caption: msg.caption,
        limitSec,
      });
    }
    return true;
  }

  const setlogPhoto = target.closest("[data-setlog-photo]");
  if (setlogPhoto) {
    const [groupId, msgIdx] = setlogPhoto.dataset.setlogPhoto.split(":");
    const group = getGroups().find((g) => g.id === groupId);
    const msg = group?.messages?.[Number(msgIdx)];
    if (msg) {
      openLightbox(
        [{ title: msg.title, date: msg.date, url: msg.url, fullUrl: msg.fullUrl || msg.url }],
        0
      );
    }
    return true;
  }

  return false;
}
