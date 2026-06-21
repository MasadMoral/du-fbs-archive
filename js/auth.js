import { appState } from './state.js';
import { DOM } from './dom.js';
import { showToast } from './utils.js';

let _onAdminLogin = null;

export function configureAuth(opts = {}) {
  _onAdminLogin = opts.onAdminLogin || null;
}

export async function handleGoogleCredentialResponse(response) {
  const credential = response.credential;
  try {
    const res = await fetch("/api/auth/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential })
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || "Access Denied: Authentication failed.");
    }
    const data = await res.json();

    const userSession = { email: data.email, name: data.name, picture: data.picture };
    localStorage.setItem("gsi_user", JSON.stringify(userSession));
    appState.googleUser = userSession;

    const authOverlay = document.getElementById("authOverlay");
    if (authOverlay) authOverlay.classList.add("hidden");

    updateGoogleUserUI();
    showToast("Successfully signed in!", "success");

    if (data.isAdmin && data.adminToken) {
      localStorage.setItem("admin_token", data.adminToken);
      appState.currentUser = { role: "admin" };
      updateAdminTabVisibility(true);
      if (_onAdminLogin) _onAdminLogin();
    } else {
      localStorage.removeItem("admin_token");
      appState.currentUser = null;
      updateAdminTabVisibility(false);
    }
  } catch (err) {
    showAuthError(err.message);
  }
}

export function showAuthError(msg) {
  const errDiv = document.getElementById("authErrorMsg");
  if (errDiv) {
    errDiv.textContent = msg;
    errDiv.style.display = "block";
  }
}

export function updateGoogleUserUI() {
  const chip = document.getElementById("navUserChip");
  const avatar = document.getElementById("navUserAvatar");
  const nameSpan = document.getElementById("navUserName");
  const signInBtn = document.getElementById("btnPublicSignIn");
  if (appState.googleUser) {
    if (appState.publicAccess && !appState.googleUser.email) {
      if (chip) chip.style.display = "none";
      if (signInBtn) signInBtn.style.display = "inline-flex";
    } else {
      if (signInBtn) signInBtn.style.display = "none";
      if (avatar) avatar.src = appState.googleUser.picture || "https://www.gravatar.com/avatar/?d=mp";
      if (nameSpan) nameSpan.textContent = appState.googleUser.name;
      if (chip) chip.style.display = "flex";
    }
  } else {
    if (chip) chip.style.display = "none";
    if (signInBtn && appState.publicAccess) signInBtn.style.display = "inline-flex";
  }
}

export function showAuthOverlay() {
  const overlay = document.getElementById("authOverlay");
  if (overlay) {
    overlay.classList.remove("hidden");
    initGoogleSignIn();
  }
}

export function handleGoogleSignOut() {
  localStorage.removeItem("gsi_user");
  localStorage.removeItem("admin_token");
  appState.googleUser = null;
  appState.currentUser = null;

  const authOverlay = document.getElementById("authOverlay");
  if (authOverlay) {
    if (appState.publicAccess) {
      authOverlay.classList.add("hidden");
      appState.googleUser = { name: "Guest", email: "", picture: "" };
    } else {
      authOverlay.classList.remove("hidden");
    }
  }

  updateGoogleUserUI();
  updateAdminTabVisibility(false);
  showToast("Signed out successfully.", "info");

  initGoogleSignIn();
}

export function updateAdminTabVisibility(visible) {
  const adminTab = document.querySelector('.nav-item[data-view="admin"]');
  if (adminTab) adminTab.style.display = visible ? "flex" : "none";
}

let _gsiInitialized = false;
let _gsiRetryCount = 0;
let _googleClientId = null;

async function fetchClientId() {
  if (_googleClientId) return _googleClientId;
  try {
    const res = await fetch("/api/config");
    const cfg = await res.json();
    _googleClientId = cfg.google_client_id;
    return _googleClientId;
  } catch {
    return null;
  }
}

export async function initGoogleSignIn() {
  if (_gsiInitialized) return;
  const clientId = _googleClientId || await fetchClientId();
  if (!clientId) { setTimeout(initGoogleSignIn, 200); return; }
  if (typeof google !== 'undefined' && google.accounts && google.accounts.id) {
    google.accounts.id.initialize({
      client_id: clientId,
      callback: handleGoogleCredentialResponse,
      auto_select: false
    });
    google.accounts.id.renderButton(document.getElementById("googleSignInBtn"), { theme: "outline", size: "medium", width: 300 });
    _gsiInitialized = true;
  } else {
    _gsiRetryCount++;
    if (_gsiRetryCount < 30) {
      setTimeout(initGoogleSignIn, 100);
    }
  }
}
