import { SITE_CONFIG } from "../config.js";
import { escapeHtml } from "../shared.js";

function generateRandomToken(length = 8) {
  if (window.crypto && typeof window.crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(Math.ceil(length / 2));
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
      .join("")
      .slice(0, length);
  }
  return Math.random().toString(36).slice(2, 2 + length).padEnd(length, "0");
}

function getSafeExtension(file) {
  const match = String(file.name || "").toLowerCase().match(/\.([a-z0-9]{1,8})$/);
  if (match) return match[1] === "jpeg" ? "jpg" : match[1];
  const mime = String(file.type || "").toLowerCase();
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "gif";
  if (mime === "video/mp4") return "mp4";
  if (mime === "video/quicktime") return "mov";
  if (mime === "video/webm") return "webm";
  if (mime === "audio/mpeg") return "mp3";
  if (mime === "audio/wav") return "wav";
  if (mime === "audio/mp4" || mime === "audio/x-m4a") return "m4a";
  return "bin";
}

function loadImageElementFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

export const MAX_IMAGE_UPLOAD_WIDTH = 800;

export function computeResizedDimensions(width, height, maxWidth = MAX_IMAGE_UPLOAD_WIDTH) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  const limit = Number(maxWidth) || MAX_IMAGE_UPLOAD_WIDTH;
  if (w <= 0 || h <= 0) {
    return { width: 0, height: 0, resized: false };
  }
  if (w > limit) {
    return {
      width: limit,
      height: Math.max(1, Math.round((h * limit) / w)),
      resized: true,
    };
  }
  return { width: w, height: h, resized: false };
}

function normalizeImageFilename(name, targetMime) {
  const base = String(name || "image").trim() || "image";
  const targetExt = targetMime === "image/webp" ? "webp" : "jpg";
  if (/\.[a-z0-9]{1,8}$/i.test(base)) {
    return base.replace(/\.[a-z0-9]{1,8}$/i, `.${targetExt}`);
  }
  return `${base}.${targetExt}`;
}

/**
 * 업로드할 이미지를 최적화합니다:
 * - 가로길이가 800px을 초과하면 비율을 유지해 가로 800px로 축소
 * - 모든 PNG 이미지는 용량 절약을 위해 JPG로 변환 (투명 배경은 흰색 처리)
 */
export async function optimizeImageForUpload(
  file,
  { maxWidth = MAX_IMAGE_UPLOAD_WIDTH, quality = 0.9 } = {}
) {
  if (!file) return file;
  const mime = String(file.type || "").toLowerCase();
  const name = String(file.name || "");
  const isGif = mime === "image/gif" || /\.gif$/i.test(name);
  const isPng = mime === "image/png" || /\.png$/i.test(name);
  const isImage =
    mime.startsWith("image/") || /\.(png|jpe?g|webp|bmp|avif)$/i.test(name);

  if (!isImage || isGif) return file;

  let width = 0;
  let height = 0;
  let source = null;

  try {
    if (typeof createImageBitmap === "function") {
      source = await createImageBitmap(file);
      width = source.width;
      height = source.height;
    } else {
      source = await loadImageElementFromFile(file);
      width = source.naturalWidth || source.width;
      height = source.naturalHeight || source.height;
    }

    const dims = computeResizedDimensions(width, height, maxWidth);
    if (dims.width <= 0 || dims.height <= 0) return file;
    if (!isPng && !dims.resized) return file;

    const canvas = document.createElement("canvas");
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    const desiredMime = isPng
      ? "image/jpeg"
      : mime === "image/webp"
        ? "image/webp"
        : "image/jpeg";

    if (desiredMime === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, dims.width, dims.height);
    }
    ctx.imageSmoothingEnabled = true;
    if ("imageSmoothingQuality" in ctx) {
      ctx.imageSmoothingQuality = "high";
    }
    ctx.drawImage(source, 0, 0, dims.width, dims.height);

    let finalMime = desiredMime;
    let blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, finalMime, quality)
    );
    if (!blob && finalMime !== "image/jpeg") {
      finalMime = "image/jpeg";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, dims.width, dims.height);
      ctx.drawImage(source, 0, 0, dims.width, dims.height);
      blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality)
      );
    }
    if (!blob) return file;

    const outName = normalizeImageFilename(name || "image", finalMime);
    return new File([blob], outName, {
      type: finalMime,
      lastModified: Date.now(),
    });
  } finally {
    if (source && typeof source.close === "function") {
      source.close();
    }
  }
}

/**
 * 기존 호환용 별칭: PNG->JPG 변환 및 가로 800px 초과 이미지 축소
 */
export async function convertPngToHighQualityJpg(file) {
  return optimizeImageForUpload(file);
}

function buildUniqueUploadFile(file, prefix = "") {
  const ext = getSafeExtension(file);
  const datePart = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const timePart = Date.now().toString(36);
  const randPart = generateRandomToken(8);
  const cleanPrefix = prefix ? `${prefix.replace(/^\/+|\/+$/g, "")}/` : "";
  const uniqueName = `${cleanPrefix}${datePart}-${timePart}-${randPart}.${ext}`;
  return new File([file], uniqueName, {
    type: file.type || "application/octet-stream",
    lastModified: Date.now(),
  });
}

export async function uploadMediaFile(state, file, onProgress, prefix = "") {
  const convertedFile = await optimizeImageForUpload(file);
  const displayName = convertedFile.name;
  const uploadFile = buildUniqueUploadFile(convertedFile, prefix);

  if (SITE_CONFIG.r2UploadUrl) {
    const formData = new FormData();
    formData.append("file", uploadFile, uploadFile.name);
    formData.append("filename", uploadFile.name);
    const res = await fetch(SITE_CONFIG.r2UploadUrl, {
      method: "POST",
      body: formData,
    });
    if (!res.ok) {
      throw new Error(`R2 업로드 실패 (${res.status})`);
    }
    const data = await res.json();
    if (!data?.url) throw new Error("R2 응답에 url이 없습니다.");
    return { url: data.url, name: displayName, storedName: uploadFile.name };
  }

  const uploaded = await state.admin.media.upload(uploadFile, { onProgress });
  if (!uploaded?.url) {
    throw new Error("업로드된 파일 URL을 받지 못했습니다.");
  }
  return { url: uploaded.url, name: displayName, storedName: uploadFile.name };
}

/**
 * 원본 이미지에서 360px 가벼운 썸네일 파일 생성
 */
export async function createThumbnailFile(file, maxSize = 360) {
  let width = 0;
  let height = 0;
  let source = null;

  try {
    if (typeof createImageBitmap === "function") {
      source = await createImageBitmap(file);
      width = source.width;
      height = source.height;
    } else {
      source = await loadImageElementFromFile(file);
      width = source.naturalWidth || source.width;
      height = source.naturalHeight || source.height;
    }

    const longest = Math.max(width, height);
    const scale = longest > maxSize ? maxSize / longest : 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(source, 0, 0, targetW, targetH);

    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.78)
    );
    if (!blob) return file;

    return new File([blob], `thumb-${Date.now()}.jpg`, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  } finally {
    if (source && typeof source.close === "function") {
      source.close();
    }
  }
}

export async function extractVideoPosterAndDuration(videoFile, maxWidth = 360) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(videoFile);
    const video = document.createElement("video");
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";

    let durationSec = 0;
    const cleanup = () => URL.revokeObjectURL(url);

    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        durationSec = video.duration;
      }
      video.currentTime = Math.min(0.5, (video.duration || 1) * 0.2);
    };

    video.onseeked = () => {
      try {
        const rawW = video.videoWidth || 720;
        const rawH = video.videoHeight || 1280;
        const scale = rawW > maxWidth ? maxWidth / rawW : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(rawW * scale));
        canvas.height = Math.max(1, Math.round(rawH * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            cleanup();
            resolve({
              posterFile: blob ? new File([blob], "poster.jpg", { type: "image/jpeg" }) : null,
              durationSec,
            });
          },
          "image/jpeg",
          0.78
        );
      } catch {
        cleanup();
        resolve({ posterFile: null, durationSec });
      }
    };

    video.onerror = () => {
      cleanup();
      resolve({ posterFile: null, durationSec });
    };
  });
}

export async function extractVideoPosterFile(videoFile, maxWidth = 360) {
  const { posterFile } = await extractVideoPosterAndDuration(videoFile, maxWidth);
  return posterFile;
}

export async function extractEmbeddedAudioCover(file) {
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);

    if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
      const view = new DataView(buffer);
      const tagSize =
        ((bytes[6] & 0x7f) << 21) |
        ((bytes[7] & 0x7f) << 14) |
        ((bytes[8] & 0x7f) << 7) |
        (bytes[9] & 0x7f);
      let pos = 10;
      const end = Math.min(bytes.length, 10 + tagSize);

      while (pos + 10 < end) {
        const frameId = String.fromCharCode(
          bytes[pos],
          bytes[pos + 1],
          bytes[pos + 2],
          bytes[pos + 3]
        );
        if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
        const frameSize = view.getUint32(pos + 4);
        if (frameSize <= 0 || pos + 10 + frameSize > end) break;

        if (frameId === "APIC") {
          let p = pos + 10;
          const encoding = bytes[p++];
          let mime = "";
          while (p < pos + 10 + frameSize && bytes[p] !== 0) {
            mime += String.fromCharCode(bytes[p++]);
          }
          p += 2;
          if (encoding === 1 || encoding === 2) {
            while (
              p + 1 < pos + 10 + frameSize &&
              !(bytes[p] === 0 && bytes[p + 1] === 0)
            ) {
              p += 2;
            }
            p += 2;
          } else {
            while (p < pos + 10 + frameSize && bytes[p] !== 0) p++;
            p++;
          }
          const imgBytes = bytes.slice(p, pos + 10 + frameSize);
          if (imgBytes.length > 100) {
            const type = mime.includes("png") ? "image/png" : "image/jpeg";
            return new File([imgBytes], type === "image/png" ? "cover.png" : "cover.jpg", {
              type,
            });
          }
        }
        pos += 10 + frameSize;
      }
    }

    for (let i = 0; i < Math.min(bytes.length - 16, 500000); i++) {
      if (
        bytes[i] === 0x63 &&
        bytes[i + 1] === 0x6f &&
        bytes[i + 2] === 0x76 &&
        bytes[i + 3] === 0x72
      ) {
        const view = new DataView(buffer);
        const dataAtomSize = view.getUint32(i + 4);
        const atomName = String.fromCharCode(
          bytes[i + 8],
          bytes[i + 9],
          bytes[i + 10],
          bytes[i + 11]
        );
        if (atomName === "data" && dataAtomSize > 16 && i + 4 + dataAtomSize <= bytes.length) {
          const imgBytes = bytes.slice(i + 20, i + 4 + dataAtomSize);
          const isPng = imgBytes[0] === 0x89 && imgBytes[1] === 0x50;
          const type = isPng ? "image/png" : "image/jpeg";
          return new File([imgBytes], isPng ? "cover.png" : "cover.jpg", { type });
        }
      }
    }
  } catch (err) {
    console.warn("내장 앨범아트 추출 실패:", err);
  }
  return null;
}

/**
 * 혼합 미디어 배열(state.mediaItems)을 기존 uploadedImages/uploadedThumbs와 동기화
 */
export function syncLegacyMediaArrays(state) {
  state.uploadedImages = state.mediaItems
    .filter((m) => m.type === "image")
    .map((m) => m.url);
  state.uploadedThumbs = state.mediaItems
    .map((m) => m.thumbUrl)
    .filter(Boolean);
}

export function renderUploadedPreviews(ctx) {
  const { state, els } = ctx;
  const items = state.mediaItems || [];
  if (items.length === 0) {
    els.uploadedPreviews.hidden = true;
    els.uploadedPreviews.innerHTML = "";
    return;
  }

  els.uploadedPreviews.hidden = false;
  els.uploadedPreviews.innerHTML = items
    .map((item, idx) => {
      const isVideo = item.type === "video";
      const previewUrl = item.thumbUrl || (isVideo ? "" : item.url);
      const isFirst = idx === 0;
      const isLast = idx === items.length - 1;
      const mediaThumbHtml = isVideo
        ? previewUrl
          ? `<img src="${escapeHtml(previewUrl)}" alt="${escapeHtml(item.name || `영상 ${idx + 1}`)}" />`
          : `<video src="${escapeHtml(item.url)}#t=0.1" muted playsinline preload="metadata"></video>`
        : `<img src="${escapeHtml(previewUrl || item.url)}" alt="${escapeHtml(item.name || `사진 ${idx + 1}`)}" />`;

      return `
        <div class="upload-thumb${isVideo ? " is-video-thumb" : ""}" data-media-idx="${idx}" draggable="true">
          ${mediaThumbHtml}
          <span class="upload-thumb-order">${idx + 1}</span>
          ${isVideo ? `<span class="upload-thumb-video-badge">▶ 영상</span>` : ""}
          <button type="button" class="upload-thumb-remove" data-remove-idx="${idx}" aria-label="제거">×</button>
          <div class="upload-thumb-controls">
            <button type="button" class="upload-thumb-move" data-move-idx="${idx}" data-move-dir="-1" aria-label="앞으로 이동" ${isFirst ? "disabled" : ""}>◀</button>
            <button type="button" class="upload-thumb-move" data-move-idx="${idx}" data-move-dir="1" aria-label="뒤로 이동" ${isLast ? "disabled" : ""}>▶</button>
          </div>
        </div>
      `;
    })
    .join("");
}

export function renderUploadedVideoPreview(ctx) {
  const { state, els } = ctx;
  if (!state.uploadedVideo?.url) {
    els.uploadedVideoPreview.hidden = true;
    els.uploadedVideoPreview.innerHTML = "";
    return;
  }
  els.uploadedVideoPreview.hidden = false;
  els.uploadedVideoPreview.innerHTML = `
    <div class="uploaded-file-top">
      <span class="uploaded-file-name">🎬 ${escapeHtml(state.uploadedVideo.name || "업로드된 영상")}</span>
      <button type="button" class="btn btn-danger btn-sm" id="remove-video-btn">제거</button>
    </div>
    <video src="${escapeHtml(state.uploadedVideo.url)}" controls playsinline muted preload="metadata"></video>
  `;
  const removeBtn = document.getElementById("remove-video-btn");
  if (removeBtn) {
    removeBtn.onclick = () => {
      state.uploadedVideo = null;
      els.videoUploadStatus.textContent = "MP4, MOV, WebM 영상 파일 업로드";
      renderUploadedVideoPreview(ctx);
    };
  }
}

export function renderUploadedAudioPreview(ctx) {
  const { state, els } = ctx;
  const prevAudio = els.uploadedAudioPreview?.querySelector?.("#admin-audio-player");
  if (prevAudio) {
    prevAudio.pause?.();
    if (typeof prevAudio.removeAttribute === "function") {
      prevAudio.removeAttribute("src");
    } else {
      prevAudio.src = "";
    }
    prevAudio.load?.();
  }
  if (!state.uploadedAudio?.url) {
    els.uploadedAudioPreview.hidden = true;
    els.uploadedAudioPreview.innerHTML = "";
    return;
  }
  els.uploadedAudioPreview.hidden = false;
  els.uploadedAudioPreview.innerHTML = `
    <div class="uploaded-file-top">
      <span class="uploaded-file-name">🎵 ${escapeHtml(state.uploadedAudio.name || "업로드된 음원")}</span>
      <button type="button" class="btn btn-danger btn-sm" id="remove-audio-btn">제거</button>
    </div>
    <audio id="admin-audio-player" src="${escapeHtml(state.uploadedAudio.url)}" controls preload="metadata" style="width:100%; margin-top:6px;"></audio>
  `;
  const removeBtn = document.getElementById("remove-audio-btn");
  if (removeBtn) {
    removeBtn.onclick = () => {
      state.uploadedAudio = null;
      els.audioUploadStatus.textContent = "MP3, WAV, M4A, AAC 음원 파일 업로드";
      renderUploadedAudioPreview(ctx);
    };
  }
}

export function renderAllMediaPreviews(ctx) {
  renderUploadedPreviews(ctx);
  renderUploadedVideoPreview(ctx);
  renderUploadedAudioPreview(ctx);
}

/**
 * 첫 번째 슬라이드가 변경되었을 때 360px 썸네일이 아직 없다면(원본 File이 메모리에 있을 경우) 자동 생성
 */
async function ensureFirstSlideThumb(ctx) {
  const { state } = ctx;
  const first = state.mediaItems?.[0];
  if (!first || first.type !== "image" || first.thumbUrl || !first._file || !state.admin) {
    return;
  }
  try {
    const thumbFile = await createThumbnailFile(first._file, 360);
    const thumbResult = await uploadMediaFile(state, thumbFile, null, "thumbs");
    first.thumbUrl = thumbResult.url;
    syncLegacyMediaArrays(state);
  } catch (err) {
    console.warn("첫 번째 슬라이드 썸네일 보완 생성 실패:", err);
  }
}

export async function moveMediaItem(ctx, index, delta) {
  const { state } = ctx;
  const target = index + delta;
  if (
    !Array.isArray(state.mediaItems) ||
    index < 0 ||
    index >= state.mediaItems.length ||
    target < 0 ||
    target >= state.mediaItems.length
  ) {
    return;
  }

  const [moved] = state.mediaItems.splice(index, 1);
  state.mediaItems.splice(target, 0, moved);
  syncLegacyMediaArrays(state);
  renderUploadedPreviews(ctx);

  if (index === 0 || target === 0) {
    await ensureFirstSlideThumb(ctx);
    renderUploadedPreviews(ctx);
  }
  ctx.onMediaListChanged?.();
}

export async function removeMediaItem(ctx, index) {
  const { state } = ctx;
  if (!Array.isArray(state.mediaItems) || index < 0 || index >= state.mediaItems.length) {
    return;
  }
  state.mediaItems.splice(index, 1);
  syncLegacyMediaArrays(state);
  renderUploadedPreviews(ctx);

  if (index === 0 && state.mediaItems.length > 0) {
    await ensureFirstSlideThumb(ctx);
    renderUploadedPreviews(ctx);
  }
  ctx.onMediaListChanged?.();
}

function channelAllowsVideoInUnifiedDropzone(state, els) {
  const ch = state.selectedChannel;
  if (ch === "rednote" || ch === "photos") return true;
  if (ch === "instagram") {
    const igKind = els.igKind?.value || "feed";
    return igKind === "feed" || igKind.startsWith("highlight-");
  }
  return false;
}

/**
 * 통합 미디어 업로더 (사진 + 영상 혼합 / 다중 업로드)
 * - Photos / Instagram Channel Photo / Custom: 사진만 허용
 * - Instagram Feed / Instagram Highlight / Rednote: 사진 + 영상 혼합 허용
 * - 썸네일 최적화 정책 유지: Photos(개별 사진) 및 첫 번째 슬라이드만 360px 썸네일 생성
 */
export async function handleUnifiedMediaUpload(ctx, fileList) {
  const { state, els } = ctx;
  const allowVideo = channelAllowsVideoInUnifiedDropzone(state, els);
  const files = Array.from(fileList || []).filter((f) => {
    if (f.type.startsWith("image/")) return true;
    if (allowVideo && f.type.startsWith("video/")) return true;
    return false;
  });
  if (files.length === 0) return;

  if (!state.admin) {
    alert("먼저 '관리자 로그인'을 해 주세요.");
    return;
  }

  const isIgReelsThumb =
    state.selectedChannel === "instagram" && els.igKind?.value === "reels";
  const targetFiles = isIgReelsThumb ? files.slice(0, 1) : files;

  for (let i = 0; i < targetFiles.length; i += 1) {
    const file = targetFiles[i];
    const isVideo = file.type.startsWith("video/");
    els.uploadStatus.textContent = `업로드 중 (${i + 1}/${targetFiles.length}): ${file.name}`;

    try {
      const result = await uploadMediaFile(state, file, (info) => {
        if (info?.stage) {
          els.uploadStatus.textContent = `${isVideo ? "영상" : "원본"} 업로드 중 (${i + 1}/${targetFiles.length}) · ${info.stage}`;
        }
      });

      let thumbUrl = "";
      let durationSec = 0;
      if (isVideo) {
        // 영상은 첫 번째 슬라이드이거나 프리뷰 표시용으로 360px 포스터 및 영상 길이 추출
        els.uploadStatus.textContent = `영상 썸네일 추출 중 (${i + 1}/${targetFiles.length}): ${file.name}`;
        const extracted = await extractVideoPosterAndDuration(file, 360);
        durationSec = extracted.durationSec || 0;
        if (extracted.posterFile) {
          const posterUploaded = await uploadMediaFile(state, extracted.posterFile, null, "thumbs");
          thumbUrl = posterUploaded.url;
        }
      } else {
        // 썸네일 최적화 정책: Photos(개별 사진), 하이라이트(개별 스토리), 릴스 썸네일 또는 첫 번째 슬라이드만 360px 썸네일 생성
        const isIgHighlight =
          state.selectedChannel === "instagram" &&
          String(els.igKind?.value || "").startsWith("highlight-");
        const needThumb =
          state.selectedChannel === "photos" ||
          isIgHighlight ||
          isIgReelsThumb ||
          state.mediaItems.length === 0;
        if (needThumb) {
          els.uploadStatus.textContent = `360px 썸네일 생성 중 (${i + 1}/${targetFiles.length}): ${file.name}`;
          const thumbFile = await createThumbnailFile(file, 360);
          const thumbResult = await uploadMediaFile(state, thumbFile, null, "thumbs");
          thumbUrl = thumbResult.url;
        }
      }

      const nextEntry = {
        type: isVideo ? "video" : "image",
        url: result.url,
        thumbUrl,
        name: result.name || file.name,
        durationSec: isVideo ? durationSec : 0,
        _file: isVideo ? null : file,
      };
      if (isIgReelsThumb) {
        state.mediaItems = [nextEntry];
      } else {
        state.mediaItems.push(nextEntry);
      }
      syncLegacyMediaArrays(state);
      renderUploadedPreviews(ctx);
      ctx.onMediaListChanged?.();
    } catch (err) {
      console.error("미디어 업로드 실패:", err);
      alert(`파일 업로드에 실패했습니다 (${file.name}): ${err?.message || err}`);
    }
  }

  const count = state.mediaItems.length;
  els.uploadStatus.textContent = isIgReelsThumb
    ? "릴스 썸네일 사진이 선택되었습니다."
    : `업로드 완료! 현재 ${count}개의 미디어가 첨부되었습니다. (◀ / ▶ 버튼으로 순서 변경 가능)`;
  els.fileInput.value = "";
}

export async function handleVideoFileUpload(ctx, fileList) {
  const { state, els } = ctx;
  const file = Array.from(fileList || []).find((f) => f.type.startsWith("video/"));
  if (!file) return;

  if (!state.admin) {
    alert("먼저 '관리자 로그인'을 해 주세요.");
    return;
  }

  els.videoUploadStatus.textContent = `영상 업로드 중: ${file.name}`;
  try {
    const result = await uploadMediaFile(state, file, (info) => {
      if (info?.stage) {
        els.videoUploadStatus.textContent = `영상 업로드 중 · ${info.stage}`;
      }
    });
    state.uploadedVideo = result;
    renderUploadedVideoPreview(ctx);

    els.videoUploadStatus.textContent = "영상에서 360px 썸네일 추출 중...";
    const posterFile = await extractVideoPosterFile(file, 360);
    if (posterFile) {
      const posterUploaded = await uploadMediaFile(state, posterFile, null, "thumbs");
      state.uploadedVideo.posterUrl = posterUploaded.url;
      if (state.mediaItems.length === 0) {
        state.uploadedImages = [posterUploaded.url];
        state.uploadedThumbs = [posterUploaded.url];
      }
    }
    els.videoUploadStatus.textContent = `영상 업로드 완료: ${file.name}`;
  } catch (err) {
    console.error("영상 업로드 실패:", err);
    els.videoUploadStatus.textContent = "영상 업로드 실패";
    alert(`영상 업로드에 실패했습니다: ${err?.message || err}`);
  } finally {
    els.videoFileInput.value = "";
  }
}

export async function handleAudioFileUpload(ctx, fileList) {
  const { state, els } = ctx;
  const file = Array.from(fileList || []).find((f) => f.type.startsWith("audio/"));
  if (!file) return;
  if (!state.admin) {
    alert("먼저 '관리자 로그인'을 해 주세요.");
    return;
  }

  els.audioUploadStatus.textContent = `음원 업로드 중: ${file.name}`;
  try {
    const result = await uploadMediaFile(state, file, (info) => {
      if (info?.stage) els.audioUploadStatus.textContent = `음원 업로드 중 · ${info.stage}`;
    });
    state.uploadedAudio = result;
    renderUploadedAudioPreview(ctx);

    if (state.mediaItems.length === 0) {
      els.audioUploadStatus.textContent = "음원에서 앨범 커버 추출 중...";
      const coverFile = await extractEmbeddedAudioCover(file);
      if (coverFile) {
        const coverUploaded = await uploadMediaFile(state, coverFile);
        state.mediaItems = [
          {
            type: "image",
            url: coverUploaded.url,
            thumbUrl: coverUploaded.url,
            name: coverFile.name,
          },
        ];
        syncLegacyMediaArrays(state);
        els.audioUploadStatus.textContent = `음원 및 앨범 커버 자동 추출 완료: ${file.name}`;
      } else {
        els.audioUploadStatus.textContent = `음원 업로드 완료 (내장 커버 없음): ${file.name}`;
      }
    } else {
      els.audioUploadStatus.textContent = `음원 업로드 완료: ${file.name}`;
    }
  } catch (err) {
    console.error("음원 업로드 실패:", err);
    els.audioUploadStatus.textContent = "음원 업로드 실패";
    alert(`음원 업로드에 실패했습니다: ${err?.message || err}`);
  } finally {
    els.audioFileInput.value = "";
  }
}

export function bindDropzone(zoneEl, inputEl, onFiles) {
  if (!zoneEl || !inputEl) return;
  zoneEl.addEventListener("click", () => inputEl.click());
  zoneEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      inputEl.click();
    }
  });
  inputEl.addEventListener("change", () => onFiles(inputEl.files));
  zoneEl.addEventListener("dragover", (e) => {
    e.preventDefault();
    zoneEl.classList.add("dragover");
  });
  zoneEl.addEventListener("dragleave", () => {
    zoneEl.classList.remove("dragover");
  });
  zoneEl.addEventListener("drop", (e) => {
    e.preventDefault();
    zoneEl.classList.remove("dragover");
    onFiles(e.dataTransfer.files);
  });
}

export function bindMediaUploaderEvents(ctx) {
  const { els } = ctx;
  bindDropzone(els.dropzone, els.fileInput, (files) => handleUnifiedMediaUpload(ctx, files));
  bindDropzone(els.videoDropzone, els.videoFileInput, (files) =>
    handleVideoFileUpload(ctx, files)
  );
  bindDropzone(els.audioDropzone, els.audioFileInput, (files) =>
    handleAudioFileUpload(ctx, files)
  );

  // 순서 이동 (◀ / ▶) 및 삭제 (×) 버튼 처리
  els.uploadedPreviews?.addEventListener("click", (e) => {
    const moveBtn = e.target.closest("[data-move-idx]");
    if (moveBtn) {
      const idx = Number(moveBtn.dataset.moveIdx);
      const dir = Number(moveBtn.dataset.moveDir);
      moveMediaItem(ctx, idx, dir);
      return;
    }
    const removeBtn = e.target.closest("[data-remove-idx]");
    if (removeBtn) {
      const idx = Number(removeBtn.dataset.removeIdx);
      removeMediaItem(ctx, idx);
    }
  });

  // 드래그 앤 드롭 순서 변경 보조 지원
  let dragFromIdx = null;
  els.uploadedPreviews?.addEventListener("dragstart", (e) => {
    const card = e.target.closest("[data-media-idx]");
    if (!card) return;
    dragFromIdx = Number(card.dataset.mediaIdx);
    card.classList.add("dragging");
  });
  els.uploadedPreviews?.addEventListener("dragend", (e) => {
    const card = e.target.closest("[data-media-idx]");
    if (card) card.classList.remove("dragging");
    dragFromIdx = null;
  });
  els.uploadedPreviews?.addEventListener("dragover", (e) => {
    if (dragFromIdx === null) return;
    e.preventDefault();
  });
  els.uploadedPreviews?.addEventListener("drop", (e) => {
    if (dragFromIdx === null) return;
    e.preventDefault();
    const card = e.target.closest("[data-media-idx]");
    if (!card) return;
    const toIdx = Number(card.dataset.mediaIdx);
    if (Number.isFinite(toIdx) && toIdx !== dragFromIdx) {
      moveMediaItem(ctx, dragFromIdx, toIdx - dragFromIdx);
    }
    dragFromIdx = null;
  });
}
