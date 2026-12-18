import { escapeHtml } from "../shared.js";

export function renderLyricsBuilder(els, rows = [{ time: 0, text: "" }]) {
  if (!els.lyricsBuilderList) return;
  const cleanRows = rows.filter((item) => String(item.text || "").trim() !== "");
  const list = cleanRows.length > 0 ? cleanRows : [{ time: 0, text: "" }];

  els.lyricsBuilderList.innerHTML = list
    .map(
      (item) => `
      <div class="lyric-builder-row" style="display:flex; flex-direction:column; gap:6px; padding:10px; border:1px solid rgba(0,0,0,0.1); border-radius:10px; background:#fafafa;">
        <div style="display:flex; gap:6px; align-items:center;">
          <input type="text" class="input lyric-row-text" placeholder="가사 소절 입력" value="${escapeHtml(item.text ?? "")}" style="flex:1; min-width:0; font-size:14px;" />
          <button type="button" class="btn btn-sm btn-danger lyric-row-remove" title="삭제" style="flex-shrink:0; padding:6px 10px;">삭제</button>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <input type="number" step="0.1" class="input lyric-row-time" placeholder="초" value="${item.time ?? 0}" style="width:84px; text-align:center;" />
          <span style="font-size:12px; color:#666;">초</span>
          <button type="button" class="btn btn-sm btn-secondary lyric-row-capture" style="margin-left:auto;">⏱ 시간 찍기</button>
        </div>
      </div>
    `
    )
    .join("");
}

export function getLyricsBuilderRows(els) {
  if (!els.lyricsBuilderList) return [];
  const rows = [];
  els.lyricsBuilderList.querySelectorAll(".lyric-builder-row").forEach((row) => {
    const time = parseFloat(row.querySelector(".lyric-row-time")?.value) || 0;
    const text = row.querySelector(".lyric-row-text")?.value.trim() || "";
    if (text) {
      rows.push({ time, text });
    }
  });
  return rows;
}

export function updateLyricsSyncSummary(state, els) {
  if (!els.lyricsSyncSummary) return;
  const count = state.lyricsSyncData.length;
  els.lyricsSyncSummary.textContent =
    count > 0 ? `가사 ${count}줄 싱크 등록됨` : "등록된 가사가 없습니다.";
}

export function openLyricsModal(state, els) {
  if (!els.lyricsEditorModal) return;
  els.lyricsEditorModal.hidden = false;

  if (els.modalAudioPreviewWrap) {
    els.modalAudioPreviewWrap.innerHTML = state.uploadedAudio?.url
      ? `<audio id="modal-lyric-audio" src="${escapeHtml(state.uploadedAudio.url)}" controls preload="metadata" style="width:100%; height:36px;"></audio>`
      : `<p class="field-hint" style="margin:0;">음원 파일을 먼저 업로드하면 재생하면서 시간 찍기를 쓸 수 있습니다.</p>`;
  }

  if (state.lyricsSyncData.length > 0) {
    els.lyricsStepRaw.hidden = true;
    els.lyricsStepSync.hidden = false;
    renderLyricsBuilder(els, state.lyricsSyncData);
  } else {
    els.lyricsRawTextarea.value = els.desc.value || "";
    els.lyricsStepRaw.hidden = false;
    els.lyricsStepSync.hidden = true;
    els.lyricsRawTextarea.focus();
  }
}

export function closeLyricsModal(els) {
  if (!els.lyricsEditorModal) return;
  const modalAudio = document.getElementById("modal-lyric-audio");
  if (modalAudio) {
    modalAudio.pause?.();
    if (typeof modalAudio.removeAttribute === "function") {
      modalAudio.removeAttribute("src");
    } else {
      modalAudio.src = "";
    }
    modalAudio.load?.();
  }
  if (els.modalAudioPreviewWrap) {
    els.modalAudioPreviewWrap.innerHTML = "";
  }
  els.lyricsEditorModal.hidden = true;
}

export function bindLyricsModalEvents(state, els) {
  els.openLyricsModalBtn?.addEventListener("click", () => openLyricsModal(state, els));
  els.closeLyricsModalBtn?.addEventListener("click", () => closeLyricsModal(els));
  els.cancelLyricsRawBtn?.addEventListener("click", () => closeLyricsModal(els));

  els.registerLyricsRawBtn?.addEventListener("click", () => {
    const raw = els.lyricsRawTextarea?.value || "";
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      alert("가사를 한 줄 이상 입력해 주세요.");
      return;
    }
    const rows = lines.map((text, idx) => ({
      time: state.lyricsSyncData[idx]?.time ?? idx * 3,
      text,
    }));
    els.lyricsStepRaw.hidden = true;
    els.lyricsStepSync.hidden = false;
    renderLyricsBuilder(els, rows);
  });

  els.backToRawLyricsBtn?.addEventListener("click", () => {
    const currentRows = getLyricsBuilderRows(els);
    els.lyricsRawTextarea.value = currentRows.map((r) => r.text).join("\n");
    els.lyricsStepSync.hidden = true;
    els.lyricsStepRaw.hidden = false;
  });

  els.applyLyricsSyncBtn?.addEventListener("click", () => {
    state.lyricsSyncData = getLyricsBuilderRows(els).sort((a, b) => a.time - b.time);
    els.desc.value = state.lyricsSyncData.map((r) => r.text).join("\n");
    updateLyricsSyncSummary(state, els);
    closeLyricsModal(els);
  });

  els.lyricAddBtn?.addEventListener("click", () => {
    const rows = getLyricsBuilderRows(els);
    rows.push({
      time: rows.length > 0 ? rows[rows.length - 1].time + 3 : 0,
      text: "",
    });
    renderLyricsBuilder(els, rows);
  });

  els.lyricsBuilderList?.addEventListener("click", (e) => {
    const removeBtn = e.target.closest(".lyric-row-remove");
    if (removeBtn) {
      const rowEl = removeBtn.closest(".lyric-builder-row");
      if (rowEl) rowEl.remove();
      return;
    }
    const captureBtn = e.target.closest(".lyric-row-capture");
    if (captureBtn) {
      const rowEl = captureBtn.closest(".lyric-builder-row");
      const timeInput = rowEl?.querySelector(".lyric-row-time");
      const audioPlayer =
        document.getElementById("modal-lyric-audio") ||
        document.getElementById("admin-audio-player");
      if (timeInput && audioPlayer) {
        timeInput.value = Number(audioPlayer.currentTime || 0).toFixed(1);
      }
    }
  });
}
