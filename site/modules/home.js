import { escapeHtml } from "../shared.js";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS_KO = [
  "일요일",
  "월요일",
  "화요일",
  "수요일",
  "목요일",
  "금요일",
  "토요일",
];
const WEEKDAY_HEADERS = ["M", "T", "W", "T", "F", "S", "S"];

export const HOME_BG_ASSET_URLS = [
  "/assets/home/wallpaper-main.png",
  "/assets/home/wallpaper-dock.png",
];
export const HOME_LOAD_TIMEOUT_MS = 3500;

let midnightTimer = null;
let visibilityBound = false;
let lastRenderedDateKey = "";
let activeRefreshCallback = null;
let homeAssetsReady = false;
let activeHomeLoadToken = 0;

export function isHomeAssetsReady() {
  return homeAssetsReady;
}

export function resetHomeAssetsReady() {
  homeAssetsReady = false;
  activeHomeLoadToken += 1;
}

function buildHomeLoadingOverlayHtml() {
  return `
    <div class="home-loading-overlay" role="status" aria-live="polite" aria-label="홈 화면 불러오는 중">
      <div class="ios-spinner" aria-hidden="true">
        <span></span><span></span><span></span><span></span>
        <span></span><span></span><span></span><span></span>
        <span></span><span></span><span></span><span></span>
      </div>
    </div>
  `;
}

function waitForImgElement(img) {
  if (!img) return Promise.resolve();
  const decodeSafely = () =>
    typeof img.decode === "function" ? img.decode().catch(() => {}) : Promise.resolve();
  if (img.complete) {
    return img.naturalWidth > 0 ? decodeSafely() : Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    img.addEventListener?.("load", () => decodeSafely().finally(done), { once: true });
    img.addEventListener?.("error", done, { once: true });
  });
}

function preloadImageUrl(url, ImageCtor = typeof Image !== "undefined" ? Image : null) {
  if (!ImageCtor || !url) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const img = new ImageCtor();
    const finishWithDecode = () => {
      if (typeof img.decode === "function") {
        img.decode().then(done, done);
      } else {
        done();
      }
    };
    img.onload = finishWithDecode;
    img.onerror = done;
    img.src = url;
    if (img.complete && img.naturalWidth > 0) {
      finishWithDecode();
    }
  });
}

function waitForHomeFonts(fontsApi = typeof document !== "undefined" ? document.fonts : null) {
  if (!fontsApi) return Promise.resolve();
  const tasks = [];
  if (typeof fontsApi.load === "function") {
    tasks.push(fontsApi.load('400 16px "DungGeunMo"').catch(() => {}));
  }
  if (fontsApi.ready && typeof fontsApi.ready.then === "function") {
    tasks.push(fontsApi.ready.catch(() => {}));
  }
  return Promise.all(tasks);
}

export function waitForHomeAssetsReady(
  containerEl,
  {
    timeoutMs = HOME_LOAD_TIMEOUT_MS,
    bgUrls = HOME_BG_ASSET_URLS,
    ImageCtor = typeof Image !== "undefined" ? Image : null,
    fontsApi = typeof document !== "undefined" ? document.fonts : null,
  } = {}
) {
  const imgEls =
    containerEl && typeof containerEl.querySelectorAll === "function"
      ? Array.from(containerEl.querySelectorAll("img"))
      : [];

  const allReady = Promise.all([
    ...imgEls.map((img) => waitForImgElement(img)),
    ...bgUrls.map((url) => preloadImageUrl(url, ImageCtor)),
    waitForHomeFonts(fontsApi),
  ]);

  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return allReady.then(() => ({ timedOut: false }));
  }

  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ timedOut: true });
    }, timeoutMs);

    allReady.then(
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ timedOut: false });
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ timedOut: false });
      }
    );
  });
}

/**
 * 주어진 시각(기본: 현재 시각)을 한국 표준시(KST, UTC+9) 기준 연/월/일/요일로 변환합니다.
 */
export function getKstDateParts(now = new Date()) {
  const ts = now instanceof Date ? now.getTime() : Number(now);
  const kst = new Date((Number.isFinite(ts) ? ts : Date.now()) + KST_OFFSET_MS);
  const year = kst.getUTCFullYear();
  const month = kst.getUTCMonth() + 1;
  const day = kst.getUTCDate();
  const dayOfWeek = kst.getUTCDay(); // 0=Sun ... 6=Sat
  const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  return {
    year,
    month,
    day,
    dayOfWeek,
    weekdayKo: WEEKDAYS_KO[dayOfWeek],
    dateKey,
  };
}

/**
 * 한국 표준시(KST) 기준 다음 밤 자정(00:00:00)까지 남은 밀리초를 계산합니다.
 */
export function getMsUntilNextKstMidnight(now = new Date()) {
  const ts = now instanceof Date ? now.getTime() : Number(now);
  const baseMs = Number.isFinite(ts) ? ts : Date.now();
  const kstMs = baseMs + KST_OFFSET_MS;
  const elapsedToday = ((kstMs % DAY_MS) + DAY_MS) % DAY_MS;
  const remaining = DAY_MS - elapsedToday;
  return remaining + 120; // 자정 경계 미세 오차 방지용 120ms 여유
}

/**
 * 월요일 시작(M T W T F S S) 월간 달력 데이터를 생성합니다.
 */
export function buildMonthlyCalendarModel(year, month, todayDay) {
  const firstDayDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  const mondayStartOffset = (firstDayDow + 6) % 7; // Mon=0..Sun=6
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const cells = [];
  for (let i = 0; i < mondayStartOffset; i += 1) {
    cells.push({ day: null, isToday: false, isWeekend: i >= 5 });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const col = (mondayStartOffset + d - 1) % 7;
    cells.push({
      day: d,
      isToday: d === todayDay,
      isWeekend: col >= 5,
    });
  }
  while (cells.length % 7 !== 0) {
    const col = cells.length % 7;
    cells.push({ day: null, isToday: false, isWeekend: col >= 5 });
  }

  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }

  return { year, month, todayDay, weeks, weekCount: weeks.length };
}

export function buildHomeCalendarHtml(now = new Date()) {
  const kst = getKstDateParts(now);
  const cal = buildMonthlyCalendarModel(kst.year, kst.month, kst.day);

  const headersHtml = WEEKDAY_HEADERS.map(
    (label, idx) =>
      `<span class="home-cal-dow${idx >= 5 ? " is-weekend" : ""}">${label}</span>`
  ).join("");

  const cellsHtml = cal.weeks
    .flat()
    .map((cell) => {
      if (cell.day === null) {
        return `<span class="home-cal-day is-empty" aria-hidden="true"></span>`;
      }
      const cls = [
        "home-cal-day",
        cell.isWeekend ? "is-weekend" : "",
        cell.isToday ? "is-today" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `<span class="${cls}"${cell.isToday ? ' aria-current="date"' : ""}><span>${cell.day}</span></span>`;
    })
    .join("");

  return `
    <a
      href="/calendar"
      class="home-calendar-widget${cal.weekCount >= 6 ? " is-six-weeks" : ""}"
      data-kst-date="${escapeHtml(kst.dateKey)}"
      data-home-app="calendar"
      aria-label="${kst.year}년 ${kst.month}월 ${kst.day}일 ${kst.weekdayKo} 달력 열기"
    >
      <img
        class="home-calendar-frame-img"
        src="/assets/home/widget-calendar-frame.png"
        alt=""
        decoding="async"
        aria-hidden="true"
      />
      <div class="home-calendar-content">
        <div class="home-cal-header">
          <span class="home-cal-month">${kst.month}월</span>
          <span class="home-cal-weekday">${kst.weekdayKo}</span>
        </div>
        <div class="home-cal-body">
          <div class="home-cal-dow-row" aria-hidden="true">${headersHtml}</div>
          <div class="home-cal-days">${cellsHtml}</div>
        </div>
      </div>
    </a>
  `;
}

export function buildHomeScreenHtml({ isAdmin = false, now = new Date(), showLoader = false } = {}) {
  const adminHref = isAdmin ? "/admin" : "/login";

  return `
    <div class="home-os-screen">
      ${showLoader ? buildHomeLoadingOverlayHtml() : ""}
      <div class="home-os-main">
        <div class="home-widget-grid">
          ${buildHomeCalendarHtml(now)}

          <a href="/instagram" class="home-app-tile tile-instagram" data-home-app="instagram" aria-label="Instagram 페이지 열기">
            <img src="/assets/home/icon-instagram.png" alt="Instagram" decoding="async" draggable="false" />
          </a>

          <a href="/rednote" class="home-app-tile tile-rednote" data-home-app="rednote" aria-label="Rednote 샤오홍슈 페이지 열기">
            <img src="/assets/home/icon-rednote.png" alt="Rednote" decoding="async" draggable="false" />
          </a>

          <a href="/setlog" class="home-app-tile tile-setlog" data-home-app="setlog" aria-label="Setlog 페이지 열기">
            <img src="/assets/home/icon-setlog.png" alt="Setlog" decoding="async" draggable="false" />
          </a>

          <a href="/musics" class="home-app-tile tile-musics" data-home-app="musics" aria-label="Musics 사운드클라우드 페이지 열기">
            <img src="/assets/home/icon-soundcloud.png" alt="Musics" decoding="async" draggable="false" />
          </a>

          <a href="/videos" class="home-app-tile tile-videos" data-home-app="videos" aria-label="Videos 유튜브 페이지 열기">
            <img src="/assets/home/icon-youtube.png" alt="Videos" decoding="async" draggable="false" />
          </a>

          <a href="/photos" class="home-app-tile tile-photos" data-home-app="photos" aria-label="Photos 사진 페이지 열기">
            <img src="/assets/home/icon-photos.png" alt="Photos" decoding="async" draggable="false" />
          </a>

          <div class="home-photo-widget" aria-label="고양이 사진 위젯">
            <img src="/assets/home/widget-cat.png" alt="고양이" decoding="async" draggable="false" />
          </div>
        </div>
      </div>

      <footer class="home-os-dock" aria-label="하단 나비 도크">
        <span class="home-dock-item is-decor" aria-hidden="true">
          <img src="/assets/home/dock-butterfly-pink.png" alt="" decoding="async" draggable="false" />
        </span>
        <a href="${escapeHtml(adminHref)}" class="home-dock-item home-dock-admin" data-home-admin="1" aria-label="관리자 페이지">
          <img src="/assets/home/dock-butterfly-blue.png" alt="" decoding="async" draggable="false" />
        </a>
        <span class="home-dock-item is-decor" aria-hidden="true">
          <img src="/assets/home/dock-butterfly-yellow.png" alt="" decoding="async" draggable="false" />
        </span>
      </footer>
    </div>
  `;
}

export function stopHomeCalendarAutoRefresh() {
  activeHomeLoadToken += 1;
  if (midnightTimer) {
    clearTimeout(midnightTimer);
    midnightTimer = null;
  }
  activeRefreshCallback = null;
}

function scheduleNextKstMidnightRefresh(onTick) {
  if (midnightTimer) {
    clearTimeout(midnightTimer);
    midnightTimer = null;
  }
  const delay = getMsUntilNextKstMidnight(new Date());
  midnightTimer = setTimeout(() => {
    midnightTimer = null;
    onTick();
  }, delay);
}

function bindCalendarVisibilityGuard() {
  if (visibilityBound || typeof document === "undefined" || typeof window === "undefined") {
    return;
  }
  visibilityBound = true;
  const checkDateRollover = () => {
    if (document.visibilityState === "hidden" || !activeRefreshCallback) return;
    const currentKey = getKstDateParts(new Date()).dateKey;
    if (currentKey !== lastRenderedDateKey) {
      activeRefreshCallback();
    }
  };
  document.addEventListener("visibilitychange", checkDateRollover);
  window.addEventListener("focus", checkDateRollover);
}

export function renderHomeView(ctx) {
  const { state, els, updateInfiniteSentinel } = ctx;
  els.activeTagBar.hidden = true;
  els.emptyState.hidden = true;
  updateInfiniteSentinel(false);

  const now = new Date();
  lastRenderedDateKey = getKstDateParts(now).dateKey;

  const shouldShowLoader = !ctx.useUnifiedPageLoader && !homeAssetsReady;
  els.grid.className = "home-os-view";
  els.grid.innerHTML = buildHomeScreenHtml({
    isAdmin: Boolean(state.admin),
    now,
    showLoader: shouldShowLoader,
  });

  if (shouldShowLoader) {
    const loadToken = ++activeHomeLoadToken;
    const screenEl = els.grid?.querySelector?.(".home-os-screen") || els.grid;
    const overlayEl = els.grid?.querySelector?.(".home-loading-overlay") || null;

    waitForHomeAssetsReady(screenEl).then(() => {
      homeAssetsReady = true;
      if (loadToken !== activeHomeLoadToken || !overlayEl) return;

      const dismissOverlay = () => {
        if (loadToken !== activeHomeLoadToken) return;
        overlayEl.classList?.add("is-hidden");
        let removed = false;
        const removeEl = () => {
          if (removed) return;
          removed = true;
          overlayEl.remove?.();
        };
        overlayEl.addEventListener?.("transitionend", removeEl, { once: true });
        setTimeout(removeEl, 340);
      };

      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(dismissOverlay);
      } else {
        dismissOverlay();
      }
    });
  }

  bindCalendarVisibilityGuard();
  const refreshIfHome = () => {
    if (state.activeTab !== "home" || state.tag) {
      stopHomeCalendarAutoRefresh();
      return;
    }
    const freshNow = new Date();
    const freshKey = getKstDateParts(freshNow).dateKey;
    if (freshKey !== lastRenderedDateKey) {
      lastRenderedDateKey = freshKey;
      const existingCal = els.grid?.querySelector(".home-calendar-widget");
      if (existingCal) {
        existingCal.outerHTML = buildHomeCalendarHtml(freshNow);
      } else {
        els.grid.innerHTML = buildHomeScreenHtml({
          isAdmin: Boolean(state.admin),
          now: freshNow,
        });
      }
    }
    scheduleNextKstMidnightRefresh(refreshIfHome);
  };

  activeRefreshCallback = refreshIfHome;
  scheduleNextKstMidnightRefresh(refreshIfHome);
}

export const APP_OPEN_LOADING_MS = 300;

export function handleHomeInteraction(ctx, target, event = null) {
  const appLink = target.closest("[data-home-app]");
  if (!appLink) return false;

  // HTTP(S) 환경에서는 <a href="..."> 표준 브라우저 내비게이션을 그대로 사용
  // (새 탭 열기, 우클릭 링크 복사, 링크 미리보기, 일반 이동 모두 기본 동작)
  const hasHref = Boolean(appLink.getAttribute?.("href"));
  const isHttpEnv =
    typeof window !== "undefined" &&
    Boolean(window.location?.protocol) &&
    window.location.protocol !== "file:";
  if (hasHref && isHttpEnv) {
    return false;
  }

  event?.preventDefault?.();
  const appId = appLink.dataset.homeApp;
  if (appId === "instagram" || appId === "rednote" || appId === "setlog") {
    ctx.openHomeSnsApp(appId, { loadingMs: APP_OPEN_LOADING_MS });
    return true;
  }
  if (appId === "videos" || appId === "musics" || appId === "photos") {
    ctx.setActiveTab(appId, {
      shouldScroll: true,
      withLoading: true,
      loadingMs: APP_OPEN_LOADING_MS,
    });
    return true;
  }
  return false;
}
