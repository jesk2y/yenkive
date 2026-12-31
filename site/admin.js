import { SITE_CONFIG } from "./config.js";
import {
  COLLECTION_NAME,
  escapeHtml,
  formatDate,
  generateItemId,
  getMenuIconSvg,
  getNaruClient,
  initInteractionGuards,
  isSafeHttpUrl,
  isSystemDoc,
  loadSiteMenus,
  readCachedMenus,
  resolveCoverImage,
  saveSiteMenus,
  slugifyMenuId,
} from "./shared.js";
import {
  bindMediaUploaderEvents,
  renderAllMediaPreviews,
} from "./admin-modules/media-uploader.js";
import {
  bindLyricsModalEvents,
  updateLyricsSyncSummary,
} from "./admin-modules/lyrics-modal.js";
import {
  addPhotoCategoryToMenus,
  buildPayloadForChannel,
  fetchYouTubeMeta,
  fillFormForEdit,
  getChannelMeta,
  getManageChannelTabs,
  inferManageChannelFromDoc,
  isInstagramHighlightDoc,
  refreshInstagramHighlightStats,
  removePhotoCategoryFromMenus,
  syncFormForChannel,
  updateHighlightLimitUI,
} from "./admin-modules/channel-forms.js";
import {
  createAdminNavController,
  parseAdminSnapshotFromSearch,
} from "./admin-modules/admin-nav.js";

const ADMIN_PAGE_SIZE = 20;

const state = {
  naru: null,
  admin: null,
  menus: readCachedMenus(),
  adminMode: "hub", // "hub" | "write" | "menus" | "manage"
  manageChannel: "photos",
  listRequestSeq: 0,
  items: [],
  listCursor: undefined,
  listHasMore: false,
  listLoading: false,
  selectedChannel: null,
  editingId: null,
  mediaItems: [], // [{ type: "image" | "video", url, thumbUrl, name, _file? }]
  uploadedImages: [],
  uploadedThumbs: [],
  uploadedVideo: null, // { url, name, posterUrl? }
  uploadedAudio: null, // { url, name }
  lyricsSyncData: [],
  ytMeta: null,
  highlightCounts: new Map(),
  lastPublishedUrl: "/",
  lastActionWasEdit: false,
};

const els = {
  siteTitle: document.getElementById("site-title"),
  pageTitle: document.getElementById("admin-page-title"),
  adminBackBtn: document.getElementById("admin-back-btn"),
  workspace: document.getElementById("admin-workspace"),
  pageLoadingOverlay: document.getElementById("page-loading-overlay"),
  banner: document.getElementById("admin-banner"),
  logoutBtn: document.getElementById("logout-btn"),
  hubView: document.getElementById("admin-hub-view"),
  writeView: document.getElementById("admin-write-view"),
  writeViewTitle: document.getElementById("write-view-title"),
  menusView: document.getElementById("admin-menus-view"),
  manageView: document.getElementById("admin-manage-view"),
  channelPickerPanel: document.getElementById("channel-picker-panel"),
  channelPickerGrid: document.getElementById("channel-picker-grid"),
  editorPanel: document.getElementById("editor-panel"),
  selectedChannelBadge: document.getElementById("selected-channel-badge"),
  changeChannelBtn: document.getElementById("change-channel-btn"),
  formHeading: document.getElementById("form-heading"),
  resetFormBtn: document.getElementById("reset-form-btn"),
  form: document.getElementById("item-form"),
  fieldEls: document.querySelectorAll("[data-field]"),
  igKind: document.getElementById("f-ig-kind"),
  igNewHighlightWrap: document.getElementById("ig-new-highlight-wrap"),
  igNewHighlight: document.getElementById("f-ig-new-highlight"),
  igChannelKind: document.getElementById("f-ig-channel-kind"),
  musicArtist: document.getElementById("f-music-artist"),
  musicTitle: document.getElementById("f-music-title"),
  setlogKind: document.getElementById("f-setlog-kind"),
  setlogAvatar: document.getElementById("f-setlog-avatar"),
  setlogAvatarLabel: document.getElementById("setlog-avatar-label"),
  setlogReply: document.getElementById("f-setlog-reply"),
  setlogReplyWrap: document.getElementById("setlog-reply-wrap"),
  photoAlbum: document.getElementById("f-photo-album"),
  photoAlbumNew: document.getElementById("f-photo-album-new"),
  photoAlbumAddBtn: document.getElementById("photo-album-add-btn"),
  photoAlbumDeleteBtn: document.getElementById("photo-album-delete-btn"),
  videoSection: document.getElementById("f-video-section"),
  customSub: document.getElementById("f-custom-sub"),
  videoSecret: document.getElementById("f-video-secret"),
  videoSecretPwWrap: document.getElementById("video-secret-pw-wrap"),
  videoSecretPw: document.getElementById("f-video-secret-pw"),
  title: document.getElementById("f-title"),
  lTitle: document.getElementById("l-title"),
  date: document.getElementById("f-date"),
  location: document.getElementById("f-location"),
  sourceName: document.getElementById("f-source-name"),
  lSourceName: document.getElementById("l-source-name"),
  dropzone: document.getElementById("dropzone"),
  dropzoneTitle: document.getElementById("dropzone-title"),
  fileInput: document.getElementById("file-input"),
  uploadStatus: document.getElementById("upload-status"),
  uploadedPreviews: document.getElementById("uploaded-previews"),
  lImageUpload: document.getElementById("l-image-upload"),
  videoDropzone: document.getElementById("video-dropzone"),
  videoFileInput: document.getElementById("video-file-input"),
  videoUploadStatus: document.getElementById("video-upload-status"),
  uploadedVideoPreview: document.getElementById("uploaded-video-preview"),
  lVideoUpload: document.getElementById("l-video-upload"),
  audioDropzone: document.getElementById("audio-dropzone"),
  audioFileInput: document.getElementById("audio-file-input"),
  audioUploadStatus: document.getElementById("audio-upload-status"),
  uploadedAudioPreview: document.getElementById("uploaded-audio-preview"),
  lAudioUpload: document.getElementById("l-audio-upload"),
  videoUrl: document.getElementById("f-video-url"),
  lVideoUrl: document.getElementById("l-video-url"),
  hVideoUrl: document.getElementById("h-video-url"),
  ytAutoPreview: document.getElementById("yt-auto-preview"),
  ytAutoThumbImg: document.getElementById("yt-auto-thumb-img"),
  ytAutoTitle: document.getElementById("yt-auto-title"),
  ytAutoSub: document.getElementById("yt-auto-sub"),
  openLyricsModalBtn: document.getElementById("open-lyrics-modal-btn"),
  lyricsSyncSummary: document.getElementById("lyrics-sync-summary"),
  lyricsEditorModal: document.getElementById("lyrics-editor-modal"),
  closeLyricsModalBtn: document.getElementById("close-lyrics-modal-btn"),
  lyricsStepRaw: document.getElementById("lyrics-step-raw"),
  lyricsRawTextarea: document.getElementById("lyrics-raw-textarea"),
  cancelLyricsRawBtn: document.getElementById("cancel-lyrics-raw-btn"),
  registerLyricsRawBtn: document.getElementById("register-lyrics-raw-btn"),
  lyricsStepSync: document.getElementById("lyrics-step-sync"),
  backToRawLyricsBtn: document.getElementById("back-to-raw-lyrics-btn"),
  modalAudioPreviewWrap: document.getElementById("modal-audio-preview-wrap"),
  lyricsBuilderList: document.getElementById("lyrics-builder-list"),
  lyricAddBtn: document.getElementById("lyric-add-row-btn"),
  applyLyricsSyncBtn: document.getElementById("apply-lyrics-sync-btn"),
  desc: document.getElementById("f-desc"),
  lDesc: document.getElementById("l-desc"),
  tags: document.getElementById("f-tags"),
  lTags: document.getElementById("l-tags"),
  saveBtn: document.getElementById("save-btn"),
  refreshBtn: document.getElementById("refresh-btn"),
  listCount: document.getElementById("list-count"),
  manageChannelTabs: document.getElementById("manage-channel-tabs"),
  adminList: document.getElementById("admin-list"),
  uploadDoneModal: document.getElementById("upload-done-modal"),
  uploadDoneGoBtn: document.getElementById("upload-done-go-btn"),
  uploadDoneContinueBtn: document.getElementById("upload-done-continue-btn"),
  adminListSentinel: document.getElementById("admin-list-sentinel"),
  tabMenuList: document.getElementById("tab-menu-list"),
  addTabForm: document.getElementById("add-tab-form"),
  newTabLabel: document.getElementById("new-tab-label"),
  newTabIcon: document.getElementById("new-tab-icon"),
  newTabTheme: document.getElementById("new-tab-theme"),
  submenuParentSelect: document.getElementById("submenu-parent-select"),
  submenuList: document.getElementById("submenu-list"),
  addSubmenuForm: document.getElementById("add-submenu-form"),
  newSubmenuLabel: document.getElementById("new-submenu-label"),
  newSubmenuAspectWrap: document.getElementById("new-submenu-aspect-wrap"),
  newSubmenuAspect: document.getElementById("new-submenu-aspect"),
  newSubmenuHideTitleWrap: document.getElementById("new-submenu-hide-title-wrap"),
  newSubmenuHideTitle: document.getElementById("new-submenu-hide-title"),
  adminTabbar: document.getElementById("admin-tabbar"),
};

function setBanner(html, type = "") {
  els.banner.innerHTML = html;
  els.banner.className = `notice-banner ${type}`.trim();
  els.banner.hidden = !html;
}

function hideBanner() {
  els.banner.hidden = true;
}

function setTodayIfEmpty() {
  if (!els.date.value) {
    els.date.value = new Date().toISOString().slice(0, 10);
  }
}

function scrollAdminToTop() {
  const mainScroller = document.querySelector(".wa-main");
  if (mainScroller) {
    mainScroller.scrollTo({ top: 0, behavior: "smooth" });
  }
}

const adminNav = createAdminNavController({
  onRestore: (snapshot) => {
    restoreAdminNavSnapshot(snapshot);
  },
});

const adminCtx = {
  state,
  els,
  setAdminMode,
  scrollAdminToTop,
  pushAdminNav: (snapshot) => adminNav.push(snapshot),
  onMediaListChanged: () => updateHighlightLimitUI(adminCtx),
};

async function restoreAdminNavSnapshot(snapshot) {
  const mode = snapshot?.mode || "hub";
  if (mode === "write") {
    if (snapshot?.editingId) {
      let target = null;
      if (state.naru) {
        try {
          target = await state.naru.collection(COLLECTION_NAME).get(snapshot.editingId, { noCache: true });
        } catch {
          target = null;
        }
      }
      if (!target) {
        target = state.items.find((it) => it.id === snapshot.editingId) || null;
      }
      if (target) {
        upsertLocalItem(target);
        await fillFormForEdit(adminCtx, target, { recordHistory: false });
        return;
      }
    }
    if (snapshot?.selectedChannel) {
      setAdminMode("write", { recordHistory: false });
      await selectChannel(snapshot.selectedChannel, { recordHistory: false });
      return;
    }
    resetToChannelPicker({ recordHistory: false });
    setAdminMode("write", { recordHistory: false });
    return;
  }
  if (mode === "manage" && snapshot?.manageChannel) {
    state.manageChannel = snapshot.manageChannel;
  }
  setAdminMode(mode, { recordHistory: false });
}

/* =========================================================
   Tabbar, Channel Picker & Menu Manager
   ========================================================= */
function renderAdminTabbar() {
  if (!els.adminTabbar) return;
  const tabs = state.menus?.tabs || [];
  els.adminTabbar.style.gridTemplateColumns = `repeat(${Math.max(1, tabs.length)}, minmax(0, 1fr))`;
  els.adminTabbar.innerHTML = tabs
    .map((tab) => {
      const href = tab.id === "home" ? "/" : `/${encodeURIComponent(tab.id)}`;
      return `
        <a href="${href}" class="tab-btn">
          <span class="tab-icon-pill" aria-hidden="true">${getMenuIconSvg(tab.icon)}</span>
          <span class="tab-label">${escapeHtml(tab.label)}</span>
        </a>
      `;
    })
    .join("");
}

function renderChannelPicker() {
  if (!els.channelPickerGrid) return;
  const cards = [];
  const snsSubs = state.menus?.submenus?.sns || [];
  const hasTab = (id) => (state.menus?.tabs || []).some((t) => t.id === id);

  if (hasTab("sns")) {
    if (snsSubs.some((s) => s.id === "instagram")) {
      cards.push(`
        <button type="button" class="channel-card" data-pick-channel="instagram">
          <span class="channel-card-icon ig" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="2" y="2" width="20" height="20" rx="5" />
              <circle cx="12" cy="12" r="4" />
              <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
            </svg>
          </span>
          <span class="channel-card-name">${escapeHtml(snsSubs.find((s) => s.id === "instagram")?.label || "Instagram")}</span>
        </button>
      `);
    }
    if (snsSubs.some((s) => s.id === "setlog")) {
      cards.push(`
        <button type="button" class="channel-card" data-pick-channel="setlog">
          <span class="channel-card-icon setlog" aria-hidden="true">
            <img src="/assets/setlog-icon.jpg" alt="" loading="lazy" decoding="async" />
          </span>
          <span class="channel-card-name">${escapeHtml(snsSubs.find((s) => s.id === "setlog")?.label || "Setlog")}</span>
        </button>
      `);
    }
    if (snsSubs.some((s) => s.id === "rednote")) {
      cards.push(`
        <button type="button" class="channel-card" data-pick-channel="rednote">
          <span class="channel-card-icon rednote" aria-hidden="true">小红书</span>
          <span class="channel-card-name">${escapeHtml(snsSubs.find((s) => s.id === "rednote")?.label || "Rednote")}</span>
        </button>
      `);
    }
  }

  (state.menus?.tabs || []).forEach((tab) => {
    if (tab.id === "home" || tab.id === "sns") return;
    const cls =
      tab.id === "photos"
        ? "photos"
        : tab.id === "videos"
          ? "videos"
          : tab.id === "musics"
            ? "musics"
            : "custom";
    cards.push(`
      <button type="button" class="channel-card" data-pick-channel="${escapeHtml(tab.id)}">
        <span class="channel-card-icon ${cls}" aria-hidden="true">${getMenuIconSvg(tab.icon)}</span>
        <span class="channel-card-name">${escapeHtml(tab.label)}</span>
      </button>
    `);
  });

  els.channelPickerGrid.innerHTML = cards.join("");
}

function syncSelectOptionsFromMenus() {
  const photoSubs = state.menus?.submenus?.photos || [];
  if (els.photoAlbum) {
    const prev = els.photoAlbum.value;
    if (photoSubs.length === 0) {
      els.photoAlbum.innerHTML = `<option value="">카테고리를 추가해 주세요</option>`;
    } else {
      els.photoAlbum.innerHTML = photoSubs
        .map((s) => `<option value="${escapeHtml(s.label)}">${escapeHtml(s.label)}</option>`)
        .join("");
      if (photoSubs.some((s) => s.label === prev)) els.photoAlbum.value = prev;
    }
  }
  if (els.photoAlbumDeleteBtn) {
    els.photoAlbumDeleteBtn.disabled = photoSubs.length === 0;
  }

  const videoSubs = state.menus?.submenus?.videos || [];
  if (els.videoSection) {
    const prev = els.videoSection.value;
    els.videoSection.innerHTML = videoSubs
      .map(
        (s) =>
          `<option value="${escapeHtml(s.id)}">${escapeHtml(s.label)}${s.vertical ? " (세로 9:16)" : " (가로 16:9)"}</option>`
      )
      .join("");
    if (videoSubs.some((s) => s.id === prev)) els.videoSection.value = prev;
  }
}

function renderManageChannelTabs() {
  if (!els.manageChannelTabs) return;
  const tabs = getManageChannelTabs(state.menus);
  if (!tabs.some((t) => t.id === state.manageChannel)) {
    state.manageChannel = tabs[0]?.id || "photos";
  }
  els.manageChannelTabs.innerHTML = tabs
    .map((tab) => {
      const active = tab.id === state.manageChannel;
      return `
        <button
          type="button"
          class="manage-channel-tab${active ? " active" : ""}"
          data-manage-channel="${escapeHtml(tab.id)}"
          role="tab"
          aria-selected="${String(active)}"
        >${escapeHtml(tab.label)}</button>
      `;
    })
    .join("");
}

let adminLoaderToken = 0;
let adminLoaderTimer = null;

function showAdminPageLoader() {
  adminLoaderToken += 1;
  if (adminLoaderTimer) {
    clearTimeout(adminLoaderTimer);
    adminLoaderTimer = null;
  }
  const overlay = els.pageLoadingOverlay;
  if (!overlay) return adminLoaderToken;
  overlay.hidden = false;
  overlay.classList.remove("is-hidden");
  return adminLoaderToken;
}

function hideAdminPageLoader(token, delayMs = 180) {
  const overlay = els.pageLoadingOverlay;
  if (!overlay) return;
  const finish = () => {
    if (token !== adminLoaderToken) return;
    overlay.classList.add("is-hidden");
    setTimeout(() => {
      if (token === adminLoaderToken) {
        overlay.hidden = true;
      }
    }, 240);
  };
  if (delayMs > 0) {
    adminLoaderTimer = setTimeout(() => {
      adminLoaderTimer = null;
      finish();
    }, delayMs);
  } else {
    finish();
  }
}

function setAdminMode(mode, { recordHistory = true } = {}) {
  const loaderToken = showAdminPageLoader();
  state.adminMode = mode;
  els.hubView.hidden = mode !== "hub";
  els.writeView.hidden = mode !== "write";
  els.menusView.hidden = mode !== "menus";
  els.manageView.hidden = mode !== "manage";

  if (mode === "hub") {
    resetToChannelPicker({ recordHistory: false });
    hideBanner();
  } else if (mode === "write") {
    renderChannelPicker();
    syncSelectOptionsFromMenus();
    if (els.writeViewTitle) {
      els.writeViewTitle.textContent = state.editingId ? "글 수정" : "글 작성";
    }
  } else if (mode === "menus") {
    renderMenuManager();
  } else if (mode === "manage") {
    renderManageChannelTabs();
    refreshList();
  }

  if (recordHistory) {
    adminNav.push({
      mode,
      selectedChannel: mode === "write" ? state.selectedChannel : null,
      editingId: mode === "write" ? state.editingId : null,
      manageChannel: mode === "manage" ? state.manageChannel : null,
    });
  }

  scrollAdminToTop();
  hideAdminPageLoader(loaderToken, 180);
}

function renderMenuManager() {
  const tabs = state.menus?.tabs || [];

  if (els.tabMenuList) {
    els.tabMenuList.innerHTML = tabs
      .map(
        (tab) => `
        <div class="menu-manage-row" data-tab-id="${escapeHtml(tab.id)}">
          <span class="menu-manage-icon" aria-hidden="true">${getMenuIconSvg(tab.icon)}</span>
          <div class="menu-manage-info">
            <span class="menu-manage-name">${escapeHtml(tab.label)}</span>
            <span class="menu-manage-meta">${tab.theme === "dark" ? "다크" : "라이트"}</span>
          </div>
          <div class="menu-manage-actions">
            <button type="button" class="btn btn-sm" data-tab-action="rename">변경</button>
            <button type="button" class="btn btn-sm" data-tab-action="theme">${tab.theme === "dark" ? "라이트" : "다크"}</button>
            ${tab.id === "home" ? "" : `<button type="button" class="btn btn-danger btn-sm" data-tab-action="delete">삭제</button>`}
          </div>
        </div>
      `
      )
      .join("");
  }

  const parentCandidates = tabs.filter((t) => t.id !== "home" && t.id !== "musics");
  if (els.submenuParentSelect) {
    const prev = els.submenuParentSelect.value;
    els.submenuParentSelect.innerHTML = parentCandidates
      .map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.label)}</option>`)
      .join("");
    if (parentCandidates.some((t) => t.id === prev)) {
      els.submenuParentSelect.value = prev;
    } else if (parentCandidates[0]) {
      els.submenuParentSelect.value = parentCandidates[0].id;
    }
  }

  renderSubmenuList();
}

function renderSubmenuList() {
  const parentId = els.submenuParentSelect?.value || "photos";
  const subs = state.menus?.submenus?.[parentId] || [];

  if (els.newSubmenuAspectWrap) {
    els.newSubmenuAspectWrap.hidden = parentId !== "videos";
  }
  if (els.newSubmenuHideTitleWrap) {
    els.newSubmenuHideTitleWrap.hidden = parentId !== "photos";
  }

  if (!els.submenuList) return;
  if (subs.length === 0) {
    els.submenuList.innerHTML = `<p class="field-hint" style="padding:8px 2px;">등록된 소메뉴가 없습니다.</p>`;
    return;
  }

  els.submenuList.innerHTML = subs
    .map((sub) => {
      let meta = "";
      if (parentId === "videos") meta = sub.vertical ? "세로 9:16" : "가로 16:9";
      else if (parentId === "photos") meta = sub.hideTitle ? "날짜만 표시" : "제목+날짜";
      return `
        <div class="menu-manage-row" data-sub-id="${escapeHtml(sub.id)}">
          <div class="menu-manage-info">
            <span class="menu-manage-name">${escapeHtml(sub.label)}</span>
            ${meta ? `<span class="menu-manage-meta">${escapeHtml(meta)}</span>` : ""}
          </div>
          <div class="menu-manage-actions">
            <button type="button" class="btn btn-sm" data-sub-action="rename">변경</button>
            <button type="button" class="btn btn-danger btn-sm" data-sub-action="delete">삭제</button>
          </div>
        </div>
      `;
    })
    .join("");
}

async function persistMenus(successText, nextMenus = state.menus) {
  if (!state.admin) {
    alert("로그인이 필요합니다.");
    return false;
  }
  try {
    state.menus = await saveSiteMenus(state.admin, nextMenus);
    renderMenuManager();
    renderChannelPicker();
    syncSelectOptionsFromMenus();
    renderAdminTabbar();
    setBanner(`<span><strong>저장 완료:</strong> ${escapeHtml(successText)}</span>`, "success");
    return true;
  } catch (err) {
    console.error("메뉴 저장 실패:", err);
    setBanner(
      `<span><strong>저장 실패:</strong> ${escapeHtml(err?.message || err)}</span>`,
      "error"
    );
    return false;
  }
}

/* =========================================================
   Channel Selection & Reset
   ========================================================= */
async function selectChannel(channelKey, { recordHistory = true } = {}) {
  state.selectedChannel = channelKey;
  if (!state.editingId) {
    els.form.reset();
    state.mediaItems = [];
    state.uploadedImages = [];
    state.uploadedThumbs = [];
    state.uploadedVideo = null;
    state.uploadedAudio = null;
    state.lyricsSyncData = [];
    updateLyricsSyncSummary(state, els);
    state.ytMeta = null;
    els.ytAutoPreview.hidden = true;
    renderAllMediaPreviews(adminCtx);
    setTodayIfEmpty();
  }
  if (channelKey === "instagram") {
    await refreshInstagramHighlightStats(adminCtx);
  }
  syncFormForChannel(adminCtx);
  if (recordHistory) {
    adminNav.push({
      mode: "write",
      selectedChannel: channelKey,
      editingId: state.editingId || null,
    });
  }
  scrollAdminToTop();
}

function resetToChannelPicker({ recordHistory = false } = {}) {
  state.editingId = null;
  state.selectedChannel = null;
  state.mediaItems = [];
  state.uploadedThumbs = [];
  state.uploadedImages = [];
  state.uploadedVideo = null;
  state.uploadedAudio = null;
  state.lyricsSyncData = [];
  updateLyricsSyncSummary(state, els);
  state.ytMeta = null;
  els.ytAutoPreview.hidden = true;
  els.form.reset();
  els.resetFormBtn.hidden = true;
  els.uploadStatus.textContent = "JPG, PNG, WebP, GIF 여러 장 첨부 가능";
  els.videoUploadStatus.textContent = "MP4, MOV, WebM 영상 파일 업로드";
  els.audioUploadStatus.textContent = "MP3, WAV, M4A, AAC 음원 파일 업로드";
  renderAllMediaPreviews(adminCtx);
  syncFormForChannel(adminCtx);
  if (recordHistory && state.adminMode === "write") {
    adminNav.push({
      mode: "write",
      selectedChannel: null,
      editingId: null,
    });
  }
}

function upsertLocalItem(doc) {
  if (!doc?.id) return;
  const idx = state.items.findIndex((it) => it.id === doc.id);
  if (idx >= 0) {
    state.items[idx] = doc;
  } else {
    state.items.unshift(doc);
  }
}

/* =========================================================
   Item List, Save & Delete
   ========================================================= */
function renderAdminListRowsHtml(docs) {
  return docs
    .map((doc) => {
      const d = doc.data || {};
      const thumb =
        (isSafeHttpUrl(d.thumbUrl) ? d.thumbUrl : "") ||
        (Array.isArray(d.thumbs) && isSafeHttpUrl(d.thumbs[0]) ? d.thumbs[0] : "") ||
        resolveCoverImage(d);
      const igBadge =
        d.channel === "instagram" && d.igKind && d.igKind !== "feed"
          ? ` (${d.igKind === "channel" ? "🦋" : d.igKind})`
          : "";
      return `
        <div class="admin-list-item" data-id="${escapeHtml(doc.id)}">
          <div class="admin-list-thumb">
            ${thumb ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy" decoding="async" />` : escapeHtml((d.category || d.mediaType || "글").slice(0, 4).toUpperCase())}
          </div>
          <div class="admin-list-body">
            <div class="admin-list-title">${d.isSecret ? "🔒 " : ""}${escapeHtml(d.title || d.description || "제목 없음")}</div>
            <div class="admin-list-meta">${escapeHtml(formatDate(d.date))} · ${escapeHtml((d.category || "기타") + igBadge)}</div>
          </div>
          <div class="admin-list-actions">
            <button type="button" class="btn btn-sm" data-action="edit">수정</button>
            <button type="button" class="btn btn-danger btn-sm" data-action="delete">삭제</button>
          </div>
        </div>
      `;
    })
    .join("");
}

function updateAdminListSentinel() {
  if (els.adminListSentinel) {
    els.adminListSentinel.hidden = !state.listHasMore;
  }
}

function filterManageDocsByChannel(docs, manageChannel) {
  const list = (docs || []).filter((doc) => !isSystemDoc(doc));
  if (manageChannel === "instagram-highlight") {
    return list.filter((doc) => isInstagramHighlightDoc(doc));
  }
  if (manageChannel === "instagram") {
    return list.filter((doc) => !isInstagramHighlightDoc(doc));
  }
  return list;
}

function getApiChannelForManage(manageChannel) {
  return manageChannel === "instagram-highlight" ? "instagram" : manageChannel;
}

async function fetchFilteredManageBatch(collection, channel, startCursor) {
  const apiChannel = getApiChannelForManage(channel);
  const collected = [];
  let cursor = startCursor;
  let hasMore = false;

  do {
    const page = await collection.list({
      size: ADMIN_PAGE_SIZE,
      after: cursor,
      channel: apiChannel,
      noCache: true,
    });
    const docs = filterManageDocsByChannel(page.documents || [], channel);
    collected.push(...docs);
    cursor = page.nextCursor || undefined;
    hasMore = Boolean(page.nextCursor);
  } while (
    hasMore &&
    collected.length < ADMIN_PAGE_SIZE &&
    (channel === "instagram" || channel === "instagram-highlight")
  );

  return { documents: collected, nextCursor: cursor, hasMore };
}

async function loadMoreAdminList() {
  if (!state.naru || !state.listHasMore || state.listLoading) return;
  const reqSeq = state.listRequestSeq;
  const channel = state.manageChannel;
  state.listLoading = true;
  try {
    const collection = state.naru.collection(COLLECTION_NAME);
    const page = await fetchFilteredManageBatch(collection, channel, state.listCursor);
    if (reqSeq !== state.listRequestSeq) return;
    const docs = page.documents;
    const existingIds = new Set(state.items.map((it) => it.id));
    const fresh = docs.filter((doc) => doc && !existingIds.has(doc.id));

    state.items.push(...fresh);
    state.listCursor = page.nextCursor || undefined;
    state.listHasMore = Boolean(page.hasMore);

    els.listCount.textContent = state.listHasMore
      ? `${state.items.length}+`
      : String(state.items.length);

    if (fresh.length > 0) {
      els.adminList.insertAdjacentHTML("beforeend", renderAdminListRowsHtml(fresh));
    }
    updateAdminListSentinel();
  } catch (err) {
    if (reqSeq !== state.listRequestSeq) return;
    console.error("추가 목록 불러오기 실패:", err);
    state.listHasMore = false;
    updateAdminListSentinel();
  } finally {
    if (reqSeq === state.listRequestSeq) {
      state.listLoading = false;
    }
  }
}

async function refreshList() {
  const reqSeq = ++state.listRequestSeq;
  const channel = state.manageChannel;
  const tabLabel =
    getManageChannelTabs(state.menus).find((t) => t.id === channel)?.label || channel;

  state.items = [];
  state.listCursor = undefined;
  state.listHasMore = false;
  state.listLoading = false;
  updateAdminListSentinel();

  if (!state.naru) {
    els.listCount.textContent = "0";
    els.adminList.innerHTML = `<p class="field-hint">서버 DB에 연결되면 등록된 항목이 여기에 표시됩니다.</p>`;
    return;
  }

  els.adminList.innerHTML = `<p class="field-hint">목록을 불러오는 중...</p>`;
  state.listLoading = true;
  try {
    const collection = state.naru.collection(COLLECTION_NAME);
    const firstPage = await fetchFilteredManageBatch(collection, channel, undefined);
    if (reqSeq !== state.listRequestSeq) return;
    const loaded = firstPage.documents;

    state.items = loaded;
    state.listCursor = firstPage.nextCursor || undefined;
    state.listHasMore = Boolean(firstPage.hasMore);
    els.listCount.textContent = state.listHasMore
      ? `${loaded.length}+`
      : String(loaded.length);

    if (loaded.length === 0) {
      els.adminList.innerHTML = `<p class="field-hint">아직 <strong>${escapeHtml(tabLabel)}</strong> 탭에 등록된 항목이 없습니다.</p>`;
      updateAdminListSentinel();
      return;
    }

    els.adminList.innerHTML = renderAdminListRowsHtml(loaded);
    updateAdminListSentinel();
  } catch (err) {
    if (reqSeq !== state.listRequestSeq) return;
    console.error("목록 불러오기 실패:", err);
    els.adminList.innerHTML = `<p class="field-hint">목록을 불러오지 못했습니다. Neon DB(DATABASE_URL) 설정을 확인해 주세요.</p>`;
  } finally {
    if (reqSeq === state.listRequestSeq) {
      state.listLoading = false;
    }
  }
}

function buildPublishedTargetUrl(payload, docId) {
  const ch = String(payload?.channel || "").toLowerCase();
  let routePath = "/";

  if (ch === "instagram") {
    const kind = String(payload?.igKind || "feed");
    if (kind === "channel") {
      routePath = "/instagram/channel";
    } else if (kind === "reels") {
      routePath = "/instagram/reels";
    } else if (kind === "feed" && docId) {
      routePath = `/instagram/${encodeURIComponent(docId)}`;
    } else {
      routePath = "/instagram";
    }
    return routePath;
  }

  if (ch === "rednote") {
    routePath = docId
      ? `/rednote/${encodeURIComponent(docId)}`
      : "/rednote";
    return routePath;
  }

  if (ch === "setlog") {
    return "/setlog";
  }

  if (ch === "photos") {
    const subs = state.menus?.submenus?.photos || [];
    const matched = subs.find(
      (s) =>
        s.label.toLowerCase() === String(payload.category || "").toLowerCase() ||
        s.id.toLowerCase() === String(payload.category || "").toLowerCase()
    );
    routePath = matched ? `/photos/${encodeURIComponent(matched.id)}` : "/photos";
    return routePath;
  }

  if (ch === "videos") {
    const sec = String(payload.category || "lives").toLowerCase();
    routePath = `/videos/${encodeURIComponent(sec)}`;
    return routePath;
  }

  if (ch === "musics") {
    return "/musics";
  }

  if (ch) {
    const query = docId ? `?item=${encodeURIComponent(docId)}` : "";
    return `/${encodeURIComponent(ch)}${query}`;
  }

  return "/";
}

function openUploadDoneModal(targetUrl) {
  state.lastPublishedUrl = targetUrl || "/";
  if (!els.uploadDoneModal) return;
  els.uploadDoneModal.hidden = false;
  els.uploadDoneGoBtn?.focus();
}

function closeUploadDoneModal() {
  if (!els.uploadDoneModal) return;
  els.uploadDoneModal.hidden = true;
}

async function handleSave(e) {
  e.preventDefault();
  if (!state.admin) {
    alert("먼저 '관리자 로그인'을 해 주세요.");
    return;
  }
  if (!state.selectedChannel) {
    alert("업로드할 채널을 먼저 선택해 주세요.");
    return;
  }

  const payloadResult = await buildPayloadForChannel(adminCtx);
  if (!payloadResult) return;
  const payloads = Array.isArray(payloadResult) ? payloadResult : [payloadResult];

  els.saveBtn.disabled = true;
  els.saveBtn.innerHTML = `<span class="ios-spinner sm" style="display:inline-block;width:16px;height:16px;vertical-align:middle;margin-right:6px;" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span></span>저장 중...`;
  const wasEditing = Boolean(state.editingId);
  let lastSavedId = state.editingId || null;

  try {
    for (let i = 0; i < payloads.length; i += 1) {
      const payload = payloads[i];
      const docId =
        state.editingId ||
        generateItemId(payload.date + "-" + String(i).padStart(2, "0") + "-" + Math.random().toString(36).slice(2, 5));
      const savedDoc = await state.admin.collection(COLLECTION_NAME).set(docId, payload);
      upsertLocalItem(savedDoc?.id ? savedDoc : { id: docId, data: payload });
      lastSavedId = docId;
    }
    const lastPayload = payloads[payloads.length - 1];
    const targetUrl = buildPublishedTargetUrl(lastPayload, lastSavedId);
    state.lastActionWasEdit = wasEditing;
    if (wasEditing) {
      state.manageChannel = inferManageChannelFromDoc(state, { data: lastPayload });
    }
    if (state.selectedChannel === "instagram") {
      await refreshInstagramHighlightStats(adminCtx);
    }
    setBanner(
      `<span><strong>${wasEditing ? "수정 완료" : "저장 완료"}:</strong> 항목이 <strong>${escapeHtml(lastPayload.category)}</strong> 채널에 반영되었습니다.</span>`,
      "success"
    );
    openUploadDoneModal(targetUrl);
  } catch (err) {
    console.error("저장 실패:", err);
    setBanner(
      `<span><strong>저장 실패:</strong> ${escapeHtml(err?.message || "권한 또는 DB 상태를 확인해 주세요.")}</span>`,
      "error"
    );
  } finally {
    els.saveBtn.disabled = !state.admin;
    els.saveBtn.textContent = state.editingId
      ? "수정 내용 저장"
      : getChannelMeta(state, state.selectedChannel).saveLabel;
    if (!els.uploadDoneModal || els.uploadDoneModal.hidden) {
      syncFormForChannel(adminCtx);
    }
  }
}

async function handleDelete(docId) {
  if (!state.admin) {
    alert("삭제하려면 먼저 '관리자 로그인'을 해 주세요.");
    return;
  }
  const target = state.items.find((it) => it.id === docId);
  const ok = window.confirm(`"${target?.data?.title || docId}" 항목을 삭제할까요?`);
  if (!ok) return;

  try {
    await state.admin.collection(COLLECTION_NAME).delete(docId);
    if (state.editingId === docId) resetToChannelPicker();
    setBanner(`<span><strong>삭제 완료:</strong> 항목을 삭제했습니다.</span>`, "success");
    await refreshList();
  } catch (err) {
    console.error("삭제 실패:", err);
    alert(`삭제에 실패했습니다: ${err?.message || err}`);
  }
}

/* =========================================================
   Auth UI & Workspace Entry
   ========================================================= */
function syncAdminChromeTheme() {
  if (typeof window !== "undefined" && window.__yenkiveTheme?.applyChromeTheme) {
    window.__yenkiveTheme.applyChromeTheme({
      isLoginPage: true,
      isLoginScreen: false,
    });
    return;
  }
  document.body.classList.remove("is-login-screen");
}

function updateAuthUI() {
  const loggedIn = Boolean(state.admin);
  syncAdminChromeTheme();
  if (els.logoutBtn) els.logoutBtn.hidden = !loggedIn;
  if (els.saveBtn) els.saveBtn.disabled = !loggedIn;
  document.title = "yenkive";
  if (els.pageTitle) {
    els.pageTitle.textContent = "업로드 / 관리";
  }
  if (!loggedIn) {
    setBanner(
      `<span>관리자 세션이 필요합니다. <a href="/login"><strong>로그인 페이지로 이동</strong></a></span>`,
      "error"
    );
  }
}

async function enterAdminWorkspace() {
  const initial = parseAdminSnapshotFromSearch(window.location.search || "");

  if (initial.mode === "write" && initial.editingId) {
    let target = null;
    if (state.naru) {
      try {
        target = await state.naru.collection(COLLECTION_NAME).get(initial.editingId, { noCache: true });
      } catch {
        target = null;
      }
    }
    if (!target) {
      target = state.items.find((it) => it.id === initial.editingId) || null;
    }
    if (target) {
      upsertLocalItem(target);
      state.manageChannel = inferManageChannelFromDoc(state, target);
      await fillFormForEdit(adminCtx, target, { recordHistory: false });
      adminNav.initEntry({
        mode: "write",
        selectedChannel: state.selectedChannel,
        editingId: target.id,
        manageChannel: state.manageChannel,
      });
      return;
    }
  }

  if (initial.mode === "write") {
    setAdminMode("write", { recordHistory: false });
    if (initial.selectedChannel) {
      await selectChannel(initial.selectedChannel, { recordHistory: false });
      adminNav.initEntry({
        mode: "write",
        selectedChannel: state.selectedChannel,
        editingId: null,
      });
      return;
    }
    adminNav.initEntry({ mode: "write", selectedChannel: null, editingId: null });
    return;
  }

  if (initial.mode === "manage") {
    const validTabs = getManageChannelTabs().map((t) => t.id);
    state.manageChannel = validTabs.includes(initial.manageChannel)
      ? initial.manageChannel
      : "photos";
    setAdminMode("manage", { recordHistory: false });
    adminNav.initEntry({
      mode: "manage",
      selectedChannel: null,
      editingId: null,
      manageChannel: state.manageChannel,
    });
    return;
  }

  if (initial.mode === "menus") {
    setAdminMode("menus", { recordHistory: false });
    adminNav.initEntry({ mode: "menus", selectedChannel: null, editingId: null });
    return;
  }

  setAdminMode("hub", { recordHistory: false });
  adminNav.initEntry({ mode: "hub", selectedChannel: null, editingId: null });
}

/* =========================================================
   Event Binding
   ========================================================= */
function bindEvents() {
  els.adminBackBtn?.addEventListener("click", () => {
    adminNav.goBack();
  });

  window.addEventListener("popstate", (e) => {
    adminNav.handlePopState(e);
  });

  els.logoutBtn?.addEventListener("click", async () => {
    if (!state.admin) return;
    await state.admin.signOut();
    if (window.location.protocol !== "file:") {
      window.location.assign("/login");
    } else {
      window.location.reload();
    }
  });

  bindLyricsModalEvents(state, els);
  bindMediaUploaderEvents(adminCtx);

  document.querySelectorAll("[data-admin-mode]").forEach((btn) => {
    btn.addEventListener("click", () => setAdminMode(btn.dataset.adminMode));
  });
  document.querySelectorAll("[data-back-hub]").forEach((btn) => {
    btn.addEventListener("click", () => setAdminMode("hub"));
  });

  els.channelPickerGrid?.addEventListener("click", (e) => {
    const card = e.target.closest("[data-pick-channel]");
    if (!card) return;
    state.editingId = null;
    els.resetFormBtn.hidden = true;
    selectChannel(card.dataset.pickChannel);
  });

  // 하단 메뉴 관리
  els.addTabForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const label = (els.newTabLabel?.value || "").trim();
    if (!label) {
      alert("새 하단 메뉴 이름을 입력해 주세요.");
      return;
    }
    const tabs = state.menus.tabs || [];
    let id = slugifyMenuId(label, "tab");
    while (tabs.some((t) => t.id === id)) {
      id = `${id}-${Math.random().toString(36).slice(2, 5)}`;
    }
    tabs.push({
      id,
      label,
      icon: els.newTabIcon?.value || "folder",
      builtIn: false,
      theme: els.newTabTheme?.value === "dark" ? "dark" : "light",
    });
    state.menus.submenus[id] = [];
    els.newTabLabel.value = "";
    await persistMenus(`하단 메뉴 "${label}"을(를) 추가했습니다.`);
  });

  els.tabMenuList?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-tab-action]");
    if (!btn) return;
    const row = btn.closest("[data-tab-id]");
    if (!row) return;
    const tabId = row.dataset.tabId;
    const tab = (state.menus.tabs || []).find((t) => t.id === tabId);
    if (!tab) return;

    const action = btn.dataset.tabAction;
    if (action === "rename") {
      const next = window.prompt("새 메뉴 이름을 입력하세요:", tab.label);
      if (!next || !next.trim() || next.trim() === tab.label) return;
      tab.label = next.trim();
      await persistMenus(`하단 메뉴 이름을 "${tab.label}"(으)로 변경했습니다.`);
    } else if (action === "theme") {
      tab.theme = tab.theme === "dark" ? "light" : "dark";
      await persistMenus(
        `"${tab.label}" 테마를 ${tab.theme === "dark" ? "다크" : "라이트"}로 변경했습니다.`
      );
    } else if (action === "delete") {
      if (tab.id === "home") return;
      if (!window.confirm(`"${tab.label}" 하단 메뉴를 삭제할까요?`)) return;
      state.menus.tabs = state.menus.tabs.filter((t) => t.id !== tabId);
      await persistMenus(`하단 메뉴 "${tab.label}"을(를) 삭제했습니다.`);
    }
  });

  // 소메뉴 관리
  els.submenuParentSelect?.addEventListener("change", renderSubmenuList);

  els.addSubmenuForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const parentId = els.submenuParentSelect?.value;
    const label = (els.newSubmenuLabel?.value || "").trim();
    if (!parentId || !label) {
      alert("소메뉴 이름을 입력해 주세요.");
      return;
    }
    if (!Array.isArray(state.menus.submenus[parentId])) {
      state.menus.submenus[parentId] = [];
    }
    const subs = state.menus.submenus[parentId];
    let id = slugifyMenuId(label, "sub");
    while (subs.some((s) => s.id === id)) {
      id = `${id}-${Math.random().toString(36).slice(2, 5)}`;
    }
    const entry = { id, label };
    if (parentId === "videos") {
      entry.vertical = els.newSubmenuAspect?.value === "vertical";
    } else if (parentId === "photos") {
      entry.hideTitle = Boolean(els.newSubmenuHideTitle?.checked);
    }
    subs.push(entry);
    els.newSubmenuLabel.value = "";
    if (els.newSubmenuHideTitle) els.newSubmenuHideTitle.checked = false;
    await persistMenus(`소메뉴 "${label}"을(를) 추가했습니다.`);
  });

  els.submenuList?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-sub-action]");
    if (!btn) return;
    const row = btn.closest("[data-sub-id]");
    if (!row) return;
    const parentId = els.submenuParentSelect?.value;
    const subId = row.dataset.subId;
    const subs = state.menus.submenus[parentId] || [];
    const sub = subs.find((s) => s.id === subId);
    if (!sub) return;

    const action = btn.dataset.subAction;
    if (action === "rename") {
      const next = window.prompt("새 소메뉴 이름을 입력하세요:", sub.label);
      if (!next || !next.trim() || next.trim() === sub.label) return;
      sub.label = next.trim();
      await persistMenus(`소메뉴 이름을 "${sub.label}"(으)로 변경했습니다.`);
    } else if (action === "delete") {
      if (!window.confirm(`"${sub.label}" 소메뉴를 삭제할까요?`)) return;
      state.menus.submenus[parentId] = subs.filter((s) => s.id !== subId);
      await persistMenus(`소메뉴 "${sub.label}"을(를) 삭제했습니다.`);
    }
  });

  els.changeChannelBtn.addEventListener("click", () =>
    resetToChannelPicker({ recordHistory: true })
  );
  els.resetFormBtn.addEventListener("click", () =>
    resetToChannelPicker({ recordHistory: true })
  );

  const handleAddPhotoCategory = async () => {
    const raw = (els.photoAlbumNew?.value || "").trim();
    if (!raw) {
      alert("새 카테고리 이름을 입력해 주세요.");
      els.photoAlbumNew?.focus();
      return;
    }
    const res = addPhotoCategoryToMenus(state.menus, raw);
    if (!res.ok) {
      if (res.reason === "duplicate" && res.existing) {
        els.photoAlbum.value = res.existing.label;
        alert(`"${res.existing.label}" 카테고리가 이미 존재합니다.`);
      }
      return;
    }
    const saved = await persistMenus(
      `Photos 카테고리 "${res.entry.label}"을(를) 추가했습니다.`,
      res.menus
    );
    if (saved) {
      if (els.photoAlbumNew) els.photoAlbumNew.value = "";
      if (els.photoAlbum) els.photoAlbum.value = res.entry.label;
      syncFormForChannel(adminCtx);
    }
  };

  els.photoAlbumAddBtn?.addEventListener("click", handleAddPhotoCategory);
  els.photoAlbumNew?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddPhotoCategory();
    }
  });

  els.photoAlbumDeleteBtn?.addEventListener("click", async () => {
    const selected = String(els.photoAlbum?.value || "").trim();
    if (!selected) return;
    if (!window.confirm(`"${selected}" 카테고리를 삭제할까요?`)) return;
    const res = removePhotoCategoryFromMenus(state.menus, selected);
    if (!res.ok) return;
    const saved = await persistMenus(
      `Photos 카테고리 "${res.removed.label}"을(를) 삭제했습니다.`,
      res.menus
    );
    if (saved) {
      syncFormForChannel(adminCtx);
    }
  });

  els.igKind.addEventListener("change", () => syncFormForChannel(adminCtx));
  els.igChannelKind?.addEventListener("change", () => syncFormForChannel(adminCtx));

  els.setlogKind.addEventListener("change", () => syncFormForChannel(adminCtx));
  els.photoAlbum.addEventListener("change", () => syncFormForChannel(adminCtx));
  els.videoSection.addEventListener("change", () => syncFormForChannel(adminCtx));
  els.videoSecret.addEventListener("change", () => {
    syncFormForChannel(adminCtx);
    if (els.videoSecret.checked) els.videoSecretPw.focus();
  });

  let ytDebounce = null;
  els.videoUrl.addEventListener("input", () => {
    const isYtMode = state.selectedChannel === "videos";
    if (!isYtMode) return;
    if (ytDebounce) clearTimeout(ytDebounce);
    ytDebounce = setTimeout(() => {
      fetchYouTubeMeta(adminCtx, els.videoUrl.value);
    }, 300);
  });

  els.form.addEventListener("submit", handleSave);
  els.refreshBtn.addEventListener("click", refreshList);

  els.manageChannelTabs?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-manage-channel]");
    if (!btn) return;
    const nextChannel = btn.dataset.manageChannel;
    if (!nextChannel || nextChannel === state.manageChannel) return;
    state.manageChannel = nextChannel;
    renderManageChannelTabs();
    adminNav.updateCurrent({ manageChannel: nextChannel });
    refreshList();
  });

  els.adminList.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const row = btn.closest(".admin-list-item");
    if (!row) return;
    const docId = row.dataset.id;

    if (btn.dataset.action === "edit") {
      let found = null;
      if (state.naru) {
        try {
          found = await state.naru.collection(COLLECTION_NAME).get(docId, { noCache: true });
        } catch {
          found = null;
        }
      }
      if (!found) {
        found = state.items.find((it) => it.id === docId) || null;
      }
      if (found) {
        upsertLocalItem(found);
        await fillFormForEdit(adminCtx, found);
      }
    } else if (btn.dataset.action === "delete") {
      handleDelete(docId);
    }
  });

  els.adminList.addEventListener(
    "scroll",
    () => {
      if (!state.listHasMore || state.listLoading) return;
      const remaining =
        els.adminList.scrollHeight - (els.adminList.scrollTop + els.adminList.clientHeight);
      if (remaining < 120) loadMoreAdminList();
    },
    { passive: true }
  );

  const mainScroller = document.querySelector(".wa-main");
  if (mainScroller) {
    mainScroller.addEventListener(
      "scroll",
      () => {
        if (!state.listHasMore || state.listLoading || !els.adminListSentinel) return;
        const remaining =
          mainScroller.scrollHeight - (mainScroller.scrollTop + mainScroller.clientHeight);
        if (remaining < 180) loadMoreAdminList();
      },
      { passive: true }
    );
  }

  els.adminListSentinel?.addEventListener("click", loadMoreAdminList);

  els.uploadDoneGoBtn?.addEventListener("click", () => {
    const dest = state.lastPublishedUrl || "/";
    closeUploadDoneModal();
    window.location.href = dest;
  });

  els.uploadDoneContinueBtn?.addEventListener("click", () => {
    closeUploadDoneModal();
    resetToChannelPicker();
    if (state.lastActionWasEdit) {
      state.lastActionWasEdit = false;
      setAdminMode("manage");
    } else {
      refreshList();
    }
  });

  els.uploadDoneModal?.addEventListener("click", (e) => {
    if (e.target === els.uploadDoneModal) closeUploadDoneModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && els.uploadDoneModal && !els.uploadDoneModal.hidden) {
      closeUploadDoneModal();
    }
  });
}

async function init() {
  const initLoaderToken = showAdminPageLoader();
  initInteractionGuards();
  adminNav.captureReturnUrl();
  document.title = "yenkive";
  if (els.siteTitle) {
    els.siteTitle.textContent = SITE_CONFIG.headerTitle || SITE_CONFIG.siteTitle;
  }

  setTodayIfEmpty();
  syncFormForChannel(adminCtx);
  bindEvents();

  try {
    state.naru = await getNaruClient();
    if (state.naru) {
      try {
        state.admin = await state.naru.auth.session();
      } catch (err) {
        console.warn("세션 조회 실패:", err);
        state.admin = null;
      }
    }

    if (state.naru) {
      state.menus = await loadSiteMenus(state.naru, { force: true });
    }
    renderAdminTabbar();
    renderChannelPicker();
    syncSelectOptionsFromMenus();

    updateAuthUI();
    if (state.admin) {
      await enterAdminWorkspace();
    }
  } finally {
    hideAdminPageLoader(initLoaderToken, 180);
  }
}

init();
