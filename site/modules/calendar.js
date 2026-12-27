import {
  COLLECTION_NAME,
  escapeHtml,
  getNaruClient,
  initInteractionGuards,
  loadSiteMenus,
  readCachedMenus,
} from "../shared.js";
import { getKstDateParts } from "./home.js";
import {
  buildCalendarEntries,
  buildSundayCalendarGrid,
  isExcludedPhotoDoc,
  resolvePostChannel,
} from "./calendar-data.js";

export {
  buildCalendarEntries,
  buildSundayCalendarGrid,
  isExcludedPhotoDoc,
  resolvePostChannel,
};

const WEEKDAY_NAMES_KO = [
  "일요일",
  "월요일",
  "화요일",
  "수요일",
  "목요일",
  "금요일",
  "토요일",
];

const FETCH_PAGE_SIZE = 100;
const PICKER_ITEM_HEIGHT = 40;
const MIN_PICKER_YEAR = 2021;

function formatSelectedBannerText(dateKey) {
  const match = String(dateKey || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${year}년 ${month}월 ${day}일 ${WEEKDAY_NAMES_KO[dow] || ""}`;
}

async function fetchAllItems(naru) {
  const collection = naru.collection(COLLECTION_NAME);
  const allDocs = [];
  let after = null;
  let guard = 0;

  while (guard < 100) {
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
    if (!after) break;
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
    pickerBuilt: false,
  };

  const els = {
    todayBtn: document.getElementById("cal-today-btn"),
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

  const pickerYears = [];
  for (let y = MIN_PICKER_YEAR; y <= Math.max(MIN_PICKER_YEAR, todayKst.year); y += 1) {
    pickerYears.push(y);
  }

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

  /**
   * 같은 월 내에서 날짜를 클릭할 때 그리드 전체를 재렌더링하지 않고 선택 클래스만 부분 갱신합니다.
   */
  function updateSelectedDayCell(prevDateKey, nextDateKey) {
    if (!els.daysGrid) return;
    const prevBtn = prevDateKey
      ? els.daysGrid.querySelector(`[data-date-key="${CSS.escape(prevDateKey)}"]`)
      : null;
    if (prevBtn) {
      prevBtn.classList.remove("is-selected");
      prevBtn.setAttribute("aria-pressed", "false");
    }
    const nextBtn = nextDateKey
      ? els.daysGrid.querySelector(`[data-date-key="${CSS.escape(nextDateKey)}"]`)
      : null;
    if (nextBtn) {
      nextBtn.classList.add("is-selected");
      nextBtn.setAttribute("aria-pressed", "true");
    }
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
      els.postsList.innerHTML = `<div class="cal-error-day">${escapeHtml(state.error)}</div>`;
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
    colEl.scrollTo({ top: index * PICKER_ITEM_HEIGHT, behavior });
  }

  function ensurePickerWheelsBuilt() {
    if (state.pickerBuilt) return;
    state.pickerBuilt = true;
    if (els.pickerMonths) {
      els.pickerMonths.innerHTML = Array.from({ length: 12 }, (_, idx) => {
        const m = idx + 1;
        return `<button type="button" class="cal-picker-item" data-picker-month="${m}" role="option" aria-selected="false">${m}월</button>`;
      }).join("");
    }
    if (els.pickerYears) {
      els.pickerYears.innerHTML = pickerYears
        .map(
          (y) =>
            `<button type="button" class="cal-picker-item" data-picker-year="${y}" role="option" aria-selected="false">${y}년</button>`
        )
        .join("");
    }
  }

  function openMonthYearPicker() {
    if (!els.pickerModal) return;
    state.pickerYear = state.year;
    state.pickerMonth = state.month;
    ensurePickerWheelsBuilt();
    syncPickerActiveStyles();
    els.pickerModal.hidden = false;
    els.monthPickerTrigger?.setAttribute("aria-expanded", "true");

    const monthIdx = state.pickerMonth - 1;
    const yearIdx = pickerYears.indexOf(state.pickerYear);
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
    let scrollRaf = null;
    let isPointerDown = false;
    let hasDragged = false;
    let startY = 0;
    let startScrollTop = 0;

    colEl.addEventListener(
      "scroll",
      () => {
        if (scrollRaf !== null) return;
        scrollRaf = requestAnimationFrame(() => {
          scrollRaf = null;
          onIndexChange(Math.round(colEl.scrollTop / PICKER_ITEM_HEIGHT));
        });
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
      if (Math.abs(dy) > 4) hasDragged = true;
      if (hasDragged) colEl.scrollTop = startScrollTop - dy;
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
        const idx = Math.round(colEl.scrollTop / PICKER_ITEM_HEIGHT);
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

  function goToToday() {
    const freshToday = getKstDateParts(new Date());
    state.todayDateKey = freshToday.dateKey;
    const sameMonth = state.year === freshToday.year && state.month === freshToday.month;
    if (sameMonth) {
      if (state.selectedDateKey === freshToday.dateKey) return;
      const prevDateKey = state.selectedDateKey;
      state.selectedDateKey = freshToday.dateKey;
      updateSelectedDayCell(prevDateKey, freshToday.dateKey);
      renderSelectedPosts();
      return;
    }
    state.year = freshToday.year;
    state.month = freshToday.month;
    state.selectedDateKey = freshToday.dateKey;
    renderAll();
  }

  function bindEvents() {
    els.todayBtn?.addEventListener("click", goToToday);
    els.prevBtn?.addEventListener("click", () => moveMonth(-1));
    els.nextBtn?.addEventListener("click", () => moveMonth(1));
    els.monthPickerTrigger?.addEventListener("click", openMonthYearPicker);
    els.pickerCancel?.addEventListener("click", closeMonthYearPicker);
    els.pickerDone?.addEventListener("click", () => {
      applyYearMonth(state.pickerYear, state.pickerMonth);
      closeMonthYearPicker();
    });
    els.pickerModal?.addEventListener("click", (e) => {
      if (e.target === els.pickerModal) closeMonthYearPicker();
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
      scrollPickerColumnToIndex(els.pickerYears, pickerYears.indexOf(y), "smooth");
    });
    bindPickerWheelScroll(els.pickerMonths, (idx) => {
      state.pickerMonth = Math.max(0, Math.min(11, idx)) + 1;
      syncPickerActiveStyles();
    });
    bindPickerWheelScroll(els.pickerYears, (idx) => {
      if (!pickerYears.length) return;
      const clamped = Math.max(0, Math.min(pickerYears.length - 1, idx));
      state.pickerYear = pickerYears[clamped];
      syncPickerActiveStyles();
    });
    els.daysGrid?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-date-key]");
      if (!btn) return;
      const dateKey = btn.dataset.dateKey;
      if (!dateKey || dateKey === state.selectedDateKey) return;
      const prevDateKey = state.selectedDateKey;
      state.selectedDateKey = dateKey;
      updateSelectedDayCell(prevDateKey, dateKey);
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
