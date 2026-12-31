import {
  COLLECTION_NAME,
  escapeHtml,
  extractYouTubeId,
  getYouTubeThumbnail,
  isSafeHttpUrl,
  isSystemDoc,
  normalizeMediaItems,
  slugifyMenuId,
} from "../shared.js";
import { renderAllMediaPreviews, syncLegacyMediaArrays } from "./media-uploader.js";
import { renderLyricsBuilder, updateLyricsSyncSummary } from "./lyrics-modal.js";

export const HIGHLIGHT_MAX_SLIDES = Infinity;

export const MANAGE_CHANNEL_TABS = [
  { id: "photos", label: "photos" },
  { id: "rednote", label: "rednote" },
  { id: "instagram", label: "instagram" },
  { id: "instagram-highlight", label: "instagram highlight" },
  { id: "setlog", label: "setlog" },
  { id: "musics", label: "music" },
  { id: "videos", label: "video" },
];

export function isInstagramHighlightDoc(docOrData) {
  const d = docOrData?.data ? docOrData.data : docOrData || {};
  return typeof d.igKind === "string" && d.igKind.startsWith("highlight-");
}

export function getManageChannelTabs(menus) {
  const tabs = MANAGE_CHANNEL_TABS.map((t) => ({ ...t }));
  const builtInIds = new Set(["home", "sns", "photos", "videos", "musics"]);
  const existing = new Set(tabs.map((t) => t.id));
  for (const t of menus?.tabs || []) {
    if (!t?.id || builtInIds.has(t.id) || existing.has(t.id)) continue;
    existing.add(t.id);
    tabs.push({ id: t.id, label: t.label || t.id });
  }
  return tabs;
}

export function addPhotoCategoryToMenus(menus, rawLabel) {
  const label = String(rawLabel || "").trim();
  if (!label) {
    return { ok: false, reason: "empty" };
  }
  const currentSubs = Array.isArray(menus?.submenus?.photos)
    ? menus.submenus.photos.map((s) => ({ ...s }))
    : [];
  const existing = currentSubs.find(
    (s) => String(s.label || "").trim().toLowerCase() === label.toLowerCase()
  );
  if (existing) {
    return { ok: false, reason: "duplicate", existing };
  }
  let id = slugifyMenuId(label, "album");
  while (currentSubs.some((s) => String(s.id || "").toLowerCase() === id.toLowerCase())) {
    id = `${id}-${Math.random().toString(36).slice(2, 5)}`;
  }
  const entry = { id, label, hideTitle: true };
  const nextMenus = {
    ...(menus || {}),
    submenus: {
      ...(menus?.submenus || {}),
      photos: [...currentSubs, entry],
    },
  };
  return { ok: true, entry, menus: nextMenus };
}

export function removePhotoCategoryFromMenus(menus, labelOrId) {
  const target = String(labelOrId || "").trim().toLowerCase();
  if (!target) {
    return { ok: false, reason: "empty" };
  }
  const currentSubs = Array.isArray(menus?.submenus?.photos)
    ? menus.submenus.photos.map((s) => ({ ...s }))
    : [];
  const idx = currentSubs.findIndex(
    (s) =>
      String(s.label || "").trim().toLowerCase() === target ||
      String(s.id || "").trim().toLowerCase() === target
  );
  if (idx === -1) {
    return { ok: false, reason: "not_found" };
  }
  const [removed] = currentSubs.splice(idx, 1);
  const nextMenus = {
    ...(menus || {}),
    submenus: {
      ...(menus?.submenus || {}),
      photos: currentSubs,
    },
  };
  return { ok: true, removed, menus: nextMenus };
}

export const CHANNEL_META = {
  instagram: {
    badge: "Instagram 업로드",
    heading: "Instagram 게시물 작성",
    saveLabel: "Instagram에 저장",
  },
  setlog: {
    badge: "Setlog 업로드",
    heading: "Setlog 대화 로그 작성",
    saveLabel: "Setlog에 저장",
  },
  rednote: {
    badge: "Rednote 업로드",
    heading: "Rednote 노트 작성",
    saveLabel: "Rednote에 저장",
  },
  photos: {
    badge: "Photos 업로드",
    heading: "Photos 앨범에 사진 올리기",
    saveLabel: "Photos에 저장",
  },
  videos: {
    badge: "Videos 업로드",
    heading: "Videos YouTube 영상 등록",
    saveLabel: "Videos에 저장",
  },
  musics: {
    badge: "Musics 업로드",
    heading: "Musics 트랙 & 가사 등록",
    saveLabel: "Musics에 저장",
  },
};

export function getChannelMeta(state, ch) {
  if (CHANNEL_META[ch]) return CHANNEL_META[ch];
  const customTab = (state.menus?.tabs || []).find((t) => t.id === ch);
  const label = customTab ? customTab.label : ch;
  return {
    badge: `${label} 업로드`,
    heading: `${label} 글 작성`,
    saveLabel: `${label}에 저장`,
  };
}

export function inferChannelFromDoc(state, doc) {
  const d = doc.data || {};
  if (d.channel) {
    if (CHANNEL_META[d.channel]) return d.channel;
    if ((state.menus?.tabs || []).some((t) => t.id === d.channel)) return d.channel;
  }
  const cat = String(d.category || "").trim().toLowerCase();
  if (cat === "instagram") return "instagram";
  if (cat === "setlog") return "setlog";
  if (cat === "rednote") return "rednote";
  const photoLabels = (state.menus?.submenus?.photos || []).map((s) => s.label.toLowerCase());
  if (photoLabels.includes(cat) || ["selfie", "portrait"].includes(cat)) return "photos";
  const videoIds = (state.menus?.submenus?.videos || []).map((s) => s.id.toLowerCase());
  if (videoIds.includes(cat) || ["lives", "mv", "etc"].includes(cat) || d.mediaType === "video") {
    return "videos";
  }
  if (["musics", "music", "음악"].includes(cat)) return "musics";
  const customTab = (state.menus?.tabs || []).find((t) => t.id.toLowerCase() === cat);
  if (customTab) return customTab.id;
  return "photos";
}

export function inferManageChannelFromDoc(state, doc) {
  const ch = inferChannelFromDoc(state, doc);
  if (ch === "instagram" && isInstagramHighlightDoc(doc)) {
    return "instagram-highlight";
  }
  return ch;
}

function showFields(els, visibleKeys) {
  const set = new Set(visibleKeys);
  els.fieldEls.forEach((el) => {
    el.hidden = !set.has(el.dataset.field);
  });
}

/**
 * 하이라이트 문서 1건이 실제로 포함하는 사진/영상 슬라이드 개수를 계산합니다.
 * (글 1건 기준이 아니라 사진·영상 미디어 개수 기준)
 */
export function countHighlightSlides(docOrData) {
  const d = docOrData?.data || docOrData || {};
  const mediaItems = normalizeMediaItems(d);
  if (mediaItems.length > 0) return mediaItems.length;
  return d.thumbUrl || d.coverUrl || d.videoUrl ? 1 : 0;
}

/**
 * DB에서 Instagram 하이라이트별 사진/영상 슬라이드 개수를 조회해 드롭다운 갱신 (개수 제한 없음)
 */
export async function refreshInstagramHighlightStats(ctx) {
  const { state, els } = ctx;
  const counts = new Map();
  counts.set("highlight-2026", 0);
  counts.set("highlight-2025", 0);

  if (state.naru) {
    try {
      const collection = state.naru.collection(COLLECTION_NAME);
      let cursor = undefined;
      let guard = 0;
      const docs = [];
      do {
        const page = await collection.list({
          size: 100,
          after: cursor,
          channel: "instagram",
        });
        for (const doc of page.documents || []) {
          if (doc && !isSystemDoc(doc)) docs.push(doc);
        }
        cursor = page.nextCursor || undefined;
        guard += 1;
      } while (cursor && guard < 100);

      for (const doc of docs) {
        const d = doc.data || {};
        if (typeof d.igKind === "string" && d.igKind.startsWith("highlight-")) {
          // 수정 중인 문서는 현재 수정 시 기존 슬라이드 수에서 제외해 중복 카운트 방지
          if (state.editingId && doc.id === state.editingId) continue;
          const slideCount = countHighlightSlides(doc);
          counts.set(d.igKind, (counts.get(d.igKind) || 0) + slideCount);
        }
      }
    } catch (err) {
      console.warn("하이라이트 카운트 조회 실패:", err);
    }
  }

  state.highlightCounts = counts;
  rebuildIgKindOptions(state, els);
  updateHighlightLimitUI(ctx);
}

export function rebuildIgKindOptions(state, els) {
  if (!els.igKind) return;
  const prev = els.igKind.value || "feed";
  const counts = state.highlightCounts || new Map([
    ["highlight-2026", 0],
    ["highlight-2025", 0],
  ]);

  const highlightKeys = Array.from(counts.keys()).sort((a, b) => b.localeCompare(a));
  const highlightOptions = highlightKeys
    .map((key) => {
      const label = key.replace(/^highlight-/, "");
      const count = counts.get(key) || 0;
      return `<option value="${escapeHtml(key)}">${escapeHtml(label)} 하이라이트 (${count}장)</option>`;
    })
    .join("");

  els.igKind.innerHTML = `
    <option value="feed">피드 게시물 (n×3 격자)</option>
    <option value="reels">릴스 (영상 직접 업로드)</option>
    <option value="channel">🦋 채널 (채팅형 로그)</option>
    ${highlightOptions}
    <option value="highlight-__new__">+ 새 하이라이트 만들기</option>
  `;

  if (
    prev === "feed" ||
    prev === "reels" ||
    prev === "channel" ||
    prev === "highlight-__new__" ||
    counts.has(prev)
  ) {
    els.igKind.value = prev;
  } else if (prev.startsWith("highlight-")) {
    const label = prev.replace(/^highlight-/, "");
    els.igKind.insertAdjacentHTML(
      "beforeend",
      `<option value="${escapeHtml(prev)}">${escapeHtml(label)} 하이라이트</option>`
    );
    els.igKind.value = prev;
  }
}

export function getHighlightLimitCheck(state, els) {
  if (state.selectedChannel !== "instagram") {
    return { exceeded: false, current: 0, adding: 0, total: 0, label: "" };
  }
  const igKind = els.igKind?.value || "feed";
  if (!igKind.startsWith("highlight-")) {
    return { exceeded: false, current: 0, adding: 0, total: 0, label: "" };
  }
  const adding = Array.isArray(state.mediaItems) ? state.mediaItems.length : 0;
  if (igKind === "highlight-__new__") {
    const label = (els.igNewHighlight?.value || "").trim() || "새 하이라이트";
    return {
      exceeded: false,
      current: 0,
      adding,
      total: adding,
      label,
    };
  }
  const current = state.highlightCounts?.get(igKind) || 0;
  const total = current + adding;
  return {
    exceeded: false,
    current,
    adding,
    total,
    label: igKind.replace(/^highlight-/, ""),
  };
}

export function updateHighlightLimitUI(ctx) {
  const { state, els } = ctx;
  const igKind = els.igKind?.value || "feed";

  if (els.igNewHighlightWrap) {
    els.igNewHighlightWrap.hidden =
      state.selectedChannel !== "instagram" || igKind !== "highlight-__new__";
  }

  if (els.igHighlightLimitAlert) {
    els.igHighlightLimitAlert.hidden = true;
  }
}

export async function fetchYouTubeMeta(ctx, url) {
  const { state, els } = ctx;
  const ytId = extractYouTubeId(url);
  if (!ytId) {
    state.ytMeta = null;
    els.ytAutoPreview.hidden = true;
    return null;
  }

  const thumb = getYouTubeThumbnail(ytId);
  els.ytAutoPreview.hidden = false;
  els.ytAutoThumbImg.src = thumb;
  els.ytAutoTitle.textContent = "유튜브 영상 정보 불러오는 중...";
  els.ytAutoSub.textContent = "YouTube";

  try {
    const res = await fetch(
      `https://noembed.com/embed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${ytId}`)}`
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.title) {
        state.ytMeta = {
          id: ytId,
          title: data.title,
          author: data.author_name || "YouTube",
          thumb: data.thumbnail_url || thumb,
        };
        els.ytAutoThumbImg.src = state.ytMeta.thumb;
        els.ytAutoTitle.textContent = state.ytMeta.title;
        els.ytAutoSub.textContent = state.ytMeta.author;
        return state.ytMeta;
      }
    }
  } catch (err) {
    console.warn("YouTube 정보 자동 조회 실패:", err);
  }

  state.ytMeta = {
    id: ytId,
    title: `YouTube Video (${ytId})`,
    author: "YouTube",
    thumb,
  };
  els.ytAutoTitle.textContent = state.ytMeta.title;
  els.ytAutoSub.textContent = "YouTube (썸네일 자동 적용)";
  return state.ytMeta;
}

export function syncFormForChannel(ctx) {
  const { state, els } = ctx;
  const ch = state.selectedChannel;
  if (!ch) {
    els.channelPickerPanel.hidden = false;
    els.editorPanel.hidden = true;
    return;
  }

  els.channelPickerPanel.hidden = true;
  els.editorPanel.hidden = false;

  const meta = getChannelMeta(state, ch);
  els.selectedChannelBadge.textContent = meta.badge;
  els.formHeading.textContent = state.editingId ? "등록된 항목 수정" : meta.heading;
  els.saveBtn.textContent = state.editingId ? "수정 내용 저장" : meta.saveLabel;

  els.desc.style.minHeight = "96px";
  if (els.fileInput) {
    els.fileInput.accept = "image/*";
    els.fileInput.multiple = true;
  }
  if (els.dropzoneTitle) {
    els.dropzoneTitle.textContent = "클릭하거나 사진을 여기로 끌어다 놓으세요";
  }

  if (ch === "instagram") {
    const igKind = els.igKind.value || "feed";
    const isHighlight = igKind.startsWith("highlight-");
    const isReels = igKind === "reels";
    const isChannel = igKind === "channel";

    if (isReels) {
      showFields(els, ["ig-kind", "video-upload", "image-upload", "ig-music", "desc", "tags"]);
      els.lVideoUpload.textContent = "릴스 영상 파일 업로드 *";
      if (els.videoUploadStatus) {
        els.videoUploadStatus.textContent = "MP4, MOV, WebM 영상 파일 업로드";
      }
      if (els.fileInput) {
        els.fileInput.accept = "image/*";
        els.fileInput.multiple = false;
      }
      if (els.dropzoneTitle) {
        els.dropzoneTitle.textContent = "클릭하거나 썸네일 사진을 여기로 끌어다 놓으세요";
      }
      els.lImageUpload.textContent =
        "릴스 썸네일 사진 (선택 · 미선택 시 영상 첫 장면 자동 적용)";
      if (els.uploadStatus) {
        els.uploadStatus.textContent = "원하는 썸네일 이미지 1장 업로드 (선택사항)";
      }
      els.lDesc.textContent = "릴스 캡션 (선택)";
      els.desc.placeholder = "예: 비하인드 릴스 🦋";
      els.lTags.textContent = "해시태그 (쉼표로 구분)";
      els.tags.placeholder = "예: YENKIVE, reels";
      updateHighlightLimitUI(ctx);
      return;
    }

    if (isChannel) {
      const chKind = els.igChannelKind?.value || "text";
      const fields = ["ig-kind", "ig-channel-kind", "setlog-flags"];
      if (chKind === "text") {
        fields.push("desc");
      } else if (chKind === "photo") {
        fields.push("image-upload", "desc");
      } else {
        fields.push("video-upload", "desc");
      }
      showFields(els, fields);
      if (els.setlogAvatarLabel) els.setlogAvatarLabel.textContent = "원형 프로필 사진 표시";
      if (els.setlogReplyWrap) els.setlogReplyWrap.hidden = true;
      els.lImageUpload.textContent = "🦋 채널 사진 업로드 *";
      if (els.fileInput) {
        els.fileInput.accept = "image/*";
        els.fileInput.multiple = false;
      }
      els.lVideoUpload.textContent = "🦋 채널 영상 업로드 *";
      els.lDesc.textContent = chKind === "text" ? "말풍선 내용 *" : "메모 / 캡션 (선택)";
      els.desc.placeholder =
        chKind === "text" ? "예: 오늘도 고마워요 🦋" : "사진/영상에 대한 간단한 메모";
      updateHighlightLimitUI(ctx);
      return;
    }

    if (isHighlight) {
      showFields(els, ["ig-kind", "ig-music", "image-upload", "desc"]);
      if (els.fileInput) {
        els.fileInput.accept = "image/*,video/*";
        els.fileInput.multiple = true;
      }
      if (els.dropzoneTitle) {
        els.dropzoneTitle.textContent = "클릭하거나 사진·영상 파일을 끌어다 놓으세요";
      }
      els.lImageUpload.textContent = "하이라이트 스토리 사진 / 영상 파일 * (사진·영상 기준 최대 20장)";
      els.uploadStatus.textContent = "사진(JPG, PNG, WebP) 또는 영상(MP4, MOV, WebM) 업로드 가능";
      els.lDesc.textContent = "스토리 문구 (선택)";
      els.desc.placeholder = "예: 2026 겨울 촬영 비하인드 ❄️🦋";
      updateHighlightLimitUI(ctx);
      return;
    }

    // feed
    showFields(els, ["ig-kind", "location", "ig-music", "image-upload", "desc", "tags"]);
    if (els.fileInput) {
      els.fileInput.accept = "image/*,video/*";
      els.fileInput.multiple = true;
    }
    if (els.dropzoneTitle) {
      els.dropzoneTitle.textContent = "클릭하거나 사진·영상을 함께 끌어다 놓으세요";
    }
    els.lImageUpload.textContent =
      "피드 사진 / 영상 업로드 * (혼합 업로드 및 ◀/▶ 순서 변경 가능)";
    els.uploadStatus.textContent =
      "사진(JPG, PNG, WebP, GIF) 및 영상(MP4, MOV, WebM) 혼합 업로드 가능";
    els.lDesc.textContent = "캡션";
    els.desc.placeholder = "예: 겨울 공기 너무 좋다 ❄️💙 오늘 촬영도 무사히 끝!";
    els.lTags.textContent = "해시태그 (쉼표로 구분)";
    els.tags.placeholder = "예: YENKIVE, winter, behind";
    updateHighlightLimitUI(ctx);
    return;
  }

  if (ch === "setlog") {
    const kind = els.setlogKind.value;
    const fields = ["setlog-kind", "setlog-flags"];
    if (kind === "text") {
      fields.push("desc");
    } else {
      fields.push("video-upload");
    }
    showFields(els, fields);
    if (els.setlogAvatarLabel) els.setlogAvatarLabel.textContent = "원형 프로필 사진 표시";
    if (els.setlogReplyWrap) els.setlogReplyWrap.hidden = true;
    els.lVideoUpload.textContent = "짧은 영상 파일 업로드 (2초 클립) *";
    els.lDesc.textContent = "대화 내용 *";
    els.desc.placeholder = "예: 오늘 촬영 끝났다 🦋";
    return;
  }

  if (ch === "rednote") {
    showFields(els, ["title", "image-upload", "desc", "tags"]);
    if (els.fileInput) {
      els.fileInput.accept = "image/*,video/*";
      els.fileInput.multiple = true;
    }
    if (els.dropzoneTitle) {
      els.dropzoneTitle.textContent = "클릭하거나 사진·영상을 함께 끌어다 놓으세요";
    }
    els.lTitle.textContent = "노트 제목 *";
    els.title.placeholder = "예: 겨울 코디 기록 ❄️ 파란 목도리랑 찰떡";
    els.lImageUpload.textContent =
      "사진 / 영상 업로드 * (혼합 업로드 및 ◀/▶ 순서 변경 가능)";
    els.uploadStatus.textContent =
      "사진(JPG, PNG, WebP, GIF) 및 영상(MP4, MOV, WebM) 혼합 업로드 가능";
    els.lDesc.textContent = "노트 본문";
    els.desc.placeholder = "레드노트 게시물 본문 내용을 자유롭게 작성하세요.";
    els.lTags.textContent = "해시태그 (쉼표로 구분)";
    els.tags.placeholder = "예: OOTD, 겨울코디, 데일리";
    return;
  }

  if (ch === "photos") {
    showFields(els, ["photo-album", "image-upload"]);
    if (els.fileInput) {
      els.fileInput.accept = "image/*,video/*";
      els.fileInput.multiple = true;
    }
    if (els.dropzoneTitle) {
      els.dropzoneTitle.textContent = "클릭하거나 사진·영상을 함께 끌어다 놓으세요";
    }
    els.lImageUpload.textContent =
      "앨범에 올릴 사진 / 영상 파일 * (◀/▶ 버튼으로 지정한 순서대로 저장됩니다)";
    els.uploadStatus.textContent =
      "사진(JPG, PNG, WebP, GIF) 및 영상(MP4, MOV, WebM) 여러 개 첨부 가능";
    return;
  }

  if (ch === "videos") {
    showFields(els, ["video-section", "title", "youtube-url", "video-secret", "desc"]);
    els.lTitle.textContent = "영상 제목 (선택)";
    els.title.placeholder = "예: 2026 Winter Tour Live (선택사항)";
    const selectedId = els.videoSection.value;
    const subCfg = (state.menus?.submenus?.videos || []).find((s) => s.id === selectedId);
    const isVertical = subCfg ? Boolean(subCfg.vertical) : selectedId === "lives";
    els.lVideoUrl.textContent = "YouTube 영상 링크 *";
    els.hVideoUrl.textContent = isVertical
      ? "세로 9:16 비율로 표시됩니다. 링크를 넣으면 제목과 썸네일을 자동으로 가져옵니다."
      : "링크를 넣으면 실제 YouTube 제목과 썸네일을 자동으로 가져옵니다.";
    els.videoSecretPwWrap.hidden = !els.videoSecret.checked;
    els.lDesc.textContent = "영상 메모 / 설명 (선택)";
    els.desc.placeholder = "영상에 대한 간단한 메모를 입력하세요.";
    return;
  }

  if (ch === "musics") {
    showFields(els, ["title", "audio-upload", "lyrics-modal-trigger"]);
    els.lTitle.textContent = "곡 제목 *";
    els.title.placeholder = "예: Blue Butterfly (Demo)";
    els.lAudioUpload.textContent = "음원 파일 업로드 (.mp3 / .wav / .m4a) *";
    updateLyricsSyncSummary(state, els);
    return;
  }

  // 커스텀 하단 메뉴 채널
  const customSubs = state.menus?.submenus?.[ch] || [];
  if (els.customSub) {
    const prev = els.customSub.value;
    els.customSub.innerHTML = [
      `<option value="">선택 안 함</option>`,
      ...customSubs.map(
        (s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.label)}</option>`
      ),
    ].join("");
    if (customSubs.some((s) => s.id === prev)) els.customSub.value = prev;
  }
  const fields =
    customSubs.length > 0
      ? ["custom-sub", "title", "image-upload", "desc", "tags"]
      : ["title", "image-upload", "desc", "tags"];
  showFields(els, fields);
  els.lTitle.textContent = "제목 *";
  els.title.placeholder = "제목을 입력하세요";
  els.lImageUpload.textContent = "사진 파일 업로드 (선택)";
  els.lDesc.textContent = "내용";
  els.desc.placeholder = "내용을 입력하세요";
  els.lTags.textContent = "태그 (쉼표로 구분)";
  els.tags.placeholder = "예: daily, memo";
}

export async function fillFormForEdit(ctx, doc, { recordHistory = true } = {}) {
  const { state, els } = ctx;
  const d = doc.data || {};
  const ch = inferChannelFromDoc(state, doc);
  state.editingId = doc.id;
  state.selectedChannel = ch;
  ctx.setAdminMode("write", { recordHistory: false });
  els.form.reset();

  els.title.value = d.title || "";
  els.date.value = d.date || new Date().toISOString().slice(0, 10);
  els.tags.value = Array.isArray(d.tags) ? d.tags.join(", ") : "";
  els.desc.value = d.description || "";
  els.sourceName.value = d.sourceName || "";
  els.location.value = d.location || "";
  if (els.musicArtist) els.musicArtist.value = d.musicArtist || "";
  if (els.musicTitle) els.musicTitle.value = d.musicTitle || "";

  state.mediaItems = [];
  state.uploadedImages = [];
  state.uploadedThumbs = [];
  state.uploadedVideo = null;
  state.uploadedAudio = null;
  state.ytMeta = null;
  els.ytAutoPreview.hidden = true;

  if (ch === "instagram") {
    await refreshInstagramHighlightStats(ctx);
    const kind = d.igKind || "feed";
    if (kind.startsWith("highlight-") && !state.highlightCounts?.has(kind)) {
      state.highlightCounts.set(kind, 0);
      rebuildIgKindOptions(state, els);
    }
    els.igKind.value = kind;
    if (kind === "channel") {
      if (els.igChannelKind) {
        els.igChannelKind.value =
          d.igChannelKind || (d.videoUrl ? "video" : d.images?.length || d.coverUrl ? "photo" : "text");
      }
      if (els.setlogAvatar) {
        els.setlogAvatar.checked = d.setlogShowAvatar !== false;
      }
    }
    if (kind === "reels") {
      if (d.videoUrl) {
        state.uploadedVideo = {
          url: d.videoUrl,
          name: d.videoFileName || "등록된 릴스 영상",
          posterUrl: d.thumbUrl || d.coverUrl || "",
        };
      }
      const customThumb = isSafeHttpUrl(d.customThumbUrl)
        ? d.customThumbUrl
        : Array.isArray(d.images) && isSafeHttpUrl(d.images[0])
          ? d.images[0]
          : "";
      if (customThumb && customThumb !== d.autoPosterUrl) {
        state.mediaItems = [
          {
            type: "image",
            url: customThumb,
            thumbUrl: isSafeHttpUrl(d.thumbUrl) ? d.thumbUrl : customThumb,
            name: "등록된 썸네일",
          },
        ];
      }
    } else if (kind === "channel" && d.videoUrl) {
      state.uploadedVideo = {
        url: d.videoUrl,
        name: d.videoFileName || "등록된 영상 파일",
        posterUrl: d.thumbUrl || d.coverUrl || "",
      };
    } else {
      state.mediaItems = normalizeMediaItems(d);
    }
  } else if (ch === "videos") {
    els.videoUrl.value = d.videoUrl || "";
    els.title.value =
      d.userTitle || (d.title && !d.title.startsWith("YouTube Video (") ? d.title : "") || "";
    const ytId = extractYouTubeId(d.videoUrl);
    if (ytId) {
      state.ytMeta = {
        id: ytId,
        title: d.title || "",
        author: d.sourceName || "YouTube",
        thumb: d.coverUrl || getYouTubeThumbnail(ytId),
      };
      els.ytAutoPreview.hidden = false;
      els.ytAutoThumbImg.src = state.ytMeta.thumb;
      els.ytAutoTitle.textContent = state.ytMeta.title || `YouTube (${ytId})`;
      els.ytAutoSub.textContent = state.ytMeta.author;
    }
    const videoSubs = state.menus?.submenus?.videos || [];
    const matched = videoSubs.find(
      (s) =>
        s.id.toLowerCase() === String(d.category || "").toLowerCase() ||
        s.label.toLowerCase() === String(d.category || "").toLowerCase()
    );
    els.videoSection.value = matched ? matched.id : videoSubs[0]?.id || "lives";
    els.videoSecret.checked = Boolean(d.isSecret);
    els.videoSecretPw.value = d.secretPassword || "";
  } else if (ch === "setlog") {
    els.setlogKind.value = d.videoUrl || d.setlogKind === "video" ? "video" : "text";
    els.setlogAvatar.checked = d.setlogShowAvatar !== false;
    if (els.setlogReply) els.setlogReply.checked = false;
    if (d.videoUrl) {
      state.uploadedVideo = {
        url: d.videoUrl,
        name: d.videoFileName || "등록된 영상 파일",
        posterUrl: d.thumbUrl || d.coverUrl || "",
      };
    }
  } else if (ch === "rednote") {
    state.mediaItems = normalizeMediaItems(d);
  } else if (ch === "photos") {
    const photoSubs = state.menus?.submenus?.photos || [];
    const targetCat = String(d.category || "").trim().toLowerCase();
    const matched = photoSubs.find(
      (s) =>
        s.label.toLowerCase() === targetCat ||
        s.id.toLowerCase() === targetCat
    );
    els.photoAlbum.value = matched ? matched.label : photoSubs[0]?.label || "";
    state.mediaItems = normalizeMediaItems(d);
  } else if (ch === "musics") {
    if (d.audioUrl) {
      state.uploadedAudio = { url: d.audioUrl, name: d.audioFileName || "등록된 음원 파일" };
    }
    if (Array.isArray(d.syncData) && d.syncData.length > 0) {
      state.lyricsSyncData = d.syncData.map((s) => ({
        time: Number(s.time) || 0,
        text: s.text || "",
      }));
    } else {
      const lines = (d.description || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      state.lyricsSyncData = lines.map((text, idx) => ({ time: idx * 3, text }));
    }
    updateLyricsSyncSummary(state, els);
    renderLyricsBuilder(
      els,
      state.lyricsSyncData.length > 0 ? state.lyricsSyncData : [{ time: 0, text: "" }]
    );
    state.mediaItems = normalizeMediaItems(d);
  } else {
    if (els.customSub) els.customSub.value = d.customSubmenu || "";
    state.mediaItems = normalizeMediaItems(d);
  }

  syncLegacyMediaArrays(state);
  renderAllMediaPreviews(ctx);
  els.resetFormBtn.hidden = false;
  syncFormForChannel(ctx);
  if (recordHistory) {
    ctx.pushAdminNav?.({
      mode: "write",
      selectedChannel: ch,
      editingId: doc.id,
    });
  }
  ctx.scrollAdminToTop();
}

function serializeMediaItems(mediaItems) {
  const clean = (mediaItems || [])
    .filter((m) => m && isSafeHttpUrl(m.url))
    .map((m) => ({
      type: m.type === "video" ? "video" : "image",
      url: m.url,
      thumbUrl: isSafeHttpUrl(m.thumbUrl) ? m.thumbUrl : "",
      name: m.name || "",
    }));

  const images = clean.filter((m) => m.type === "image").map((m) => m.url);
  const firstVideo = clean.find((m) => m.type === "video") || null;
  const firstItem = clean[0] || null;
  const coverUrl =
    firstItem?.type === "image"
      ? firstItem.url
      : firstItem?.thumbUrl || images[0] || "";
  const thumbUrl =
    firstItem?.thumbUrl || (firstItem?.type === "image" ? firstItem.url : "") || coverUrl;
  const thumbs = thumbUrl ? [thumbUrl] : [];

  return {
    mediaItems: clean,
    images,
    videoUrl: firstVideo?.url || "",
    videoFileName: firstVideo?.name || "",
    coverUrl,
    thumbUrl,
    thumbs,
  };
}

export async function buildPayloadForChannel(ctx) {
  const { state, els } = ctx;
  const ch = state.selectedChannel;
  const date = els.date.value.trim();
  if (!date) {
    alert("날짜를 선택해 주세요.");
    return null;
  }

  const uploadedVideoUrl = state.uploadedVideo?.url || "";
  const uploadedAudioUrl = state.uploadedAudio?.url || "";
  const youtubeUrl = isSafeHttpUrl(els.videoUrl.value) ? els.videoUrl.value.trim() : "";
  const desc = els.desc.value.trim();
  const tags = els.tags.value
    .split(",")
    .map((t) => t.trim().replace(/^#/, ""))
    .filter(Boolean);
  const musicArtist = (els.musicArtist?.value || "").trim();
  const musicTitle = (els.musicTitle?.value || "").trim();

  if (ch === "instagram") {
    let igKind = els.igKind.value || "feed";

    // 1) Instagram Reels (영상 직접 업로드 + 선택 커스텀 썸네일)
    if (igKind === "reels") {
      if (!uploadedVideoUrl) {
        alert("릴스에 올릴 영상 파일을 업로드해 주세요.");
        return null;
      }
      const customThumbMedia = (state.mediaItems || []).find(
        (m) => m && m.type === "image" && isSafeHttpUrl(m.url)
      );
      const customThumbCover = customThumbMedia?.url || "";
      const customThumbSmall =
        (customThumbMedia && isSafeHttpUrl(customThumbMedia.thumbUrl)
          ? customThumbMedia.thumbUrl
          : "") || customThumbCover;
      const autoPoster =
        (isSafeHttpUrl(state.uploadedVideo?.posterUrl) ? state.uploadedVideo.posterUrl : "") ||
        (isSafeHttpUrl(state.uploadedThumbs?.[0]) ? state.uploadedThumbs[0] : "");
      const finalCover = customThumbCover || autoPoster;
      const finalThumb = customThumbSmall || autoPoster;
      return {
        channel: "instagram",
        igKind: "reels",
        title: desc ? desc.slice(0, 60) : `Instagram Reel ${date}`,
        date,
        mediaType: "video",
        category: "Instagram",
        aspect: "vertical",
        youtubeId: "",
        musicArtist,
        musicTitle,
        tags,
        description: desc,
        images: finalCover ? [finalCover] : [],
        coverUrl: finalCover,
        thumbUrl: finalThumb,
        thumbs: finalThumb ? [finalThumb] : [],
        customThumbUrl: customThumbCover,
        autoPosterUrl: autoPoster,
        videoUrl: uploadedVideoUrl,
        videoFileName: state.uploadedVideo?.name || "",
        sourceName: "yena",
        sourceUrl: "",
      };
    }

    // 2) Instagram 🦋 채널 (텍스트 / 사진 / 영상)
    if (igKind === "channel") {
      const chKind = els.igChannelKind?.value || "text";
      const showAvatar = els.setlogAvatar ? Boolean(els.setlogAvatar.checked) : true;
      if (chKind === "text") {
        if (!desc) {
          alert("말풍선 내용을 입력해 주세요.");
          els.desc?.focus();
          return null;
        }
        return {
          channel: "instagram",
          igKind: "channel",
          igChannelKind: "text",
          setlogShowAvatar: showAvatar,
          title: desc.slice(0, 40),
          date,
          mediaType: "note",
          category: "Instagram",
          tags: [],
          description: desc,
          images: [],
          coverUrl: "",
          thumbUrl: "",
          videoUrl: "",
          sourceName: "yena",
          sourceUrl: "",
        };
      }
      if (chKind === "photo") {
        const serialized = serializeMediaItems(
          state.mediaItems.filter((m) => m.type === "image")
        );
        if (serialized.images.length === 0) {
          alert("🦋 채널에 올릴 사진을 업로드해 주세요.");
          return null;
        }
        return {
          channel: "instagram",
          igKind: "channel",
          igChannelKind: "photo",
          setlogShowAvatar: showAvatar,
          title: desc ? desc.slice(0, 40) : `🦋 ${date}`,
          date,
          mediaType: "photo",
          category: "Instagram",
          tags: [],
          description: desc,
          images: serialized.images,
          coverUrl: serialized.coverUrl,
          thumbUrl: serialized.thumbUrl,
          thumbs: serialized.thumbs,
          videoUrl: "",
          sourceName: "yena",
          sourceUrl: "",
        };
      }
      if (!uploadedVideoUrl) {
        alert("🦋 채널에 올릴 영상 파일을 업로드해 주세요.");
        return null;
      }
      const poster = state.uploadedVideo?.posterUrl || state.uploadedThumbs[0] || "";
      return {
        channel: "instagram",
        igKind: "channel",
        igChannelKind: "video",
        setlogShowAvatar: showAvatar,
        title: desc ? desc.slice(0, 40) : `🦋 ${date}`,
        date,
        mediaType: "video",
        category: "Instagram",
        tags: [],
        description: desc,
        images: poster ? [poster] : [],
        coverUrl: poster,
        thumbUrl: poster,
        thumbs: poster ? [poster] : [],
        videoUrl: uploadedVideoUrl,
        videoFileName: state.uploadedVideo?.name || "",
        sourceName: "yena",
        sourceUrl: "",
      };
    }

    // 3) Instagram 하이라이트 (사진 + 영상 지원, 개수 제한 없음)
    if (igKind.startsWith("highlight-")) {
      if (igKind === "highlight-__new__") {
        const newName = (els.igNewHighlight?.value || "").trim();
        if (!newName) {
          alert("새 하이라이트 이름을 입력해 주세요.");
          els.igNewHighlight?.focus();
          return null;
        }
        igKind = `highlight-${newName}`;
      }

      const serialized = serializeMediaItems(state.mediaItems);
      if (serialized.mediaItems.length === 0) {
        alert("하이라이트에 올릴 사진 또는 영상 파일을 업로드해 주세요.");
        return null;
      }

      if (state.editingId) {
        const first = serialized.mediaItems[0];
        return {
          channel: "instagram",
          igKind,
          title: `instagram highlight ${date}`,
          date,
          mediaType: first.type === "video" ? "video" : "photo",
          category: "Instagram",
          musicArtist,
          musicTitle,
          tags: [],
          description: desc,
          mediaItems: serialized.mediaItems,
          images: serialized.images,
          coverUrl: serialized.coverUrl,
          thumbUrl: serialized.thumbUrl,
          thumbs: serialized.thumbs,
          videoUrl: serialized.videoUrl,
          videoFileName: serialized.videoFileName,
          sourceName: "yena",
          sourceUrl: "",
        };
      }

      // 여러 슬라이드를 한 번에 올릴 때 순서대로 개별 스토리 슬라이드로 저장
      const batchTs = Date.now();
      return serialized.mediaItems.map((m, idx) => ({
        channel: "instagram",
        igKind,
        title: `instagram highlight ${date}`,
        date,
        order: idx,
        batchCreatedAt: batchTs,
        mediaType: m.type === "video" ? "video" : "photo",
        category: "Instagram",
        musicArtist,
        musicTitle,
        tags: [],
        description: desc,
        mediaItems: [m],
        images: m.type === "image" ? [m.url] : m.thumbUrl ? [m.thumbUrl] : [],
        coverUrl: m.type === "image" ? m.url : m.thumbUrl || "",
        thumbUrl: m.thumbUrl || (m.type === "image" ? m.url : ""),
        thumbs: m.thumbUrl ? [m.thumbUrl] : [],
        videoUrl: m.type === "video" ? m.url : "",
        videoFileName: m.type === "video" ? m.name || "" : "",
        sourceName: "yena",
        sourceUrl: "",
      }));
    }

    // 4) Instagram 피드 (사진/영상 혼합 캐러셀 + 배경 음악)
    const serialized = serializeMediaItems(state.mediaItems);
    if (serialized.mediaItems.length === 0) {
      alert("Instagram 피드에 올릴 사진 또는 영상 파일을 업로드해 주세요.");
      return null;
    }
    return {
      channel: "instagram",
      igKind: "feed",
      title: `instagram ${date}`,
      date,
      mediaType:
        serialized.mediaItems.length === 1 && serialized.mediaItems[0].type === "video"
          ? "video"
          : "photo",
      category: "Instagram",
      location: els.location.value.trim(),
      musicArtist,
      musicTitle,
      tags,
      description: desc,
      mediaItems: serialized.mediaItems,
      images: serialized.images,
      coverUrl: serialized.coverUrl,
      thumbUrl: serialized.thumbUrl,
      thumbs: serialized.thumbs,
      videoUrl: serialized.videoUrl,
      videoFileName: serialized.videoFileName,
      sourceName: "yena",
      sourceUrl: "",
    };
  }

  if (ch === "musics") {
    const title = els.title.value.trim();
    if (!title) {
      alert("곡 제목을 입력해 주세요.");
      return null;
    }
    let durationSec = 180;
    if (uploadedAudioUrl) {
      try {
        durationSec = await new Promise((resolve) => {
          const audio = new Audio();
          audio.preload = "metadata";
          let settled = false;
          const finish = (sec) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            audio.onloadedmetadata = null;
            audio.onerror = null;
            audio.pause?.();
            if (typeof audio.removeAttribute === "function") {
              audio.removeAttribute("src");
            } else {
              audio.src = "";
            }
            audio.load?.();
            resolve(sec);
          };
          const timer = setTimeout(() => finish(180), 3000);
          audio.onloadedmetadata = () => finish(Math.round(audio.duration || 180));
          audio.onerror = () => finish(180);
          audio.src = uploadedAudioUrl;
        });
      } catch {}
    }

    const serialized = serializeMediaItems(state.mediaItems);
    const syncData = state.lyricsSyncData.slice().sort((a, b) => a.time - b.time);
    const syncedDesc =
      syncData.map((row) => row.text).filter(Boolean).join("\n") || desc;

    return {
      channel: "musics",
      title,
      date,
      mediaType: "note",
      category: "Musics",
      tags: [],
      description: syncedDesc,
      images: serialized.images,
      coverUrl: serialized.coverUrl,
      videoUrl: "",
      audioUrl: uploadedAudioUrl,
      audioFileName: state.uploadedAudio?.name || "",
      durationSec,
      syncData,
      sourceName: "",
      sourceUrl: "",
    };
  }

  if (ch === "setlog") {
    const setlogKind = els.setlogKind.value;
    if (setlogKind === "text" && !desc) {
      alert("대화 내용을 입력해 주세요.");
      return null;
    }
    if (setlogKind === "video" && !uploadedVideoUrl) {
      alert("Setlog에 올릴 짧은 영상 파일을 업로드해 주세요.");
      return null;
    }
    const poster = state.uploadedVideo?.posterUrl || state.uploadedThumbs[0] || "";
    const title = setlogKind === "text" ? desc.slice(0, 40) : `Setlog ${date}`;
    return {
      channel: "setlog",
      setlogKind,
      setlogShowAvatar: els.setlogAvatar.checked,
      setlogIsReply: false,
      title,
      date,
      mediaType: setlogKind === "text" ? "note" : "video",
      category: "Setlog",
      tags: [],
      description: setlogKind === "text" ? desc : "",
      images: setlogKind === "video" && poster ? [poster] : [],
      coverUrl: setlogKind === "video" ? poster : "",
      thumbUrl: setlogKind === "video" ? poster : "",
      thumbs: setlogKind === "video" && poster ? [poster] : [],
      videoUrl: setlogKind === "video" ? uploadedVideoUrl : "",
      videoFileName: setlogKind === "video" ? state.uploadedVideo?.name || "" : "",
      sourceName: "Setlog",
      sourceUrl: "",
    };
  }

  if (ch === "rednote") {
    const title = els.title.value.trim();
    if (!title) {
      alert("Rednote 노트 제목을 입력해 주세요.");
      return null;
    }
    const serialized = serializeMediaItems(state.mediaItems);
    if (serialized.mediaItems.length === 0) {
      alert("Rednote에 올릴 사진 또는 영상 파일을 업로드해 주세요.");
      return null;
    }
    return {
      channel: "rednote",
      title,
      date,
      mediaType:
        serialized.mediaItems.length === 1 && serialized.mediaItems[0].type === "video"
          ? "video"
          : "photo",
      category: "Rednote",
      tags,
      description: desc,
      mediaItems: serialized.mediaItems,
      images: serialized.images,
      coverUrl: serialized.coverUrl,
      thumbUrl: serialized.thumbUrl,
      thumbs: serialized.thumbs,
      videoUrl: serialized.videoUrl,
      videoFileName: serialized.videoFileName,
      sourceName: "YEN",
      sourceUrl: "",
    };
  }

  if (ch === "photos") {
    const albumItems = (state.mediaItems || []).filter(
      (m) => (m.type === "image" || m.type === "video") && isSafeHttpUrl(m.url)
    );
    if (albumItems.length === 0) {
      alert("앨범에 올릴 사진 또는 영상 파일을 1개 이상 업로드해 주세요.");
      return null;
    }
    const album = String(els.photoAlbum?.value || "").trim();
    if (!album) {
      alert("카테고리를 선택하거나 새 카테고리를 추가해 주세요.");
      els.photoAlbumNew?.focus?.();
      return null;
    }
    const toPhotoPayload = (item, extra = {}) => {
      if (item.type === "video") {
        const poster = isSafeHttpUrl(item.thumbUrl) ? item.thumbUrl : "";
        const dur = Number.isFinite(Number(item.durationSec)) ? Number(item.durationSec) : 0;
        return {
          channel: "photos",
          title: "Video",
          date,
          ...extra,
          mediaType: "video",
          category: album,
          tags: [album],
          description: "",
          mediaItems: [
            {
              type: "video",
              url: item.url,
              thumbUrl: poster,
              name: item.name || "",
              durationSec: dur,
            },
          ],
          images: poster ? [poster] : [],
          coverUrl: poster,
          thumbUrl: poster,
          thumbs: poster ? [poster] : [],
          videoUrl: item.url,
          videoFileName: item.name || "",
          durationSec: dur,
          sourceName: album,
          sourceUrl: "",
        };
      }
      return {
        channel: "photos",
        title: "Photo",
        date,
        ...extra,
        mediaType: "photo",
        category: album,
        tags: [album],
        description: "",
        images: [item.url],
        coverUrl: item.url,
        thumbUrl: item.thumbUrl || item.url,
        videoUrl: "",
        sourceName: album,
        sourceUrl: "",
      };
    };

    if (state.editingId) {
      return toPhotoPayload(albumItems[0]);
    }

    // 사용자가 ◀ / ▶ 버튼으로 지정한 순서를 앨범 목록에 그대로 반영하기 위해 order + batchCreatedAt 부여
    const batchTs = Date.now();
    return albumItems.map((item, idx) =>
      toPhotoPayload(item, { order: idx, batchCreatedAt: batchTs })
    );
  }

  if (ch === "videos") {
    const section = els.videoSection.value;
    const title = els.title.value.trim();
    const ytId = extractYouTubeId(youtubeUrl);
    if (!youtubeUrl || !ytId) {
      alert("올바른 YouTube 영상 링크를 입력해 주세요.");
      return null;
    }
    const isSecret = Boolean(els.videoSecret.checked);
    const secretPassword = isSecret ? els.videoSecretPw.value.trim() : "";
    if (isSecret && !secretPassword) {
      alert("비밀글 비밀번호를 입력해 주세요.");
      els.videoSecretPw.focus();
      return null;
    }
    let meta = state.ytMeta && state.ytMeta.id === ytId ? state.ytMeta : null;
    if (!meta) {
      meta = await fetchYouTubeMeta(ctx, youtubeUrl);
    }
    const thumb = meta?.thumb || getYouTubeThumbnail(ytId);
    const subCfg = (state.menus?.submenus?.videos || []).find((s) => s.id === section);
    const isShortsUrl = /youtube\.com\/shorts\//i.test(youtubeUrl);
    const isVertical =
      isShortsUrl || (subCfg ? Boolean(subCfg.vertical) : section === "lives");
    return {
      channel: "videos",
      title: title || meta?.title || `YouTube Video (${ytId})`,
      userTitle: title,
      date,
      mediaType: "video",
      category: section,
      aspect: isVertical ? "vertical" : "horizontal",
      isSecret,
      secretPassword,
      tags: [subCfg?.label || section],
      description: desc,
      images: [],
      coverUrl: thumb,
      videoUrl: youtubeUrl,
      sourceName: meta?.author || "YouTube",
      sourceUrl: youtubeUrl,
    };
  }

  // 커스텀 하단 메뉴 저장
  const title = els.title.value.trim();
  if (!title) {
    alert("제목을 입력해 주세요.");
    return null;
  }
  const serialized = serializeMediaItems(state.mediaItems);
  const customTab = (state.menus?.tabs || []).find((t) => t.id === ch);
  return {
    channel: ch,
    customSubmenu: els.customSub?.value || "",
    title,
    date,
    mediaType: serialized.images.length > 0 ? "photo" : "note",
    category: ch,
    tags,
    description: desc,
    images: serialized.images,
    coverUrl: serialized.coverUrl,
    thumbUrl: serialized.thumbUrl,
    videoUrl: "",
    sourceName: customTab?.label || ch,
    sourceUrl: "",
  };
}
