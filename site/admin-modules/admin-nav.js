const RETURN_URL_STORAGE_KEY = "yenkive_admin_return_url";
const VALID_ADMIN_MODES = new Set(["hub", "write", "menus", "manage"]);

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

export function buildAdminUrlFromSnapshot(snapshot, basePath = "/admin") {
  const mode = VALID_ADMIN_MODES.has(snapshot?.mode) ? snapshot.mode : "hub";
  const params = new URLSearchParams();

  if (mode === "menus") {
    params.set("mode", "menus");
  } else if (mode === "manage") {
    params.set("mode", "manage");
    if (snapshot?.manageChannel) {
      params.set("channel", String(snapshot.manageChannel));
    }
  } else if (mode === "write") {
    params.set("mode", "write");
    if (snapshot?.editingId) {
      params.set("edit", String(snapshot.editingId));
    } else if (snapshot?.selectedChannel) {
      params.set("channel", String(snapshot.selectedChannel));
    }
  }

  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

export function parseAdminSnapshotFromSearch(search = "") {
  const params = new URLSearchParams(search || "");
  const rawMode = String(params.get("mode") || "").trim().toLowerCase();
  const editId = String(params.get("edit") || "").trim();
  const channel = String(params.get("channel") || "").trim();

  if (editId) {
    return {
      mode: "write",
      selectedChannel: channel || null,
      editingId: editId,
      manageChannel: null,
    };
  }

  if (rawMode === "menus") {
    return {
      mode: "menus",
      selectedChannel: null,
      editingId: null,
      manageChannel: null,
    };
  }

  if (rawMode === "manage") {
    return {
      mode: "manage",
      selectedChannel: null,
      editingId: null,
      manageChannel: channel || "photos",
    };
  }

  if (rawMode === "write") {
    return {
      mode: "write",
      selectedChannel: channel || null,
      editingId: null,
      manageChannel: null,
    };
  }

  return {
    mode: "hub",
    selectedChannel: null,
    editingId: null,
    manageChannel: null,
  };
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
  const getBasePath = () => {
    const p = String(windowObj?.location?.pathname || "/admin").replace(/\/+$/, "") || "/admin";
    return p === "/admin" ? "/admin" : p;
  };
  const shouldSyncUrl = () => {
    const p = String(windowObj?.location?.pathname || "").replace(/\/+$/, "");
    return !isFileProtocol() && p === "/admin";
  };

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
        const nextUrl = shouldSyncUrl() ? buildAdminUrlFromSnapshot(next, getBasePath()) : undefined;
        historyApi.replaceState(
          { adminNav: true, idx: currentIndex, snapshot: next },
          "",
          nextUrl
        );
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
        const nextUrl = shouldSyncUrl() ? buildAdminUrlFromSnapshot(norm, getBasePath()) : undefined;
        historyApi.replaceState({ adminNav: true, idx: 0, snapshot: norm }, "", nextUrl);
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
        const nextUrl = shouldSyncUrl() ? buildAdminUrlFromSnapshot(norm, getBasePath()) : undefined;
        historyApi.pushState(
          { adminNav: true, idx: currentIndex, snapshot: norm },
          "",
          nextUrl
        );
      } catch {
        // ignore history errors
      }
    }
    return true;
  }

  function handlePopState(event) {
    const st = event?.state;
    if (st && st.adminNav) {
      const idx = Number.isInteger(st.idx) ? st.idx : 0;
      currentIndex = Math.max(0, idx);
      const snapshot = normalizeSnapshot(st.snapshot || navStack[currentIndex]);
      navStack[currentIndex] = snapshot;
      onRestore(snapshot);
      return true;
    }
    if (shouldSyncUrl()) {
      const parsed = normalizeSnapshot(
        parseAdminSnapshotFromSearch(windowObj?.location?.search || "")
      );
      navStack = [parsed];
      currentIndex = 0;
      onRestore(parsed);
      return true;
    }
    return false;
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
