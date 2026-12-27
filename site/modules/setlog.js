import {
  escapeHtml,
  formatDate,
  isSafeHttpUrl,
  normalizePostDateSlug,
  resolveCoverImage,
} from "../shared.js";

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
    const dateKey = normalizePostDateSlug(d.date);
    if (!map.has(dateLabel)) {
      map.set(dateLabel, { id: `${idPrefix}-${dateLabel}`, dateLabel, dateKey, messages: [] });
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

export function sliceOlderChatLogRange(groups, prevLimit, nextLimit) {
  const totalCount = countChatLogMessages(groups);
  const clampedPrev = Math.min(totalCount, Math.max(0, Number(prevLimit) || 0));
  const clampedNext = Math.min(totalCount, Math.max(clampedPrev, Number(nextLimit) || 0));
  const startGlobal = Math.max(0, totalCount - clampedNext);
  const endGlobal = Math.max(0, totalCount - clampedPrev);
  if (startGlobal >= endGlobal) {
    return { olderGroups: [], totalCount, hasOlder: startGlobal > 0 };
  }

  let cursor = 0;
  const olderGroups = [];
  for (const g of groups) {
    const len = g.messages.length;
    const gStart = cursor;
    const gEnd = cursor + len;
    cursor = gEnd;

    if (gEnd <= startGlobal) continue;
    if (gStart >= endGlobal) break;

    const localStart = Math.max(0, startGlobal - gStart);
    const localEnd = Math.min(len, endGlobal - gStart);
    if (localStart < localEnd) {
      olderGroups.push({
        ...g,
        messages: g.messages.slice(localStart, localEnd),
      });
    }
  }

  return { olderGroups, totalCount, hasOlder: startGlobal > 0 };
}

function buildChatLogRowsHtml(group, { scope = "setlog", clipBadge = "0:02" } = {}) {
  const pinkAvatarHtml = `
    <span class="setlog-pink-avatar" aria-hidden="true">
      <img src="/assets/instagram-profile.jpg" alt="" decoding="async" />
    </span>
  `;

  return group.messages
    .map((msg) => {
      const idx = msg.origIdx;
      const msgKey = `${group.id}:${idx}`;
      const avatarSlot = `<div class="setlog-avatar-slot">${msg.showAvatar ? pinkAvatarHtml : ""}</div>`;

      if (msg.kind === "text") {
        return `
          <div class="setlog-msg-row" data-chatlog-msg="${escapeHtml(msgKey)}">
            ${avatarSlot}
            <div class="setlog-bubble">${escapeHtml(msg.text)}</div>
          </div>
        `;
      }
      if (msg.kind === "photo") {
        const replyClass = msg.isReply ? " is-reply" : "";
        return `
          <div class="setlog-msg-row" data-chatlog-msg="${escapeHtml(msgKey)}">
            ${avatarSlot}
            <div class="setlog-media-bubble photo${replyClass}" data-chatlog-scope="${escapeHtml(scope)}" data-setlog-photo="${escapeHtml(msgKey)}" tabindex="0" role="button">
              <img src="${escapeHtml(msg.url)}" alt="${escapeHtml(msg.title)}" decoding="async" />
            </div>
          </div>
        `;
      }

      const thumbHtml = msg.poster
        ? `<img src="${escapeHtml(msg.poster)}" alt="${escapeHtml(msg.title)}" decoding="async" />`
        : `<video src="${escapeHtml(msg.videoUrl)}#t=0.1" muted playsinline preload="metadata"></video>`;

      return `
        <div class="setlog-msg-row" data-chatlog-msg="${escapeHtml(msgKey)}">
          ${avatarSlot}
          <div class="setlog-media-bubble video" data-chatlog-scope="${escapeHtml(scope)}" data-setlog-video="${escapeHtml(msgKey)}" tabindex="0" role="button" aria-label="${escapeHtml(msg.title)} 영상 재생">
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
}

export function buildChatLogGroupsHtml(groups, { scope = "setlog", clipBadge = "0:02" } = {}) {
  return groups
    .map((group) => {
      const rowsHtml = buildChatLogRowsHtml(group, { scope, clipBadge });
      return `
        <div class="setlog-date-divider" data-chatlog-group="${escapeHtml(group.id)}">${escapeHtml(group.dateLabel)}</div>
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
export function computeVisibleCountForDate(groups, targetDateKey, defaultPageSize = DEFAULT_PAGE_SIZE) {
  const targetKey = normalizePostDateSlug(targetDateKey);
  if (!targetKey || !Array.isArray(groups) || groups.length === 0) {
    return defaultPageSize;
  }
  const idx = groups.findIndex(
    (g) => (g?.dateKey || normalizePostDateSlug(g?.dateLabel)) === targetKey
  );
  if (idx === -1) return defaultPageSize;

  let needed = 0;
  for (let i = idx; i < groups.length; i += 1) {
    needed += groups[i]?.messages?.length || 0;
  }
  return Math.max(defaultPageSize, needed);
}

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
  targetDateKey = "",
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

  const normalizedTargetDate = normalizePostDateSlug(targetDateKey);
  const prevVisibleCount = Number(stateRef.visibleCount) || pageSize;
  if (!append) {
    stateRef.visibleCount = computeVisibleCountForDate(
      allGroups,
      normalizedTargetDate,
      pageSize
    );
  }

  const prependOlderMessages = (olderGroups, totalCountAfter) => {
    if (!scrollEl || !olderGroups.length) return;

    const anchorEl =
      typeof containerEl.querySelector === "function"
        ? containerEl.querySelector("[data-chatlog-msg]")
        : null;
    const prevAnchorTop =
      anchorEl && typeof anchorEl.getBoundingClientRect === "function"
        ? anchorEl.getBoundingClientRect().top
        : null;
    const prevScrollHeight = scrollEl.scrollHeight;
    const prevScrollTop = scrollEl.scrollTop;

    const firstDivider =
      typeof containerEl.querySelector === "function"
        ? containerEl.querySelector(".setlog-date-divider[data-chatlog-group]")
        : null;
    const firstGroupId = firstDivider?.dataset?.chatlogGroup || "";
    const lastOlder = olderGroups[olderGroups.length - 1];

    if (firstDivider && lastOlder && lastOlder.id === firstGroupId) {
      const sameDayHtml = buildChatLogRowsHtml(lastOlder, { scope, clipBadge });
      if (sameDayHtml && typeof firstDivider.insertAdjacentHTML === "function") {
        firstDivider.insertAdjacentHTML("afterend", sameDayHtml);
      }
      const earlierGroups = olderGroups.slice(0, -1);
      if (earlierGroups.length > 0 && typeof containerEl.insertAdjacentHTML === "function") {
        containerEl.insertAdjacentHTML(
          "afterbegin",
          buildChatLogGroupsHtml(earlierGroups, { scope, clipBadge })
        );
      }
    } else if (typeof containerEl.insertAdjacentHTML === "function") {
      containerEl.insertAdjacentHTML(
        "afterbegin",
        buildChatLogGroupsHtml(olderGroups, { scope, clipBadge })
      );
    } else {
      const { visibleGroups } = sliceRecentChatLogGroups(allGroups, stateRef.visibleCount);
      containerEl.innerHTML = buildChatLogGroupsHtml(visibleGroups, { scope, clipBadge });
    }

    onCountChange?.(Math.min(totalCountAfter, stateRef.visibleCount));

    let nextScrollTop = null;
    if (anchorEl && prevAnchorTop !== null && typeof anchorEl.getBoundingClientRect === "function") {
      const delta = anchorEl.getBoundingClientRect().top - prevAnchorTop;
      if (Number.isFinite(delta) && delta > 0) {
        nextScrollTop = prevScrollTop + delta;
      }
    }
    if (nextScrollTop === null) {
      const heightDelta = scrollEl.scrollHeight - prevScrollHeight;
      if (heightDelta > 0) {
        nextScrollTop = prevScrollTop + heightDelta;
      }
    }

    if (nextScrollTop !== null) {
      const isCoarsePointer =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(pointer: coarse)").matches;
      if (isCoarsePointer && scrollEl.style) {
        // 모바일(iOS/Android) 관성 스크롤이 보정된 scrollTop을 0으로 덮어쓰는 현상 방지
        const prevOverflowY = scrollEl.style.overflowY;
        scrollEl.style.overflowY = "hidden";
        scrollEl.scrollTop = nextScrollTop;
        void scrollEl.offsetHeight;
        scrollEl.style.overflowY = prevOverflowY;
      } else {
        scrollEl.scrollTop = nextScrollTop;
      }
    }
  };

  if (append && scrollEl) {
    const { olderGroups, totalCount } = sliceOlderChatLogRange(
      allGroups,
      prevVisibleCount,
      stateRef.visibleCount
    );
    prependOlderMessages(olderGroups, totalCount);
    return;
  }

  const { visibleGroups, totalCount } = sliceRecentChatLogGroups(
    allGroups,
    stateRef.visibleCount
  );
  const rowsHtml = buildChatLogGroupsHtml(visibleGroups, { scope, clipBadge });

  detachChatLogScroll();

  const targetGroup =
    !append && normalizedTargetDate
      ? visibleGroups.find(
          (g) => (g?.dateKey || normalizePostDateSlug(g?.dateLabel)) === normalizedTargetDate
        )
      : null;
  const hasTargetFocus = Boolean(targetGroup && targetGroup.messages?.length > 0);

  let autoPinBottom = !hasTargetFocus;
  let isLoadingOlder = false;
  let cooldownTimer = null;
  let scrollListenerAttached = false;
  let scrollRafId = null;
  let focusTimer = null;
  let cachedTotalCount = totalCount;
  let lastScrollTop = Number.POSITIVE_INFINITY;

  const focusTargetBubble = () => {
    if (cancelled || !hasTargetFocus || !containerEl?.querySelector) return;
    const firstMsg = targetGroup.messages[0];
    const msgKey = `${targetGroup.id}:${firstMsg.origIdx}`;
    const selector = `[data-chatlog-msg="${typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(msgKey) : msgKey}"]`;
    const rowEl = containerEl.querySelector(selector);
    if (!rowEl) return;
    const bubbleEl = rowEl.querySelector(".setlog-bubble, .setlog-media-bubble") || rowEl;
    bubbleEl.scrollIntoView?.({ block: "center", behavior: "auto" });
    bubbleEl.classList?.remove("is-chatlog-focus");
    void bubbleEl.offsetWidth;
    bubbleEl.classList?.add("is-chatlog-focus");
    if (focusTimer) clearTimeout(focusTimer);
    focusTimer = setTimeout(() => {
      focusTimer = null;
      bubbleEl.classList?.remove("is-chatlog-focus");
    }, 2400);
  };

  const processScrollFrame = () => {
    scrollRafId = null;
    if (!scrollEl || !isActiveView()) {
      detachChatLogScroll();
      return;
    }

    const currentTop = scrollEl.scrollTop;
    const distFromBottom =
      scrollEl.scrollHeight - (currentTop + scrollEl.clientHeight);
    if (distFromBottom > 40) {
      autoPinBottom = false;
    }

    const scrollingUp = currentTop <= lastScrollTop;
    lastScrollTop = currentTop;

    if (
      !autoPinBottom &&
      !isLoadingOlder &&
      scrollingUp &&
      currentTop < 120 &&
      stateRef.visibleCount < cachedTotalCount
    ) {
      const freshGroups = getGroups();
      cachedTotalCount = countChatLogMessages(freshGroups);
      if (stateRef.visibleCount >= cachedTotalCount) return;

      isLoadingOlder = true;
      const beforeLimit = stateRef.visibleCount;
      const nextLimit = Math.min(cachedTotalCount, beforeLimit + pageSize);
      stateRef.visibleCount = nextLimit;
      const { olderGroups, totalCount: totalAfter } = sliceOlderChatLogRange(
        freshGroups,
        beforeLimit,
        nextLimit
      );
      cachedTotalCount = totalAfter;
      prependOlderMessages(olderGroups, totalAfter);
      lastScrollTop = scrollEl.scrollTop;

      if (cooldownTimer) clearTimeout(cooldownTimer);
      cooldownTimer = setTimeout(() => {
        cooldownTimer = null;
        isLoadingOlder = false;
        if (scrollEl) lastScrollTop = scrollEl.scrollTop;
      }, 280);
    }
  };

  const handleScroll = () => {
    if (scrollRafId !== null) return;
    if (typeof requestAnimationFrame === "function") {
      scrollRafId = requestAnimationFrame(processScrollFrame);
    } else {
      processScrollFrame();
    }
  };

  let cancelled = false;
  const scrollToBottom = () => {
    if (cancelled || !autoPinBottom || !scrollEl || !isActiveView()) return;
    scrollEl.scrollTop = scrollEl.scrollHeight;
    lastScrollTop = scrollEl.scrollTop;
  };

  activeScrollCleanup = () => {
    cancelled = true;
    if (scrollRafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(scrollRafId);
      scrollRafId = null;
    }
    if (cooldownTimer) {
      clearTimeout(cooldownTimer);
      cooldownTimer = null;
    }
    if (focusTimer) {
      clearTimeout(focusTimer);
      focusTimer = null;
    }
    if (containerEl?.style) containerEl.style.visibility = "";
    scrollEl?.removeEventListener?.("scroll", handleScroll);
  };

  // 말풍선 위치가 스크롤/이미지 로드로 흔들리지 않도록 숨김 상태에서 먼저 배치하고 고정 위치 확정 후 공개
  const canDeferReveal =
    typeof requestAnimationFrame === "function" &&
    typeof containerEl.querySelectorAll === "function" &&
    Boolean(containerEl.style);

  if (canDeferReveal) {
    containerEl.style.visibility = "hidden";
  }

  containerEl.innerHTML = rowsHtml;
  onCountChange?.(Math.min(totalCount, stateRef.visibleCount));
  scrollToBottom();

  if (!canDeferReveal) {
    if (hasTargetFocus) focusTargetBubble();
    return Promise.resolve();
  }

  const mediaEls = Array.from(containerEl.querySelectorAll("img, video"));
  const waitForMedia = mediaEls.map(
    (media) =>
      new Promise((resolve) => {
        if (media.tagName === "IMG") {
          media.loading = "eager";
          if (media.complete) {
            if (typeof media.decode === "function") {
              media.decode().then(resolve, resolve);
            } else {
              resolve();
            }
            return;
          }
          const done = () => {
            if (typeof media.decode === "function") {
              media.decode().then(resolve, resolve);
            } else {
              resolve();
            }
          };
          media.addEventListener("load", done, { once: true });
          media.addEventListener("error", resolve, { once: true });
        } else {
          if (media.readyState >= 1) {
            resolve();
            return;
          }
          media.addEventListener("loadedmetadata", resolve, { once: true });
          media.addEventListener("error", resolve, { once: true });
        }
      })
  );

  const maxWaitPromise = new Promise((resolve) => setTimeout(resolve, 1400));

  const readyPromise = Promise.race([Promise.all(waitForMedia), maxWaitPromise]).then(
    () =>
      new Promise((resolve) => {
        if (cancelled || !isActiveView()) {
          resolve();
          return;
        }
        scrollToBottom();
        requestAnimationFrame(() => {
          if (cancelled || !isActiveView()) {
            resolve();
            return;
          }
          scrollToBottom();
          containerEl.style.visibility = "";
          if (hasTargetFocus) {
            focusTargetBubble();
          }
          if (!scrollListenerAttached) {
            scrollListenerAttached = true;
            scrollEl?.removeEventListener?.("scroll", handleScroll);
            scrollEl?.addEventListener("scroll", handleScroll, { passive: true });
          }
          resolve();
        });
      })
  );

  mediaEls.forEach((media) => {
    media.addEventListener("load", scrollToBottom, { once: true });
    media.addEventListener("loadedmetadata", scrollToBottom, { once: true });
  });

  return readyPromise;
}

export function renderSetlogView(ctx, { append = false } = {}) {
  const { state, els, updateInfiniteSentinel, PAGE_SIZE } = ctx;
  updateInfiniteSentinel(false);

  if (!append) {
    els.grid.className = "setlog-view";
  }

  const targetDateKey =
    typeof window !== "undefined"
      ? normalizePostDateSlug(new URLSearchParams(window.location.search || "").get("date") || "")
      : "";

  return renderChatLogView({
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
    targetDateKey,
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
