(function () {
  var MOBILE_CHROME_MEDIA_QUERY = "(pointer: coarse)";
  var DARK_MODAL_IDS = [
    "photo-lightbox",
    "clip-modal",
    "story-modal",
    "reels-modal",
    "sc-lyrics-modal",
  ];
  var COLORS = {
    brandTopBar: "#145ea8",
    homeBottom: "#e5f6fe",
    lightBottom: "#ffffff",
    setlogBg: "#f5f5f5",
    darkBottom: "#0f0f12",
    modalBlack: "#000000",
    desktopOuter: "#000000",
  };
  var lastOptions = null;
  var modalObserverBound = false;

  function isTouchMobileDevice() {
    return Boolean(
      typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia(MOBILE_CHROME_MEDIA_QUERY).matches
    );
  }

  function isStandaloneMode() {
    if (typeof window === "undefined") return false;
    if (window.navigator && window.navigator.standalone === true) return true;
    return Boolean(
      typeof window.matchMedia === "function" &&
        window.matchMedia("(display-mode: standalone)").matches
    );
  }

  function isInAppBrowser() {
    if (typeof navigator === "undefined" || isStandaloneMode()) return false;
    var ua = navigator.userAgent || "";
    if (!ua) return false;
    if (
      /\b(Twitter|TwitterAndroid|Instagram|Barcelona|FBAN|FBAV|FB_IAB|KAKAOTALK|NAVER|DaumApps|MicroMessenger|Snapchat|BytedanceWebview|TikTok)\b/i.test(
        ua
      ) ||
      /Line\//i.test(ua) ||
      /;\s*wv\)/i.test(ua)
    ) {
      return true;
    }
    if (/(iPhone|iPad|iPod)/i.test(ua) && /AppleWebKit/i.test(ua) && !/Safari\//i.test(ua)) {
      return true;
    }
    return false;
  }

  function hasOpenDarkModal() {
    for (var i = 0; i < DARK_MODAL_IDS.length; i += 1) {
      var el = document.getElementById(DARK_MODAL_IDS[i]);
      if (el && !el.hidden) return true;
    }
    return false;
  }

  function setThemeColorMeta(color) {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta && document.head) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    if (meta && meta.getAttribute("content") !== color) {
      meta.setAttribute("content", color);
    }
  }

  function applyChromeTheme(opts) {
    var options = opts || {};
    lastOptions = {
      isLoginPage: Boolean(options.isLoginPage),
      isLoginScreen: Boolean(options.isLoginScreen),
      isHomeScreen: Boolean(options.isHomeScreen),
      isDarkTab: Boolean(options.isDarkTab),
      isIgChannel: Boolean(options.isIgChannel),
      isSetlogPage: Boolean(options.isSetlogPage),
    };

    var isLoginPage = lastOptions.isLoginPage;
    var isLoginScreen = lastOptions.isLoginScreen;
    var isHomeScreen = lastOptions.isHomeScreen;
    var isDarkTab = lastOptions.isDarkTab;
    var isIgChannel = lastOptions.isIgChannel;
    var isSetlogPage = lastOptions.isSetlogPage;
    var isTouchDevice = isTouchMobileDevice();
    var isDarkModalOpen = hasOpenDarkModal();
    var inAppBrowser = isInAppBrowser();

    document.documentElement.classList.toggle("is-inapp-browser", inAppBrowser);
    if (inAppBrowser) {
      document.documentElement.style.setProperty("--safe-area-top", "0px");
    } else {
      document.documentElement.style.removeProperty("--safe-area-top");
    }

    var themeColor = isIgChannel ? COLORS.darkBottom : COLORS.brandTopBar;

    var bottomBg = isLoginPage
      ? isLoginScreen
        ? COLORS.homeBottom
        : COLORS.lightBottom
      : isHomeScreen
        ? COLORS.homeBottom
        : isDarkTab || isIgChannel
          ? COLORS.darkBottom
          : isSetlogPage
            ? COLORS.setlogBg
            : COLORS.lightBottom;

    var outerBg = !isTouchDevice
      ? COLORS.desktopOuter
      : isLoginPage
        ? isLoginScreen
          ? themeColor
          : COLORS.lightBottom
        : isHomeScreen
          ? themeColor
          : bottomBg;

    var effectiveThemeColor = isDarkModalOpen ? COLORS.modalBlack : themeColor;
    var effectiveBottomBg = isDarkModalOpen ? COLORS.modalBlack : bottomBg;
    var effectiveOuterBg = isDarkModalOpen && isTouchDevice ? COLORS.modalBlack : outerBg;

    if (document.body) {
      if (isLoginPage) {
        document.body.classList.toggle("is-login-screen", isLoginScreen);
      } else {
        document.body.classList.toggle("is-home-screen", isHomeScreen);
        document.body.classList.toggle("is-dark-theme", isDarkTab);
        document.body.classList.toggle("is-ig-channel", isIgChannel);
        document.body.classList.toggle("is-setlog-page", isSetlogPage);
      }
      document.body.classList.toggle("is-dark-modal-open", isDarkModalOpen);
    }

    document.documentElement.style.setProperty("--outer-bg", effectiveOuterBg);
    document.documentElement.style.setProperty("--bottom-chrome-bg", effectiveBottomBg);
    document.documentElement.style.backgroundColor = effectiveOuterBg;
    document.documentElement.style.backgroundImage = "";
    if (document.body) {
      document.body.style.backgroundColor = effectiveOuterBg;
      document.body.style.backgroundImage = "";
    }

    var bottomBar = document.getElementById("site-bottom-chrome-bar");
    if (bottomBar) {
      bottomBar.style.backgroundColor = effectiveBottomBg;
    }

    setThemeColorMeta(effectiveThemeColor);
  }

  function syncModalChrome() {
    if (lastOptions) {
      applyChromeTheme(lastOptions);
    } else {
      initFromCurrentPage();
    }
  }

  function observeDarkModals() {
    if (modalObserverBound || typeof MutationObserver !== "function") return;
    var targets = [];
    for (var i = 0; i < DARK_MODAL_IDS.length; i += 1) {
      var el = document.getElementById(DARK_MODAL_IDS[i]);
      if (el) targets.push(el);
    }
    if (targets.length === 0) return;
    modalObserverBound = true;
    var observer = new MutationObserver(function () {
      syncModalChrome();
    });
    for (var j = 0; j < targets.length; j += 1) {
      observer.observe(targets[j], { attributes: true, attributeFilter: ["hidden"] });
    }
  }

  function initFromCurrentPage() {
    var p =
      (window.location.pathname || "/")
        .replace(/\/index\.html$/i, "")
        .replace(/\/+$/, "") || "/";
    var lower = p.toLowerCase();
    var pageAttr = (
      (document.body && document.body.getAttribute("data-page")) ||
      ""
    )
      .trim()
      .toLowerCase();

    var isLoginPage =
      pageAttr === "login" ||
      pageAttr === "admin" ||
      lower === "/login" ||
      lower === "/admin";

    if (isLoginPage) {
      var isLoginScreen =
        pageAttr === "login" || (pageAttr !== "admin" && lower !== "/admin");
      applyChromeTheme({
        isLoginPage: true,
        isLoginScreen: isLoginScreen,
      });
      observeDarkModals();
      return;
    }

    var isHomeScreen =
      pageAttr === "home" || (!pageAttr && (lower === "/" || lower === "/home"));
    var isDarkTab =
      !isHomeScreen &&
      (pageAttr === "videos" ||
        pageAttr === "musics" ||
        lower === "/videos" ||
        lower.indexOf("/videos/") === 0 ||
        lower === "/musics" ||
        lower.indexOf("/musics/") === 0);
    var igViewAttr = (
      (document.body && document.body.getAttribute("data-ig-view")) ||
      ""
    )
      .trim()
      .toLowerCase();
    var isIgChannel =
      lower === "/instagram/channel" ||
      igViewAttr === "channel" ||
      Boolean(document.body && document.body.classList && document.body.classList.contains("is-ig-channel"));
    var isSetlogPage =
      pageAttr === "setlog" ||
      lower === "/setlog" ||
      Boolean(document.body && document.body.classList && document.body.classList.contains("is-setlog-page"));

    applyChromeTheme({
      isHomeScreen: isHomeScreen,
      isDarkTab: isDarkTab,
      isIgChannel: isIgChannel,
      isSetlogPage: isSetlogPage,
    });
    observeDarkModals();
  }

  window.__yenkiveTheme = {
    MOBILE_CHROME_MEDIA_QUERY: MOBILE_CHROME_MEDIA_QUERY,
    DARK_MODAL_IDS: DARK_MODAL_IDS,
    COLORS: COLORS,
    isTouchMobileDevice: isTouchMobileDevice,
    hasOpenDarkModal: hasOpenDarkModal,
    applyChromeTheme: applyChromeTheme,
    syncModalChrome: syncModalChrome,
    initFromCurrentPage: initFromCurrentPage,
  };

  initFromCurrentPage();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initFromCurrentPage, { once: true });
  }
})();
