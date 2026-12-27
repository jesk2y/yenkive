import {
  COLLECTION_NAME,
  assignDateRouteSlugs,
  escapeHtml,
  formatDate,
  formatMusicLabel,
  getNaruClient,
  initInteractionGuards,
  isSystemDoc,
  loadSiteMenus,
  normalizePostDateSlug,
  readCachedMenus,
} from "../shared.js";
import { getKstDateParts } from "./home.js";

const WEEKDAY_NAMES_KO = [
  "일요일",
  "월요일",
  "화요일",
  "수요일",
  "목요일",
  "금요일",
  "토요일",
];

const PHOTO_CATEGORY_SET = new Set([
  "photo",
  "photos",
  "selfie",
  "portrait",
  "셀피",
  "포트레이트",
]);

const CHANNEL_META = {
  instagram: { label: "Instagram", iconUrl: "/assets/home/icon-instagram.png" },
  rednote: { label: "Rednote", iconUrl: "/assets/home/icon-rednote.png" },
  setlog: { label: "Setlog", iconUrl: "/assets/home/icon-setlog.png" },
  videos: { label: "Videos", iconUrl: "/assets/home/icon-youtube.png" },
  musics: { label: "Musics", iconUrl: "/assets/home/icon-soundcloud.png" },
};

const FETCH_PAGE_SIZE = 100;

/**
 * 'photo' 카테고리 문서인지 판별합니다. (달력 집계에서 제외 대상)
 */
export function isExcludedPhotoDoc(doc, menus = null) {
  if (!doc || isSystemDoc(doc)) return true;
  const d = doc.data || {};
  const ch = String(d.channel || "").trim().toLowerCase();
  const cat = String(d.category || "").trim().toLowerCase();
  const mediaType = String(d.mediaType || "").trim().toLowerCase();

  if (ch === "photos" || ch === "photo") return true;
  if (ch) return false;

  if (PHOTO_CATEGORY_SET.has(cat)) return true;
  const customPhotoMatches = (menus?.submenus?.photos || []).flatMap((sub) => [
    String(sub?.id || "").trim().toLowerCase(),
    String(sub?.label || "").trim().toLowerCase(),
  ]);
  if (cat && customPhotoMatches.includes(cat)) return true;

  return mediaType === "photo";
}

/**
 * 문서의 대표 채널 키를 정규화해 반환합니다.
 */
export function resolvePostChannel(doc) {
  const d = doc?.data || {};
  const ch = String(d.channel || "").trim().toLowerCase();
  const cat = String(d.category || "").trim().toLowerCase();
  const mediaType = String(d.mediaType || "").trim().toLowerCase();

  if (ch === "instagram" || cat === "instagram") return "instagram";
  if (ch === "rednote" || cat === "rednote") return "rednote";
  if (ch === "setlog" || cat === "setlog") return "setlog";
  if (
    ch === "videos" ||
    ["lives", "live", "mv", "etc", "라이브", "뮤비", "뮤직비디오", "기타"].includes(cat) ||
    mediaType === "video"
  ) {
    return "videos";
  }
  if (ch === "musics" || ["musics", "music", "음악"].includes(cat)) {
    return "musics";
  }
  return ch || cat || "post";
}

function isInstagramHighlightKind(igKind) {
  const kind = String(igKind || "").trim().toLowerCase();
  return kind === "highlight" || kind === "story" || kind.startsWith("highlight-");
}

function getSetlogItemKind(d = {}) {
  return d.setlogKind || (d.videoUrl ? "video" : d.images?.length ? "photo" : "text");
}

function getIgChannelItemKind(d = {}) {
  return d.igChannelKind || (d.videoUrl ? "video" : d.images?.length || d.coverUrl ? "photo" : "text");
}

function isLiveVideoCategory(d = {}) {
  const cat = String(d.category || "").trim().toLowerCase();
  return ["lives", "live", "라이브", "인스타 라이브", "틱톡 라이브"].includes(cat);
}

function sortDocsChronological(docs) {
  return docs.slice().sort((a, b) => {
    const ca = Date.parse(a?.createdAt || a?.data?.createdAt || 0) || 0;
    const cb = Date.parse(b?.createdAt || b?.data?.createdAt || 0) || 0;
    if (ca !== cb) return ca - cb;
    return String(a?.id || "").localeCompare(String(b?.id || ""));
  });
}

function buildVideoHref(doc) {
  const d = doc?.data || {};
  const cat = String(d.category || "").trim().toLowerCase();
  const isMv = cat === "mv" || cat === "music video" || cat === "뮤비" || cat === "뮤직비디오";
  const base = isMv ? "/videos/mv" : "/videos";
  return `${base}?item=${encodeURIComponent(doc.id)}`;
}

/**
 * 전체 문서 목록에서 photo 카테고리를 제외하고,
 * 유효한 date 필드가 있는 포스팅들을 날짜별(YYYY-MM-DD) 그룹핑/요약 규칙에 따라 변환합니다.
 */
export function buildCalendarEntries(docs, menus = null) {
  const seen = new Set();
  const validDocs = [];

  for (const doc of docs || []) {
    if (!doc || !doc.id || seen.has(doc.id)) continue;
    if (isExcludedPhotoDoc(doc, menus)) continue;
    const dateKey = normalizePostDateSlug(doc.data?.date);
    if (!dateKey) continue;
    seen.add(doc.id);
    validDocs.push({ doc, dateKey, channel: resolvePostChannel(doc) });
  }

  // Instagram 피드/릴스 및 Rednote의 날짜 기반 URL 슬러그 계산
  const igFeedStubs = assignDateRouteSlugs(
    validDocs
      .filter((x) => x.channel === "instagram" && (!x.doc.data?.igKind || x.doc.data?.igKind === "feed"))
      .map((x) => ({
        id: x.doc.id,
        rawDate: x.doc.data?.date || "",
        createdAt: x.doc.createdAt || x.doc.data?.createdAt || "",
      }))
  );
  const igFeedSlugMap = new Map(igFeedStubs.map((s) => [s.id, s.slug]));

  const igReelsStubs = assignDateRouteSlugs(
    validDocs
      .filter((x) => x.channel === "instagram" && x.doc.data?.igKind === "reels")
      .map((x) => ({
        id: x.doc.id,
        rawDate: x.doc.data?.date || "",
        createdAt: x.doc.createdAt || x.doc.data?.createdAt || "",
      }))
  );
  const igReelsSlugMap = new Map(igReelsStubs.map((s) => [s.id, s.slug]));

  const rednoteStubs = assignDateRouteSlugs(
    validDocs
      .filter((x) => x.channel === "rednote")
      .map((x) => ({
        id: x.doc.id,
        rawDate: x.doc.data?.date || "",
        createdAt: x.doc.createdAt || x.doc.data?.createdAt || "",
      }))
  );
  const rednoteSlugMap = new Map(rednoteStubs.map((s) => [s.id, s.slug]));

  // 날짜별 그룹 버킷
  const igPostGroups = new Map();
  const igStoryGroups = new Map();
  const igChannelGroups = new Map();
  const rednoteGroups = new Map();
  const setlogGroups = new Map();
  const entries = [];

  for (const { doc, dateKey, channel } of validDocs) {
    const d = doc.data || {};

    if (channel === "instagram") {
      if (d.igKind === "channel") {
        if (!igChannelGroups.has(dateKey)) igChannelGroups.set(dateKey, []);
        igChannelGroups.get(dateKey).push(doc);
      } else if (isInstagramHighlightKind(d.igKind)) {
        if (!igStoryGroups.has(dateKey)) igStoryGroups.set(dateKey, []);
        igStoryGroups.get(dateKey).push(doc);
      } else {
        if (!igPostGroups.has(dateKey)) igPostGroups.set(dateKey, []);
        igPostGroups.get(dateKey).push(doc);
      }
      continue;
    }

    if (channel === "rednote") {
      if (!rednoteGroups.has(dateKey)) rednoteGroups.set(dateKey, []);
      rednoteGroups.get(dateKey).push(doc);
      continue;
    }

    if (channel === "setlog") {
      if (!setlogGroups.has(dateKey)) setlogGroups.set(dateKey, []);
      setlogGroups.get(dateKey).push(doc);
      continue;
    }

    if (channel === "videos") {
      const meta = CHANNEL_META.videos;
      const title = isLiveVideoCategory(d)
        ? "new Instagram Live"
        : String(d.title || "").trim() || "Video";
      entries.push({
        id: doc.id,
        channel: "videos",
        channelLabel: meta.label,
        iconUrl: meta.iconUrl,
        dateKey,
        displayDate: formatDate(dateKey),
        title,
        summary: "",
        href: buildVideoHref(doc),
        createdAt: doc.createdAt || d.createdAt || "",
      });
      continue;
    }

    const meta = CHANNEL_META[channel] || { label: channel, iconUrl: "" };
    const title =
      channel === "musics"
        ? formatMusicLabel(d.musicArtist || d.artist, d.musicTitle || d.title) ||
          String(d.title || "").trim() ||
          "Music"
        : String(d.title || "").trim() || meta.label || channel;

    entries.push({
      id: doc.id,
      channel,
      channelLabel: meta.label,
      iconUrl: meta.iconUrl,
      dateKey,
      displayDate: formatDate(dateKey),
      title,
      summary: "",
      href: channel === "musics" ? "/musics" : `/${encodeURIComponent(channel)}`,
      createdAt: doc.createdAt || d.createdAt || "",
    });
  }

  // 1. Instagram Posts (날짜별 1카드)
  for (const [dateKey, groupDocs] of igPostGroups.entries()) {
    const ordered = sortDocsChronological(groupDocs);
    const first = ordered[0];
    const firstKind = first.data?.igKind;
    const href =
      firstKind === "reels"
        ? `/instagram/reels/${encodeURIComponent(igReelsSlugMap.get(first.id) || first.id)}`
        : `/instagram/${encodeURIComponent(igFeedSlugMap.get(first.id) || first.id)}`;
    const count = ordered.length;
    entries.push({
      id: `ig-post-${dateKey}`,
      channel: "instagram",
      channelLabel: CHANNEL_META.instagram.label,
      iconUrl: CHANNEL_META.instagram.iconUrl,
      dateKey,
      displayDate: formatDate(dateKey),
      title: "Instagram Post",
      summary: count === 1 ? "new post added" : `${count} new posts added`,
      href,
      createdAt: first.createdAt || first.data?.createdAt || "",
    });
  }

  // 2. Instagram Stories (날짜별 1카드)
  for (const [dateKey, groupDocs] of igStoryGroups.entries()) {
    const ordered = sortDocsChronological(groupDocs);
    const first = ordered[0];
    const count = ordered.length;
    entries.push({
      id: `ig-story-${dateKey}`,
      channel: "instagram",
      channelLabel: "Stories",
      iconUrl: CHANNEL_META.instagram.iconUrl,
      dateKey,
      displayDate: formatDate(dateKey),
      title: "Stories",
      summary: count === 1 ? "new story added" : `${count} new stories added`,
      href: `/instagram?storyDate=${encodeURIComponent(dateKey)}`,
      createdAt: first.createdAt || first.data?.createdAt || "",
    });
  }

  // 3. Instagram Broadcast Channel (날짜별 1카드)
  for (const [dateKey, groupDocs] of igChannelGroups.entries()) {
    const ordered = sortDocsChronological(groupDocs);
    const first = ordered[0];
    const firstKind = getIgChannelItemKind(first.data);
    const firstText = String(first.data?.description || first.data?.title || "").trim();
    const summary = firstKind === "photo" ? "[new photo]" : firstText;
    entries.push({
      id: `ig-channel-${dateKey}`,
      channel: "instagram",
      channelLabel: "Broadcast Channel",
      iconUrl: CHANNEL_META.instagram.iconUrl,
      dateKey,
      displayDate: formatDate(dateKey),
      title: `Message (${ordered.length})`,
      summary,
      href: `/instagram/channel?date=${encodeURIComponent(dateKey)}`,
      createdAt: first.createdAt || first.data?.createdAt || "",
    });
  }

  // 4. Rednote Posts (날짜별 1카드)
  for (const [dateKey, groupDocs] of rednoteGroups.entries()) {
    const ordered = sortDocsChronological(groupDocs);
    const first = ordered[0];
    const slug = rednoteSlugMap.get(first.id) || first.id;
    const count = ordered.length;
    entries.push({
      id: `rednote-${dateKey}`,
      channel: "rednote",
      channelLabel: CHANNEL_META.rednote.label,
      iconUrl: CHANNEL_META.rednote.iconUrl,
      dateKey,
      displayDate: formatDate(dateKey),
      title: "Rednote Post",
      summary: count === 1 ? "new post added" : `${count} new posts added`,
      href: `/rednote/${encodeURIComponent(slug)}`,
      createdAt: first.createdAt || first.data?.createdAt || "",
    });
  }

  // 5. Setlog (날짜별 1카드, 텍스트 말풍선 제외하고 영상만 카운트)
  for (const [dateKey, groupDocs] of setlogGroups.entries()) {
    const videoDocs = sortDocsChronological(
      groupDocs.filter((doc) => getSetlogItemKind(doc.data) === "video")
    );
    if (videoDocs.length === 0) continue;
    const first = videoDocs[0];
    const count = videoDocs.length;
    entries.push({
      id: `setlog-${dateKey}`,
      channel: "setlog",
      channelLabel: CHANNEL_META.setlog.label,
      iconUrl: CHANNEL_META.setlog.iconUrl,
      dateKey,
      displayDate: formatDate(dateKey),
      title: "Setlog",
      summary: count === 1 ? "new video added" : `${count} videos added`,
      href: `/setlog?date=${encodeURIComponent(dateKey)}`,
      createdAt: first.createdAt || first.data?.createdAt || "",
    });
  }

  // 최신순 정렬
  entries.sort((a, b) => {
    if (a.dateKey !== b.dateKey) return b.dateKey.localeCompare(a.dateKey);
    const ca = Date.parse(a.createdAt || 0) || 0;
    const cb = Date.parse(b.createdAt || 0) || 0;
    if (ca !== cb) return cb - ca;
    return String(b.id).localeCompare(String(a.id));
  });

  return entries;
}

/**
 * 일요일 시작(SUN..SAT) 월간 달력 셀 배열을 생성합니다.
 */
export function buildSundayCalendarGrid(year, month) {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = [];

  for (let i = 0; i < firstDow; i += 1) {
    cells.push({ day: null, dateKey: "", isWeekend: i === 0 || i === 6 });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const col = (firstDow + d - 1) % 7;
    const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({ day: d, dateKey, isWeekend: col === 0 || col === 6 });
  }
  while (cells.length % 7 !== 0) {
    const col = cells.length % 7;
    cells.push({ day: null, dateKey: "", isWeekend: col === 0 || col === 6 });
  }
  return cells;
}

function formatSelectedBannerText(dateKey) {
  const match = String(dateKey || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const weekday = WEEKDAY_NAMES_KO[dow] || "";
  return `${year}년 ${month}월 ${day}일 ${weekday}`;
}

async function fetchAllItems(naru) {
  const collection = naru.collection(COLLECTION_NAME);
  const allDocs = [];
  let after = null;
  let hasMore = true;
  let guard = 0;

  while (hasMore && guard < 100) {
    guard += 1;
    const page = await collection.list({
      size: FETCH_PAGE_SIZE,
      ...(after ? { after } : {}),
    });
    const docs = Array.isArray(page?.documents)
      ? page.documents
      : Array.isArray(page?.docs)
        ? page.docs
        : [];
    allDocs.push(...docs);
    after = page?.nextCursor || null;
    hasMore = Boolean(after);
  }
  return allDocs;
}

function createCalendarController() {
  const todayKst = getKstDateParts(new Date());
  const state = {
    year: todayKst.year,
    month: todayKst.month,
    selectedDateKey: todayKst.dateKey,
    todayDateKey: todayKst.dateKey,
    entriesByDate: new Map(),
    loading: true,
    error: "",
    pickerYear: todayKst.year,
    pickerMonth: todayKst.month,
  };

  const els = {
    prevBtn: document.getElementById("cal-prev-month"),
    nextBtn: document.getElementById("cal-next-month"),
    monthLabel: document.getElementById("cal-month-label"),
    monthPickerTrigger: document.getElementById("cal-month-picker-trigger"),
    daysGrid: document.getElementById("cal-days-grid"),
    selectedBanner: document.getElementById("cal-selected-date-label"),
    loadingState: document.getElementById("cal-loading-state"),
    postsList: document.getElementById("cal-posts-list"),
    pickerModal: document.getElementById("cal-picker-modal"),
    pickerCancel: document.getElementById("cal-picker-cancel"),
    pickerDone: document.getElementById("cal-picker-done"),
    pickerMonths: document.getElementById("cal-picker-months"),
    pickerYears: document.getElementById("cal-picker-years"),
  };

  function renderMonthHeader() {
    if (els.monthLabel) {
      els.monthLabel.textContent = `${state.year}년 ${state.month}월`;
    }
  }

  function renderDaysGrid() {
    if (!els.daysGrid) return;
    const cells = buildSundayCalendarGrid(state.year, state.month);
    els.daysGrid.innerHTML = cells
      .map((cell) => {
        if (cell.day === null) {
          return `<div class="cal-day-cell is-empty" aria-hidden="true"></div>`;
        }
        const isToday = cell.dateKey === state.todayDateKey;
        const isSelected = cell.dateKey === state.selectedDateKey;
        const hasPosts = (state.entriesByDate.get(cell.dateKey)?.length || 0) > 0;
        const cls = [
          "cal-day-cell",
          cell.isWeekend ? "is-weekend" : "",
          isToday ? "is-today" : "",
          isSelected ? "is-selected" : "",
          hasPosts ? "has-posts" : "",
        ]
          .filter(Boolean)
          .join(" ");

        return `
          <button
            type="button"
            class="${cls}"
            data-date-key="${escapeHtml(cell.dateKey)}"
            aria-label="${escapeHtml(cell.dateKey)}${hasPosts ? " (포스팅 있음)" : ""}"
            aria-pressed="${isSelected ? "true" : "false"}"
          >
            <span class="cal-day-num">${cell.day}</span>
            ${hasPosts ? `<span class="cal-day-dot" aria-hidden="true"></span>` : ""}
          </button>
        `;
      })
      .join("");
  }

  function renderSelectedPosts() {
    if (els.selectedBanner) {
      els.selectedBanner.textContent = formatSelectedBannerText(state.selectedDateKey);
    }
    if (els.loadingState) {
      els.loadingState.hidden = !state.loading;
    }
    if (!els.postsList) return;

    if (state.loading) {
      els.postsList.innerHTML = "";
      return;
    }
    if (state.error) {
      els.postsList.innerHTML = `<div class="cal-empty-day">${escapeHtml(state.error)}</div>`;
      return;
    }

    const items = state.entriesByDate.get(state.selectedDateKey) || [];
    if (items.length === 0) {
      els.postsList.innerHTML = "";
      return;
    }

    els.postsList.innerHTML = items
      .map((item) => {
        const iconHtml = item.iconUrl
          ? `<img class="cal-post-icon-img" src="${escapeHtml(item.iconUrl)}" alt="${escapeHtml(item.channelLabel)}" decoding="async" />`
          : `<span class="cal-post-icon-badge">${escapeHtml(item.channelLabel.slice(0, 2))}</span>`;

        return `
          <a href="${escapeHtml(item.href)}" class="cal-post-card">
            <span class="cal-post-icon-wrap" aria-hidden="true">${iconHtml}</span>
            <span class="cal-post-body">
              <span class="cal-post-head">
                <span class="cal-post-title">${escapeHtml(item.title)}</span>
                <span class="cal-post-date">${escapeHtml(item.displayDate)}</span>
              </span>
              <span class="cal-post-summary">${escapeHtml(item.summary)}</span>
            </span>
            <span class="cal-post-chevron" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <path d="M9 18l6-6-6-6" />
              </svg>
            </span>
          </a>
        `;
      })
      .join("");
  }

  function renderAll() {
    renderMonthHeader();
    renderDaysGrid();
    renderSelectedPosts();
  }

  function applyYearMonth(nextYear, nextMonth) {
    state.year = nextYear;
    state.month = nextMonth;

    const monthPrefix = `${nextYear}-${String(nextMonth).padStart(2, "0")}-`;
    if (state.todayDateKey.startsWith(monthPrefix)) {
      state.selectedDateKey = state.todayDateKey;
    } else {
      const monthDates = Array.from(state.entriesByDate.keys())
        .filter((k) => k.startsWith(monthPrefix))
        .sort();
      state.selectedDateKey = monthDates[0] || `${monthPrefix}01`;
    }
    renderAll();
  }

  function moveMonth(delta) {
    let nextMonth = state.month + delta;
    let nextYear = state.year;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    applyYearMonth(nextYear, nextMonth);
  }

  function getPickerYears() {
    const minYear = 2021;
    const maxYear = Math.max(minYear, todayKst.year);
    const years = [];
    for (let y = minYear; y <= maxYear; y += 1) {
      years.push(y);
    }
    return years;
  }

  function syncPickerActiveStyles() {
    els.pickerMonths?.querySelectorAll("[data-picker-month]").forEach((btn) => {
      const active = Number(btn.dataset.pickerMonth) === state.pickerMonth;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    els.pickerYears?.querySelectorAll("[data-picker-year]").forEach((btn) => {
      const active = Number(btn.dataset.pickerYear) === state.pickerYear;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
  }

  function scrollPickerColumnToIndex(colEl, index, behavior = "auto") {
    if (!colEl || index < 0) return;
    colEl.scrollTo({ top: index * 40, behavior });
  }

  function renderPickerWheels() {
    if (els.pickerMonths) {
      els.pickerMonths.innerHTML = Array.from({ length: 12 }, (_, idx) => {
        const m = idx + 1;
        const active = m === state.pickerMonth;
        return `<button type="button" class="cal-picker-item${active ? " is-active" : ""}" data-picker-month="${m}" role="option" aria-selected="${active ? "true" : "false"}">${m}월</button>`;
      }).join("");
    }
    const years = getPickerYears();
    if (els.pickerYears) {
      els.pickerYears.innerHTML = years
        .map((y) => {
          const active = y === state.pickerYear;
          return `<button type="button" class="cal-picker-item${active ? " is-active" : ""}" data-picker-year="${y}" role="option" aria-selected="${active ? "true" : "false"}">${y}년</button>`;
        })
        .join("");
    }
    return years;
  }

  function openMonthYearPicker() {
    if (!els.pickerModal) return;
    state.pickerYear = state.year;
    state.pickerMonth = state.month;
    const years = renderPickerWheels();
    els.pickerModal.hidden = false;
    els.monthPickerTrigger?.setAttribute("aria-expanded", "true");

    const monthIdx = state.pickerMonth - 1;
    const yearIdx = years.indexOf(state.pickerYear);
    requestAnimationFrame(() => {
      scrollPickerColumnToIndex(els.pickerMonths, monthIdx, "auto");
      scrollPickerColumnToIndex(els.pickerYears, yearIdx, "auto");
    });
  }

  function closeMonthYearPicker() {
    if (!els.pickerModal) return;
    els.pickerModal.hidden = true;
    els.monthPickerTrigger?.setAttribute("aria-expanded", "false");
  }

  function bindPickerWheelScroll(colEl, onIndexChange) {
    if (!colEl) return;
    let timer = null;
    let isPointerDown = false;
    let hasDragged = false;
    let startY = 0;
    let startScrollTop = 0;

    colEl.addEventListener(
      "scroll",
      () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          const idx = Math.round(colEl.scrollTop / 40);
          onIndexChange(idx);
        }, 60);
      },
      { passive: true }
    );

    colEl.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") return;
      isPointerDown = true;
      hasDragged = false;
      startY = e.clientY;
      startScrollTop = colEl.scrollTop;
      colEl.classList.add("is-dragging");
      colEl.setPointerCapture?.(e.pointerId);
    });

    colEl.addEventListener("pointermove", (e) => {
      if (!isPointerDown) return;
      const dy = e.clientY - startY;
      if (Math.abs(dy) > 4) {
        hasDragged = true;
      }
      if (hasDragged) {
        colEl.scrollTop = startScrollTop - dy;
      }
    });

    const endDrag = (e) => {
      if (!isPointerDown) return;
      isPointerDown = false;
      colEl.classList.remove("is-dragging");
      if (e?.pointerId !== undefined) {
        try {
          colEl.releasePointerCapture?.(e.pointerId);
        } catch {
          // ignore
        }
      }
      if (hasDragged) {
        const idx = Math.round(colEl.scrollTop / 40);
        onIndexChange(idx);
        scrollPickerColumnToIndex(colEl, idx, "smooth");
        colEl.dataset.suppressClick = "1";
        setTimeout(() => {
          delete colEl.dataset.suppressClick;
        }, 80);
      }
    };

    colEl.addEventListener("pointerup", endDrag);
    colEl.addEventListener("pointercancel", endDrag);
  }

  function bindEvents() {
    els.prevBtn?.addEventListener("click", () => moveMonth(-1));
    els.nextBtn?.addEventListener("click", () => moveMonth(1));
    els.monthPickerTrigger?.addEventListener("click", openMonthYearPicker);
    els.pickerCancel?.addEventListener("click", closeMonthYearPicker);
    els.pickerDone?.addEventListener("click", () => {
      applyYearMonth(state.pickerYear, state.pickerMonth);
      closeMonthYearPicker();
    });
    els.pickerModal?.addEventListener("click", (e) => {
      if (e.target === els.pickerModal) {
        closeMonthYearPicker();
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && els.pickerModal && !els.pickerModal.hidden) {
        closeMonthYearPicker();
      }
    });
    els.pickerMonths?.addEventListener("click", (e) => {
      if (els.pickerMonths.dataset.suppressClick) return;
      const btn = e.target.closest("[data-picker-month]");
      if (!btn) return;
      const m = Number(btn.dataset.pickerMonth);
      if (!Number.isFinite(m)) return;
      state.pickerMonth = m;
      syncPickerActiveStyles();
      scrollPickerColumnToIndex(els.pickerMonths, m - 1, "smooth");
    });
    els.pickerYears?.addEventListener("click", (e) => {
      if (els.pickerYears.dataset.suppressClick) return;
      const btn = e.target.closest("[data-picker-year]");
      if (!btn) return;
      const y = Number(btn.dataset.pickerYear);
      if (!Number.isFinite(y)) return;
      state.pickerYear = y;
      syncPickerActiveStyles();
      const idx = Array.from(els.pickerYears.querySelectorAll("[data-picker-year]")).indexOf(btn);
      scrollPickerColumnToIndex(els.pickerYears, idx, "smooth");
    });
    bindPickerWheelScroll(els.pickerMonths, (idx) => {
      const clamped = Math.max(0, Math.min(11, idx));
      state.pickerMonth = clamped + 1;
      syncPickerActiveStyles();
    });
    bindPickerWheelScroll(els.pickerYears, (idx) => {
      const btns = els.pickerYears?.querySelectorAll("[data-picker-year]");
      if (!btns?.length) return;
      const clamped = Math.max(0, Math.min(btns.length - 1, idx));
      const y = Number(btns[clamped]?.dataset?.pickerYear);
      if (Number.isFinite(y)) {
        state.pickerYear = y;
        syncPickerActiveStyles();
      }
    });
    els.daysGrid?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-date-key]");
      if (!btn) return;
      const dateKey = btn.dataset.dateKey;
      if (!dateKey || dateKey === state.selectedDateKey) return;
      state.selectedDateKey = dateKey;
      renderDaysGrid();
      renderSelectedPosts();
    });
  }

  async function init() {
    initInteractionGuards();
    bindEvents();
    renderAll();

    try {
      const naru = await getNaruClient();
      const [menus, docs] = await Promise.all([
        loadSiteMenus(naru).catch(() => readCachedMenus()),
        fetchAllItems(naru),
      ]);
      const entries = buildCalendarEntries(docs, menus);
      const map = new Map();
      for (const entry of entries) {
        if (!map.has(entry.dateKey)) map.set(entry.dateKey, []);
        map.get(entry.dateKey).push(entry);
      }
      state.entriesByDate = map;
      state.loading = false;
    } catch (err) {
      state.loading = false;
      state.error = err?.message || "데이터를 불러오지 못했습니다.";
    }
    renderAll();
  }

  return { init };
}

if (typeof document !== "undefined" && document.body?.dataset?.page === "calendar") {
  createCalendarController().init();
}
