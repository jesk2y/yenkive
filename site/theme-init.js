(function () {
  var MOBILE_CHROME_MEDIA_QUERY = "(pointer: coarse)";
  var COLORS = {
    brandTopBar: "#145ea8",
    lightBottom: "#ffffff",
    darkBottom: "#0f0f12",
    desktopOuter: "#000000",
  };

  function isTouchMobileDevice() {
    return Boolean(
      typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia(MOBILE_CHROME_MEDIA_QUERY).matches
    );
  }

  function applyChromeTheme(opts) {
    var options = opts || {};
    var isLoginPage = Boolean(options.isLoginPage);
    var isLoginScreen = Boolean(options.isLoginScreen);
    var isHomeScreen = Boolean(options.isHomeScreen);
    var isDarkTab = Boolean(options.isDarkTab);
    var isIgChannel = Boolean(options.isIgChannel);
    var isTouchDevice = isTouchMobileDevice();

    var themeColor = COLORS.brandTopBar;

    var bottomBg = isLoginPage
      ? COLORS.lightBottom
      : isDarkTab || isIgChannel
        ? COLORS.darkBottom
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

    if (document.body) {
      if (isLoginPage) {
        document.body.classList.toggle("is-login-screen", isLoginScreen);
      } else {
        document.body.classList.toggle("is-home-screen", isHomeScreen);
        document.body.classList.toggle("is-dark-theme", isDarkTab);
        document.body.classList.toggle("is-ig-channel", isIgChannel);
      }
    }

    document.documentElement.style.setProperty("--outer-bg", outerBg);
    document.documentElement.style.setProperty("--bottom-chrome-bg", bottomBg);
    document.documentElement.style.backgroundColor = outerBg;
    document.documentElement.style.backgroundImage = "";
    if (document.body) {
      document.body.style.backgroundColor = outerBg;
      document.body.style.backgroundImage = "";
    }

    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta && document.head) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    if (meta && meta.getAttribute("content") !== themeColor) {
      meta.setAttribute("content", themeColor);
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
      lower === "/sns/instagram/channel" ||
      igViewAttr === "channel" ||
      Boolean(document.body && document.body.classList && document.body.classList.contains("is-ig-channel"));

    applyChromeTheme({
      isHomeScreen: isHomeScreen,
      isDarkTab: isDarkTab,
      isIgChannel: isIgChannel,
    });
  }

  window.__yenkiveTheme = {
    MOBILE_CHROME_MEDIA_QUERY: MOBILE_CHROME_MEDIA_QUERY,
    COLORS: COLORS,
    isTouchMobileDevice: isTouchMobileDevice,
    applyChromeTheme: applyChromeTheme,
    initFromCurrentPage: initFromCurrentPage,
  };

  initFromCurrentPage();
})();
