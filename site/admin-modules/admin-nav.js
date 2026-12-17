const RETURN_URL_STORAGE_KEY = "yenkive_admin_return_url";

export function resolveSameOriginReturnUrl(referrer, currentOrigin) {
  if (!referrer || !currentOrigin) return "";
  try {
    const parsed = new URL(referrer);
    if (parsed.origin !== currentOrigin) return "";
    const cleanPath = parsed.pathname.replace(/\/+$/, "") || "/";
    if (cleanPath === "/login" || cleanPath === "/admin") return "";
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "";
  }
}

export function isSameAdminSnapshot(a, b) {
  if (!a || !b) return false;
  return (
    (a.mode || "hub") === (b.mode || "hub") &&
    (a.selectedChannel || null) === (b.selectedChannel || null) &&
    (a.editingId || null) === (b.editingId || null) &&
    (a.manageChannel || null) === (b.manageChannel || null)
  );
}

export function createAdminNavController({
  windowObj = typeof window !== "undefined" ? window : null,
  documentObj = typeof document !== "undefined" ? document : null,
  historyApi = typeof history !== "undefined" ? history : null,
  storage = typeof sessionStorage !== "undefined" ? sessionStorage : null,
  onRestore = () => {},
} = {}) {
  let navStack = [];
  let currentIndex = -1;

  const isFileProtocol = () => windowObj?.location?.protocol === "file:";

  function captureReturnUrl() {
    const origin = windowObj?.location?.origin || "";
    const candidate = resolveSameOriginReturnUrl(documentObj?.referrer || "", origin);
    if (candidate && storage) {
      try {
        storage.setItem(RETURN_URL_STORAGE_KEY, candidate);
      } catch {
        // ignore storage errors
      }
    }
    return candidate;
  }

  function getSavedReturnUrl() {
    const direct = resolveSameOriginReturnUrl(
      documentObj?.referrer || "",
      windowObj?.location?.origin || ""
    );
    if (direct) return direct;
    if (storage) {
      try {
        return storage.getItem(RETURN_URL_STORAGE_KEY) || "";
      } catch {
        return "";
      }
    }
    return "";
  }

  function normalizeSnapshot(snapshot) {
    return {
      mode: snapshot?.mode || "hub",
      selectedChannel: snapshot?.selectedChannel || null,
      editingId: snapshot?.editingId || null,
      manageChannel: snapshot?.manageChannel || null,
    };
  }

  function updateCurrent(patch) {
    if (currentIndex < 0) return;
    const next = normalizeSnapshot({ ...navStack[currentIndex], ...(patch || {}) });
    navStack[currentIndex] = next;
    if (!isFileProtocol() && historyApi?.replaceState) {
      try {
        historyApi.replaceState({ adminNav: true, idx: currentIndex, snapshot: next }, "");
      } catch {
        // ignore history errors
      }
    }
  }

  function initEntry(snapshot) {
    const norm = normalizeSnapshot(snapshot);
    navStack = [norm];
    currentIndex = 0;
    if (!isFileProtocol() && historyApi?.replaceState) {
      try {
        historyApi.replaceState({ adminNav: true, idx: 0, snapshot: norm }, "");
      } catch {
        // ignore history errors
      }
    }
  }

  function push(snapshot) {
    const norm = normalizeSnapshot(snapshot);
    if (currentIndex >= 0 && isSameAdminSnapshot(navStack[currentIndex], norm)) {
      return false;
    }
    navStack = navStack.slice(0, Math.max(0, currentIndex + 1));
    navStack.push(norm);
    currentIndex = navStack.length - 1;
    if (!isFileProtocol() && historyApi?.pushState) {
      try {
        historyApi.pushState({ adminNav: true, idx: currentIndex, snapshot: norm }, "");
      } catch {
        // ignore history errors
      }
    }
    return true;
  }

  function handlePopState(event) {
    const st = event?.state;
    if (!st || !st.adminNav) return false;
    const idx = Number.isInteger(st.idx) ? st.idx : 0;
    currentIndex = Math.max(0, idx);
    const snapshot = normalizeSnapshot(st.snapshot || navStack[currentIndex]);
    navStack[currentIndex] = snapshot;
    onRestore(snapshot);
    return true;
  }

  function goBack() {
    if (currentIndex > 0) {
      if (!isFileProtocol() && historyApi?.back) {
        historyApi.back();
        return "history-back-internal";
      }
      currentIndex -= 1;
      onRestore(navStack[currentIndex]);
      return "stack-back-internal";
    }

    const returnUrl = getSavedReturnUrl();
    const canUseBrowserBack =
      !isFileProtocol() &&
      historyApi?.back &&
      Number(historyApi.length || 0) > 1 &&
      Boolean(
        returnUrl ||
          (documentObj?.referrer &&
            windowObj?.location?.origin &&
            documentObj.referrer.startsWith(windowObj.location.origin))
      );

    if (canUseBrowserBack) {
      historyApi.back();
      return "history-back-external";
    }

    if (returnUrl && windowObj?.location) {
      windowObj.location.href = returnUrl;
      return "return-url";
    }

    if (windowObj?.location) {
      windowObj.location.href = "/";
    }
    return "home-fallback";
  }

  function getState() {
    return {
      currentIndex,
      stackLength: navStack.length,
      current: currentIndex >= 0 ? navStack[currentIndex] : null,
    };
  }

  return {
    captureReturnUrl,
    getSavedReturnUrl,
    initEntry,
    push,
    updateCurrent,
    handlePopState,
    goBack,
    getState,
  };
}
