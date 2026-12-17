const MEDIA_WAKE_EVENTS = ["play", "playing", "pause", "ended", "emptied", "abort"];
const MEDIA_WAKE_TAGS = new Set(["VIDEO", "AUDIO"]);

/**
 * 현재 문서(또는 지정된 루트) 안에서 실제로 재생 중인 <video>가 하나라도 있는지 확인합니다.
 */
export function hasPlayingVideo(doc = typeof document !== "undefined" ? document : null) {
  if (!doc || typeof doc.querySelectorAll !== "function") return false;
  const videos = doc.querySelectorAll("video");
  for (const video of videos) {
    if (!video) continue;
    if (video.hidden) continue;
    if (typeof video.closest === "function" && video.closest("[hidden]")) continue;
    if (!video.paused && !video.ended) {
      return true;
    }
  }
  return false;
}

/**
 * 현재 문서 안에서 실제로 재생 중인 <audio>(사운드클라우드 등)가 하나라도 있는지 확인합니다.
 */
export function hasPlayingAudio(doc = typeof document !== "undefined" ? document : null) {
  if (!doc || typeof doc.querySelectorAll !== "function") return false;
  const audios = doc.querySelectorAll("audio");
  for (const audio of audios) {
    if (!audio) continue;
    if (!audio.paused && !audio.ended) {
      return true;
    }
  }
  return false;
}

/**
 * 현재 문서 안에서 재생 중인 <video> 또는 <audio>가 하나라도 있는지 확인합니다.
 */
export function hasPlayingMedia(doc = typeof document !== "undefined" ? document : null) {
  return hasPlayingVideo(doc) || hasPlayingAudio(doc);
}

/**
 * 사이트 내 모든 <video> 및 <audio>(사운드클라우드 포함) 재생 상태를 감지해
 * Screen Wake Lock API로 모바일 화면 자동 꺼짐을 방지하는 컨트롤러를 생성합니다.
 */
export function createVideoWakeLockController({
  doc = typeof document !== "undefined" ? document : null,
  nav = typeof navigator !== "undefined" ? navigator : null,
} = {}) {
  let sentinel = null;
  let pendingRequest = null;
  let bound = false;

  const isVisible = () => !doc || doc.visibilityState !== "hidden";

  const release = async () => {
    const active = sentinel;
    sentinel = null;
    if (!active) return false;
    try {
      await active.release();
      return true;
    } catch {
      return false;
    }
  };

  const acquire = async () => {
    if (!nav?.wakeLock || typeof nav.wakeLock.request !== "function") {
      return false;
    }
    if (!isVisible() || !hasPlayingMedia(doc)) {
      return false;
    }
    if (sentinel && !sentinel.released) {
      return true;
    }
    if (pendingRequest) {
      return pendingRequest;
    }

    pendingRequest = (async () => {
      try {
        const nextSentinel = await nav.wakeLock.request("screen");
        if (!nextSentinel) return false;

        // 요청 완료 시점에 이미 일시정지/닫기/백그라운드 전환이 일어났다면 즉시 해제
        if (!isVisible() || !hasPlayingMedia(doc)) {
          try {
            await nextSentinel.release();
          } catch {
            // ignore release error
          }
          return false;
        }

        sentinel = nextSentinel;
        sentinel.addEventListener?.(
          "release",
          () => {
            if (sentinel === nextSentinel) {
              sentinel = null;
            }
          },
          { once: true }
        );
        return true;
      } catch {
        // 미지원, 배터리 절약 모드, 권한 거부 등 모든 실패를 조용히 무시
        return false;
      } finally {
        pendingRequest = null;
      }
    })();

    return pendingRequest;
  };

  const sync = async () => {
    if (isVisible() && hasPlayingMedia(doc)) {
      return acquire();
    }
    return release();
  };

  const handleMediaEvent = (event) => {
    const target = event?.target;
    const tagName = String(target?.tagName || "").toUpperCase();
    if (!MEDIA_WAKE_TAGS.has(tagName)) {
      return;
    }
    void sync();
  };

  const handleVisibilityChange = () => {
    void sync();
  };

  const init = () => {
    if (bound || !doc || typeof doc.addEventListener !== "function") return;
    bound = true;
    // video/audio의 play/pause/ended 이벤트는 버블링하지 않으므로 캡처 단계(true)로 동적 미디어까지 전부 감지
    for (const eventName of MEDIA_WAKE_EVENTS) {
      doc.addEventListener(eventName, handleMediaEvent, true);
    }
    doc.addEventListener("visibilitychange", handleVisibilityChange);
  };

  const destroy = () => {
    if (bound && doc && typeof doc.removeEventListener === "function") {
      for (const eventName of MEDIA_WAKE_EVENTS) {
        doc.removeEventListener(eventName, handleMediaEvent, true);
      }
      doc.removeEventListener("visibilitychange", handleVisibilityChange);
      bound = false;
    }
    void release();
  };

  return {
    init,
    sync,
    release,
    destroy,
    isActive: () => Boolean(sentinel && !sentinel.released),
  };
}
