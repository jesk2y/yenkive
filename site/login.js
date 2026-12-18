import { getNaruClient, initInteractionGuards } from "./shared.js";
import { createAdminNavController } from "./admin-modules/admin-nav.js";

const els = {
  loginForm: document.getElementById("login-form"),
  loginIdInput: document.getElementById("login-id"),
  loginPwInput: document.getElementById("login-pw"),
  gateLoginBtn: document.getElementById("gate-login-btn"),
  gateNotice: document.getElementById("gate-notice"),
};

let naruClient = null;
const adminNav = createAdminNavController();

function showLoginNotice(msg) {
  if (!els.gateNotice) return;
  els.gateNotice.textContent = msg;
  els.gateNotice.hidden = false;
}

function clearLoginNotice() {
  if (!els.gateNotice) return;
  els.gateNotice.textContent = "";
  els.gateNotice.hidden = true;
}

async function handleLoginSubmit(e) {
  e.preventDefault();
  clearLoginNotice();

  const inputId = (els.loginIdInput?.value || "").trim();
  const inputPw = els.loginPwInput?.value || "";

  if (!inputId || !inputPw) {
    showLoginNotice("아이디와 비밀번호를 입력해 주세요.");
    return;
  }

  if (!naruClient) {
    showLoginNotice("현재 환경에서는 로그인할 수 없습니다.");
    return;
  }

  if (els.gateLoginBtn) {
    els.gateLoginBtn.disabled = true;
    els.gateLoginBtn.textContent = "로그인 중...";
  }

  try {
    await naruClient.auth.signIn({ id: inputId, password: inputPw });
    if (els.loginPwInput) els.loginPwInput.value = "";
    const target = `/admin${window.location.search || ""}${window.location.hash || ""}`;
    window.location.assign(target);
  } catch (err) {
    showLoginNotice(err?.message || "아이디 또는 비밀번호가 올바르지 않습니다.");
    if (els.loginPwInput) {
      els.loginPwInput.value = "";
      els.loginPwInput.focus();
    }
  } finally {
    if (els.gateLoginBtn) {
      els.gateLoginBtn.disabled = false;
      els.gateLoginBtn.textContent = "로그인";
    }
  }
}

async function init() {
  initInteractionGuards();
  document.title = "yenkive";
  adminNav.captureReturnUrl();
  els.loginForm?.addEventListener("submit", handleLoginSubmit);

  naruClient = await getNaruClient();
  if (!naruClient) {
    showLoginNotice("현재 환경에서는 로그인할 수 없습니다.");
    if (els.gateLoginBtn) els.gateLoginBtn.disabled = true;
  }
}

init();
