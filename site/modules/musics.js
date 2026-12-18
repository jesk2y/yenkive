import { escapeHtml, formatDate, isSafeHttpUrl, resolveCoverImage } from "../shared.js";

const DEFAULT_MUSIC_WAVE = [
  28, 42, 65, 52, 80, 92, 68, 54, 75, 88, 96, 70, 48, 62, 84, 78,
  55, 68, 90, 100, 74, 58, 82, 66, 44, 72, 86, 62, 50, 70, 48, 34,
];

const DEFAULT_MUSIC_CHORDS = [
  [261.63, 329.63, 392.0, 493.88],
  [220.0, 261.63, 329.63, 392.0],
  [174.61, 220.0, 261.63, 329.63],
  [196.0, 246.94, 293.66, 392.0],
];

const SC_PLAY_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7Z"/></svg>`;
const SC_PAUSE_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>`;

const musicBlobCache = new Map();
const preconnectedAudioOrigins = new Set();
let lastActiveLyricIdx = -1;
let lyricScrollRaf = null;
let cachedLyricsKey = "";
let cachedLyricsLines = [];
let audioLoadSeq = 0;
let pendingMetadataAudio = null;
let pendingMetadataHandler = null;

function preconnectAudioOrigin(tracks) {
  if (typeof document === "undefined" || !document.head) return;
  for (const track of tracks || []) {
    const rawUrl = String(track?.audioUrl || "").trim();
    if (!/^https?:\/\//i.test(rawUrl)) continue;
    try {
      const origin = new URL(rawUrl).origin;
      if (!origin || preconnectedAudioOrigins.has(origin)) continue;
      if (
        typeof window !== "undefined" &&
        window.location?.origin &&
        origin === window.location.origin
      ) {
        preconnectedAudioOrigins.add(origin);
        continue;
      }
      preconnectedAudioOrigins.add(origin);
      const link = document.createElement?.("link");
      if (link) {
        link.rel = "preconnect";
        link.href = origin;
        document.head.appendChild?.(link);
      }
    } catch {
      // ignore invalid URL
    }
  }
}

function clearPendingMetadataListener(audio) {
  if (pendingMetadataHandler) {
    const target = pendingMetadataAudio || audio;
    target?.removeEventListener?.("loadedmetadata", pendingMetadataHandler);
    pendingMetadataAudio = null;
    pendingMetadataHandler = null;
  }
}

export function abortAudioLoad(audio, { resetPreload = false } = {}) {
  audioLoadSeq += 1;
  if (!audio) return;
  clearPendingMetadataListener(audio);
  audio.pause?.();

  const currentSrc =
    (typeof audio.getAttribute === "function" ? audio.getAttribute("src") : "") ||
    audio.src ||
    "";
  if (currentSrc) {
    if (typeof audio.removeAttribute === "function") {
      audio.removeAttribute("src");
    } else if ("src" in audio) {
      audio.src = "";
    }
    audio.load?.();
  }
  if (resetPreload) {
    audio.preload = "none";
  }
}

function getCachedParsedLyrics(activeTrack) {
  const key = `${activeTrack.id}|${activeTrack.syncData?.length || 0}|${activeTrack.description || ""}`;
  if (key !== cachedLyricsKey) {
    cachedLyricsKey = key;
    cachedLyricsLines = parseLyrics(activeTrack);
  }
  return cachedLyricsLines;
}

function setPlayPauseIcon(btn, isPlaying) {
  if (!btn) return;
  const nextState = isPlaying ? "pause" : "play";
  if (btn.dataset?.playState === nextState && btn.innerHTML) return;
  if (btn.dataset) btn.dataset.playState = nextState;
  btn.innerHTML = isPlaying ? SC_PAUSE_SVG : SC_PLAY_SVG;
}

export function formatAudioTime(sec) {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function buildSynthTrackUrl(track) {
  if (track.audioUrl && (isSafeHttpUrl(track.audioUrl) || track.audioUrl.startsWith("/"))) {
    return track.audioUrl;
  }
  if (musicBlobCache.has(track.id)) {
    return musicBlobCache.get(track.id);
  }

  const sampleRate = 22050;
  const duration = track.durationSec || 12;
  const numSamples = sampleRate * duration;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, numSamples * 2, true);

  const chords = track.chords || [[261.63, 329.63, 392.0]];
  const chordLen = duration / chords.length;

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const chordIdx = Math.min(chords.length - 1, Math.floor(t / chordLen));
    const localT = t - chordIdx * chordLen;
    const chord = chords[chordIdx];

    const attack = Math.min(1, localT / 0.06);
    const decay = Math.exp(-localT * 0.95);
    const env = attack * decay;

    let sample = 0;
    for (let n = 0; n < chord.length; n += 1) {
      const f = chord[n];
      const noteOffset = n * 0.12;
      if (localT >= noteOffset) {
        const nt = localT - noteOffset;
        const nEnv = Math.min(1, nt / 0.03) * Math.exp(-nt * 1.1);
        sample +=
          (Math.sin(2 * Math.PI * f * t) * 0.72 +
            Math.sin(2 * Math.PI * f * 2 * t) * 0.18) *
          nEnv;
      }
    }

    const fadeOut = t > duration - 0.5 ? Math.max(0, (duration - t) / 0.5) : 1;
    const val = Math.max(-1, Math.min(1, sample * 0.22 * (0.55 + 0.45 * env) * fadeOut));
    view.setInt16(44 + i * 2, val * 32767, true);
  }

  const blob = new Blob([buffer], { type: "audio/wav" });
  const url = URL.createObjectURL(blob);
  musicBlobCache.set(track.id, url);
  return url;
}

function parseLyrics(activeTrack) {
  if (Array.isArray(activeTrack.syncData) && activeTrack.syncData.length > 0) {
    return activeTrack.syncData
      .map((item) => ({
        time: Number(item.time) || 0,
        text: String(item.text || "").trim(),
      }))
      .sort((a, b) => a.time - b.time);
  }

  const rawText = activeTrack.description || "";
  const lines = String(rawText).split(/\r?\n/);
  const parsed = [];
  const lrcRegex = /\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\](.*)/;

  for (const line of lines) {
    const match = line.match(lrcRegex);
    if (match) {
      const mins = parseInt(match[1], 10);
      const secs = parseInt(match[2], 10);
      const msStr = match[3] || "0";
      const ms = msStr.length === 2 ? parseInt(msStr, 10) * 10 : parseInt(msStr, 10);
      const timeInSec = mins * 60 + secs + ms / 1000;
      const text = match[4].trim();
      parsed.push({ time: timeInSec, text });
    } else {
      const trimmed = line.trim();
      if (trimmed) {
        parsed.push({
          time: parsed.length > 0 ? parsed[parsed.length - 1].time + 3 : 0,
          text: trimmed,
        });
      }
    }
  }
  return parsed.sort((a, b) => a.time - b.time);
}

export function getMusicTracks(items, profileAvatar) {
  const tracks = (items || [])
    .filter((doc) => {
      const d = doc.data || {};
      const ch = String(d.channel || "").trim().toLowerCase();
      const cat = String(d.category || "").trim().toLowerCase();
      return ch === "musics" || cat === "musics" || cat === "music" || cat === "음악";
    })
    .map((doc) => {
      const d = doc.data || {};
      const audioUrl = d.audioUrl || "";
      return {
        id: doc.id,
        title: d.title || "Untitled Track",
        artist: d.sourceName || "YEN",
        tag: Array.isArray(d.tags) && d.tags[0] ? `#${d.tags[0]}` : "#Music",
        date: formatDate(d.date),
        rawDate: d.date || "",
        durationSec: Number(d.durationSec) || 180,
        cover: resolveCoverImage(d) || profileAvatar,
        audioUrl: audioUrl || "",
        description: d.description || "",
        syncData: Array.isArray(d.syncData) ? d.syncData : [],
        chords: DEFAULT_MUSIC_CHORDS,
        wave: DEFAULT_MUSIC_WAVE,
      };
    });

  tracks.sort((a, b) => {
    const da = String(a.rawDate || "");
    const db = String(b.rawDate || "");
    return db.localeCompare(da) || String(a.id).localeCompare(String(b.id));
  });

  return tracks;
}

function smoothScrollLyricsTo(container, targetTop, duration = 360) {
  if (lyricScrollRaf) cancelAnimationFrame(lyricScrollRaf);
  const startTop = container.scrollTop;
  const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
  const clampedTarget = Math.max(0, Math.min(maxScroll, targetTop));
  const diff = clampedTarget - startTop;
  if (Math.abs(diff) < 1) return;

  const startTime = performance.now();
  function step(now) {
    const elapsed = now - startTime;
    const progress = Math.min(1, elapsed / duration);
    const ease = 1 - Math.pow(1 - progress, 3);
    container.scrollTop = startTop + diff * ease;
    if (progress < 1) {
      lyricScrollRaf = requestAnimationFrame(step);
    } else {
      lyricScrollRaf = null;
    }
  }
  lyricScrollRaf = requestAnimationFrame(step);
}

function applyActiveLyricLine(els, activeIdx, { scroll = true } = {}) {
  const lineEls = els.scLyricsBody?.querySelectorAll?.(".sc-lyric-line") || [];
  if (lineEls.length === 0) {
    lastActiveLyricIdx = -1;
    return;
  }

  lastActiveLyricIdx = activeIdx;
  lineEls.forEach((el, idx) => {
    const isActive = activeIdx >= 0 && idx === activeIdx;
    el.classList.toggle("active", isActive);
    if (isActive && scroll && els.scLyricsBody) {
      const container = els.scLyricsBody;
      const targetTop =
        el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
      smoothScrollLyricsTo(container, targetTop, 360);
    }
  });
}

export function renderLyricsSheet(ctx) {
  const { state, els } = ctx;
  const tracks = getMusicTracks(ctx.getItemsForChannel("musics"), ctx.PROFILE_AVATAR);
  const activeTrack = tracks.find((t) => t.id === state.currentMusicId);
  if (!activeTrack) {
    els.scLyricsModal.hidden = true;
    return;
  }

  els.scLyricsCoverImg.src = activeTrack.cover;
  els.scLyricsTitle.textContent = activeTrack.title;
  els.scLyricsArtist.textContent = activeTrack.date || "";

  const parsed = getCachedParsedLyrics(activeTrack);
  const lines = parsed.length > 0 ? parsed : [{ time: 0, text: "등록된 가사가 없습니다." }];

  els.scLyricsBody.innerHTML = `
    <div class="sc-lyrics-kicker">Lyrics</div>
    ${lines
      .map(
        (item, idx) =>
          `<p class="sc-lyric-line" data-lyric-time="${item.time}" data-lyric-idx="${idx}" data-lyric-total="${lines.length}">${escapeHtml(item.text)}</p>`
      )
      .join("")}
  `;
}

export function syncLyricsProgress(ctx) {
  const { state, els } = ctx;
  if (els.scLyricsModal.hidden) return;
  const tracks = getMusicTracks(ctx.getItemsForChannel("musics"), ctx.PROFILE_AVATAR);
  const activeTrack = tracks.find((t) => t.id === state.currentMusicId);
  if (!activeTrack) {
    els.scLyricsModal.hidden = true;
    return;
  }

  if (els.scLyricsTitle.textContent !== activeTrack.title) {
    renderLyricsSheet(ctx);
    lastActiveLyricIdx = -1;
  }

  const dur =
    Number.isFinite(els.scAudio.duration) && els.scAudio.duration > 0
      ? els.scAudio.duration
      : activeTrack.durationSec;
  const cur = els.scAudio.currentTime || 0;
  els.scLyricsCurTime.textContent = formatAudioTime(cur);
  els.scLyricsDurTime.textContent = formatAudioTime(dur);
  els.scLyricsProgressFill.style.width = `${Math.min(100, Math.max(0, dur > 0 ? (cur / dur) * 100 : 0))}%`;
  setPlayPauseIcon(els.scLyricsToggle, state.musicPlaying);

  const parsed = getCachedParsedLyrics(activeTrack);
  const lineEls = els.scLyricsBody.querySelectorAll(".sc-lyric-line");
  if (lineEls.length > 0 && parsed.length > 0) {
    let activeIdx = parsed.findIndex((item, idx) => {
      const nextTime = parsed[idx + 1]?.time ?? Infinity;
      return cur >= item.time && cur < nextTime;
    });
    if (activeIdx < 0 && cur >= parsed[parsed.length - 1].time) {
      activeIdx = parsed.length - 1;
    }

    if (activeIdx !== lastActiveLyricIdx) {
      applyActiveLyricLine(els, activeIdx, { scroll: true });
    }
  }
}

export function openLyricsModal(ctx) {
  if (!ctx.state.currentMusicId) return;
  lastActiveLyricIdx = -1;
  renderLyricsSheet(ctx);
  ctx.els.scLyricsModal.hidden = false;
  syncLyricsProgress(ctx);
}

export function closeLyricsModal(ctx) {
  ctx.els.scLyricsModal.hidden = true;
}

export function syncMusicUI(ctx) {
  const { state, els } = ctx;
  const tracks = getMusicTracks(ctx.getItemsForChannel("musics"), ctx.PROFILE_AVATAR);
  const activeTrack = tracks.find((t) => t.id === state.currentMusicId);

  if (activeTrack) {
    els.scMiniPlayer.hidden = false;
    if (els.scMiniCoverImg.getAttribute("src") !== activeTrack.cover) {
      els.scMiniCoverImg.src = activeTrack.cover;
    }
    if (els.scMiniTitle.textContent !== activeTrack.title) {
      els.scMiniTitle.textContent = activeTrack.title;
    }
    const dur =
      Number.isFinite(els.scAudio.duration) && els.scAudio.duration > 0
        ? els.scAudio.duration
        : activeTrack.durationSec;
    const cur = els.scAudio.currentTime || 0;
    els.scMiniSub.textContent = `${formatAudioTime(cur)} / ${formatAudioTime(dur)}`;
    setPlayPauseIcon(els.scMiniToggle, state.musicPlaying);
    els.scMiniProgressFill.style.width = `${Math.min(100, Math.max(0, state.musicProgress * 100))}%`;
  } else {
    els.scMiniPlayer.hidden = true;
    els.scLyricsModal.hidden = true;
  }

  syncLyricsProgress(ctx);

  if (state.activeTab !== "musics") return;

  const heroBtn =
    typeof document !== "undefined"
      ? document.getElementById?.("sc-hero-play-btn")
      : null;
  setPlayPauseIcon(heroBtn, state.musicPlaying);

  const trackById = new Map(tracks.map((t) => [t.id, t]));
  els.grid.querySelectorAll(".sc-track-card").forEach((card) => {
    const id = card.dataset.musicId;
    const isCurrent = id === state.currentMusicId;
    card.classList.toggle("is-active", isCurrent);

    const btn = card.querySelector(".sc-play-btn");
    setPlayPauseIcon(btn, isCurrent && state.musicPlaying);

    const bars = card.querySelectorAll(".sc-wave-bar");
    const filledCount = isCurrent
      ? Math.round(state.musicProgress * bars.length)
      : 0;
    bars.forEach((bar, idx) => {
      bar.classList.toggle("played", idx < filledCount);
    });

    const timeEl = card.querySelector(".sc-track-time");
    if (timeEl) {
      const track = trackById.get(id);
      const nextTime = formatAudioTime(track?.durationSec || 180);
      if (timeEl.textContent !== nextTime) {
        timeEl.textContent = nextTime;
      }
    }
  });
}

export function playMusicTrack(ctx, trackId, seekRatio = null) {
  const { state, els } = ctx;
  const tracks = getMusicTracks(ctx.getItemsForChannel("musics"), ctx.PROFILE_AVATAR);
  const track = tracks.find((t) => t.id === trackId) || tracks[0];
  if (!track || !els.scAudio) return;

  const isSame = state.currentMusicId === track.id;

  if (isSame && seekRatio === null) {
    if (state.musicPlaying) {
      els.scAudio.pause();
      state.musicPlaying = false;
    } else {
      const playSeq = audioLoadSeq;
      els.scAudio.preload = "metadata";
      const p = els.scAudio.play();
      if (p && typeof p.catch === "function") {
        p.catch((err) => {
          if (playSeq !== audioLoadSeq || err?.name === "AbortError") return;
          if (state.musicPlaying) {
            state.musicPlaying = false;
            syncMusicUI(ctx);
            ctx.syncVideoWakeLock?.();
          }
        });
      }
      state.musicPlaying = true;
    }
    syncMusicUI(ctx);
    ctx.syncVideoWakeLock?.();
    return;
  }

  const normalizedSeek =
    seekRatio !== null && Number.isFinite(Number(seekRatio))
      ? Math.max(0, Math.min(1, Number(seekRatio)))
      : null;

  if (!isSame) {
    abortAudioLoad(els.scAudio);
    state.currentMusicId = track.id;
    state.musicProgress = normalizedSeek !== null ? normalizedSeek : 0;
    els.scAudio.preload = "metadata";
    els.scAudio.src = buildSynthTrackUrl(track);
  } else {
    clearPendingMetadataListener(els.scAudio);
    els.scAudio.preload = "metadata";
  }

  const requestSeq = audioLoadSeq;
  const needsDeferredSeek =
    normalizedSeek !== null &&
    (isSame || normalizedSeek > 0) &&
    Number(els.scAudio.readyState || 0) < 1;

  const startAt = () => {
    if (requestSeq !== audioLoadSeq) return;
    clearPendingMetadataListener(els.scAudio);
    const dur =
      Number.isFinite(els.scAudio.duration) && els.scAudio.duration > 0
        ? els.scAudio.duration
        : track.durationSec || 12;
    if (normalizedSeek !== null && (isSame || normalizedSeek > 0)) {
      els.scAudio.currentTime = Math.max(0, Math.min(dur - 0.05, normalizedSeek * dur));
      state.musicProgress = normalizedSeek;
    }
    const p = els.scAudio.play();
    if (p && typeof p.catch === "function") {
      p.catch((err) => {
        if (requestSeq !== audioLoadSeq || err?.name === "AbortError") return;
        if (state.musicPlaying) {
          state.musicPlaying = false;
          syncMusicUI(ctx);
          ctx.syncVideoWakeLock?.();
        }
      });
    }
    state.musicPlaying = true;
    syncMusicUI(ctx);
    ctx.syncVideoWakeLock?.();
  };

  if (needsDeferredSeek) {
    pendingMetadataAudio = els.scAudio;
    pendingMetadataHandler = startAt;
    els.scAudio.addEventListener("loadedmetadata", startAt, { once: true });
    els.scAudio.load?.();
    syncMusicUI(ctx);
  } else {
    startAt();
  }
}

export function stepMusicTrack(ctx, delta) {
  const tracks = getMusicTracks(ctx.getItemsForChannel("musics"), ctx.PROFILE_AVATAR);
  if (!tracks.length) return;
  const idx = tracks.findIndex((t) => t.id === ctx.state.currentMusicId);
  const nextIdx = idx < 0 ? 0 : (idx + delta + tracks.length) % tracks.length;
  playMusicTrack(ctx, tracks[nextIdx].id, null);
}

export function stopMusicPlayer(ctx) {
  const { state, els } = ctx;
  abortAudioLoad(els.scAudio, { resetPreload: true });
  if (els.scAudio) {
    els.scAudio.currentTime = 0;
  }
  state.currentMusicId = null;
  state.musicPlaying = false;
  state.musicProgress = 0;
  syncMusicUI(ctx);
  ctx.syncVideoWakeLock?.();
}

export function renderMusicsView(ctx, { append = false } = {}) {
  const { state, els, updateInfiniteSentinel } = ctx;
  els.activeTagBar.hidden = true;
  els.emptyState.hidden = true;

  const tracks = getMusicTracks(ctx.getItemsForChannel("musics"), ctx.PROFILE_AVATAR);
  preconnectAudioOrigin(tracks);
  if (tracks.length === 0) {
    els.grid.innerHTML = "";
    els.emptyState.hidden = false;
    els.emptyDesc.textContent = "아직 등록된 음원이 없습니다.";
    state.renderedCount = 0;
    updateInfiniteSentinel(ctx.hasMoreForChannel("musics"));
    return;
  }

  const active =
    tracks.find((t) => t.id === state.currentMusicId) || tracks[0];
  const start = append ? state.renderedCount : 0;
  const end = Math.min(tracks.length, state.visibleCount);
  const slice = tracks.slice(start, end);

  const cardsHtml = slice
    .map((track) => {
      const isCurrent = track.id === state.currentMusicId;
      const barsHtml = track.wave
        .map((h, idx) => {
          const played =
            isCurrent && idx < Math.round(state.musicProgress * track.wave.length);
          return `<span class="sc-wave-bar ${played ? "played" : ""}" style="height:${h}%"></span>`;
        })
        .join("");

      return `
        <article class="sc-track-card ${isCurrent ? "is-active" : ""}" data-music-id="${escapeHtml(track.id)}">
          <div class="sc-track-cover-wrap" data-music-play="${escapeHtml(track.id)}" tabindex="0" role="button" aria-label="${escapeHtml(track.title)} 재생">
            <img src="${escapeHtml(track.cover)}" alt="${escapeHtml(track.title)}" loading="lazy" decoding="async" />
            <div class="sc-play-overlay">
              <button type="button" class="sc-play-btn" data-music-play="${escapeHtml(track.id)}" aria-label="${escapeHtml(track.title)} 재생">
                ${isCurrent && state.musicPlaying ? SC_PAUSE_SVG : SC_PLAY_SVG}
              </button>
            </div>
          </div>

          <div class="sc-track-body">
            <div class="sc-track-top">
              <div class="sc-track-titles">
                <span class="sc-track-artist">${escapeHtml(track.date)}</span>
                <h3 class="sc-track-title" data-music-play="${escapeHtml(track.id)}">${escapeHtml(track.title)}</h3>
              </div>
            </div>

            <div class="sc-wave-row">
              <div class="sc-waveform" data-music-wave="${escapeHtml(track.id)}" role="slider" aria-label="재생 위치 이동">
                ${barsHtml}
              </div>
              <span class="sc-track-time">${escapeHtml(formatAudioTime(track.durationSec))}</span>
            </div>
          </div>
        </article>
      `;
    })
    .join("");

  if (append) {
    const listEl = els.grid.querySelector(".sc-track-list");
    const subEl = els.grid.querySelector(".sc-hero-sub");
    if (listEl && cardsHtml) listEl.insertAdjacentHTML("beforeend", cardsHtml);
    if (subEl) subEl.textContent = `${tracks.length} Tracks`;
    state.renderedCount = end;
    updateInfiniteSentinel(end < tracks.length || ctx.hasMoreForChannel("musics"));
    syncMusicUI(ctx);
    return;
  }

  els.grid.className = "sc-view";
  els.grid.innerHTML = `
    <div class="sc-hero">
      <div class="sc-hero-cover">
        <img src="${escapeHtml(active.cover)}" alt="" loading="lazy" decoding="async" />
      </div>
      <div class="sc-hero-info">
        <h2 class="sc-hero-title">Playlist</h2>
        <span class="sc-hero-sub">${tracks.length} Tracks</span>
      </div>
      <button type="button" id="sc-hero-play-btn" class="sc-hero-play" data-music-hero-play="1" aria-label="전체 재생">
        ${state.musicPlaying ? SC_PAUSE_SVG : SC_PLAY_SVG}
      </button>
    </div>
    <div class="sc-track-list">${cardsHtml}</div>
  `;

  state.renderedCount = end;
  updateInfiniteSentinel(end < tracks.length || ctx.hasMoreForChannel("musics"));
  syncMusicUI(ctx);
}

export function handleMusicsInteraction(ctx, target, event) {
  const heroPlay = target.closest("[data-music-hero-play]");
  if (heroPlay) {
    const tracks = getMusicTracks(ctx.getItemsForChannel("musics"), ctx.PROFILE_AVATAR);
    const targetId = ctx.state.currentMusicId || tracks[0]?.id;
    if (targetId) playMusicTrack(ctx, targetId);
    return true;
  }

  const waveEl = target.closest("[data-music-wave]");
  if (waveEl && event) {
    const rect = waveEl.getBoundingClientRect();
    const ratio =
      rect.width > 0
        ? Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
        : 0;
    playMusicTrack(ctx, waveEl.dataset.musicWave, ratio);
    return true;
  }

  const musicPlayBtn = target.closest("[data-music-play]");
  if (musicPlayBtn) {
    playMusicTrack(ctx, musicPlayBtn.dataset.musicPlay);
    return true;
  }

  return false;
}

export function bindMusicEvents(ctx) {
  const { state, els } = ctx;
  els.scMiniOpenLyrics?.addEventListener("click", () => openLyricsModal(ctx));
  els.scMiniOpenLyrics?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openLyricsModal(ctx);
    }
  });
  els.scLyricsClose?.addEventListener("click", () => closeLyricsModal(ctx));
  els.scLyricsModal?.addEventListener("click", (e) => {
    if (e.target === els.scLyricsModal) closeLyricsModal(ctx);
  });
  els.scLyricsToggle?.addEventListener("click", () => {
    if (state.currentMusicId) playMusicTrack(ctx, state.currentMusicId);
  });
  els.scLyricsPrev?.addEventListener("click", () => stepMusicTrack(ctx, -1));
  els.scLyricsNext?.addEventListener("click", () => stepMusicTrack(ctx, 1));
  els.scLyricsProgressTrack?.addEventListener("click", (e) => {
    if (!state.currentMusicId) return;
    const rect = els.scLyricsProgressTrack.getBoundingClientRect();
    const ratio =
      rect.width > 0
        ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
        : 0;
    playMusicTrack(ctx, state.currentMusicId, ratio);
  });
  els.scLyricsBody?.addEventListener("click", (e) => {
    const lineEl = e.target.closest("[data-lyric-time]");
    if (!lineEl || !state.currentMusicId) return;
    const targetSec = Number(lineEl.dataset.lyricTime);
    if (!Number.isFinite(targetSec)) return;

    const tracks = getMusicTracks(ctx.getItemsForChannel("musics"), ctx.PROFILE_AVATAR);
    const track = tracks.find((t) => t.id === state.currentMusicId);
    const dur =
      Number.isFinite(els.scAudio.duration) && els.scAudio.duration > 0
        ? els.scAudio.duration
        : track?.durationSec || 180;

    const clickedIdx = Number(lineEl.dataset.lyricIdx);
    const parsed = track ? getCachedParsedLyrics(track) : [];
    const nextTime =
      Number.isInteger(clickedIdx) && clickedIdx >= 0
        ? parsed[clickedIdx + 1]?.time ?? Infinity
        : Infinity;

    const seekSec =
      nextTime > targetSec + 0.02
        ? Math.min(dur > 0.05 ? dur - 0.05 : targetSec, targetSec + 0.01)
        : targetSec;

    const ratio = dur > 0 ? Math.max(0, Math.min(0.999, seekSec / dur)) : 0;
    if (Number.isInteger(clickedIdx) && clickedIdx >= 0) {
      applyActiveLyricLine(els, clickedIdx, { scroll: true });
    }
    playMusicTrack(ctx, state.currentMusicId, ratio);

    if (typeof lineEl.blur === "function") {
      lineEl.blur();
    }
    if (
      typeof document !== "undefined" &&
      document.activeElement &&
      document.activeElement !== document.body &&
      (document.activeElement === lineEl || els.scLyricsBody?.contains?.(document.activeElement))
    ) {
      document.activeElement.blur?.();
    }
  });

  els.scMiniToggle?.addEventListener("click", () => {
    if (state.currentMusicId) playMusicTrack(ctx, state.currentMusicId);
  });
  els.scMiniPrev?.addEventListener("click", () => stepMusicTrack(ctx, -1));
  els.scMiniNext?.addEventListener("click", () => stepMusicTrack(ctx, 1));
  els.scMiniClose?.addEventListener("click", () => stopMusicPlayer(ctx));
  els.scMiniProgressTrack?.addEventListener("click", (e) => {
    if (!state.currentMusicId) return;
    const rect = els.scMiniProgressTrack.getBoundingClientRect();
    const ratio =
      rect.width > 0
        ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
        : 0;
    playMusicTrack(ctx, state.currentMusicId, ratio);
  });
  els.scAudio?.addEventListener("loadedmetadata", () => {
    syncMusicUI(ctx);
  });
  els.scAudio?.addEventListener("durationchange", () => {
    syncMusicUI(ctx);
  });
  els.scAudio?.addEventListener("timeupdate", () => {
    const dur = els.scAudio.duration;
    if (Number.isFinite(dur) && dur > 0) {
      state.musicProgress = els.scAudio.currentTime / dur;
    }
    syncMusicUI(ctx);
  });
  els.scAudio?.addEventListener("ended", () => {
    stepMusicTrack(ctx, 1);
  });
  els.scAudio?.addEventListener("pause", () => {
    if (state.musicPlaying) {
      state.musicPlaying = false;
      syncMusicUI(ctx);
    }
    ctx.syncVideoWakeLock?.();
  });
  els.scAudio?.addEventListener("play", () => {
    if (!state.musicPlaying) {
      state.musicPlaying = true;
      syncMusicUI(ctx);
    }
    ctx.syncVideoWakeLock?.();
  });
}
