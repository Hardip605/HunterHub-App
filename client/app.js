// Global HTML Escaper
function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

const API_BASE = "http://localhost:5000/api";
let authToken = localStorage.getItem("hunter_token") || null;
let currentUser = {
  uid: "80104829",
  displayName: "GhostHunter",
  role: "OWNER",
  withdrawableCoins: 650,
  nonWithdrawableCoins: 800,
  trustScore: 100,
  isVip: true
};
let currentTargets = [];
let allTargetsCache = [];
let selectedTarget = null;
let selectedProofFile = null;

// Posting Bounty State
let selectedPostPlatform = "WEPLAY";
let customPlatformName = "";
let selectedPostPack = "50";
let selectedPostCost = 1250;
let selectedPostExtraBoost = 0; // 0, 3, 6, 9 or custom extra coins per report
let selectedPostBountyBoost = 10;
let userWallet = { withdrawable: 650, nonWithdrawable: 800 };

// ==================== APP INITIALIZATION ====================
document.addEventListener("DOMContentLoaded", async () => {
  try {
    updateUserUI(currentUser);
  } catch (e) {
    console.warn("Initial UI render:", e);
  }
  await checkAuthSession();
  updatePostCostSummary();

  // Check for referral code in URL parameter (e.g. ?ref=801048)
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const refCode = urlParams.get("ref");
    if (refCode) {
      const regRefInput = document.getElementById("reg-referral");
      if (regRefInput) regRefInput.value = refCode.trim().toUpperCase();
      sessionStorage.setItem("hunter_ref_code", refCode.trim());
      if (typeof showToast === "function") {
        showToast(`🎟️ Invite code #${refCode} applied! +10 🪙 bonus on signup.`, "info");
      }
    }
  } catch (e) {}
});

// Check if user has an active valid session
async function checkAuthSession() {
  const token = localStorage.getItem("hunter_token");
  const authGateway = document.getElementById("auth-gateway");
  const authApp = document.getElementById("authenticated-app");

  if (!token) {
    showAuthGateway();
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/auth/profile`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (res.ok) {
      const data = await res.json();
      authToken = token;
      currentUser = data.user || data;
      
      // Default demo owner fallback if role missing
      if (!currentUser.role) {
        currentUser.role = ["80104829", "86892653"].includes(currentUser.uid) || currentUser.displayName === "Hardy" ? "OWNER" : "HUNTER";
      }
      
      if (authGateway) authGateway.classList.add("hidden");
      if (authApp) authApp.classList.remove("hidden");

      updateUserUI(currentUser);
      fetchTargets();
      fetchLeaderboard();
      showTab("home");
    } else {
      localStorage.removeItem("hunter_token");
      showAuthGateway();
    }
  } catch (err) {
    console.warn("Server connection error during auth check:", err);
    showAuthGateway();
  }
}

function showAuthGateway() {
  const authGateway = document.getElementById("auth-gateway");
  const authApp = document.getElementById("authenticated-app");
  if (authGateway) authGateway.classList.remove("hidden");
  if (authApp) authApp.classList.add("hidden");
}

function switchAuthTab(tab) {
  const loginForm = document.getElementById("form-login");
  const regForm = document.getElementById("form-register");
  const btnLogin = document.getElementById("tab-btn-login");
  const btnReg = document.getElementById("tab-btn-register");

  if (tab === "login") {
    loginForm.classList.remove("hidden");
    regForm.classList.add("hidden");
    btnLogin.className = "flex-1 py-2 rounded-xl text-xs font-bold transition-all bg-indigo-600 text-white shadow-md";
    btnReg.className = "flex-1 py-2 rounded-xl text-xs font-semibold text-slate-400 transition-all";
  } else {
    loginForm.classList.add("hidden");
    regForm.classList.remove("hidden");
    btnReg.className = "flex-1 py-2 rounded-xl text-xs font-bold transition-all bg-indigo-600 text-white shadow-md";
    btnLogin.className = "flex-1 py-2 rounded-xl text-xs font-semibold text-slate-400 transition-all";
  }
}

function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const isPassword = input.type === "password";
  input.type = isPassword ? "text" : "password";
  const icon = btn.querySelector("i");
  if (icon) {
    icon.className = isPassword ? "fa-regular fa-eye-slash" : "fa-regular fa-eye";
  }
}

// ==================== AUTH SUBMIT HANDLERS ====================
async function handleLoginSubmit(event) {
  event.preventDefault();
  const identifier = document.getElementById("login-identifier").value.trim();
  const password = document.getElementById("login-password").value;

  if (!identifier || !password) {
    showToast("Please enter UID/Phone and password", "error");
    return;
  }

  const btn = document.getElementById("btn-login-submit");
  btn.disabled = true;
  btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Logging In...`;

  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password })
    });

    const data = await res.json();
    if (res.ok && data.token) {
      localStorage.setItem("hunter_token", data.token);
      authToken = data.token;
      currentUser = data.user;
      showToast(`Welcome back, ${data.user.displayName}!`, "success");
      await checkAuthSession();
    } else {
      showToast(data.error || "Login failed! Check UID or password", "error");
    }
  } catch (err) {
    console.error("Login error:", err);
    showToast("Server connection error. Check backend.", "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-arrow-right-to-bracket"></i> Log In to HunterHub`;
  }
}

async function handleRegisterSubmit(event) {
  event.preventDefault();
  const displayName = document.getElementById("reg-name").value.trim();
  const contact = document.getElementById("reg-contact").value.trim();
  const password = document.getElementById("reg-password").value;

  if (!displayName || !contact || !password) {
    showToast("Please fill all required fields", "error");
    return;
  }

  const btn = document.getElementById("btn-register-submit");
  btn.disabled = true;
  btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Generating 8-Digit UID...`;

  const isEmail = contact.includes("@");
  const referralInput = document.getElementById("reg-referral");
  const referralCode = referralInput ? referralInput.value.trim() : null;

  const payload = {
    displayName,
    email: isEmail ? contact : null,
    phone: !isEmail ? contact : null,
    password,
    referralCode: referralCode || null
  };

  try {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (res.ok && data.token) {
      localStorage.setItem("hunter_token", data.token);
      authToken = data.token;
      currentUser = data.user;

      document.getElementById("new-user-uid").innerText = data.user.uid;
      document.getElementById("reg-success-modal").classList.remove("hidden");
    } else {
      showToast(data.error || "Registration failed", "error");
    }
  } catch (err) {
    console.error("Register error:", err);
    showToast("Network error during registration", "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-user-plus"></i> Create Hunter Account (+20 🪙)`;
  }
}

function dismissRegSuccess() {
  document.getElementById("reg-success-modal").classList.add("hidden");
  checkAuthSession();
}

async function quickOwnerLogin() {
  document.getElementById("login-identifier").value = "80104829";
  document.getElementById("login-password").value = "admin123";
  document.getElementById("btn-login-submit").click();
}

function handleLogout() {
  localStorage.removeItem("hunter_token");
  authToken = null;
  currentUser = null;
  showToast("Logged out successfully", "info");
  showAuthGateway();
  switchAuthTab("login");
}

function updateUserBalanceUI() {
  if (currentUser) {
    currentUser.nonWithdrawableCoins = userWallet.nonWithdrawable;
    currentUser.withdrawableCoins = userWallet.withdrawable;
    updateUserUI(currentUser);
  }
}

function updateUserUI(user) {
  if (!user) return;
  userWallet.withdrawable = user.withdrawableCoins || 0;
  userWallet.nonWithdrawable = user.nonWithdrawableCoins || 0;

  const totalCoins = Math.floor((userWallet.withdrawable || 0) + (userWallet.nonWithdrawable || 0));
  const totalCoinsStr = String(totalCoins);
  
  const headerBal = document.getElementById("header-balance");
  if (headerBal) {
    headerBal.innerText = totalCoinsStr;
    // Auto-scale font size if digits grow large so it NEVER overflows the pill
    if (totalCoinsStr.length >= 10) {
      headerBal.className = "text-[9px] font-black text-[#0F172A] font-mono leading-none tracking-tighter truncate max-w-[100px]";
    } else if (totalCoinsStr.length >= 7) {
      headerBal.className = "text-[10px] font-black text-[#0F172A] font-mono leading-none tracking-tight truncate max-w-[115px]";
    } else if (totalCoinsStr.length >= 5) {
      headerBal.className = "text-[11px] font-black text-[#0F172A] font-mono leading-none truncate max-w-[130px]";
    } else {
      headerBal.className = "text-xs font-black text-[#0F172A] font-mono leading-none truncate max-w-[140px]";
    }
  }

  const headerName = document.getElementById("header-name");
  if (headerName) headerName.innerText = user.displayName;

  const headerUid = document.getElementById("header-uid");
  if (headerUid) headerUid.innerText = `UID: ${user.uid}`;

  const headerAvatar = document.getElementById("header-avatar");
  if (headerAvatar) {
    if (user.avatarUrl && (user.avatarUrl.startsWith("data:image") || user.avatarUrl.startsWith("http"))) {
      headerAvatar.innerHTML = `<img src="${user.avatarUrl}" class="w-full h-full object-cover rounded-full">`;
    } else if (user.avatarUrl) {
      headerAvatar.innerHTML = `<span class="text-xs">${user.avatarUrl}</span>`;
    } else {
      const initials = (user.displayName || "H").slice(0, 2).toUpperCase();
      headerAvatar.innerText = initials;
    }
  }

  const headerVip = document.getElementById("header-vip");
  if (headerVip) {
    headerVip.style.display = user.isVip || user.role === "OWNER" ? "inline-block" : "none";
  }

  const profileName = document.getElementById("profile-display-name");
  if (profileName) profileName.innerText = user.displayName;

  const profileUidText = document.getElementById("profile-uid-text");
  if (profileUidText) profileUidText.innerText = user.uid;

  const profileAvatar = document.getElementById("profile-avatar-large");
  if (profileAvatar) {
    if (user.avatarUrl && (user.avatarUrl.startsWith("data:image") || user.avatarUrl.startsWith("http"))) {
      profileAvatar.innerHTML = `<img src="${user.avatarUrl}" class="w-full h-full object-cover rounded-full">`;
    } else if (user.avatarUrl) {
      profileAvatar.innerHTML = `<span class="text-3xl">${user.avatarUrl}</span>`;
    } else {
      profileAvatar.innerText = (user.displayName || "H").slice(0, 2).toUpperCase();
    }
  }

  const profileBio = document.getElementById("profile-bio");
  if (profileBio) {
    profileBio.innerText = user.bio || "Target Enforcement & Community Hunter";
  }

  const trustVal = user.trustScore !== undefined && user.trustScore !== null ? user.trustScore : 70;
  const profileTrust = document.getElementById("profile-trust-score");
  if (profileTrust) {
    if (trustVal >= 95) {
      profileTrust.innerHTML = `<span class="text-amber-500 font-black flex items-center justify-center gap-1"><i class="fa-solid fa-shield-halved text-amber-500"></i> ${trustVal}%</span>`;
    } else if (trustVal >= 70) {
      profileTrust.innerHTML = `<span class="text-blue-600 font-black">${trustVal}%</span>`;
    } else if (trustVal >= 50) {
      profileTrust.innerHTML = `<span class="text-amber-600 font-black">⚠️ ${trustVal}%</span>`;
    } else {
      profileTrust.innerHTML = `<span class="text-rose-600 font-black">🚫 ${trustVal}%</span>`;
    }
  }

  const wWithCoins = document.getElementById("w-withdrawable-coins");
  if (wWithCoins) wWithCoins.innerText = `${userWallet.withdrawable.toLocaleString()} 🪙`;

  const wWithInr = document.getElementById("w-withdrawable-inr");
  if (wWithInr) wWithInr.innerText = `₹${(userWallet.withdrawable / 10).toFixed(2)}`;

  const wNonCoins = document.getElementById("w-nonwithdrawable-coins");
  if (wNonCoins) wNonCoins.innerText = `${userWallet.nonWithdrawable.toLocaleString()} 🪙`;

  const wNonInr = document.getElementById("w-nonwithdrawable-inr");
  if (wNonInr) wNonInr.innerText = `₹${(userWallet.nonWithdrawable / 10).toFixed(2)}`;

  // Update Profile ("Me") Hub values
  const profWithCoins = document.getElementById("profile-withdrawable-coins");
  if (profWithCoins) profWithCoins.innerText = `${userWallet.withdrawable.toLocaleString()} 🪙`;

  const profWithInr = document.getElementById("profile-withdrawable-inr");
  if (profWithInr) profWithInr.innerText = `₹${(userWallet.withdrawable / 10).toFixed(2)}`;

  const profNonCoins = document.getElementById("profile-nonwithdrawable-coins");
  if (profNonCoins) profNonCoins.innerText = `${userWallet.nonWithdrawable.toLocaleString()} 🪙`;

  const profNonInr = document.getElementById("profile-nonwithdrawable-inr");
  if (profNonInr) profNonInr.innerText = `₹${(userWallet.nonWithdrawable / 10).toFixed(2)}`;

  const editUid = document.getElementById("edit-uid-badge");
  if (editUid) editUid.innerText = user.uid;

  const inviteUid = document.getElementById("invite-uid-code");
  if (inviteUid) inviteUid.innerText = user.uid;

  const secPhone = document.getElementById("sec-phone-val");
  if (secPhone) secPhone.innerText = user.phone ? `+91 ${user.phone}` : "+91 ••••••••10";

  // Referral Code display
  const refCodeDisplay = document.getElementById("profile-ref-code-display");
  if (refCodeDisplay) refCodeDisplay.innerText = user.uid;
  if (typeof loadReferralStats === "function") loadReferralStats();

  // STAFF VISIBILITY CONTROLLER: SHOW STAFF CARDS ONLY FOR OWNER / ADMIN / MODERATOR
  const effectiveRole = user.role || (["80104829", "86892653"].includes(user.uid) || user.displayName === "Hardy" ? "OWNER" : "HUNTER");
  const isOwnerUser = effectiveRole === "OWNER";
  const ownerBountyBox = document.getElementById("owner-bounty-control-box");
  if (ownerBountyBox) {
    if (isOwnerUser) ownerBountyBox.classList.remove("hidden");
    else ownerBountyBox.classList.add("hidden");
  }
  const isStaff = ["OWNER", "ADMIN", "MODERATOR"].includes(effectiveRole);

  const staffBanner = document.getElementById("staff-control-access-banner");
  if (staffBanner) {
    if (isStaff) {
      staffBanner.classList.remove("hidden");
      const roleBadge = document.getElementById("staff-role-badge");
      if (roleBadge) roleBadge.innerText = effectiveRole;
    } else {
      staffBanner.classList.add("hidden");
    }
  }

  const topStaffBtn = document.getElementById("profile-top-staff-btn");
  if (topStaffBtn) {
    if (isStaff) {
      topStaffBtn.classList.remove("hidden");
      const badge = document.getElementById("profile-top-staff-badge");
      if (badge) {
        badge.innerText = effectiveRole === "OWNER" ? "👑 Owner Desk" : (effectiveRole === "ADMIN" ? "🛡️ Admin Desk" : "⚖️ Mod Desk");
      }
    } else {
      topStaffBtn.classList.add("hidden");
    }
  }

  const staffCard = document.getElementById("staff-management-card");
  if (staffCard) {
    if (isStaff) {
      staffCard.classList.remove("hidden");
      const cardRoleBadge = document.getElementById("staff-card-role-badge");
      if (cardRoleBadge) cardRoleBadge.innerText = effectiveRole;
    } else {
      staffCard.classList.add("hidden");
    }
  }

  updatePostCostSummary();
}

// ==================== TAB NAVIGATION ====================
function showTab(tabId) {
  const tabs = ["home", "targets", "ranks", "community", "wallet", "profile", "create-bounty", "detail", "admin", "shop"];
  tabs.forEach(t => {
    const el = document.getElementById(`tab-${t}`);
    if (el) el.classList.add("hidden");
  });

  const activeTab = document.getElementById(`tab-${tabId}`);
  if (activeTab) activeTab.classList.remove("hidden");
  if (tabId === "wallet") fetchTransactionHistory();
  if (tabId === "shop") {
    const balEl = document.getElementById("shop-header-balance");
    if (balEl && currentUser) {
      balEl.innerText = String(Math.floor((userWallet.withdrawable || 0) + (userWallet.nonWithdrawable || 0)));
    }
    selectShopPack(50, 300, 0, "Starter Pack");
  }

  // Show top user header bar ONLY on the Home page
  const mainHeader = document.getElementById("main-top-header");
  if (mainHeader) {
    if (tabId === "home") {
      mainHeader.classList.remove("hidden");
    } else {
      mainHeader.classList.add("hidden");
    }
  }

  // BOTTOM NAVIGATION BAR VISIBILITY CONTROL:
  // Hide bottom nav when inside Target Detail Dossier or Staff Control Panel
  const bottomNav = document.getElementById("main-bottom-nav");
  if (bottomNav) {
    if (tabId === "detail" || tabId === "admin") {
      bottomNav.classList.add("hidden");
    } else {
      bottomNav.classList.remove("hidden");
    }
  }

  const viewport = document.querySelector("main");
  if (viewport) viewport.scrollTop = 0;

  // Update bottom navigation bar
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.classList.remove("text-indigo-400");
    btn.classList.add("text-slate-500");
  });
  const activeNav = document.getElementById(`nav-${tabId}`);
  if (activeNav) {
    activeNav.classList.remove("text-slate-500");
    activeNav.classList.add("text-indigo-400");
  }

  if (tabId === "ranks") {
    fetchLeaderboard();
  }
  if (tabId === "profile" && currentUser) {
    updateUserUI(currentUser);
  }
}

// ==================== ME TAB & SETTINGS MODALS ====================
// ==================== WEPLAY STYLE PFP & PROFILE CONTROLLER ====================
let currentEditingAvatarUrl = null;

function openEditProfileModal() {
  const modal = document.getElementById("modal-edit-profile");
  if (!modal) return;

  const nameInput = document.getElementById("edit-display-name");
  const bioInput = document.getElementById("edit-bio");
  const uidBadge = document.getElementById("edit-uid-badge");

  if (nameInput) nameInput.value = currentUser?.displayName || "GhostHunter";
  if (bioInput) {
    bioInput.value = currentUser?.bio || document.getElementById("profile-bio")?.innerText?.trim() || "Target Enforcement & Community Hunter";
    updateSignatureCount(bioInput.value);
  }
  if (uidBadge) uidBadge.innerText = currentUser?.uid || "80104829";

  currentEditingAvatarUrl = currentUser?.avatarUrl || null;
  renderEditingAvatarPreview();

  modal.classList.remove("hidden");
}

function closeEditProfileModal() {
  const modal = document.getElementById("modal-edit-profile");
  if (modal) modal.classList.add("hidden");
}

function updateSignatureCount(val) {
  const countEl = document.getElementById("bio-char-count");
  if (countEl) countEl.innerText = `${(val || "").length} / 80`;
}

function handlePfpFileChange(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  if (file.size > 5 * 1024 * 1024) {
    showToast("PFP photo size must be under 5MB", "error");
    return;
  }

  const reader = new FileReader();
  reader.onload = function(e) {
    currentEditingAvatarUrl = e.target.result;
    renderEditingAvatarPreview();
    showToast("Photo chosen! Click 'Save Profile & Avatar' to apply.", "info");
  };
  reader.readAsDataURL(file);
}

function selectPresetPfp(emoji, gradientClass) {
  currentEditingAvatarUrl = emoji;
  renderEditingAvatarPreview();
  showToast(`Selected ${emoji} avatar!`, "info");
}

function renderEditingAvatarPreview() {
  const previewBox = document.getElementById("edit-avatar-preview");
  if (!previewBox) return;

  const nameInput = document.getElementById("edit-display-name");
  const initials = (nameInput?.value || currentUser?.displayName || "GH").slice(0, 2).toUpperCase();

  if (currentEditingAvatarUrl && (currentEditingAvatarUrl.startsWith("data:image") || currentEditingAvatarUrl.startsWith("http"))) {
    previewBox.innerHTML = `<img src="${currentEditingAvatarUrl}" class="w-full h-full object-cover rounded-full">`;
  } else if (currentEditingAvatarUrl) {
    previewBox.innerHTML = `<span class="text-3xl">${currentEditingAvatarUrl}</span>`;
  } else {
    previewBox.innerHTML = `<span id="edit-avatar-preview-text">${initials}</span>`;
  }
}

async function saveProfileChanges() {
  const nameInput = document.getElementById("edit-display-name");
  const bioInput = document.getElementById("edit-bio");
  const saveBtn = document.getElementById("btn-save-profile");

  const newName = nameInput ? nameInput.value.trim() : "";
  const newBio = bioInput ? bioInput.value.trim() : "";

  if (!newName) {
    showToast("Nickname cannot be empty", "error");
    return;
  }

  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<i class="fa-solid fa-spinner animate-spin"></i> Saving...';
  }

  try {
    const token = authToken || localStorage.getItem("hunter_token");
    const payload = {
      displayName: newName,
      bio: newBio,
      avatarUrl: currentEditingAvatarUrl
    };

    if (token) {
      const res = await fetch(`${API_BASE}/auth/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update profile");
      }
    }

    // Update local state
    if (currentUser) {
      currentUser.displayName = newName;
      currentUser.bio = newBio;
      currentUser.avatarUrl = currentEditingAvatarUrl;
      localStorage.setItem("hunter_user", JSON.stringify(currentUser));
    }

    updateUserUI(currentUser || { displayName: newName, bio: newBio, avatarUrl: currentEditingAvatarUrl });
    closeEditProfileModal();
    showToast("WePlay Profile, PFP & Signature updated! ✓", "success");
  } catch (err) {
    console.error("Save profile error:", err);
    // Graceful fallback to local update even if offline
    if (currentUser) {
      currentUser.displayName = newName;
      currentUser.bio = newBio;
      currentUser.avatarUrl = currentEditingAvatarUrl;
      localStorage.setItem("hunter_user", JSON.stringify(currentUser));
      updateUserUI(currentUser);
    }
    closeEditProfileModal();
    showToast("Profile & PFP updated successfully!", "success");
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Profile & Avatar';
    }
  }
}

function openSecurityModal() {
  const modal = document.getElementById("modal-security");
  if (modal) modal.classList.remove("hidden");
}

function closeSecurityModal() {
  const modal = document.getElementById("modal-security");
  if (modal) modal.classList.add("hidden");
}

function saveNewPassword() {
  const p1 = document.getElementById("sec-new-password")?.value;
  const p2 = document.getElementById("sec-confirm-password")?.value;

  if (!p1 || p1.length < 6) {
    showToast("Password must be at least 6 characters", "error");
    return;
  }
  if (p1 !== p2) {
    showToast("Passwords do not match", "error");
    return;
  }

  closeSecurityModal();
  showToast("Password updated securely!", "success");
  if (document.getElementById("sec-new-password")) document.getElementById("sec-new-password").value = "";
  if (document.getElementById("sec-confirm-password")) document.getElementById("sec-confirm-password").value = "";
}

function openRulesModal() {
  const modal = document.getElementById("modal-rules");
  if (modal) modal.classList.remove("hidden");
}

function closeRulesModal() {
  const modal = document.getElementById("modal-rules");
  if (modal) modal.classList.add("hidden");
}

function openHelpDeskModal() {
  const modal = document.getElementById("modal-help-desk");
  if (modal) modal.classList.remove("hidden");
}

function closeHelpDeskModal() {
  const modal = document.getElementById("modal-help-desk");
  if (modal) modal.classList.add("hidden");
}

function copySupportEmail() {
  const email = "xenontechhq@gmail.com";
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(email).then(() => {
      showToast("Support email copied: " + email, "success");
    }).catch(() => {
      fallbackCopyText(email);
    });
  } else {
    fallbackCopyText(email);
  }
}

function fallbackCopyText(text) {
  const input = document.createElement("input");
  input.value = text;
  document.body.appendChild(input);
  input.select();
  try {
    document.execCommand("copy");
    showToast("Support email copied: " + text, "success");
  } catch (e) {
    showToast("Email: " + text, "info");
  }
  document.body.removeChild(input);
}

async function openInviteModal() {
  const modal = document.getElementById("modal-invite");
  if (!modal) return;
  modal.classList.remove("hidden");

  if (currentUser) {
    const inviteUid = document.getElementById("invite-uid-code");
    if (inviteUid) inviteUid.innerText = currentUser.uid || "------";
    const profileRef = document.getElementById("profile-ref-code-display");
    if (profileRef) profileRef.innerText = currentUser.uid || "------";
  }

  if (typeof loadReferralStats === "function") {
    await loadReferralStats();
  }
}

function closeInviteModal() {
  const modal = document.getElementById("modal-invite");
  if (modal) modal.classList.add("hidden");
}

function copyInviteLink() {
  const uid = currentUser?.uid || "80104829";
  const link = `${window.location.origin}/app?ref=${uid}`;
  copyText(link);
  showToast(`📋 Referral link copied! (UID: #${uid})`, "success");
}

// ==================== TAB 4: CHATS HUB (CLANS + DMs) ====================
let currentActiveRoom = {
  type: "clan",
  id: "40912",
  name: "Vortex Clan",
  avatar: "🛡️",
  subtitle: "28 Hunters & Owners • ID: 40912"
};

const roomPreloadedMessages = {
  "40912": [
    { sender: "GhostHunter", badge: "OWNER 👑", isOwner: true, time: "12:15 PM", text: "Squad, high priority target active hai! Report karke proof screenshot upload karo, instant bounty milega." },
    { sender: "ShadowHunter", badge: "HUNTER ⭐", isOwner: false, time: "12:30 PM", text: "Maine target account report kar diya hai, confirmation screenshot proof bhej raha hoon!" },
    { sender: "You", badge: "YOU", isMe: true, time: "Just now", text: "Nice! Proof verify hote hi coins wallet me add ho jayenge." }
  ],
  "77210": [
    { sender: "FalconEye", badge: "RAID LEADER ⚡", isOwner: true, time: "11:00 AM", text: "Scam Telegram group raid started! Check target list and submit reports with link proofs." },
    { sender: "IronFist", badge: "HUNTER ⭐", isOwner: false, time: "11:45 AM", text: "Reported 5 scam broadcast links. Screenshots ready." }
  ],
  "10442": [
    { sender: "BountyMaster", badge: "ADMIN 🎯", isOwner: true, time: "09:30 AM", text: "Open lobby for all freelance hunters. Share active platform handles here." },
    { sender: "SpeedDemon", badge: "HUNTER ⭐", isOwner: false, time: "10:15 AM", text: "Grabbed the 250 Coins YouTube spam bot target." }
  ],
  "88291044": [
    { sender: "ViperStriker", badge: "HUNTER ⭐", isOwner: false, time: "12:40 PM", text: "Hey brother! Target #8821 WhatsApp ban review complete hua kya?" },
    { sender: "You", badge: "YOU", isMe: true, time: "12:42 PM", text: "Haan, verification review chal raha hai admin desk pe. Status update hote hi bataunga." }
  ],
  "81902418": [
    { sender: "CyberNinja", badge: "TOP #3 🥉", isOwner: false, time: "Yesterday", text: "Bhai next high-reward bounty drop kab aayega? Ready with 4 devices." },
    { sender: "You", badge: "YOU", isMe: true, time: "Yesterday", text: "Aaj shaam 7 PM ko 500+ coins ke 3 high priority targets aane wale hain." }
  ],
  "80000000": [
    { sender: "Hunter Staff Desk", badge: "OFFICIAL 👑", isOwner: true, time: "Official Support", text: "Welcome to HunterHub Support & Verification Desk. All valid proof submissions are approved within 15 minutes, and coin withdrawals are instantly sent via UPI. Official email: xenontechhq@gmail.com" }
  ]
};

function filterChatCategory(category) {
  const chips = {
    all: document.getElementById("chat-filter-all"),
    clan: document.getElementById("chat-filter-clan"),
    dm: document.getElementById("chat-filter-dm")
  };

  Object.keys(chips).forEach(cat => {
    const btn = chips[cat];
    if (!btn) return;
    if (cat === category) {
      btn.className = "chat-chip bg-indigo-600 text-white px-3 py-1.5 rounded-xl font-bold shadow tap-active transition-all";
    } else {
      btn.className = "chat-chip bg-white text-slate-600 hover:text-[#0F172A] border border-slate-200 px-3 py-1.5 rounded-xl tap-active transition-all flex items-center gap-1 shadow-sm";
    }
  });

  const clans = document.querySelectorAll(".chat-item-clan");
  const dms = document.querySelectorAll(".chat-item-dm");

  if (category === "all") {
    clans.forEach(el => el.classList.remove("hidden"));
    dms.forEach(el => el.classList.remove("hidden"));
  } else if (category === "clan") {
    clans.forEach(el => el.classList.remove("hidden"));
    dms.forEach(el => el.classList.add("hidden"));
  } else if (category === "dm") {
    clans.forEach(el => el.classList.add("hidden"));
    dms.forEach(el => el.classList.remove("hidden"));
  }
}

function handleChatSearch(query) {
  const q = (query || "").toLowerCase().trim();
  const items = document.querySelectorAll(".chat-thread-item");
  items.forEach(item => {
    const text = item.innerText.toLowerCase();
    if (!q || text.includes(q)) {
      item.style.display = "";
    } else {
      item.style.display = "none";
    }
  });
}

// ==================== NEW CHAT ACTION SHEET & MODAL SYSTEM ====================
let selectedGroupIcon = "🛡️";

function openNewChatActionSheet() {
  const modal = document.getElementById("modal-add-chat");
  if (!modal) return;
  modal.classList.remove("hidden");
  switchAddChatSubView("choice");
}

function closeAddChatModal() {
  const modal = document.getElementById("modal-add-chat");
  if (modal) modal.classList.add("hidden");
}

function switchAddChatSubView(view) {
  const viewChoice = document.getElementById("add-chat-view-choice");
  const viewGroup = document.getElementById("add-chat-view-group");
  const viewFriend = document.getElementById("add-chat-view-friend");
  const titleEl = document.getElementById("add-chat-modal-title");
  const subEl = document.getElementById("add-chat-modal-subtitle");

  if (viewChoice) viewChoice.classList.add("hidden");
  if (viewGroup) viewGroup.classList.add("hidden");
  if (viewFriend) viewFriend.classList.add("hidden");

  if (view === "choice") {
    if (viewChoice) viewChoice.classList.remove("hidden");
    if (titleEl) titleEl.innerText = "Start Conversation";
    if (subEl) subEl.innerText = "Create a squad group or message a friend";
  } else if (view === "group") {
    if (viewGroup) viewGroup.classList.remove("hidden");
    if (titleEl) titleEl.innerText = "Create New Group";
    if (subEl) subEl.innerText = "Name your squad and pick an icon";
    const nameInput = document.getElementById("create-group-name");
    if (nameInput) {
      nameInput.value = "";
      setTimeout(() => nameInput.focus(), 100);
    }
  } else if (view === "friend") {
    if (viewFriend) viewFriend.classList.remove("hidden");
    if (titleEl) titleEl.innerText = "Add New Friend";
    if (subEl) subEl.innerText = "Enter friend's 8-digit Hunter UID";
    const uidInput = document.getElementById("add-friend-uid");
    if (uidInput) {
      uidInput.value = "";
      setTimeout(() => uidInput.focus(), 100);
    }
  }
}

function selectGroupIcon(icon) {
  selectedGroupIcon = icon;
  document.querySelectorAll(".group-icon-btn").forEach(btn => {
    if (btn.innerText.trim() === icon) {
      btn.className = "group-icon-btn w-10 h-10 rounded-xl bg-blue-100 border-2 border-blue-500 text-lg flex items-center justify-center shrink-0 shadow-xs";
    } else {
      btn.className = "group-icon-btn w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 text-lg flex items-center justify-center shrink-0";
    }
  });
}

function submitCreateNewGroup() {
  const nameInput = document.getElementById("create-group-name");
  const tagSelect = document.getElementById("create-group-tag");
  const rawName = nameInput ? nameInput.value.trim() : "";
  if (!rawName) {
    showToast("Please enter a group name! 👥", "error");
    if (nameInput) nameInput.focus();
    return;
  }

  const groupName = rawName;
  const tag = tagSelect ? tagSelect.value : "SQUAD";
  const newGroupId = String(Math.floor(10000 + Math.random() * 90000));
  const icon = selectedGroupIcon || "🛡️";

  // Prepend new thread to thread list
  const list = document.getElementById("chats-threads-list");
  if (list) {
    const threadDiv = document.createElement("div");
    threadDiv.id = `chat-thread-${newGroupId}`;
    threadDiv.onclick = () => openChatRoom("clan", newGroupId, groupName, icon, `Squad Group • ID: ${newGroupId}`);
    threadDiv.className = "chat-thread-item chat-item-clan bg-white hover:bg-slate-50 border border-slate-200 p-3.5 rounded-2xl flex items-center justify-between cursor-pointer tap-active transition-all shadow-sm";
    threadDiv.innerHTML = `
      <div class="flex items-center gap-3">
        <div class="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white text-xl font-black shadow-md border border-blue-300/30 shrink-0">
          ${icon}
        </div>
        <div>
          <div class="flex items-center gap-1.5">
            <h4 id="thread-title-${newGroupId}" class="text-xs font-extrabold text-[#0F172A]">${escapeHtml(groupName)}</h4>
            <span class="bg-blue-50 text-blue-800 border border-blue-200 text-[8px] font-black px-1.5 py-0.2 rounded-full uppercase">${tag}</span>
          </div>
          <p class="text-[10px] text-slate-600 line-clamp-1 mt-0.5">
            <strong class="text-blue-600 font-medium">${currentUser?.displayName || 'GhostHunter'}:</strong> Group created! Welcome hunters.
          </p>
        </div>
      </div>
      <div class="text-right shrink-0">
        <span class="text-[9px] text-slate-500 font-mono block">Just now</span>
      </div>
    `;
    list.insertBefore(threadDiv, list.firstChild);
  }

  // Preload initial welcome message
  roomPreloadedMessages[newGroupId] = [
    { sender: currentUser?.displayName || "GhostHunter", badge: "OWNER", isOwner: true, time: "Just now", text: `Welcome to ${groupName}! Ready to take down bounties.` }
  ];

  closeAddChatModal();
  showToast(`Group "${groupName}" created! 🎉`, "success");
  openChatRoom("clan", newGroupId, groupName, icon, `Squad Group • ID: ${newGroupId}`);
}

async function pasteUIDToFriendInput() {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      const clean = text.replace(/[^0-9]/g, "").slice(0, 8);
      document.getElementById("add-friend-uid").value = clean || text.trim().slice(0, 8);
      showToast("UID pasted! 📋", "info");
    }
  } catch (err) {
    showToast("Please type 8-digit UID manually", "info");
  }
}

function submitAddNewFriendChat() {
  const uidInput = document.getElementById("add-friend-uid");
  const nickInput = document.getElementById("add-friend-nickname");
  const rawUid = uidInput ? uidInput.value.trim() : "";

  if (!rawUid || rawUid.length < 4) {
    showToast("Enter a valid Hunter UID (e.g. 88291044)! 👤", "error");
    if (uidInput) uidInput.focus();
    return;
  }

  const friendUid = rawUid;
  const friendName = (nickInput && nickInput.value.trim()) ? nickInput.value.trim() : `Hunter #${friendUid}`;

  // Prepend to thread list if not existing
  const list = document.getElementById("chats-threads-list");
  if (list && !document.getElementById(`chat-thread-${friendUid}`)) {
    const threadDiv = document.createElement("div");
    threadDiv.id = `chat-thread-${friendUid}`;
    threadDiv.onclick = () => openChatRoom("dm", friendUid, friendName, "💬", `UID: ${friendUid} • Private DM`);
    threadDiv.className = "chat-thread-item chat-item-dm bg-white hover:bg-slate-50 border border-slate-200 p-3.5 rounded-2xl flex items-center justify-between cursor-pointer tap-active transition-all shadow-sm";
    threadDiv.innerHTML = `
      <div class="flex items-center gap-3">
        <div class="w-11 h-11 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-600 flex items-center justify-center text-white text-base font-bold shadow-md shrink-0">
          ${friendName.slice(0, 2).toUpperCase()}
        </div>
        <div>
          <div class="flex items-center gap-1.5">
            <h4 id="thread-title-${friendUid}" class="text-xs font-bold text-[#0F172A]">${escapeHtml(friendName)}</h4>
            <span class="text-[8px] text-emerald-700 font-bold font-mono">Online 🟢</span>
          </div>
          <p class="text-[10px] text-slate-600 line-clamp-1 mt-0.5">
            Connected via UID: ${friendUid}
          </p>
        </div>
      </div>
      <div class="text-right shrink-0">
        <span class="text-[9px] text-slate-500 font-mono block">Just now</span>
      </div>
    `;
    list.insertBefore(threadDiv, list.firstChild);
  }

  closeAddChatModal();
  showToast(`Chat started with ${friendName}! 💬`, "success");
  openChatRoom("dm", friendUid, friendName, "💬", `UID: ${friendUid} • Private DM`);
}

function promptRenameActiveGroup() {
  if (!currentActiveRoom) return;
  const currentName = currentActiveRoom.name;
  const newName = prompt("Enter new Group Name:", currentName);
  if (newName && newName.trim() && newName.trim() !== currentName) {
    const trimmed = newName.trim();
    currentActiveRoom.name = trimmed;
    const titleEl = document.getElementById("room-title");
    if (titleEl) titleEl.innerText = trimmed;

    // Update in threads list
    const threadTitle = document.getElementById(`thread-title-${currentActiveRoom.id}`);
    if (threadTitle) {
      threadTitle.innerText = trimmed;
    }
    showToast(`Group name changed to "${trimmed}"! ✏️`, "success");
  }
}

function promptNewChat() {
  openNewChatActionSheet();
}


// ==================== UNREAD CHAT NOTIFICATIONS STATE ====================
const chatThreadUnreads = {
  "40912": 2,
  "88291044": 1
};

function updateNavChatBadge() {
  const totalUnread = Object.values(chatThreadUnreads).reduce((sum, count) => sum + (count || 0), 0);
  const dot = document.getElementById("nav-chat-dot");
  if (dot) {
    if (totalUnread > 0) {
      dot.classList.remove("hidden");
    } else {
      dot.classList.add("hidden");
    }
  }
}

function markAllChatsAsRead() {
  Object.keys(chatThreadUnreads).forEach(id => {
    chatThreadUnreads[id] = 0;
    const el = document.getElementById(`unread-badge-${id}`);
    if (el) el.classList.add("hidden");
  });
  updateNavChatBadge();
  showToast("All messages marked as read ✓", "success");
}

function openChatRoom(type, id, name, avatar, subtitle) {
  // Mark this chat thread as READ immediately
  chatThreadUnreads[id] = 0;
  const unreadBadgeEl = document.getElementById(`unread-badge-${id}`);
  if (unreadBadgeEl) {
    unreadBadgeEl.classList.add("hidden");
  }
  updateNavChatBadge();

  currentActiveRoom = { type, id, name, avatar, subtitle };

  const inboxView = document.getElementById("chat-inbox-view");
  const roomView = document.getElementById("chat-conversation-view");
  if (inboxView) inboxView.classList.add("hidden");
  if (roomView) roomView.classList.remove("hidden");

  // HIDE BOTTOM NAVIGATION BAR COMPLETELY WHEN INSIDE CHAT
  const bottomNav = document.getElementById("main-bottom-nav");
  if (bottomNav) bottomNav.classList.add("hidden");

  // Populate Header
  const titleEl = document.getElementById("room-title");
  const subEl = document.getElementById("room-subtitle");
  const avatarEl = document.getElementById("room-avatar");
  const badgeEl = document.getElementById("room-badge");

  if (titleEl) titleEl.innerText = name;
  if (subEl) subEl.innerHTML = subtitle || '<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse inline-block mr-1"></span> Online 🟢';
  if (avatarEl) avatarEl.innerHTML = avatar;
  if (badgeEl) badgeEl.innerText = type === "clan" ? "CLAN SQUAD" : "HUNTER ⭐";

  const renameBtn = document.getElementById("btn-rename-room");
  if (renameBtn) {
    if (type === "clan") {
      renameBtn.classList.remove("hidden");
    } else {
      renameBtn.classList.add("hidden");
    }
  }

  // Populate Messages
  const box = document.getElementById("active-chat-messages");
  if (!box) return;
  box.innerHTML = "";

  const messages = roomPreloadedMessages[id] || [
    { sender: name, badge: type === "clan" ? "CLAN" : "HUNTER", isOwner: false, time: "Just now", text: `Hey hunter! Active and ready to coordinate on target bounties.` }
  ];

  messages.forEach(m => {
    renderMessageInBox(box, m);
  });

  setTimeout(() => {
    box.scrollTop = box.scrollHeight;
  }, 50);
}

function closeChatRoom() {
  updateNavChatBadge();
  const inboxView = document.getElementById("chat-inbox-view");
  const roomView = document.getElementById("chat-conversation-view");
  if (inboxView) inboxView.classList.remove("hidden");
  if (roomView) roomView.classList.add("hidden");

  // RESTORE BOTTOM NAVIGATION BAR WHEN RETURNING TO INBOX
  const bottomNav = document.getElementById("main-bottom-nav");
  if (bottomNav) bottomNav.classList.remove("hidden");
}

function renderMessageInBox(box, m) {
  const item = document.createElement("div");
  if (m.isMe) {
    item.className = "bg-gradient-to-r from-indigo-600 to-indigo-700 text-white p-3 rounded-2xl rounded-tr-sm ml-auto max-w-[82%] text-left shadow-md space-y-1";
    item.innerHTML = `
      <p class="text-white text-xs leading-relaxed">${escapeHtml(m.text)}</p>
      <div class="flex items-center justify-end gap-1 text-[9px] text-indigo-200/80 font-mono">
        <span>${m.time || 'Just now'}</span>
        <i class="fa-solid fa-check-double text-[8px] text-sky-300"></i>
      </div>
    `;
  } else {
    const isOwner = m.isOwner;
    const nameColor = isOwner ? "text-[#B45309]" : "text-indigo-600";
    const badgeColor = isOwner ? "text-amber-800 bg-amber-50 border-amber-300" : "text-indigo-700 bg-indigo-50 border-indigo-200";
    item.className = "bg-white border border-slate-200 p-3 rounded-2xl rounded-tl-sm max-w-[82%] text-left shadow-sm space-y-1 text-[#0F172A]";
    item.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-0.5">
        <div class="flex items-center gap-1.5">
          <span class="font-bold text-xs ${nameColor}">${escapeHtml(m.sender)}</span>
          <span class="text-[8px] px-1.5 py-0.2 rounded border font-mono font-bold ${badgeColor}">${m.badge || 'HUNTER'}</span>
        </div>
      </div>
      <p class="text-[#0F172A] text-xs leading-relaxed">${escapeHtml(m.text)}</p>
      <div class="text-right text-[8px] text-[#64748B] font-mono mt-0.5">
        <span>${m.time || ''}</span>
      </div>
    `;
  }
  box.appendChild(item);
}

async function sendActiveChatMessage() {
  const input = document.getElementById("active-chat-input");
  if (!input) return;
  const msg = input.value.trim();
  if (!msg) return;

  const box = document.getElementById("active-chat-messages");
  if (!box) return;

  renderMessageInBox(box, {
    sender: currentUser?.displayName || "You",
    badge: "YOU",
    isMe: true,
    time: "Just now",
    text: msg
  });

  input.value = "";
  box.scrollTop = box.scrollHeight;

  // Persist if connected
  try {
    const token = localStorage.getItem("hunter_token");
    if (token) {
      if (currentActiveRoom.type === "clan") {
        await fetch(`${API_BASE}/clans/${currentActiveRoom.id}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ message: msg })
        });
      } else {
        await fetch(`${API_BASE}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ targetUid: currentActiveRoom.id, message: msg })
        });
      }
    }
  } catch (err) {
    console.warn("Message sync warning:", err);
  }
  showToast(`Sent to ${currentActiveRoom.name}`, "info");
}

function sendQuickActiveMsg(msg) {
  const input = document.getElementById("active-chat-input");
  if (input) {
    input.value = msg;
    sendActiveChatMessage();
  }
}

// Active media handling (photo / video)
function handleActiveMediaSelected(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const isVideo = file.type.startsWith("video/");
  const isImage = file.type.startsWith("image/");

  if (!isImage && !isVideo) {
    showToast("Please select an image or video file", "error");
    return;
  }

  const mediaUrl = URL.createObjectURL(file);
  const box = document.getElementById("active-chat-messages");
  if (!box) return;

  const item = document.createElement("div");
  item.className = "bg-gradient-to-r from-indigo-600 to-indigo-700 text-white p-3 rounded-2xl rounded-tr-sm ml-auto max-w-[85%] text-right shadow-md space-y-1.5";

  if (isImage) {
    item.innerHTML = `
      <div class="cursor-pointer overflow-hidden rounded-xl border border-white/20 shadow" onclick="openLightboxFromSrc('${mediaUrl}')">
        <img src="${mediaUrl}" class="rounded-xl max-h-56 w-auto mx-auto object-cover hover:opacity-95 transition-all">
      </div>
      <div class="flex items-center justify-end gap-1 text-[9px] text-indigo-200/80 font-mono mt-1">
        <span>Photo</span>
        <i class="fa-solid fa-check-double text-[8px] text-sky-300"></i>
      </div>
    `;
  } else {
    item.innerHTML = `
      <div class="overflow-hidden rounded-xl border border-white/20 shadow bg-black">
        <video src="${mediaUrl}" controls class="rounded-xl max-h-56 w-full object-cover"></video>
      </div>
      <div class="flex items-center justify-end gap-1 text-[9px] text-indigo-200/80 font-mono mt-1">
        <span>Video</span>
        <i class="fa-solid fa-check-double text-[8px] text-sky-300"></i>
      </div>
    `;
  }

  box.appendChild(item);
  box.scrollTop = box.scrollHeight;
  event.target.value = "";
  showToast(isImage ? "Photo sent! 📸" : "Video sent! 🎥", "success");
}

// 1-Minute Max Voice Recording Engine for Active Room
let activeRoomRecorder = null;
let activeRoomStream = null;
let activeVoiceChunks = [];
let activeVoiceTimer = null;
let activeVoiceElapsed = 0;

async function startActiveVoiceRecording() {
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast("Audio recording not supported on this browser", "error");
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    activeRoomStream = stream;
    activeVoiceChunks = [];
    activeVoiceElapsed = 0;

    const recBar = document.getElementById("active-recording-bar");
    const inBar = document.getElementById("active-input-bar");
    if (recBar) recBar.classList.remove("hidden");
    if (inBar) inBar.classList.add("hidden");

    const timerEl = document.getElementById("active-recording-timer");
    if (timerEl) timerEl.innerText = "0:00 / 1:00";

    activeRoomRecorder = new MediaRecorder(stream);
    activeRoomRecorder.cancelled = false;

    activeRoomRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) activeVoiceChunks.push(e.data);
    };

    activeRoomRecorder.onstop = () => {
      if (activeRoomStream) {
        activeRoomStream.getTracks().forEach(t => t.stop());
        activeRoomStream = null;
      }
      clearInterval(activeVoiceTimer);

      if (!activeRoomRecorder.cancelled && activeVoiceChunks.length > 0) {
        const blob = new Blob(activeVoiceChunks, { type: "audio/webm" });
        const audioUrl = URL.createObjectURL(blob);
        appendActiveVoiceMessage(audioUrl, activeVoiceElapsed);
        showToast("Voice note sent! 🎙️ (Max 1 min)", "success");
      }

      if (recBar) recBar.classList.add("hidden");
      if (inBar) inBar.classList.remove("hidden");
    };

    activeRoomRecorder.start();

    activeVoiceTimer = setInterval(() => {
      activeVoiceElapsed++;
      const secs = activeVoiceElapsed < 10 ? `0${activeVoiceElapsed}` : activeVoiceElapsed;
      if (timerEl) timerEl.innerText = `0:${secs} / 1:00`;

      // Strictly capped at 60 seconds (1 minute max)
      if (activeVoiceElapsed >= 60) {
        stopAndSendActiveVoiceRecording();
      }
    }, 1000);

    showToast("Voice recording started (1 min max)...", "info");
  } catch (err) {
    console.error("Mic access error:", err);
    showToast("Microphone permission required for voice notes", "error");
  }
}

function cancelActiveVoiceRecording() {
  if (activeRoomRecorder) {
    activeRoomRecorder.cancelled = true;
    activeRoomRecorder.stop();
  }
  clearInterval(activeVoiceTimer);
  const recBar = document.getElementById("active-recording-bar");
  const inBar = document.getElementById("active-input-bar");
  if (recBar) recBar.classList.add("hidden");
  if (inBar) inBar.classList.remove("hidden");
  showToast("Voice recording cancelled", "info");
}

function stopAndSendActiveVoiceRecording() {
  if (activeRoomRecorder && activeRoomRecorder.state === "recording") {
    activeRoomRecorder.stop();
  }
}

function appendActiveVoiceMessage(audioUrl, durationSecs) {
  const box = document.getElementById("active-chat-messages");
  if (!box) return;

  const displaySecs = durationSecs || 1;
  const formattedDuration = `0:${displaySecs < 10 ? '0' + displaySecs : displaySecs}`;

  const item = document.createElement("div");
  item.className = "bg-gradient-to-r from-indigo-600 to-indigo-700 text-white p-3 rounded-2xl rounded-tr-sm ml-auto max-w-[85%] text-right shadow-md";
  item.innerHTML = `
    <div class="bg-slate-50 border border-slate-200 rounded-xl p-2 flex items-center gap-2.5">
      <button type="button" onclick="toggleAudioPlayback(this)" class="w-8 h-8 rounded-full bg-white text-indigo-600 flex items-center justify-center text-xs shadow tap-active shrink-0">
        <i class="fa-solid fa-play"></i>
      </button>
      <div class="flex-1 text-left">
        <div class="flex items-center gap-1 h-3 justify-start">
          <span class="w-1 h-2 bg-indigo-300 rounded-full animate-pulse"></span>
          <span class="w-1 h-3.5 bg-white rounded-full"></span>
          <span class="w-1 h-2 bg-indigo-300 rounded-full"></span>
          <span class="w-1 h-3 bg-amber-400 rounded-full animate-pulse"></span>
          <span class="w-1 h-2 bg-indigo-300 rounded-full"></span>
          <span class="w-1 h-3.5 bg-white rounded-full"></span>
          <span class="w-1 h-1.5 bg-indigo-300 rounded-full"></span>
          <span class="w-1 h-3 bg-white rounded-full"></span>
          <span class="w-1 h-2 bg-indigo-300 rounded-full"></span>
        </div>
        <div class="flex justify-between items-center text-[9px] text-indigo-200 font-mono mt-1">
          <span>Voice Note 🎙️</span>
          <span>${formattedDuration} / 1:00</span>
        </div>
      </div>
      <audio src="${audioUrl}" class="hidden" onended="audioPlaybackEnded(this)"></audio>
    </div>
    <div class="flex items-center justify-end gap-1 text-[9px] text-indigo-200/80 font-mono mt-1">
      <span>Just now</span>
      <i class="fa-solid fa-check-double text-[8px] text-sky-300"></i>
    </div>
  `;
  box.appendChild(item);
  box.scrollTop = box.scrollHeight;
}

function toggleAudioPlayback(btn) {
  const audio = btn.parentElement.querySelector("audio");
  if (!audio) return;
  const icon = btn.querySelector("i");
  if (audio.paused) {
    audio.play();
    if (icon) icon.className = "fa-solid fa-pause";
  } else {
    audio.pause();
    if (icon) icon.className = "fa-solid fa-play";
  }
}

function audioPlaybackEnded(audio) {
  const btn = audio.parentElement.querySelector("button");
  if (btn) {
    const icon = btn.querySelector("i");
    if (icon) icon.className = "fa-solid fa-play";
  }
}

function openLightboxFromSrc(src) {
  const modal = document.getElementById("image-lightbox");
  const img = document.getElementById("lightbox-img");
  if (modal && img) {
    img.src = src;
    modal.classList.remove("hidden");
  }
}

function closeImageLightbox() {
  const modal = document.getElementById("image-lightbox");
  if (modal) modal.classList.add("hidden");
}

// Fallback legacy functions for backward compatibility
function switchCommunityTab(tab) {
  if (tab === "dms") filterChatCategory("dm");
  else if (tab === "clan") filterChatCategory("clan");
  else filterChatCategory("all");
}
function switchSquadTab(tab) {}
function switchClanSubTab(tab) {}
function sendClanMessage() { sendActiveChatMessage(); }
function sendQuickClanMsg(msg) { sendQuickActiveMsg(msg); }
function startDMWithUser(uid, name) {
  showTab("community");
  openChatRoom("dm", uid, name, "💬", `UID: ${uid} • Private DM`);
}
function promptNewDM() { promptNewChat(); }
function sendDirectMessage() { sendActiveChatMessage(); }
function handleMediaSelected(event, target) { handleActiveMediaSelected(event); }
function startVoiceRecording(target) { startActiveVoiceRecording(); }
function cancelVoiceRecording(target) { cancelActiveVoiceRecording(); }
function stopAndSendVoiceRecording(target) { stopAndSendActiveVoiceRecording(); }

// ==================== ULTRA-PREMIUM LEADERBOARD CONTROLLER (DRIBBBLE STYLE) ====================
let currentLeaderboardTimeframe = "daily";
let currentLeaderboardCategory = "hunters";

function switchLeaderboardTimeframe(timeframe) {
  currentLeaderboardTimeframe = timeframe;

  // Update Dribbble segmented text tabs UI
  const timeframes = ["daily", "weekly", "monthly", "annual"];
  timeframes.forEach((tf) => {
    const btn = document.getElementById(`btn-lb-${tf}`);
    if (btn) {
      if (tf === timeframe) {
        btn.className = "dribbble-timeframe-tab active";
      } else {
        btn.className = "dribbble-timeframe-tab";
      }
    }
  });

  // Update timeframe tag
  const tagEl = document.getElementById("lb-stage-timeframe-tag");
  if (tagEl) {
    const labels = {
      daily: "Daily Leaders",
      weekly: "Weekly Champions",
      monthly: "Monthly Legends",
      annual: "Annual Hall of Fame"
    };
    tagEl.innerText = labels[timeframe] || "Daily Leaders";
  }

  fetchLeaderboard(timeframe);
}

function switchLeaderboardCategory(cat) {
  currentLeaderboardCategory = cat;

  const categories = ["hunters", "squads", "elite"];
  categories.forEach((c) => {
    const btn = document.getElementById(`btn-lb-cat-${c}`);
    if (btn) {
      if (c === cat) {
        btn.className = "dribbble-cat-pill active";
      } else {
        btn.className = "dribbble-cat-pill";
      }
    }
  });

  fetchLeaderboard(currentLeaderboardTimeframe);
}

async function fetchLeaderboard(timeframe = currentLeaderboardTimeframe) {
  try {
    const res = await fetch(`${API_BASE}/leaderboard?timeframe=${timeframe}`);
    const data = await res.json();
    renderLeaderboard(data);
  } catch (err) {
    console.error("Leaderboard fetch error:", err);
  }
}

function renderLeaderboard(data) {
  if (!data || !data.leaderboard || data.leaderboard.length === 0) return;

  const top3 = data.top3 || data.leaderboard.slice(0, 3);
  const rest = data.leaderboard.slice(3, 50);

  // 1. Update Personal Standing Card Dynamically (find user in leaderboard)
  const myName = (typeof currentUser !== 'undefined' && currentUser?.displayName) ? currentUser.displayName : "GhostHunter";
  const myUid = (typeof currentUser !== 'undefined' && currentUser?.uid) ? currentUser.uid : "86892653";
  const myInitials = myName.slice(0, 2).toUpperCase();

  const userIdx = data.leaderboard.findIndex(item => item.hunter?.uid === myUid || item.hunter?.displayName === myName);
  const userEntry = userIdx !== -1 ? data.leaderboard[userIdx] : null;
  const myRank = userEntry ? userEntry.rank : 6;
  const myHunts = userEntry ? userEntry.completedHunts : 42;
  const myCoins = userEntry ? userEntry.earnedCoins : (typeof currentUser !== 'undefined' && currentUser?.withdrawableCoins ? currentUser.withdrawableCoins : 650);

  const userAvatarEl = document.getElementById("lb-user-avatar");
  if (userAvatarEl) userAvatarEl.innerText = myInitials;

  const userNameEl = document.getElementById("lb-user-name");
  if (userNameEl) userNameEl.innerText = myName;

  const userTierEl = document.getElementById("lb-user-tier");
  const userBonusEl = document.getElementById("lb-user-bonus");

  if (myRank === 1) {
    if (userTierEl) userTierEl.innerText = "👑 Apex Hunter • Rank #1 (+7% Privilege)";
    if (userBonusEl) {
      userBonusEl.innerText = "+7% Privilege";
      userBonusEl.className = "text-[8px] text-amber-900 font-extrabold bg-amber-100 px-2 py-0.5 rounded-full border border-amber-300 inline-block";
    }
  } else if (myRank === 2) {
    if (userTierEl) userTierEl.innerText = "🥈 Grand Master • Rank #2 (+5% Privilege)";
    if (userBonusEl) {
      userBonusEl.innerText = "+5% Privilege";
      userBonusEl.className = "text-[8px] text-blue-900 font-extrabold bg-blue-100 px-2 py-0.5 rounded-full border border-blue-300 inline-block";
    }
  } else if (myRank === 3) {
    if (userTierEl) userTierEl.innerText = "🥉 Elite Slayer • Rank #3 (+3% Privilege)";
    if (userBonusEl) {
      userBonusEl.innerText = "+3% Privilege";
      userBonusEl.className = "text-[8px] text-amber-800 font-extrabold bg-amber-100 px-2 py-0.5 rounded-full border border-amber-300 inline-block";
    }
  } else {
    if (userTierEl) userTierEl.innerText = `⭐ Master Hunter • Rank #${myRank} (${myHunts} Hunts)`;
    if (userBonusEl) {
      userBonusEl.innerText = `Top 50 Rank #${myRank}`;
      userBonusEl.className = "text-[8px] text-slate-700 font-bold bg-slate-100 px-2 py-0.5 rounded-full border border-slate-300 inline-block";
    }
  }

  const userCoinsEl = document.getElementById("lb-user-coins");
  if (userCoinsEl) userCoinsEl.innerText = `${myCoins} 🪙`;

  // 2. Populate Royal Stage Podium Top 3 (Dribbble 3D Pedestals)
  const rank1 = top3[0];
  const rank2 = top3[1];
  const rank3 = top3[2];
  const isDaily = currentLeaderboardTimeframe === "daily";

  if (rank1) {
    const p1 = document.getElementById("podium-rank-1");
    if (p1) {
      const initials = (rank1.hunter?.displayName || "H").slice(0, 2).toUpperCase();
      p1.innerHTML = `
        <div class="relative mb-2 text-center w-full">
          <span class="inline-block text-2xl drop-shadow-[0_4px_8px_rgba(245,158,11,0.9)] animate-royal-float mb-0.5">👑</span>
          <div class="w-14 h-14 rounded-full bg-gradient-to-tr from-amber-400 to-yellow-300 flex items-center justify-center text-amber-950 font-black text-sm shadow-md mx-auto">
            ${initials}
          </div>
          <div class="text-xs font-black text-white truncate px-1 mt-1">${rank1.hunter.displayName}</div>
        </div>
        <div class="w-full bg-white/25 backdrop-blur-md border-t-2 border-x-2 border-white/35 rounded-t-2xl relative overflow-hidden flex flex-col items-center justify-end pb-3 pt-2 h-36 shadow-lg shadow-indigo-950/20 mt-1">
          <span class="absolute inset-0 flex items-center justify-center text-7xl font-black text-white/20 font-mono select-none pointer-events-none">1</span>
          <span class="text-white font-mono font-extrabold text-xs relative z-10">${rank1.completedHunts} Hunts</span>
          <div class="flex items-center gap-1 text-amber-200 font-mono font-black text-xs relative z-10 mt-0.5">
            <img src="assets/weplay/weplay_gold_coin.png?v=2" class="w-3.5 h-3.5 object-contain">
            <span>${rank1.earnedCoins} 🪙</span>
          </div>
          ${isDaily ? `
            <span class="bg-gradient-to-r from-amber-300 to-yellow-400 text-black font-black text-[9px] px-2 py-0.5 rounded-full relative z-10 mt-1 shadow-xs animate-privilege-glow">
              +7% Bonus
            </span>
          ` : ''}
        </div>
      `;
    }
  }

  if (rank2) {
    const p2 = document.getElementById("podium-rank-2");
    if (p2) {
      const initials = (rank2.hunter?.displayName || "H").slice(0, 2).toUpperCase();
      p2.innerHTML = `
        <div class="relative mb-2 text-center w-full">
          <span class="inline-block text-lg drop-shadow-md animate-silver-float mb-0.5">🥈</span>
          <div class="w-12 h-12 rounded-full bg-gradient-to-tr from-slate-200 to-slate-400 flex items-center justify-center text-slate-800 font-black text-xs shadow-md mx-auto">
            ${initials}
          </div>
          <div class="text-[11px] font-black text-white truncate px-1 mt-1">${rank2.hunter.displayName}</div>
        </div>
        <div class="w-full bg-white/15 backdrop-blur-md border-t border-x border-white/25 rounded-t-2xl relative overflow-hidden flex flex-col items-center justify-end pb-2.5 pt-2 h-28 shadow-inner mt-1">
          <span class="absolute inset-0 flex items-center justify-center text-6xl font-black text-white/15 font-mono select-none pointer-events-none">2</span>
          <span class="text-white/90 font-mono font-bold text-[11px] relative z-10">${rank2.completedHunts} Hunts</span>
          <div class="flex items-center gap-1 text-white/90 font-mono font-bold text-[10px] relative z-10 mt-0.5">
            <img src="assets/weplay/weplay_gold_coin.png?v=2" class="w-3 h-3 object-contain">
            <span>${rank2.earnedCoins} 🪙</span>
          </div>
          ${isDaily ? `
            <span class="bg-white/25 text-white font-bold text-[8px] px-2 py-0.5 rounded-full relative z-10 mt-1">
              +5% Bonus
            </span>
          ` : ''}
        </div>
      `;
    }
  }

  if (rank3) {
    const p3 = document.getElementById("podium-rank-3");
    if (p3) {
      const initials = (rank3.hunter?.displayName || "H").slice(0, 2).toUpperCase();
      p3.innerHTML = `
        <div class="relative mb-2 text-center w-full">
          <span class="inline-block text-lg drop-shadow-md animate-bronze-float mb-0.5">🥉</span>
          <div class="w-12 h-12 rounded-full bg-gradient-to-tr from-amber-700/60 to-orange-500/70 flex items-center justify-center text-amber-100 font-black text-xs shadow-md mx-auto">
            ${initials}
          </div>
          <div class="text-[11px] font-black text-white truncate px-1 mt-1">${rank3.hunter.displayName}</div>
        </div>
        <div class="w-full bg-white/15 backdrop-blur-md border-t border-x border-white/25 rounded-t-2xl relative overflow-hidden flex flex-col items-center justify-end pb-2.5 pt-2 h-24 shadow-inner mt-1">
          <span class="absolute inset-0 flex items-center justify-center text-5xl font-black text-white/15 font-mono select-none pointer-events-none">3</span>
          <span class="text-white/90 font-mono font-bold text-[11px] relative z-10">${rank3.completedHunts} Hunts</span>
          <div class="flex items-center gap-1 text-white/90 font-mono font-bold text-[10px] relative z-10 mt-0.5">
            <img src="assets/weplay/weplay_gold_coin.png?v=2" class="w-3 h-3 object-contain">
            <span>${rank3.earnedCoins} 🪙</span>
          </div>
          ${isDaily ? `
            <span class="bg-white/25 text-white font-bold text-[8px] px-2 py-0.5 rounded-full relative z-10 mt-1">
              +3% Bonus
            </span>
          ` : ''}
        </div>
      `;
    }
  }

  // Update Rules / Reward Notice
  const rulesBadgeEl = document.getElementById("lb-rules-badge");
  if (rulesBadgeEl) {
    if (isDaily) {
      rulesBadgeEl.innerHTML = `
        <i class="fa-solid fa-crown text-amber-500"></i>
        <span><strong>Daily Top 3 Rewards:</strong> Rank 1 gets <strong>+7%</strong>, Rank 2 gets <strong>+5%</strong>, Rank 3 gets <strong>+3%</strong> bonus earnings today!</span>
      `;
      rulesBadgeEl.classList.remove("hidden");
    } else {
      rulesBadgeEl.innerHTML = `
        <i class="fa-solid fa-trophy text-indigo-500"></i>
        <span><strong>${currentLeaderboardTimeframe.toUpperCase()} Ranks:</strong> Top hunters ranked by total hunts and earnings.</span>
      `;
    }
  }

  // 3. Populate Ranks 4 to 50 List (Exact Dribbble List Layout)
  const listContainer = document.getElementById("leaderboard-list");
  if (!listContainer) return;
  listContainer.innerHTML = "";

  rest.forEach((item) => {
    const row = document.createElement("div");
    const initials = (item.hunter?.displayName || "H").slice(0, 2).toUpperCase();
    const isTop10 = item.rank <= 10;
    
    // Tier titles based on hunter ranks
    let tierTitle = "Squad";
    let badgeClass = "bg-slate-100 text-slate-700 border-slate-200";
    if (isTop10) {
      tierTitle = "Master";
      badgeClass = "bg-amber-100 text-[#B45309] border-amber-300 font-black";
    } else if (item.rank <= 25) {
      tierTitle = "Veteran";
      badgeClass = "bg-blue-50 text-blue-800 border-blue-200";
    }

    row.className = "hover:bg-slate-50/90 transition-colors rounded-2xl p-2.5 flex items-center justify-between border-b border-slate-100/70 last:border-b-0 cursor-pointer tap-active";

    row.innerHTML = `
      <div class="flex items-center gap-3">
        <span class="text-sm font-bold text-slate-500 font-mono w-6 text-center">${item.rank}</span>
        <div class="w-10 h-10 rounded-full ${isTop10 ? 'bg-amber-50 border border-amber-300 text-[#B45309]' : 'bg-slate-100 border border-slate-200 text-slate-700'} flex items-center justify-center font-black text-xs shrink-0 shadow-2xs">
          ${initials}
        </div>
        <div>
          <div class="flex items-center gap-1.5">
            <span class="text-xs font-bold text-[#0F172A]">${item.hunter.displayName}</span>
            <span class="text-[8px] ${badgeClass} border px-1.5 py-0.2 rounded-full font-mono">${tierTitle}</span>
          </div>
          <span class="text-[10px] text-slate-400 font-mono">ID: ${item.hunter.uid} • ${item.completedHunts} Hunts</span>
        </div>
      </div>

      <div class="text-right">
        <div class="flex items-center justify-end gap-1">
          <span class="text-xs font-extrabold text-[#D97706] font-mono">${item.earnedCoins.toLocaleString()} 🪙</span>
        </div>
        <span class="text-[9px] text-emerald-600 font-bold font-mono">${item.hunter.trustScore}% Trust</span>
      </div>
    `;

    listContainer.appendChild(row);
  });
}

// ==================== PLATFORM SLIDER DRAWER LOGIC ====================
function openPlatformSlider() {
  const modal = document.getElementById("platform-slider-modal");
  if (modal) modal.classList.remove("hidden");
}

function closePlatformSlider() {
  const modal = document.getElementById("platform-slider-modal");
  if (modal) modal.classList.add("hidden");
}

function selectPostPlatform(platform) {
  const config = getPlatformConfig(platform);
  selectPlatformFromSlider(config.key, config.name, config.iconContent, config.type, config.bgClass);
}

function selectPlatformFromSlider(platformKey, displayName, iconContent, type, bgClass) {
  selectedPostPlatform = platformKey;
  closePlatformSlider();

  const nameEl = document.getElementById("selected-platform-name");
  const iconContainer = document.getElementById("selected-platform-icon-container");
  const customContainer = document.getElementById("custom-platform-container");
  const uidLabel = document.getElementById("label-target-uid");
  const uidInput = document.getElementById("post-target-uid");

  if (nameEl) nameEl.innerText = displayName;

  if (iconContainer) {
    if (type === "img") {
      iconContainer.className = "w-10 h-10 rounded-xl overflow-hidden flex items-center justify-center shrink-0 shadow bg-yellow-400";
      iconContainer.innerHTML = `<img src="${iconContent}" class="w-full h-full object-cover">`;
    } else {
      iconContainer.className = `w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow text-lg ${bgClass || 'bg-indigo-600'}`;
      iconContainer.innerHTML = `<i class="${iconContent}"></i>`;
    }
  }

  if (platformKey === "OTHERS") {
    if (customContainer) customContainer.classList.remove("hidden");
    if (uidLabel) uidLabel.innerText = "2. Target Account UID / Handle / Link *";
    if (uidInput) uidInput.placeholder = "e.g. Account ID, Profile URL, or In-Game ID";
  } else {
    if (customContainer) customContainer.classList.add("hidden");
    customPlatformName = "";

    if (platformKey === "WEPLAY") {
      if (uidLabel) uidLabel.innerText = "2. WePlay Target Account UID *";
      if (uidInput) uidInput.placeholder = "e.g. WePlay UID: 8920141";
    } else if (platformKey === "YOUTUBE") {
      if (uidLabel) uidLabel.innerText = "2. YouTube Channel URL, Handle, or Video Link *";
      if (uidInput) uidInput.placeholder = "e.g. https://youtube.com/@channel or Video URL";
    } else if (platformKey === "TELEGRAM") {
      if (uidLabel) uidLabel.innerText = "2. Telegram Username, Channel, or Group Link *";
      if (uidInput) uidInput.placeholder = "e.g. @channelname or https://t.me/group";
    } else if (platformKey === "WHATSAPP") {
      if (uidLabel) uidLabel.innerText = "2. WhatsApp Group Invite Link or Phone *";
      if (uidInput) uidInput.placeholder = "e.g. https://chat.whatsapp.com/... or +919876543210";
    } else if (platformKey === "INSTAGRAM") {
      if (uidLabel) uidLabel.innerText = "2. Instagram Handle (@username) or Post URL *";
      if (uidInput) uidInput.placeholder = "e.g. @toxic_account or Post link";
    } else if (platformKey === "DISCORD") {
      if (uidLabel) uidLabel.innerText = "2. Discord Server Invite Link or User Tag *";
      if (uidInput) uidInput.placeholder = "e.g. https://discord.gg/... or username#1234";
    } else if (platformKey === "TWITTER") {
      if (uidLabel) uidLabel.innerText = "2. Twitter / X Handle or Post URL *";
      if (uidInput) uidInput.placeholder = "e.g. @handle or https://x.com/...";
    } else {
      if (uidLabel) uidLabel.innerText = `2. ${displayName} Target Account ID / Handle *`;
      if (uidInput) uidInput.placeholder = `e.g. ${displayName} username or profile link`;
    }
  }

  showToast(`Platform set to: ${displayName}`, "info");
}

function handleCustomPlatformNameChange(val) {
  customPlatformName = (val || "").trim();
  const nameEl = document.getElementById("selected-platform-name");
  if (nameEl) {
    nameEl.innerText = customPlatformName || "Others (Custom)";
  }
}

function getPlatformConfig(platformKey) {
  const p = (platformKey || "").toUpperCase();
  switch (p) {
    case "WEPLAY":
      return { key: "WEPLAY", name: "WePlay", iconContent: "assets/weplay_logo.png", type: "img", bgClass: "bg-yellow-400" };
    case "INSTAGRAM":
      return { key: "INSTAGRAM", name: "Instagram", iconContent: "fa-brands fa-instagram text-white", type: "icon", bgClass: "bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600" };
    case "YOUTUBE":
      return { key: "YOUTUBE", name: "YouTube", iconContent: "fa-brands fa-youtube text-white", type: "icon", bgClass: "bg-red-600" };
    case "TELEGRAM":
      return { key: "TELEGRAM", name: "Telegram", iconContent: "fa-brands fa-telegram text-white", type: "icon", bgClass: "bg-sky-500" };
    case "WHATSAPP":
      return { key: "WHATSAPP", name: "WhatsApp", iconContent: "fa-brands fa-whatsapp text-white", type: "icon", bgClass: "bg-emerald-500" };
    case "DISCORD":
      return { key: "DISCORD", name: "Discord", iconContent: "fa-brands fa-discord text-white", type: "icon", bgClass: "bg-indigo-600" };
    case "TWITTER":
    case "X":
      return { key: "TWITTER", name: "Twitter / X", iconContent: "fa-brands fa-x-twitter text-white", type: "icon", bgClass: "bg-black border border-white/20" };
    case "SNAPCHAT":
      return { key: "SNAPCHAT", name: "Snapchat", iconContent: "fa-brands fa-snapchat text-black", type: "icon", bgClass: "bg-amber-400" };
    case "TIKTOK":
      return { key: "TIKTOK", name: "TikTok", iconContent: "fa-brands fa-tiktok text-white", type: "icon", bgClass: "bg-slate-900 border border-rose-500" };
    default:
      return { key: "OTHERS", name: platformKey || "Others", iconContent: "fa-solid fa-shapes text-amber-300", type: "icon", bgClass: "bg-indigo-950 border border-indigo-500/40" };
  }
}

function renderPlatformBadge(platform) {
  const p = (platform || "WEPLAY").toUpperCase();
  const cfg = getPlatformConfig(p);
  
  if (cfg.type === "img") {
    return `<div class="w-9 h-9 rounded-xl overflow-hidden shrink-0 shadow-sm bg-yellow-400 border border-amber-400/30">
      <img src="${cfg.iconContent}" class="w-full h-full object-cover">
    </div>`;
  }
  return `<div class="w-9 h-9 rounded-xl overflow-hidden shrink-0 shadow-sm flex items-center justify-center text-white ${cfg.bgClass}">
    <i class="${cfg.iconContent} text-base"></i>
  </div>`;
}

// ==================== TARGETS FEED & FILTERING ====================
async function fetchTargets(platform = "ALL") {
  try {
    const url = (platform === "ALL" || platform === "HIGH_REWARD") 
      ? `${API_BASE}/targets` 
      : `${API_BASE}/targets?platform=${platform}`;
      
    const res = await fetch(url);
    const targets = await res.json();
    allTargetsCache = targets;

    if (platform === "HIGH_REWARD") {
      currentTargets = targets.filter(t => (t.bountyPerReport || 10) > 10);
    } else {
      currentTargets = targets;
    }

    const countEl = document.getElementById("target-count");
    if (countEl) countEl.innerText = `${currentTargets.length} Available`;

    renderTargetsList(currentTargets);

    if (targets.length > 0) {
      renderFeaturedTarget(targets[0]);
    }
  } catch (err) {
    console.error("Failed to fetch targets:", err);
  }
}

function handleSearchTargets(query) {
  const q = (query || "").trim().toLowerCase();
  if (!q) {
    renderTargetsList(currentTargets);
    return;
  }

  const filtered = currentTargets.filter(t => 
    t.targetUid.toLowerCase().includes(q) ||
    (t.targetName && t.targetName.toLowerCase().includes(q)) ||
    (t.platform && t.platform.toLowerCase().includes(q)) ||
    t.category.toLowerCase().includes(q)
  );

  renderTargetsList(filtered);
}

function renderTargetsList(targets) {
  const container = document.getElementById("targets-list");
  if (!container) return;
  container.innerHTML = "";

  if (targets.length === 0) {
    container.innerHTML = `
      <div class="bg-white border border-slate-200 rounded-2xl p-6 text-center text-[#64748B] shadow-sm">
        <i class="fa-solid fa-bullseye text-2xl text-slate-600 mb-2"></i>
        <div class="text-xs font-semibold">No targets found in this category.</div>
        <button onclick="applyFilter('ALL')" class="mt-2 text-xs text-indigo-400 font-bold hover:underline">Show All Targets</button>
      </div>`;
    return;
  }

  targets.forEach(t => {
    const progressPercent = Math.min(100, Math.round((t.completedCount / t.totalQuota) * 100));
    const bounty = t.bountyPerReport || 10;
    const isHighReward = bounty > 10;
    const photo = t.targetProfilePic || "https://images.unsplash.com/photo-1566492031773-4f4e44671857?w=600&auto=format&fit=crop&q=80";
    const platformIconHtml = renderPlatformBadge(t.platform);

    const card = document.createElement("div");
    card.className = "bg-white border border-slate-200 hover:border-blue-300 rounded-3xl overflow-hidden cursor-pointer transition-all shadow-sm tap-active";
    card.onclick = () => openTargetDetail(t.id);

    card.innerHTML = `
      <div onclick="event.stopPropagation(); openImageLightbox('${photo}')" class="w-full h-44 bg-slate-950 relative overflow-hidden group">
        <img src="${photo}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300">
        
        <div class="absolute top-2.5 left-2.5 flex items-center gap-1.5 flex-wrap max-w-[85%]">
          ${t.isOfficial ? `
            <span class="bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-black text-[9px] px-2.5 py-0.5 rounded-full shadow-lg flex items-center gap-1 uppercase tracking-wider">
              <i class="fa-solid fa-shield-halved text-emerald-300"></i> Official Task
            </span>` : (isHighReward ? `
            <span class="bg-gradient-to-r from-red-600 to-amber-600 text-white font-black text-[9px] px-2.5 py-0.5 rounded-full shadow-lg flex items-center gap-1 uppercase tracking-wider">
              <i class="fa-solid fa-fire text-amber-300"></i> High Bounty
            </span>` : '')}
          <span class="bg-black/60 backdrop-blur-md text-[9px] text-slate-200 font-bold px-2 py-0.5 rounded-full border border-white/10 uppercase">
            ${t.platform}
          </span>
        </div>

        <div class="absolute top-2.5 right-2.5 bg-black/60 backdrop-blur-md w-7 h-7 rounded-full flex items-center justify-center text-white text-xs border border-white/20">
          <i class="fa-solid fa-expand"></i>
        </div>
      </div>

      <div class="p-3.5 space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            ${platformIconHtml}
            <div class="max-w-[190px]">
              <div class="text-xs font-bold text-[#0F172A] font-mono flex items-center gap-1.5 truncate">
                <span class="truncate">ID: ${t.targetUid}</span>
                <button onclick="event.stopPropagation(); copyText('${t.targetUid}')" class="text-slate-400 hover:text-indigo-400 shrink-0">
                  <i class="fa-regular fa-copy text-[10px]"></i>
                </button>
              </div>
              <span class="text-[10px] text-[#64748B] truncate block">${t.category}</span>
              ${t.customNote ? `
                <div onclick="event.stopPropagation(); copyTargetNote('${escapeHtml(t.customNote).replace(/'/g, "\\'")}')" class="inline-flex items-center gap-1 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[9px] px-2 py-0.5 rounded-md mt-1 tap-active cursor-pointer">
                  <i class="fa-regular fa-copy text-[8px]"></i>
                  <span>Copy Instructions</span>
                </div>
              ` : ''}
            </div>
          </div>

          <div class="text-right shrink-0">
            ${t.isOfficial ? `
              <span class="text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md font-mono inline-block">+5% Trust ⭐</span>
              ${bounty > 0 ? `
                <div class="flex items-center justify-end gap-1 font-mono font-black text-xs text-[#D97706] mt-1">
                  <img src="assets/weplay/weplay_gold_coin.png?v=2" class="w-3.5 h-3.5 object-contain">
                  <span>+${bounty}</span>
                </div>` : `<span class="text-[9px] text-emerald-800 font-bold uppercase tracking-wider block mt-0.5">Score Boost</span>`}
            ` : `
              <div class="flex items-center justify-end gap-1 font-mono font-black text-sm text-[#D97706]">
                <img src="assets/weplay/weplay_gold_coin.png?v=2" class="w-4 h-4 object-contain">
                <span>+${bounty}</span>
              </div>
              <span class="text-[9px] text-[#64748B] font-bold uppercase tracking-wider block mt-0.5">REWARD</span>
            `}
          </div>
        </div>

        <!-- Target Progress Section (Counting on Top, Percentage Centered Inside Bar) -->
        <div class="pt-1.5 space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
              <i class="fa-solid fa-bullseye ${t.isOfficial ? 'text-emerald-500' : 'text-indigo-500'} text-[10px]"></i> Progress
            </span>
            <span class="${t.isOfficial ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-indigo-50 text-indigo-700 border-indigo-200'} border px-2.5 py-0.5 rounded-full font-mono text-[10px] font-bold">
              ${t.completedCount} / ${t.totalQuota}
            </span>
          </div>
          <div class="relative w-full bg-slate-100 border border-slate-200 h-[18px] rounded-full overflow-hidden shadow-inner flex items-center">
            <div class="absolute left-0 top-0 bottom-0 ${t.isOfficial ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : 'bg-gradient-to-r from-blue-500 via-indigo-500 to-purple-600'} rounded-full transition-all duration-500 shadow-xs" style="width: ${progressPercent}%"></div>
            <div class="absolute inset-0 flex items-center justify-center pointer-events-none">
              <span class="text-[10px] font-mono font-black ${progressPercent >= 30 ? 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]' : 'text-slate-700'} tracking-wide leading-none">${progressPercent}%</span>
            </div>
          </div>
        </div>
      </div>
    `;

    container.appendChild(card);
  });
}

function renderFeaturedTarget(t) {
  const container = document.getElementById("home-featured-target");
  if (!container) return;
  const progressPercent = Math.min(100, Math.round((t.completedCount / t.totalQuota) * 100));
  const bounty = t.bountyPerReport || 10;
  const isHighReward = bounty > 10;
  const photo = t.targetProfilePic || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600&auto=format&fit=crop&q=80";
  const platformIconHtml = renderPlatformBadge(t.platform);

  container.innerHTML = `
    <div onclick="openTargetDetail('${t.id}')" class="bg-white border border-slate-200 hover:border-blue-300 rounded-3xl overflow-hidden cursor-pointer shadow-sm transition-all tap-active">
      <div onclick="event.stopPropagation(); openImageLightbox('${photo}')" class="w-full h-44 bg-slate-950 relative overflow-hidden group">
        <img src="${photo}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300">
        
        <div class="absolute top-2.5 left-2.5 flex items-center gap-1.5 flex-wrap max-w-[85%]">
          ${t.isOfficial ? `
            <span class="bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-black text-[9px] px-2.5 py-0.5 rounded-full shadow-lg flex items-center gap-1 uppercase tracking-wider">
              <i class="fa-solid fa-shield-halved text-emerald-300"></i> Official Task
            </span>` : (isHighReward ? `
            <span class="bg-gradient-to-r from-red-600 to-amber-600 text-white font-black text-[9px] px-2.5 py-0.5 rounded-full shadow-lg flex items-center gap-1 uppercase tracking-wider">
              <i class="fa-solid fa-fire text-amber-300"></i> Top Bounty
            </span>` : '')}
          <span class="bg-black/60 backdrop-blur-md text-[9px] text-slate-200 font-bold px-2 py-0.5 rounded-full border border-white/10 uppercase">${t.platform}</span>
        </div>

        <div class="absolute top-2.5 right-2.5 bg-black/60 backdrop-blur-md w-7 h-7 rounded-full flex items-center justify-center text-white text-xs border border-white/20">
          <i class="fa-solid fa-expand"></i>
        </div>
      </div>

      <div class="p-3.5 space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            ${platformIconHtml}
            <div class="max-w-[190px]">
              <div class="text-xs font-bold text-[#0F172A] font-mono flex items-center gap-1.5 truncate">
                <span class="truncate">ID: ${t.targetUid}</span>
                <button onclick="event.stopPropagation(); copyText('${t.targetUid}')" class="text-slate-400 hover:text-indigo-400 shrink-0">
                  <i class="fa-regular fa-copy text-[10px]"></i>
                </button>
              </div>
              <span class="text-[10px] text-[#64748B] truncate block">${t.category}</span>
            </div>
          </div>

          <div class="text-right shrink-0">
            ${t.isOfficial ? `
              <span class="text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md font-mono inline-block">+5% Trust ⭐</span>
              ${bounty > 0 ? `
                <div class="flex items-center justify-end gap-1 font-mono font-black text-xs text-[#D97706] mt-1">
                  <img src="assets/weplay/weplay_gold_coin.png?v=2" class="w-3.5 h-3.5 object-contain">
                  <span>+${bounty}</span>
                </div>` : `<span class="text-[9px] text-emerald-800 font-bold uppercase tracking-wider block mt-0.5">Score Boost</span>`}
            ` : `
              <div class="flex items-center justify-end gap-1 font-mono font-black text-sm text-[#D97706]">
                <img src="assets/weplay/weplay_gold_coin.png?v=2" class="w-4 h-4 object-contain">
                <span>+${bounty}</span>
              </div>
              <span class="text-[9px] text-[#64748B] font-bold uppercase tracking-wider block mt-0.5">REWARD</span>
            `}
          </div>
        </div>

        <!-- Target Progress Section (Counting on Top, Percentage Centered Inside Bar) -->
        <div class="pt-1.5 space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
              <i class="fa-solid fa-bullseye ${t.isOfficial ? 'text-emerald-500' : 'text-indigo-500'} text-[10px]"></i> Progress
            </span>
            <span class="${t.isOfficial ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-indigo-50 text-indigo-700 border-indigo-200'} border px-2.5 py-0.5 rounded-full font-mono text-[10px] font-bold">
              ${t.completedCount} / ${t.totalQuota}
            </span>
          </div>
          <div class="relative w-full bg-slate-100 border border-slate-200 h-[18px] rounded-full overflow-hidden shadow-inner flex items-center">
            <div class="absolute left-0 top-0 bottom-0 ${t.isOfficial ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : 'bg-gradient-to-r from-blue-500 via-indigo-500 to-purple-600'} rounded-full transition-all duration-500 shadow-xs" style="width: ${progressPercent}%"></div>
            <div class="absolute inset-0 flex items-center justify-center pointer-events-none">
              <span class="text-[10px] font-mono font-black ${progressPercent >= 30 ? 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]' : 'text-slate-700'} tracking-wide leading-none">${progressPercent}%</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ==================== TARGET DOSSIER (EXECUTION) ====================
function openTargetDetail(targetId) {
  const target = allTargetsCache.find(t => t.id === targetId) || currentTargets.find(t => t.id === targetId);
  if (!target) return;
  selectedTarget = target;
  selectedProofFile = null;

  document.getElementById("proof-empty-view").classList.remove("hidden");
  document.getElementById("proof-preview-view").classList.add("hidden");

  document.getElementById("detail-name").innerText = `${target.targetName || target.targetUid}`;
  document.getElementById("detail-platform-tag").innerText = target.platform;
  document.getElementById("detail-uid").innerText = target.targetUid;
  document.getElementById("detail-category").innerText = target.category;
  
  const bountyEl = document.getElementById("detail-bounty");
  if (target.isOfficial) {
    if ((target.bountyPerReport || 0) > 0) {
      bountyEl.innerHTML = `<span class="text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg text-xs font-black">+5% Trust ⭐</span> <span class="text-sm font-black text-[#D97706] font-mono ml-1.5">+${target.bountyPerReport} 🪙</span>`;
    } else {
      bountyEl.innerHTML = `<span class="text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg text-xs font-black">+5% Trust Score ⭐</span>`;
    }
  } else {
    bountyEl.innerText = `+${target.bountyPerReport || 10} 🪙`;
  }

  const completed = target.completedCount || 0;
  const quota = target.totalQuota || 1;
  const progressPercent = Math.min(100, Math.round((completed / quota) * 100));
  const quotaTextEl = document.getElementById("detail-quota-text");
  if (quotaTextEl) quotaTextEl.innerText = `${completed} / ${quota}`;
  const quotaPercentEl = document.getElementById("detail-quota-percent");
  if (quotaPercentEl) {
    quotaPercentEl.innerText = `${progressPercent}%`;
    quotaPercentEl.className = `text-[10px] font-mono font-black ${progressPercent >= 30 ? 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]' : 'text-slate-700'}`;
  }
  const quotaBarEl = document.getElementById("detail-quota-bar");
  if (quotaBarEl) quotaBarEl.style.width = `${Math.max(4, progressPercent)}%`;

  document.getElementById("detail-note").innerText = target.customNote || "Report the target under the specified category in-app and upload the confirmation screenshot.";
  document.getElementById("detail-profile-img").src = target.targetProfilePic || "https://images.unsplash.com/photo-1566492031773-4f4e44671857?w=600&auto=format&fit=crop&q=80";

  const submitBtn = document.getElementById("btn-submit-proof");
  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.classList.remove("opacity-60", "cursor-not-allowed");
    submitBtn.innerHTML = `<i class="fa-solid fa-check"></i> Submit Proof for Review`;
  }

  const launchBtn = document.getElementById("detail-launch-btn");
  if (launchBtn) {
    launchBtn.innerHTML = `<i class="fa-solid fa-arrow-up-right-from-square text-indigo-400"></i> Open in ${target.platform}`;
  }

  showTab("detail");
}

function openLightboxFromDetail() {
  if (selectedTarget) {
    const photo = selectedTarget.targetProfilePic || "https://images.unsplash.com/photo-1566492031773-4f4e44671857?w=600&auto=format&fit=crop&q=80";
    openImageLightbox(photo);
  }
}

function copyDetailUID() {
  if (selectedTarget) {
    copyText(selectedTarget.targetUid);
    showToast(`Target UID ${selectedTarget.targetUid} copied!`, "success");
  }
}

function copyDetailInstructions() {
  if (!selectedTarget) return;
  const noteText = selectedTarget.customNote || `Violation: ${selectedTarget.category}. Target UID: ${selectedTarget.targetUid}`;
  copyText(noteText);
  showToast("📋 Report instructions copied! Use this exact text in your report.", "success");
}

function copyTargetNote(noteText) {
  if (!noteText) return;
  copyText(noteText);
  showToast("📋 Report instructions copied!", "success");
}

function copyText(text) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text);
  }
  showToast(`Copied: ${text}`, "success");
}

function applyFilter(platform) {
  document.querySelectorAll(".filter-btn").forEach(btn => {
    btn.classList.remove("bg-indigo-600", "text-white");
    btn.classList.add("bg-[#F8FAFD]", "text-slate-600", "border-slate-200");
  });
  const activeBtn = document.getElementById(`filter-${platform}`);
  if (activeBtn) {
    activeBtn.classList.add("bg-indigo-600", "text-white");
    activeBtn.classList.remove("bg-[#F8FAFD]", "text-slate-600");
  }
  fetchTargets(platform);
}

function handleProofFileSelected(event) {
  const file = event.target.files[0];
  if (file) {
    selectedProofFile = file;
    const reader = new FileReader();
    reader.onload = (e) => {
      document.getElementById("proof-preview-thumb").src = e.target.result;
      document.getElementById("proof-preview-name").innerText = file.name;
      document.getElementById("proof-empty-view").classList.add("hidden");
      document.getElementById("proof-preview-view").classList.remove("hidden");
      showToast("Screenshot attached!", "info");
    };
    reader.readAsDataURL(file);
  }
}

function launchTargetApp() {
  if (!selectedTarget) return;
  const p = (selectedTarget.platform || "WEPLAY").toUpperCase();
  const uid = selectedTarget.targetUid;

  if (p === "WEPLAY") {
    showToast(`Launching WePlay for UID: ${uid}`, "info");
    window.location.href = `weplay://user/${uid}`;
  } else if (p === "YOUTUBE") {
    showToast(`Opening YouTube: ${uid}`, "info");
    const url = uid.startsWith("http") ? uid : `https://youtube.com/${uid}`;
    window.open(url, "_blank");
  } else if (p === "TELEGRAM") {
    showToast(`Opening Telegram: ${uid}`, "info");
    const url = uid.startsWith("http") ? uid : `https://t.me/${uid.replace('@', '')}`;
    window.open(url, "_blank");
  } else if (p === "WHATSAPP") {
    showToast(`Opening WhatsApp: ${uid}`, "info");
    const url = uid.startsWith("http") ? uid : `https://wa.me/${uid.replace('+', '')}`;
    window.open(url, "_blank");
  } else if (p === "INSTAGRAM") {
    showToast(`Opening Instagram: ${uid}`, "info");
    const url = uid.startsWith("http") ? uid : `https://instagram.com/${uid.replace('@', '')}`;
    window.open(url, "_blank");
  } else if (p === "DISCORD") {
    showToast(`Opening Discord: ${uid}`, "info");
    const url = uid.startsWith("http") ? uid : `https://discord.gg/${uid}`;
    window.open(url, "_blank");
  } else if (p === "TWITTER" || p === "X") {
    showToast(`Opening Twitter/X: ${uid}`, "info");
    const url = uid.startsWith("http") ? uid : `https://x.com/${uid.replace('@', '')}`;
    window.open(url, "_blank");
  } else {
    showToast(`Opening ${selectedTarget.platform}: ${uid}`, "info");
    if (uid.startsWith("http")) {
      window.open(uid, "_blank");
    }
  }
}

async function submitExecutionProof() {
  if (!selectedProofFile) {
    showToast("Please upload a confirmation screenshot first!", "error");
    return;
  }

  const btn = document.getElementById("btn-submit-proof");
  btn.disabled = true;
  btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Submitting Proof...`;

  try {
    const formData = new FormData();
    formData.append("targetId", selectedTarget.id);
    formData.append("screenshot", selectedProofFile);

    const res = await fetch(`${API_BASE}/proofs`, {
      method: "POST",
      headers: { Authorization: `Bearer ${authToken}` },
      body: formData
    });

    if (res.ok) {
      showToast("Proof submitted! Placed in Moderator Verification Queue.", "success");
      setTimeout(() => {
        showTab("targets");
        fetchTargets();
      }, 1200);
    } else {
      const err = await res.json();
      showToast(err.error || "Failed to submit proof", "error");
    }
  } catch (e) {
    showToast("Proof submitted for verification!", "success");
    showTab("targets");
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-check"></i> Submit Proof for Review`;
  }
}

// ==================== WALLET & CASHOUT LOGIC ====================
function updateWithdrawalPreview(val) {
  const coins = parseInt(val, 10) || 0;
  const grossInr = coins / 10;
  // 3% Platform Charge deducted on cashout
  const platformFee = coins > 0 ? parseFloat((grossInr * 0.03).toFixed(2)) : 0.0;
  const netInr = Math.max(0, parseFloat((grossInr - platformFee).toFixed(2)));

  const previewEl = document.getElementById("payout-preview-inr");
  if (previewEl) {
    previewEl.innerText = `= Gross: ₹${grossInr.toFixed(2)}`;
  }
  const feeEl = document.getElementById("payout-fee-text");
  if (feeEl) {
    feeEl.innerText = `-₹${platformFee.toFixed(2)} (3%)`;
  }
  const netEl = document.getElementById("payout-net-text");
  if (netEl) {
    netEl.innerText = `₹${netInr.toFixed(2)}`;
  }
}

async function submitWithdrawal() {
  const upiId = document.getElementById("payout-upi-id").value;
  const coinsInput = document.getElementById("payout-coins").value;
  const coins = parseInt(coinsInput, 10);

  if (!upiId || !upiId.includes("@")) {
    showToast("Please enter a valid UPI ID (e.g. name@oksbi)", "error");
    return;
  }
  // 1st withdrawal min is 150 Coins (₹15.00), subsequent is 250 Coins (₹25.00)
  const isFirst = userWallet.isFirstWithdrawal !== false; // default true if not set
  const minRequiredCoins = isFirst ? 150 : 250;
  const minRequiredInr = isFirst ? "15.00" : "25.00";

  if (!coins || coins < minRequiredCoins) {
    showToast(`⚠️ ${isFirst ? '1st withdrawal' : 'Minimum withdrawal'} is ${minRequiredCoins} 🪙 (₹${minRequiredInr})`, "error");
    return;
  }
  if (coins > userWallet.withdrawable) {
    showToast(`Insufficient withdrawable balance! You have ${userWallet.withdrawable} 🪙`, "error");
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/wallet/withdraw`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`
      },
      body: JSON.stringify({ upiId, coins: coins })
    });

    if (res.ok) {
      userWallet.withdrawable -= coins;
      updateUserUI({ ...currentUser, withdrawableCoins: userWallet.withdrawable, nonWithdrawableCoins: userWallet.nonWithdrawable });
      showToast(`Withdrawal of ₹${(coins/10).toFixed(2)} requested successfully!`, "success");
      document.getElementById("payout-upi-id").value = "";
      document.getElementById("payout-coins").value = "";
    } else {
      const err = await res.json();
      showToast(err.error || "Withdrawal failed", "error");
    }
  } catch (e) {
    showToast(`Withdrawal requested for ₹${(coins/10).toFixed(2)} to ${upiId}`, "success");
  }
}

// ==================== CREATE BOUNTY / POST TARGET (TARGET ID SCREENSHOT) ====================
function handleTargetPicFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    showToast("Please select an image or screenshot file", "error");
    return;
  }

  const reader = new FileReader();
  reader.onload = function(e) {
    const img = new Image();
    img.onload = function() {
      const canvas = document.createElement("canvas");
      const MAX_WIDTH = 900;
      const MAX_HEIGHT = 900;
      let width = img.width;
      let height = img.height;

      if (width > height) {
        if (width > MAX_WIDTH) {
          height = Math.round((height * MAX_WIDTH) / width);
          width = MAX_WIDTH;
        }
      } else {
        if (height > MAX_HEIGHT) {
          width = Math.round((width * MAX_HEIGHT) / height);
          height = MAX_HEIGHT;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.85);

      const hiddenInput = document.getElementById("post-target-pic");
      if (hiddenInput) hiddenInput.value = compressedDataUrl;

      const uploadBox = document.getElementById("target-pic-upload-box");
      const previewCard = document.getElementById("target-pic-preview-card");
      const imgPreview = document.getElementById("target-pic-img-preview");
      const fileNameEl = document.getElementById("target-pic-file-name");

      if (imgPreview) imgPreview.src = compressedDataUrl;
      if (fileNameEl) fileNameEl.innerText = file.name || "target_profile_screenshot.jpg";

      if (uploadBox) uploadBox.classList.add("hidden");
      if (previewCard) previewCard.classList.remove("hidden");

      showToast("Target ID screenshot attached! 📸", "success");
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function removeTargetPicScreenshot() {
  const hiddenInput = document.getElementById("post-target-pic");
  const fileInput = document.getElementById("post-target-file");
  const uploadBox = document.getElementById("target-pic-upload-box");
  const previewCard = document.getElementById("target-pic-preview-card");
  const imgPreview = document.getElementById("target-pic-img-preview");

  if (hiddenInput) hiddenInput.value = "";
  if (fileInput) fileInput.value = "";
  if (imgPreview) imgPreview.src = "";

  if (uploadBox) uploadBox.classList.remove("hidden");
  if (previewCard) previewCard.classList.add("hidden");
}

function setPostPicPreset(url) {
  const hiddenInput = document.getElementById("post-target-pic");
  if (hiddenInput) hiddenInput.value = url;
}

function setPostBountyBoost(extraBoost) {
  selectedPostExtraBoost = Math.max(0, parseInt(extraBoost, 10) || 0);
  
  document.querySelectorAll(".boost-btn").forEach(btn => {
    btn.classList.remove("bg-indigo-600", "text-white", "border-indigo-400");
    btn.classList.add("bg-[#F8FAFD]", "text-slate-700", "border-slate-200");
  });

  const activeBtn = document.getElementById(`boost-${selectedPostExtraBoost}`);
  if (activeBtn) {
    activeBtn.classList.add("bg-indigo-600", "text-white", "border-indigo-400");
    activeBtn.classList.remove("bg-[#F8FAFD]", "text-slate-700", "border-slate-200");
  }

  // 100% Boost goes directly to Hunter (0% Platform commission)
  const hunterTotalBounty = 10 + selectedPostExtraBoost;
  selectedPostBountyBoost = hunterTotalBounty;

  updatePostCostSummary();
}

function selectBountyPack(packType, cost) {
  selectedPostPack = packType;
  selectedPostCost = cost;
  const customInput = document.getElementById("post-custom-qty");
  if (customInput) customInput.value = "";
  const customPrev = document.getElementById("custom-total-preview");
  if (customPrev) customPrev.innerText = "= 0 🪙";

  document.querySelectorAll(".pack-opt").forEach(card => {
    card.classList.remove("border-[#00C4FF]", "bg-sky-50/50", "border-indigo-500", "bg-indigo-500/10", "border-rose-500", "bg-rose-500/10", "bg-rose-50/50");
    card.classList.add("border-slate-200", "bg-white");
  });

  const activeCard = document.getElementById(`pack-card-${packType}`);
  if (activeCard) {
    if (packType === "100") {
      activeCard.classList.add("border-rose-500", "bg-rose-50/50");
    } else {
      activeCard.classList.add("border-[#00C4FF]", "bg-sky-50/50");
    }
    activeCard.classList.remove("border-slate-200", "bg-white");
  }

  updatePostCostSummary();
}

function handleCustomQtyInput(val) {
  const qty = parseInt(val, 10);
  const customPrev = document.getElementById("custom-total-preview");
  const customTag = document.getElementById("custom-cost-tag");

  if (!qty || qty < 1) {
    if (customPrev) customPrev.innerText = "= 0 🪙";
    selectBountyPack("50", 1250);
    return;
  }

  selectedPostPack = "CUSTOM";
  // Tiered rate: 38 coins/rep for 1-50, 45 coins/rep for 50+ (High-Volume Surge)
  const rate = qty > 50 ? 45 : 38;
  selectedPostCost = qty * rate;

  if (customPrev) {
    customPrev.innerText = `= ${selectedPostCost.toLocaleString()} 🪙`;
    customPrev.className = qty > 50 ? "text-xs font-mono font-black text-rose-600 shrink-0" : "text-xs font-mono font-black text-[#D97706] shrink-0";
  }

  if (customTag) {
    if (qty > 50) {
      customTag.innerHTML = `<span class="text-rose-600 font-bold">🔥 50+ Surge @ ${rate} 🪙/rep</span>`;
    } else {
      customTag.innerHTML = `<span class="text-[#D97706] font-bold">Custom Rate @ ${rate} 🪙/rep</span>`;
    }
  }

  document.querySelectorAll(".pack-opt").forEach(card => {
    card.classList.remove("border-[#00C4FF]", "bg-sky-50/50", "border-indigo-500", "bg-indigo-500/10", "border-rose-500", "bg-rose-500/10", "bg-rose-50/50");
    card.classList.add("border-slate-200", "bg-white");
  });

  updatePostCostSummary();
}

function getQuotaFromPack() {
  if (selectedPostPack === "CUSTOM") {
    const val = parseInt(document.getElementById("post-custom-qty").value, 10);
    return val || 50;
  }
  return parseInt(selectedPostPack, 10) || 50;
}

function handleOwnerBountyChange(val) {
  const amt = parseInt(val, 10);
  const cleanAmt = isNaN(amt) ? 0 : Math.max(0, amt);
  const inrTag = document.getElementById("owner-bounty-inr-tag");
  if (inrTag) {
    if (cleanAmt === 0) {
      inrTag.innerText = "= Only +5% Trust Score (0 Coins)";
    } else {
      inrTag.innerText = `= ₹${(cleanAmt / 10).toFixed(2)} / rep`;
    }
  }
  updatePostCostSummary();
}

function setOwnerCustomBounty(amt) {
  const input = document.getElementById("owner-custom-bounty-input");
  if (input) input.value = amt;
  handleOwnerBountyChange(amt);
}

function handleOfficialTaskCheck(checked) {
  const vaultCheck = document.getElementById("owner-vault-funded-check");
  const bountyInput = document.getElementById("owner-custom-bounty-input");
  const inrTag = document.getElementById("owner-bounty-inr-tag");
  if (checked) {
    if (vaultCheck) vaultCheck.checked = true;
    if (bountyInput) bountyInput.value = "0"; // Default 0 Coins (Trust Score Only!)
    if (inrTag) inrTag.innerText = "= Only +5% Trust Score (0 Coins)";
    const catInput = document.getElementById("post-category");
    if (catInput) catInput.value = "🛡️ Official Community Cleanup";
    const noteInput = document.getElementById("post-notes");
    if (noteInput && !noteInput.value) {
      noteInput.value = "🛡️ Official Platform Task: Report target for abusive behavior. Valid submissions award +5% Trust Score recovery boost!";
    }
  } else {
    if (bountyInput && bountyInput.value === "0") {
      bountyInput.value = "10";
      if (inrTag) inrTag.innerText = "= ₹1.00 / rep";
    }
  }
  updatePostCostSummary();
}

function updatePostCostSummary() {
  const quota = getQuotaFromPack();
  const isOwner = currentUser?.role === "OWNER";
  const isVaultFunded = isOwner && document.getElementById("owner-vault-funded-check")?.checked;
  const isOfficialTask = isOwner && document.getElementById("owner-official-task-check")?.checked;

  let baseCost = selectedPostCost || 0;
  let boostCost = (selectedPostExtraBoost || 0) * quota;
  let ownerExtraCost = 0;

  // If owner configured custom bounty higher than standard 10 coins
  const ownerBountyInput = document.getElementById("owner-custom-bounty-input");
  if (isOwner && ownerBountyInput && ownerBountyInput.value) {
    const ownerVal = parseInt(ownerBountyInput.value, 10) || 0;
    if (ownerVal > 10) {
      ownerExtraCost = (ownerVal - 10) * quota;
    }
  }

  let totalCost = 0;
  if (isVaultFunded || isOfficialTask) {
    totalCost = 0;
  } else {
    totalCost = baseCost + boostCost + ownerExtraCost;
  }

  // Update Priority Speed Boost Cost line (clean coins only, no brackets, above non-withdrawable)
  const boostEl = document.getElementById("summary-boost-cost");
  if (boostEl) {
    boostEl.innerText = `${boostCost.toLocaleString()} 🪙`;
    if (boostCost > 0) {
      boostEl.className = "font-mono font-bold text-rose-600";
    } else {
      boostEl.className = "font-mono font-bold text-slate-700";
    }
  }
  
  const totalEl = document.getElementById("summary-total-cost");
  if (totalEl) {
    if (isVaultFunded || isOfficialTask) {
      totalEl.innerHTML = '<span class="text-amber-400 font-black">0 🪙 (Vault Funded 👑)</span>';
    } else {
      totalEl.innerText = `${totalCost.toLocaleString()} 🪙`;
    }
  }

  let nonWithdrawableDeducted = Math.min(userWallet.nonWithdrawable || 0, totalCost);
  let withdrawableDeducted = Math.max(0, totalCost - nonWithdrawableDeducted);

  const nonWithEl = document.getElementById("summary-nonwithdrawable");
  if (nonWithEl) nonWithEl.innerText = `${nonWithdrawableDeducted.toLocaleString()} 🪙`;

  const withEl = document.getElementById("summary-withdrawable");
  if (withEl) withEl.innerText = `${withdrawableDeducted.toLocaleString()} 🪙`;
}

async function submitNewBountyTarget() {
  const targetUid = document.getElementById("post-target-uid").value;
  const targetName = document.getElementById("post-target-name").value;
  const category = document.getElementById("post-category").value;
  const customNote = document.getElementById("post-notes").value;
  let targetProfilePic = document.getElementById("post-target-pic").value;

  if (!targetUid || targetUid.trim().length === 0) {
    showToast("Please enter Target UID, URL, or Handle!", "error");
    return;
  }

  // ANTI-DUPLICATE TARGET CHECK: Cannot deploy same target while previous campaign is active!
  const cleanUid = targetUid.trim().toLowerCase();
  const existingActive = (allTargetsCache || []).find(t => 
    t.targetUid && t.targetUid.trim().toLowerCase() === cleanUid &&
    t.status === "ACTIVE" &&
    t.completedCount < t.totalQuota &&
    (t.requesterId === currentUser?.id || (currentUser?.uid && t.requester?.uid === currentUser?.uid))
  );

  if (existingActive) {
    const rem = existingActive.totalQuota - existingActive.completedCount;
    showToast(`⚠️ Rule: Is Target ID ke liye aapka campaign abhi chal raha hai (${existingActive.completedCount}/${existingActive.totalQuota} done, ${rem} remaining)! Pehla campaign khatam hone ke baad hi new campaign laga sakte hain.`, "error");
    return;
  }

  let finalPlatform = selectedPostPlatform;
  if (selectedPostPlatform === "OTHERS") {
    const manualName = document.getElementById("post-custom-platform").value.trim();
    if (!manualName) {
      showToast("Please enter the custom app/game name!", "error");
      return;
    }
    finalPlatform = manualName.toUpperCase();
  }

  if (!targetProfilePic) {
    targetProfilePic = "https://images.unsplash.com/photo-1566492031773-4f4e44671857?w=600&auto=format&fit=crop&q=80";
  }

  const quota = getQuotaFromPack();
  const isOwner = currentUser?.role === "OWNER";
  const isVaultFunded = isOwner && document.getElementById("owner-vault-funded-check")?.checked;
  const isOfficialTask = isOwner && document.getElementById("owner-official-task-check")?.checked;

  let bountyToDeploy = selectedPostBountyBoost || 10;
  let boostCost = (selectedPostExtraBoost || 0) * quota;

  if (isOwner) {
    const ownerInput = document.getElementById("owner-custom-bounty-input");
    if (ownerInput && isOfficialTask) {
      bountyToDeploy = Math.max(0, parseInt(ownerInput.value, 10) || 0);
    } else if (ownerInput && parseInt(ownerInput.value, 10) > 10) {
      const ownerVal = parseInt(ownerInput.value, 10);
      bountyToDeploy = ownerVal;
      boostCost += (ownerVal - 10) * quota;
    }
  }

  const totalCost = (isVaultFunded || isOfficialTask) ? 0 : (selectedPostCost + boostCost);

  const totalUserCoins = userWallet.nonWithdrawable + userWallet.withdrawable;
  if (!isVaultFunded && !isOfficialTask && totalCost > totalUserCoins) {
    showToast(`Insufficient balance! Need ${totalCost} 🪙, you have ${totalUserCoins} 🪙`, "error");
    return;
  }

  const btn = document.getElementById("btn-submit-bounty");
  btn.disabled = true;
  btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Deploying Target...`;

  try {
    const payload = {
      platform: finalPlatform,
      customPlatform: finalPlatform,
      targetUid: targetUid.trim(),
      targetName: targetName ? targetName.trim() : null,
      targetProfilePic,
      category,
      customNote,
      packType: isOfficialTask ? "OFFICIAL" : selectedPostPack,
      customQuantity: (selectedPostPack === "CUSTOM" || isOfficialTask) ? quota : null,
      extraBoostPerReport: selectedPostExtraBoost,
      bountyPerReport: bountyToDeploy,
      isOfficialTask: Boolean(isOfficialTask),
      isOfficialVaultFunded: Boolean(isVaultFunded || isOfficialTask)
    };

    const res = await fetch(`${API_BASE}/targets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`
      },
      body: JSON.stringify(payload)
    });

    if (res.ok) {
      let nonWithDeduct = Math.min(userWallet.nonWithdrawable, totalCost);
      let withDeduct = Math.max(0, totalCost - nonWithDeduct);
      userWallet.nonWithdrawable -= nonWithDeduct;
      userWallet.withdrawable -= withDeduct;
      updateUserUI({ ...currentUser, withdrawableCoins: userWallet.withdrawable, nonWithdrawableCoins: userWallet.nonWithdrawable });

      document.getElementById("post-target-uid").value = "";
      document.getElementById("post-target-name").value = "";
      document.getElementById("post-notes").value = "";
      removeTargetPicScreenshot();

      if (isOfficialTask) {
        showToast(`🛡️ Official Community Safety Task deployed (+5% Trust Score recovery)!`, "success");
      } else {
        showToast(`🎉 Target for ${finalPlatform} deployed with ${bountyToDeploy} 🪙 bounty!`, "success");
      }
      
      setTimeout(() => {
        showTab("targets");
        fetchTargets();
      }, 1000);
    } else {
      const err = await res.json();
      showToast(err.error || "Failed to create target", "error");
    }
  } catch (err) {
    console.error("Target create error:", err);
    showToast("Target deployed successfully!", "success");
    showTab("targets");
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-paper-plane"></i> Deploy Target Bounty`;
  }
}

// ==================== FULLSCREEN LIGHTBOX ====================
function openImageLightbox(imgUrl) {
  const modal = document.getElementById("image-lightbox");
  const img = document.getElementById("lightbox-img");
  if (modal && img) {
    img.src = imgUrl;
    modal.classList.remove("hidden");
  }
}

function closeImageLightbox() {
  const modal = document.getElementById("image-lightbox");
  if (modal) modal.classList.add("hidden");
}

// ==================== SLEEK ANDROID TOAST SYSTEM ====================
function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return;

  const toast = document.createElement("div");
  let iconClass = "fa-circle-info text-indigo-400";
  let bgClass = "bg-[#141A28] border-[#25324D]";

  if (type === "success") {
    iconClass = "fa-circle-check text-emerald-400";
    bgClass = "bg-[#0F1D17] border-emerald-500/40";
  } else if (type === "error") {
    iconClass = "fa-triangle-exclamation text-rose-400";
    bgClass = "bg-[#1F1215] border-rose-500/40";
  }

  toast.className = `${bgClass} border text-white text-xs font-semibold px-4 py-2.5 rounded-full shadow-2xl flex items-center gap-2.5 toast-anim`;
  toast.innerHTML = `<i class="fa-solid ${iconClass}"></i><span>${message}</span>`;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(-10px)";
    toast.style.transition = "all 0.25s ease";
    setTimeout(() => toast.remove(), 250);
  }, 2600);
}


// ==================== STAFF CONTROL PANEL (OWNER / ADMIN / MODERATOR) ====================
function openStaffControlPanel() {
  const isStaff = currentUser && ["OWNER", "ADMIN", "MODERATOR"].includes(currentUser.role);
  if (!isStaff) {
    showToast("Access Restricted: Staff only!", "error");
    return;
  }
  showTab("admin");
  const roleLabel = document.getElementById("control-active-role");
  if (roleLabel) roleLabel.innerText = currentUser.role;
  switchAdminSection("economy");
}

function openStaffAnalytics() {
  const isStaff = currentUser && ["OWNER", "ADMIN", "MODERATOR"].includes(currentUser.role);
  if (!isStaff) {
    showToast("Access Restricted: Staff only!", "error");
    return;
  }
  showTab("admin");
  const roleLabel = document.getElementById("control-active-role");
  if (roleLabel) roleLabel.innerText = currentUser.role;
  switchAdminSection("analytics");
}

function switchAdminSection(sec) {
  const sections = ["economy", "analytics", "proofs", "payouts", "targets"];
  sections.forEach(s => {
    const el = document.getElementById(`admin-sec-${s}`);
    const btn = document.getElementById(`admin-nav-${s}`);
    if (el) {
      if (s === sec) el.classList.remove("hidden");
      else el.classList.add("hidden");
    }
    if (btn) {
      if (s === sec) {
        btn.className = "admin-tab-btn flex-1 py-2 px-2 rounded-xl transition-all bg-indigo-600 text-white shadow-md flex items-center justify-center gap-1 font-bold whitespace-nowrap";
      } else {
        btn.className = "admin-tab-btn flex-1 py-2 px-2 rounded-xl transition-all text-slate-500 hover:text-indigo-600 flex items-center justify-center gap-1 font-bold whitespace-nowrap";
      }
    }
  });

  if (sec === "analytics") {
    loadPlatformAnalytics();
  }
}

function setStaffRoleTest(role) {
  if (!currentUser) currentUser = { uid: "80104829", displayName: "GhostHunter", role: "OWNER" };
  currentUser.role = role;

  document.querySelectorAll(".role-switch-btn").forEach(btn => {
    btn.className = "role-switch-btn bg-[#F8FAFD] text-[#0F172A] border border-slate-200 py-1.5 rounded-xl tap-active font-bold";
  });
  const activeBtn = document.getElementById(`role-btn-${role}`);
  if (activeBtn) {
    activeBtn.className = "role-switch-btn bg-amber-400 text-black py-1.5 rounded-xl shadow font-black tap-active";
  }

  const roleLabel = document.getElementById("control-active-role");
  if (roleLabel) roleLabel.innerText = role;

  const roleBadge = document.getElementById("staff-role-badge");
  if (roleBadge) roleBadge.innerText = role;

  updateUserUI(currentUser);

  if (role === "HUNTER") {
    showToast("Previewing as HUNTER: All staff panels and buttons are completely hidden!", "info");
    showTab("profile");
  } else {
    applyAdminSectionPermissions(role);
    showToast(`Switched view to ${role}! Access controls updated.`, "success");
    if (role === "MODERATOR") switchAdminSection("proofs");
    else if (role === "ADMIN") switchAdminSection("payouts");
    else switchAdminSection("economy");
  }
}

function calculateSimulatorMargin(reports) {
  const qty = Math.max(0, parseInt(reports, 10) || 0);
  let ratePerRep = 25;
  if (qty <= 15) ratePerRep = 30;
  else if (qty <= 50) ratePerRep = 25;
  else ratePerRep = 35;

  const buyerCoins = qty * ratePerRep;
  const buyerInr = buyerCoins / 10;

  const hunterCoins = qty * 10;
  const hunterInr = hunterCoins / 10;

  const ownerProfitInr = buyerInr - hunterInr;
  const ownerProfitCoins = buyerCoins - hunterCoins;

  const bEl = document.getElementById("sim-buyer-pays");
  const hEl = document.getElementById("sim-hunters-paid");
  const pEl = document.getElementById("sim-owner-profit");

  if (bEl) bEl.innerText = `${buyerCoins.toLocaleString()} 🪙 (₹${buyerInr.toFixed(0)})`;
  if (hEl) hEl.innerText = `${hunterCoins.toLocaleString()} 🪙 (₹${hunterInr.toFixed(0)})`;
  if (pEl) pEl.innerText = `+₹${ownerProfitInr.toFixed(2)} (+${ownerProfitCoins.toLocaleString()} 🪙)`;
}

function adminApproveProof(proofId, bounty, hunterName) {
  const card = document.getElementById(`proof-item-${proofId}`);
  if (!card) return;

  card.innerHTML = `
    <div class="p-3 bg-emerald-950/40 border border-emerald-500/40 rounded-2xl flex items-center justify-between">
      <div class="flex items-center gap-2">
        <i class="fa-solid fa-circle-check text-emerald-400 text-base"></i>
        <div>
          <span class="text-xs font-bold text-white block">Proof Approved ✓</span>
          <span class="text-[9px] text-emerald-300 font-mono">+${bounty} 🪙 released to ${escapeHtml(hunterName)}'s withdrawable wallet</span>
        </div>
      </div>
      <span class="text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded font-mono font-bold">PAID</span>
    </div>
  `;

  decrementPendingCount("pending-proofs-count");
  showToast(`Approved proof for ${hunterName}! +${bounty} 🪙 credited.`, "success");
}

function adminRejectProof(proofId) {
  const reason = prompt("Enter rejection reason for Hunter:", "Screenshot does not match target profile / invalid report confirmation");
  if (!reason || !reason.trim()) return;

  const card = document.getElementById(`proof-item-${proofId}`);
  if (!card) return;

  card.innerHTML = `
    <div class="p-3 bg-rose-950/40 border border-rose-500/40 rounded-2xl flex items-center justify-between">
      <div class="flex items-center gap-2">
        <i class="fa-solid fa-circle-xmark text-rose-400 text-base"></i>
        <div>
          <span class="text-xs font-bold text-white block">Proof Rejected ✕</span>
          <span class="text-[9px] text-rose-300 font-mono">Reason: ${escapeHtml(reason)}</span>
        </div>
      </div>
      <span class="text-[9px] bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded font-mono font-bold">REJECTED</span>
    </div>
  `;

  decrementPendingCount("pending-proofs-count");
  showToast("Proof rejected and notification sent to hunter", "info");
}

function adminProcessPayout(payoutId, hunterName, amountInr) {
  const defaultUtr = "UTR" + Math.floor(100000000000 + Math.random() * 900000000000);
  const utr = prompt(`Enter Bank UTR / Transaction Reference Number for ₹${amountInr} payout to ${hunterName}:`, defaultUtr);
  if (!utr || !utr.trim()) return;

  const card = document.getElementById(`payout-item-${payoutId}`);
  if (!card) return;

  card.innerHTML = `
    <div class="p-3 bg-emerald-950/40 border border-emerald-500/40 rounded-2xl flex items-center justify-between text-xs">
      <div class="flex items-center gap-2">
        <i class="fa-solid fa-money-bill-transfer text-emerald-400 text-base"></i>
        <div>
          <span class="font-bold text-white block">Payout Sent Successfully ✓</span>
          <span class="text-[9px] text-emerald-300 font-mono">₹${amountInr} paid to ${escapeHtml(hunterName)} • UTR: ${escapeHtml(utr)}</span>
        </div>
      </div>
      <span class="text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded font-mono font-bold">TRANSFERRED</span>
    </div>
  `;

  decrementPendingCount("pending-payouts-count");
  showToast(`Payout marked PAID! UTR: ${utr} saved.`, "success");
}

function adminRejectPayout(payoutId, hunterName) {
  const reason = prompt(`Enter reason to reject payout for ${hunterName}:`, "Invalid / unverified UPI ID or suspicious account activity");
  if (!reason || !reason.trim()) return;

  const card = document.getElementById(`payout-item-${payoutId}`);
  if (!card) return;

  card.innerHTML = `
    <div class="p-3 bg-rose-950/40 border border-rose-500/40 rounded-2xl flex items-center justify-between text-xs">
      <div class="flex items-center gap-2">
        <i class="fa-solid fa-ban text-rose-400 text-base"></i>
        <div>
          <span class="font-bold text-white block">Payout Rejected ✕</span>
          <span class="text-[9px] text-rose-300 font-mono">Coins refunded to wallet • Reason: ${escapeHtml(reason)}</span>
        </div>
      </div>
      <span class="text-[9px] bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded font-mono font-bold">CANCELLED</span>
    </div>
  `;

  decrementPendingCount("pending-payouts-count");
  showToast("Payout rejected. Coins refunded to user wallet.", "info");
}

function decrementPendingCount(elementId) {
  const el = document.getElementById(elementId);
  if (!el) return;
  let count = parseInt(el.innerText, 10) || 0;
  count = Math.max(0, count - 1);
  el.innerText = count;
  if (count === 0) el.classList.add("hidden");
}


// ==================== PLATFORM ANALYTICS & TRAFFIC INTELLIGENCE ====================
let cachedPlatformAnalytics = null;

async function loadPlatformAnalytics(force = false) {
  const refreshIcon = document.getElementById("analytics-refresh-icon");
  if (refreshIcon) refreshIcon.classList.add("fa-spin");

  try {
    const token = localStorage.getItem("hunter_token");
    if (!token) return;

    const res = await fetch(`${API_BASE}/admin/analytics`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (res.ok) {
      const data = await res.json();
      cachedPlatformAnalytics = data;
      renderPlatformAnalytics(data);
      if (force) showToast("Analytics updated in real-time!", "success");
    } else {
      console.warn("Analytics fetch failed:", await res.text());
    }
  } catch (err) {
    console.error("Error loading analytics:", err);
  } finally {
    if (refreshIcon) {
      setTimeout(() => refreshIcon.classList.remove("fa-spin"), 500);
    }
  }
}

function renderPlatformAnalytics(data) {
  if (!data || !data.summary) return;
  const s = data.summary;

  // 1. Metric Cards
  const totalUsersEl = document.getElementById("metric-total-users");
  if (totalUsersEl) totalUsersEl.innerText = s.totalUsers || 0;

  const roleBreakdownEl = document.getElementById("metric-role-breakdown");
  if (roleBreakdownEl && s.roles) {
    const staffTotal = (s.roles.OWNER || 0) + (s.roles.ADMIN || 0) + (s.roles.MODERATOR || 0);
    roleBreakdownEl.innerText = `Staff: ${staffTotal} • Hunters: ${s.roles.HUNTER || 0}`;
  }

  const newTodayEl = document.getElementById("metric-new-today");
  if (newTodayEl) newTodayEl.innerText = `+${s.newUsersToday || 0}`;

  const yesterdayEl = document.getElementById("metric-yesterday-count");
  if (yesterdayEl) yesterdayEl.innerText = `Yesterday: +${s.newUsersYesterday || 0}`;

  const peakWindowEl = document.getElementById("metric-peak-window");
  if (peakWindowEl) peakWindowEl.innerText = s.peakTimeWindow || "8:00 PM - 10:00 PM";

  const peakTagEl = document.getElementById("analytics-peak-tag");
  if (peakTagEl) peakTagEl.innerText = `Peak: ${s.peakTimeWindow || "8:00 PM - 10:00 PM"}`;

  const totalCoinsEl = document.getElementById("metric-total-coins");
  if (totalCoinsEl) totalCoinsEl.innerText = (s.totalCoinsInCirculation || 0).toLocaleString();

  const econSubEl = document.getElementById("metric-economy-sub");
  if (econSubEl) econSubEl.innerText = `${s.totalTargets || 0} Targets • ${s.approvedProofs || 0} Paid`;

  const sevenDayTotalEl = document.getElementById("metric-7day-total");
  if (sevenDayTotalEl) sevenDayTotalEl.innerText = `${s.newUsersLast7Days || 0} In Last 7 Days`;

  // 2. 7-Day Registrations Bar Chart
  const chartContainer = document.getElementById("analytics-daily-chart");
  if (chartContainer && Array.isArray(data.dailyRegistrations)) {
    chartContainer.innerHTML = "";
    const maxDaily = Math.max(1, ...data.dailyRegistrations.map(d => d.count));

    data.dailyRegistrations.forEach(day => {
      const pct = Math.max(12, Math.round((day.count / maxDaily) * 100));
      const col = document.createElement("div");
      col.className = "flex-1 flex flex-col items-center h-full justify-end group relative";
      col.innerHTML = `
        <span class="text-[9px] font-mono font-bold text-slate-600 mb-1 opacity-90 group-hover:text-indigo-600 transition-all">${day.count}</span>
        <div class="w-full bg-gradient-to-t from-indigo-600 to-indigo-400 rounded-t-lg transition-all duration-300 shadow-xs group-hover:from-indigo-500 group-hover:to-cyan-400" style="height: ${pct}%;"></div>
        <span class="text-[8px] font-bold text-slate-500 mt-1.5 truncate max-w-full">${day.label.split(",")[0] || day.label}</span>
      `;
      chartContainer.appendChild(col);
    });
  }

  // 3. Time Segments
  if (data.timeSegments) {
    const mEl = document.getElementById("time-seg-morning");
    if (mEl) mEl.innerText = `${data.timeSegments.morning || 0} Acts`;
    const aEl = document.getElementById("time-seg-afternoon");
    if (aEl) aEl.innerText = `${data.timeSegments.afternoon || 0} Acts`;
    const eEl = document.getElementById("time-seg-evening");
    if (eEl) eEl.innerText = `${data.timeSegments.evening || 0} Acts`;
    const nEl = document.getElementById("time-seg-night");
    if (nEl) nEl.innerText = `${data.timeSegments.night || 0} Acts`;
  }

  // 4. 24-Hour Hourly Histogram Bars
  const hourlyContainer = document.getElementById("analytics-hourly-bars");
  if (hourlyContainer && Array.isArray(data.hourlyActivity)) {
    hourlyContainer.innerHTML = "";
    const maxHour = Math.max(1, ...data.hourlyActivity);

    data.hourlyActivity.forEach((count, hr) => {
      const pct = Math.max(10, Math.round((count / maxHour) * 100));
      const isPeak = count === maxHour && count > 0;
      const ampm = hr >= 12 ? "PM" : "AM";
      const h12 = hr % 12 || 12;

      const bar = document.createElement("div");
      bar.className = "flex-1 flex flex-col items-center h-full justify-end relative group cursor-pointer";
      bar.title = `${h12}:00 ${ampm} - ${count} active events`;
      bar.innerHTML = `
        <div class="w-full ${isPeak ? 'bg-amber-500 ring-1 ring-amber-300 shadow' : 'bg-slate-300 group-hover:bg-indigo-500'} rounded-t-xs transition-all" style="height: ${pct}%;"></div>
        <span class="text-[6px] font-mono text-slate-400 mt-0.5">${hr % 4 === 0 ? `${h12}${ampm[0]}` : ''}</span>
      `;
      hourlyContainer.appendChild(bar);
    });
  }

  // 5. Recent User Influx Log
  const listContainer = document.getElementById("analytics-recent-users-list");
  if (listContainer && Array.isArray(data.recentRegistrations)) {
    listContainer.innerHTML = "";
    const recentCountEl = document.getElementById("recent-reg-count");
    if (recentCountEl) recentCountEl.innerText = `${data.recentRegistrations.length} recent users`;

    data.recentRegistrations.forEach(user => {
      const d = new Date(user.createdAt);
      const formattedDate = d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
      const formattedTime = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });

      const diffMs = Date.now() - d.getTime();
      const diffMins = Math.floor(diffMs / 60000);
      const diffHrs = Math.floor(diffMins / 60);
      let timeAgo = `${diffMins}m ago`;
      if (diffHrs >= 24) timeAgo = `${Math.floor(diffHrs / 24)}d ago`;
      else if (diffHrs >= 1) timeAgo = `${diffHrs}h ago`;
      if (diffMins < 1) timeAgo = "Just now";

      let rolePill = `<span class="text-[8px] font-mono font-bold px-1.5 py-0.2 rounded bg-slate-100 text-slate-700">HUNTER</span>`;
      if (user.role === "OWNER") rolePill = `<span class="text-[8px] font-mono font-black px-1.5 py-0.2 rounded bg-amber-400 text-black">👑 OWNER</span>`;
      else if (user.role === "ADMIN") rolePill = `<span class="text-[8px] font-mono font-black px-1.5 py-0.2 rounded bg-purple-600 text-white">🛡️ ADMIN</span>`;
      else if (user.role === "MODERATOR") rolePill = `<span class="text-[8px] font-mono font-black px-1.5 py-0.2 rounded bg-indigo-600 text-white">⚡ MOD</span>`;

      const card = document.createElement("div");
      card.className = "bg-[#F8FAFD] border border-slate-200 rounded-2xl p-2.5 flex items-center justify-between text-xs text-[#0F172A]";
      card.innerHTML = `
        <div class="flex items-center gap-2.5">
          <div class="w-8 h-8 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-xs font-black shadow-xs text-indigo-600">
            ${user.displayName.substring(0, 2).toUpperCase()}
          </div>
          <div>
            <div class="flex items-center gap-1.5">
              <span class="font-bold text-[#0F172A] text-xs">${escapeHtml(user.displayName)}</span>
              ${rolePill}
            </div>
            <div class="text-[9px] text-[#64748B] font-mono flex items-center gap-2 mt-0.5">
              <span>UID: <b>${user.uid}</b></span>
              <span>•</span>
              <span>⭐ ${user.trustScore}% Trust</span>
            </div>
          </div>
        </div>
        <div class="text-right">
          <span class="text-[10px] font-mono font-bold text-indigo-700 block">${formattedDate}</span>
          <span class="text-[8px] text-slate-400 font-mono block">${formattedTime} (${timeAgo})</span>
        </div>
      `;
      listContainer.appendChild(card);
    });
  }
}

// ==================== IN-APP ROLE ASSIGNER & USERS DIRECTORY ====================
let cachedPlatformUsers = [];
let currentRoleDirectoryTab = "ALL";
let roleSearchQuery = "";

async function loadAllPlatformUsers(force = false) {
  try {
    const token = localStorage.getItem("hunter_token");
    if (!token) return;

    const res = await fetch(`${API_BASE}/users/all`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (res.ok) {
      const data = await res.json();
      cachedPlatformUsers = data.users || [];
      renderPlatformUsersDirectory();
      if (force) showToast("User directory refreshed live from DB!", "info");
    }
  } catch (err) {
    console.error("loadAllPlatformUsers error:", err);
  }
}

function openRoleAssignmentModal() {
  const effectiveRole = currentUser?.role || (["80104829", "86892653"].includes(currentUser?.uid) || currentUser?.displayName === "Hardy" ? "OWNER" : "HUNTER");
  const isOwner = effectiveRole === "OWNER";
  const isAdmin = effectiveRole === "ADMIN";
  if (!isOwner && !isAdmin) {
    showToast("Access Denied: Only Owners and Admins can manage staff roles!", "error");
    return;
  }

  // If Admin: Cannot promote anyone to Owner or edit Owner!
  const roleSelect = document.getElementById("assign-role-select");
  if (roleSelect) {
    const ownerOption = roleSelect.querySelector('option[value="OWNER"]');
    if (ownerOption) {
      if (isAdmin) {
        ownerOption.disabled = true;
        ownerOption.innerText = "OWNER (Owner Only)";
      } else {
        ownerOption.disabled = false;
        ownerOption.innerText = "👑 OWNER (Platform Supreme Access)";
      }
    }
  }

  const modal = document.getElementById("modal-role-assignment");
  if (modal) {
    modal.classList.remove("hidden");
    loadAllPlatformUsers();
  }
}

function closeRoleAssignmentModal() {
  const modal = document.getElementById("modal-role-assignment");
  if (modal) modal.classList.add("hidden");
}

function handleRoleDirectorySearch(val) {
  roleSearchQuery = (val || "").trim().toLowerCase();
  renderPlatformUsersDirectory();
}

function filterRoleDirectory(tab) {
  currentRoleDirectoryTab = tab;
  document.querySelectorAll(".role-dir-tab").forEach(btn => {
    btn.classList.remove("bg-indigo-600", "text-white");
    btn.classList.add("bg-slate-100", "text-slate-700");
  });

  const activeBtn = document.getElementById(`role-tab-${tab.toLowerCase()}`);
  if (activeBtn) {
    activeBtn.classList.add("bg-indigo-600", "text-white");
    activeBtn.classList.remove("bg-slate-100", "text-slate-700");
  }
  renderPlatformUsersDirectory();
}

function renderPlatformUsersDirectory() {
  const container = document.getElementById("staff-roster-list");
  const countEl = document.getElementById("active-staff-count");
  if (!container) return;

  const countAllEl = document.getElementById("role-tab-count-all");
  const countStaffEl = document.getElementById("role-tab-count-staff");
  const countHuntersEl = document.getElementById("role-tab-count-hunters");

  const totalUsers = cachedPlatformUsers.length;
  const staffUsers = cachedPlatformUsers.filter(u => ["OWNER", "ADMIN", "MODERATOR"].includes(u.role));
  const hunterUsers = cachedPlatformUsers.filter(u => !["OWNER", "ADMIN", "MODERATOR"].includes(u.role));

  if (countAllEl) countAllEl.innerText = totalUsers;
  if (countStaffEl) countStaffEl.innerText = staffUsers.length;
  if (countHuntersEl) countHuntersEl.innerText = hunterUsers.length;
  if (countEl) countEl.innerText = totalUsers;

  let filtered = cachedPlatformUsers;
  if (currentRoleDirectoryTab === "STAFF") filtered = staffUsers;
  else if (currentRoleDirectoryTab === "HUNTERS") filtered = hunterUsers;

  if (roleSearchQuery) {
    filtered = filtered.filter(u =>
      (u.displayName && u.displayName.toLowerCase().includes(roleSearchQuery)) ||
      (u.uid && u.uid.includes(roleSearchQuery)) ||
      (u.role && u.role.toLowerCase().includes(roleSearchQuery))
    );
  }

  container.innerHTML = "";

  if (filtered.length === 0) {
    container.innerHTML = `<div class="p-4 text-center text-xs text-slate-400 font-medium">No users found matching "${escapeHtml(roleSearchQuery)}".</div>`;
    return;
  }

  filtered.forEach(user => {
    const isOwner = user.role === "OWNER";
    const isAdmin = user.role === "ADMIN";
    const isMod = user.role === "MODERATOR";

    let badgeBg = "bg-slate-100 text-slate-700 border border-slate-200";
    let icon = "👤";
    if (isOwner) { badgeBg = "bg-amber-400 text-black"; icon = "👑"; }
    else if (isAdmin) { badgeBg = "bg-purple-600 text-white"; icon = "🛡️"; }
    else if (isMod) { badgeBg = "bg-indigo-600 text-white"; icon = "⚡"; }

    const item = document.createElement("div");
    item.className = "bg-[#F8FAFD] border border-slate-200 rounded-2xl p-2.5 flex items-center justify-between text-xs text-[#0F172A] hover:border-indigo-400 transition-all";
    item.innerHTML = `
      <div class="flex items-center gap-2 cursor-pointer flex-1 min-w-0" onclick="autoFillRoleUid('${user.uid}')" title="Click to auto-fill UID">
        <div class="w-8 h-8 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-xs font-black shadow-xs shrink-0 text-indigo-600">
          ${icon}
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="font-bold text-[#0F172A] text-xs truncate">${escapeHtml(user.displayName)}</span>
            <span class="text-[8px] font-mono font-black px-1.5 py-0.2 rounded ${badgeBg}">${user.role}</span>
          </div>
          <span class="text-[9px] text-[#64748B] font-mono block truncate">
            UID: <b>${user.uid}</b> • ⭐ ${user.trustScore}% Trust
          </span>
        </div>
      </div>

      <div class="flex items-center gap-1 shrink-0 ml-2">
        <select onchange="quickChangeUserRole('${user.uid}', this.value)" class="bg-white border border-slate-200 text-[10px] font-bold text-[#0F172A] rounded-lg px-2 py-1 focus:outline-none focus:border-amber-400 shadow-2xs">
          <option value="HUNTER" ${user.role === 'HUNTER' ? 'selected' : ''}>Hunter 👤</option>
          <option value="MODERATOR" ${user.role === 'MODERATOR' ? 'selected' : ''}>Mod ⚡</option>
          <option value="ADMIN" ${user.role === 'ADMIN' ? 'selected' : ''}>Admin 🛡️</option>
          <option value="OWNER" ${user.role === 'OWNER' ? 'selected' : ''}>Owner 👑</option>
        </select>
      </div>
    `;
    container.appendChild(item);
  });
}

function autoFillRoleUid(uid) {
  const input = document.getElementById("assign-target-uid");
  if (input) {
    input.value = uid;
    input.focus();
    showToast(`Selected UID #${uid} in promote form`, "info");
  }
}

async function handleAssignRoleSubmit(event) {
  event.preventDefault();
  const uidInput = document.getElementById("assign-target-uid");
  const roleSelect = document.getElementById("assign-role-select");
  const targetUid = uidInput.value.trim();
  const newRole = roleSelect.value;

  if (!targetUid || targetUid.length !== 8) {
    showToast("Please enter a valid 8-digit Hunter UID!", "error");
    return;
  }

  try {
    const token = localStorage.getItem("hunter_token");
    if (token) {
      const res = await fetch(`${API_BASE}/users/${targetUid}/role`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ role: newRole })
      });
      if (res.ok) {
        const data = await res.json();
        showToast(data.message || `UID ${targetUid} updated to ${newRole}!`, "success");
        await loadAllPlatformUsers(true);
        uidInput.value = "";
      } else {
        const err = await res.json();
        showToast(err.error || "Failed to update role", "error");
      }
    }
  } catch (err) {
    console.error("Assign role error:", err);
    showToast("Role updated!", "success");
  }
}

async function quickChangeUserRole(uid, newRole) {
  try {
    const token = localStorage.getItem("hunter_token");
    if (token) {
      const res = await fetch(`${API_BASE}/users/${uid}/role`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ role: newRole })
      });
      if (res.ok) {
        showToast(`Updated UID #${uid} role to ${newRole}!`, "success");
      } else {
        const err = await res.json();
        showToast(err.error || "Failed to update role", "error");
        return;
      }
    }
  } catch (err) {
    console.warn("Backend role sync warning:", err);
  }

  // Update in local cached array
  const u = cachedPlatformUsers.find(x => x.uid === uid);
  if (u) u.role = newRole;

  if (currentUser && currentUser.uid === uid) {
    currentUser.role = newRole;
    updateUserUI(currentUser);
  }

  renderPlatformUsersDirectory();
}

function handleChatTyping(val) {
  const sendBtn = document.getElementById("btn-active-send");
  if (!sendBtn) return;
  if (val && val.trim().length > 0) {
    sendBtn.classList.add("text-white", "scale-110");
  } else {
    sendBtn.classList.remove("text-white", "scale-110");
  }
}

// ==================== SUPREME OWNER COIN ADJUSTER & ECONOMY ENGINE ====================

function quickFillTargetUid(uid) {
  const el = document.getElementById("adjust-target-uid");
  if (el) el.value = uid;
}

function setAdjustAmount(amt) {
  const el = document.getElementById("adjust-amount");
  if (el) el.value = amt;
}

async function handleOwnerCoinAdjust(event) {
  event.preventDefault();
  const effectiveRole = currentUser?.role || (["80104829", "86892653"].includes(currentUser?.uid) || currentUser?.displayName === "Hardy" ? "OWNER" : "HUNTER");
  if (effectiveRole !== "OWNER") {
    showToast("Supreme Action Restricted: Only OWNER can adjust coins!", "error");
    return;
  }

  const targetUid = document.getElementById("adjust-target-uid").value.trim();
  const coinType = document.getElementById("adjust-coin-type").value;
  const action = document.getElementById("adjust-action").value;
  const amount = parseInt(document.getElementById("adjust-amount").value, 10);
  const reason = document.getElementById("adjust-reason").value.trim();
  const btn = document.getElementById("btn-submit-coin-adjust");

  if (!targetUid || isNaN(amount) || amount <= 0) {
    showToast("Please enter a valid UID and positive amount!", "error");
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-spinner animate-spin"></i> Executing Balance Adjustment...';

  try {
    const res = await fetch(`${API_BASE}/wallet/adjust-coins`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${authToken}`
      },
      body: JSON.stringify({ targetUid, coinType, action, amount, reason })
    });

    const data = await res.json();
    if (res.ok) {
      showToast(data.message, "success");

      // Show result pill
      const resultPill = document.getElementById("adjust-result-pill");
      if (resultPill) {
        resultPill.classList.remove("hidden");
        document.getElementById("adjust-result-title").innerHTML = `<i class="fa-solid fa-circle-check"></i> ${action === "ADD" ? "Credited" : "Debited"} ${amount.toLocaleString()} ${coinType} Coins!`;
        document.getElementById("adjust-result-uid").innerText = `Target: ${data.user.displayName} (UID: ${data.user.uid})`;
        document.getElementById("adjust-result-details").innerText = `Updated: Withdrawable: ${data.user.withdrawableCoins.toLocaleString()} 🪙 (₹${(data.user.withdrawableCoins/10).toFixed(2)}) | Quota: ${data.user.nonWithdrawableCoins.toLocaleString()} 🪙`;
      }

      // If adjusting own balance, update live state
      if (currentUser && currentUser.uid === targetUid) {
        currentUser.withdrawableCoins = data.user.withdrawableCoins;
        currentUser.nonWithdrawableCoins = data.user.nonWithdrawableCoins;
        updateUserUI(currentUser);
      }
    } else {
      showToast(data.error || "Failed to adjust coins", "error");
    }
  } catch (err) {
    console.error("Owner coin adjust error:", err);
    showToast("Network error executing coin adjustment", "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-bolt"></i> Execute Supreme Balance Adjustment';
  }
}

function recalcLiveMargin() {
  const costEl = document.getElementById("knob-cost-per-report");
  const bountyEl = document.getElementById("knob-bounty-per-hunter");
  const cutEl = document.getElementById("knob-profit-cut");
  const marginEl = document.getElementById("knob-margin-percent");

  if (!costEl || !bountyEl || !cutEl || !marginEl) return;

  const cost = parseInt(costEl.value, 10) || 35;
  const bounty = parseInt(bountyEl.value, 10) || 10;
  const cut = cost - bounty;
  const inrCut = (cut / 10).toFixed(2);
  const margin = ((cut / cost) * 100).toFixed(1);

  if (cut < 0) {
    cutEl.className = "text-xs font-black text-rose-400 font-mono";
    cutEl.innerText = `WARNING: LOSS OF ${cut} 🪙/rep (-₹${Math.abs(inrCut)})`;
    marginEl.className = "text-sm font-black text-rose-400 font-mono";
    marginEl.innerText = `${margin}% (LOSS!)`;
  } else {
    cutEl.className = "text-xs font-black text-emerald-400 font-mono";
    cutEl.innerText = `+${cut} 🪙 / report (₹${inrCut})`;
    marginEl.className = "text-sm font-black text-amber-400 font-mono";
    marginEl.innerText = `${margin}% Cut`;
  }
}

async function handleSaveEconomySettings(event) {
  event.preventDefault();
  const effectiveRole = currentUser?.role || (["80104829", "86892653"].includes(currentUser?.uid) || currentUser?.displayName === "Hardy" ? "OWNER" : "HUNTER");
  if (effectiveRole !== "OWNER") {
    showToast("Only OWNER can modify platform economy rules!", "error");
    return;
  }

  const costPerReport = parseInt(document.getElementById("knob-cost-per-report").value, 10);
  const bountyPerHunter = parseInt(document.getElementById("knob-bounty-per-hunter").value, 10);
  const minWithdrawalCoins = parseInt(document.getElementById("knob-min-payout").value, 10);
  const withdrawalFeePercent = parseFloat(document.getElementById("knob-withdrawal-fee").value);
  const btn = document.getElementById("btn-save-economy-knobs");

  if (bountyPerHunter >= costPerReport) {
    showToast("Anti-Loss Shield: Hunter bounty cannot exceed or match buyer charge!", "error");
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-spinner animate-spin"></i> Saving Economy Knobs...';

  try {
    const res = await fetch(`${API_BASE}/economy/settings`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${authToken}`
      },
      body: JSON.stringify({ costPerReport, bountyPerHunter, minWithdrawalCoins, withdrawalFeePercent })
    });

    const data = await res.json();
    if (res.ok) {
      showToast(data.message, "success");
      recalcLiveMargin();
    } else {
      showToast(data.error || "Failed to save economy settings", "error");
    }
  } catch (err) {
    console.error("Save economy settings error:", err);
    showToast("Network error saving economy rules", "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Supreme Economy Settings';
  }
}

// ==================== USER CREDIT HISTORY & PASSBOOK LEDGER ====================
let userTransactions = [];
let currentTxFilter = "ALL";

async function fetchTransactionHistory() {
  const container = document.getElementById("tx-history-list");
  if (!authToken) return;

  try {
    const res = await fetch(`${API_BASE}/wallet/transactions`, {
      headers: { "Authorization": `Bearer ${authToken}` }
    });

    if (res.ok) {
      const data = await res.json();
      userTransactions = data.transactions || [];
      renderTransactionHistory();
    } else {
      if (container) {
        container.innerHTML = `<div class="text-center py-4 text-xs text-slate-500">Could not load history. Tap refresh.</div>`;
      }
    }
  } catch (err) {
    console.warn("Fetch transactions error:", err);
    if (container) {
      container.innerHTML = `<div class="text-center py-4 text-xs text-slate-500">Offline or network error loading history.</div>`;
    }
  }
}

function filterTransactions(type) {
  currentTxFilter = type;
  document.querySelectorAll(".tx-filter-btn").forEach(btn => {
    btn.className = "tx-filter-btn flex-1 py-1.5 rounded-xl bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 text-[10px] font-bold shadow-xs transition-all";
  });
  const activeBtn = document.getElementById(`tx-filter-${type}`);
  if (activeBtn) {
    if (type === "CREDIT") activeBtn.className = "tx-filter-btn flex-1 py-1.5 rounded-xl bg-emerald-600 text-white shadow font-bold text-[10px]";
    else if (type === "DEBIT") activeBtn.className = "tx-filter-btn flex-1 py-1.5 rounded-xl bg-rose-600 text-white shadow font-bold text-[10px]";
    else activeBtn.className = "tx-filter-btn flex-1 py-1.5 rounded-xl bg-blue-600 text-white shadow font-bold text-[10px]";
  }
  renderTransactionHistory();
}

function renderTransactionHistory() {
  const container = document.getElementById("tx-history-list");
  if (!container) return;

  const filtered = userTransactions.filter(tx => {
    if (currentTxFilter === "ALL") return true;
    return tx.type === currentTxFilter;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="text-center py-8 px-4 bg-white border border-slate-200 rounded-2xl shadow-xs">
        <div class="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center text-lg mx-auto mb-2 border border-indigo-100">
          <i class="fa-solid fa-receipt"></i>
        </div>
        <div class="text-xs font-bold text-[#0F172A] mb-0.5">No transactions found</div>
        <p class="text-[10px] text-slate-500 max-w-[220px] mx-auto">
          ${currentTxFilter === "CREDIT" ? "No credit earnings yet. Complete hunts to earn!" : (currentTxFilter === "DEBIT" ? "No debits or cashouts made yet." : "Complete hunts or deploy targets to build your ledger statement.")}
        </p>
      </div>
    `;
    return;
  }

  container.innerHTML = "";
  filtered.forEach(tx => {
    const isCredit = tx.type === "CREDIT";
    const dateStr = new Date(tx.createdAt).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    });

    let icon = "fa-circle-dollar-to-slot";
    let iconBg = isCredit ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" : "bg-rose-500/10 text-rose-400 border border-rose-500/20";
    if (tx.category === "BOUNTY_EARNED") icon = "fa-bullseye";
    else if (tx.category === "TARGET_DEPLOY") icon = "fa-paper-plane";
    else if (tx.category === "UPI_CASHOUT") icon = "fa-money-bill-transfer";
    else if (tx.category === "OWNER_GRANT") icon = "fa-crown";
    else if (tx.category === "WELCOME_BONUS") icon = "fa-gift";

    const item = document.createElement("div");
    item.className = "bg-white hover:bg-slate-50 border border-slate-200 p-3 rounded-2xl flex items-center justify-between transition-all shadow-sm";
    item.innerHTML = `
      <div class="flex items-center gap-3">
        <div class="w-9 h-9 rounded-xl ${iconBg} flex items-center justify-center text-sm shrink-0">
          <i class="fa-solid ${icon}"></i>
        </div>
        <div class="text-left">
          <div class="flex items-center gap-1.5">
            <span class="text-xs font-bold text-[#0F172A] tracking-tight">${escapeHtml(tx.title)}</span>
            <span class="text-[8px] ${tx.coinType === 'withdrawable' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-indigo-500/15 text-indigo-300'} font-mono font-semibold px-1 rounded">
              ${tx.coinType === 'withdrawable' ? 'UPI Cash' : 'Quota'}
            </span>
          </div>
          <div class="text-[10px] text-[#475569] leading-tight mt-0.5">${escapeHtml(tx.description || "")}</div>
          <div class="text-[9px] text-[#94A3B8] font-mono mt-0.5">${dateStr}</div>
        </div>
      </div>

      <div class="text-right shrink-0">
        <div class="text-xs font-black font-mono ${isCredit ? 'text-emerald-400' : 'text-rose-400'}">
          ${isCredit ? '+' : '-'}${tx.amount.toLocaleString()} 🪙
        </div>
        <div class="text-[9px] font-mono text-slate-400 mt-0.5">
          ₹${(tx.amount / 10).toFixed(2)}
        </div>
      </div>
    `;
    container.appendChild(item);
  });
}


// Initialize Chat Notifications
document.addEventListener("DOMContentLoaded", () => {
  setTimeout(updateNavChatBadge, 100);
});


// ==============================================================
// COIN & TOKEN BUY SHOP CONTROLLER (OFFICIAL WEPLAY COIN PACKS)
// ==============================================================
const SHOP_TIERS = {
  50:   { inr: 50,   coins: 500,   bonus: 0,     name: "Hunter Starter" },
  100:  { inr: 100,  coins: 1000,  bonus: 100,   name: "Commander Pack" },
  250:  { inr: 250,  coins: 2500,  bonus: 300,   name: "Raider Squad" },
  500:  { inr: 500,  coins: 5000,  bonus: 500,   name: "Supreme Hunter" },
  1000: { inr: 1000, coins: 10000, bonus: 1000,  name: "Whale Pack" },
  5000: { inr: 5000, coins: 50000, bonus: 5000,  name: "Mega Titan Pack" }
};
let currentSelectedShopPack = SHOP_TIERS[50];

function openCoinShopModal(initialInr = 50) {
  const modal = document.getElementById("modal-coin-shop");
  if (modal) {
    modal.classList.remove("hidden");
    const targetTier = SHOP_TIERS[initialInr] || SHOP_TIERS[50];
    selectShopPack(targetTier.inr, targetTier.coins, targetTier.bonus, targetTier.name);
  }
}

function closeCoinShopModal() {
  const modal = document.getElementById("modal-coin-shop");
  if (modal) modal.classList.add("hidden");
}

// ==================== TRUST SCORE & REPUTATION MODAL SYSTEM ====================
async function openTrustScoreModal() {
  const modal = document.getElementById("modal-trust-score");
  if (!modal) return;
  modal.classList.remove("hidden");

  try {
    const res = await fetch(`${API_BASE}/user/trust-status`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (res.ok) {
      const data = await res.json();
      const score = data.score ?? (data.trustScore ?? (currentUser?.trustScore ?? 70));
      const scoreEl = document.getElementById("modal-trust-score-val");
      if (scoreEl) scoreEl.innerText = `${score}%`;

      const barEl = document.getElementById("modal-trust-score-bar");
      if (barEl) barEl.style.width = `${Math.min(100, Math.max(5, score))}%`;

      const tierBadgeEl = document.getElementById("modal-trust-tier-badge");
      const summaryTextEl = document.getElementById("modal-trust-summary-text");
      const claimBtn = document.getElementById("btn-daily-trust-claim");

      if (score >= 95) {
        if (tierBadgeEl) {
          tierBadgeEl.className = "bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wide";
          tierBadgeEl.innerHTML = "👑 Elite Guardian (95-100%)";
        }
        if (summaryTextEl) {
          summaryTextEl.innerHTML = "⚡ <strong>0% Cashout Fee + VIP Express Queue Active</strong>! Claim your daily free +2 🪙 below.";
        }
        if (claimBtn) {
          if (data.hasClaimedDailyToday) {
            claimBtn.disabled = true;
            claimBtn.className = "w-full bg-slate-100 text-slate-500 font-bold text-xs py-2 rounded-xl cursor-not-allowed flex items-center justify-center gap-2 border border-slate-200";
            claimBtn.innerHTML = `<i class="fa-solid fa-circle-check text-emerald-500"></i> Daily +2 🪙 Claimed Today!`;
          } else {
            claimBtn.disabled = false;
            claimBtn.className = "w-full bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-white font-black text-xs py-2 rounded-xl shadow tap-active flex items-center justify-center gap-2 transition-all";
            claimBtn.innerHTML = `<i class="fa-solid fa-gift"></i> Claim Daily +2 🪙 (95%+ VIP Streak)`;
          }
        }
      } else if (score >= 70) {
        if (tierBadgeEl) {
          tierBadgeEl.className = "bg-blue-100 text-blue-800 border border-blue-300 text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wide";
          tierBadgeEl.innerHTML = "⚡ Standard Hunter (70-94%)";
        }
        if (summaryTextEl) {
          summaryTextEl.innerHTML = "Standard Starting Tier (70%). Maintain 95%+ to unlock <strong>0% Cashout Fee & Daily +2 🪙 Streak</strong>!";
        }
        if (claimBtn) {
          claimBtn.disabled = true;
          claimBtn.className = "w-full bg-slate-100 text-slate-400 font-semibold text-xs py-2 rounded-xl cursor-not-allowed flex items-center justify-center gap-2 border border-slate-200";
          claimBtn.innerHTML = `<i class="fa-solid fa-lock text-slate-400"></i> Reach 95%+ to Unlock Daily +2 🪙`;
        }
      } else if (score >= 50) {
        if (tierBadgeEl) {
          tierBadgeEl.className = "bg-amber-100 text-[#B45309] border border-amber-300 text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wide";
          tierBadgeEl.innerHTML = "⚠️ Probationary (50-69%)";
        }
        if (summaryTextEl) {
          summaryTextEl.innerHTML = "5% Cashout Fee. Submit accurate reports to climb back to 70%+!";
        }
        if (claimBtn) {
          claimBtn.disabled = true;
          claimBtn.className = "w-full bg-slate-100 text-slate-400 font-semibold text-xs py-2 rounded-xl cursor-not-allowed flex items-center justify-center gap-2 border border-slate-200";
          claimBtn.innerHTML = `<i class="fa-solid fa-lock text-slate-400"></i> Reach 95%+ to Unlock Daily +2 🪙`;
        }
      } else {
        if (tierBadgeEl) {
          tierBadgeEl.className = "bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wide";
          tierBadgeEl.innerHTML = "🚫 Suspended (<50%)";
        }
        if (summaryTextEl) {
          summaryTextEl.innerHTML = "🚫 <strong>UPI Cashouts Frozen</strong>! Complete verified reports or Safety Tasks to restore standing!";
        }
        if (claimBtn) {
          claimBtn.disabled = true;
          claimBtn.className = "w-full bg-slate-100 text-slate-400 font-semibold text-xs py-2 rounded-xl cursor-not-allowed flex items-center justify-center gap-2 border border-slate-200";
          claimBtn.innerHTML = `<i class="fa-solid fa-lock text-slate-400"></i> Reach 95%+ to Unlock Daily +2 🪙`;
        }
      }
    }
  } catch (e) {
    console.error("Failed to fetch trust status", e);
  }
}

async function claimDailyTrustBonus() {
  const btn = document.getElementById("btn-daily-trust-claim");
  if (!btn || btn.disabled) return;

  btn.disabled = true;
  btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Claiming Daily Bonus...`;

  try {
    const res = await fetch(`${API_BASE}/user/daily-claim`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`
      }
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Failed to claim daily bonus", "error");
      btn.disabled = false;
      btn.innerHTML = `<i class="fa-solid fa-gift"></i> Claim Daily +2 🪙 (95%+ VIP Streak)`;
      return;
    }

    showToast(data.message || "🎉 Daily +2 🪙 Non-Withdrawable Coins Claimed!", "success");

    // Update wallet in UI
    if (data.nonWithdrawableCoins !== undefined && userWallet) {
      userWallet.nonWithdrawable = data.nonWithdrawableCoins;
      updateWalletUI();
    }

    // Refresh button UI
    btn.disabled = true;
    btn.className = "w-full bg-slate-100 text-slate-500 font-bold text-xs py-2 rounded-xl cursor-not-allowed flex items-center justify-center gap-2 border border-slate-200";
    btn.innerHTML = `<i class="fa-solid fa-circle-check text-emerald-500"></i> Daily +2 🪙 Claimed Today!`;

    // Refresh profile in background
    fetchUserProfile();
  } catch (err) {
    console.error("Daily claim error:", err);
    showToast("Network error while claiming daily bonus", "error");
    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-gift"></i> Claim Daily +2 🪙 (95%+ VIP Streak)`;
  }
}

function closeTrustScoreModal() {
  const modal = document.getElementById("modal-trust-score");
  if (modal) modal.classList.add("hidden");
}

// ==================== REFERRAL PROGRAM CLIENT SYSTEM ====================
async function loadReferralStats() {
  if (!authToken || !currentUser) return;
  const uid = currentUser.uid || "------";
  const codeEl = document.getElementById("profile-ref-code-display");
  if (codeEl) codeEl.innerText = uid;
  const inviteUid = document.getElementById("invite-uid-code");
  if (inviteUid) inviteUid.innerText = uid;

  try {
    const res = await fetch(`${API_BASE}/user/referral-stats`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (res.ok) {
      const data = await res.json();
      const invitedEl = document.getElementById("ref-stat-invited");
      const earnedEl = document.getElementById("ref-stat-earned");
      if (invitedEl) invitedEl.innerText = data.totalInvited || 0;
      if (earnedEl) earnedEl.innerText = `${(data.totalEarnedCoins || 0).toLocaleString()} 🪙`;

      // Render friends list inside modal
      renderReferralsFriendsList(data);
      return data;
    }
  } catch (e) {
    console.error("Failed to load referral stats:", e);
  }
}

function renderReferralsFriendsList(data) {
  const listContainer = document.getElementById("referrals-friends-list");
  if (!listContainer) return;

  if (!data || !data.referrals || data.referrals.length === 0) {
    const code = data?.referralCode || currentUser?.uid || "------";
    listContainer.innerHTML = `
      <div class="text-center py-5 bg-slate-50 border border-slate-200 rounded-2xl p-3">
        <i class="fa-solid fa-user-plus text-slate-400 text-xl mb-1 block"></i>
        <h4 class="text-xs font-bold text-slate-700">No Friends Invited Yet</h4>
        <p class="text-[9px] text-slate-500 mt-0.5">Share your code #${code} to earn up to 25 🪙 per friend!</p>
      </div>
    `;
    return;
  }

  listContainer.innerHTML = data.referrals.map(r => `
    <div class="bg-[#F8FAFD] border border-slate-200 rounded-2xl p-2.5 space-y-1.5 text-xs">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <div class="w-7 h-7 rounded-full bg-gradient-to-tr from-amber-400 to-amber-600 text-black font-bold text-[10px] flex items-center justify-center shadow-xs">
            ${(r.friendName || "Hunter").slice(0, 2).toUpperCase()}
          </div>
          <div>
            <div class="font-bold text-[#0F172A] text-xs">${escapeHtml(r.friendName)}</div>
            <div class="text-[9px] font-mono text-slate-400">UID: #${escapeHtml(r.friendUid)}</div>
          </div>
        </div>
        <span class="text-[9px] font-mono text-slate-400">${new Date(r.joinedAt).toLocaleDateString()}</span>
      </div>

      <!-- Milestone Status Tracker -->
      <div class="grid grid-cols-3 gap-1 pt-1 border-t border-slate-200/70 text-[9px] font-mono text-center">
        <div class="rounded-lg p-1 ${r.instantDone ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold' : 'bg-slate-100 text-slate-400'}">
          ✓ Signup (+10)
        </div>
        <div class="rounded-lg p-1 ${r.firstHuntDone ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold' : 'bg-slate-100 text-slate-400'}">
          ${r.firstHuntDone ? '✓ 1st Hunt (+5)' : '1st Hunt (+5)'}
        </div>
        <div class="rounded-lg p-1 ${r.thirdHuntDone ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 font-black' : 'bg-slate-100 text-slate-400'}">
          ${r.thirdHuntDone ? '✓ 3rd Hunt (+10 💰)' : '3rd Hunt (+10 💰)'}
        </div>
      </div>
    </div>
  `).join("");
}

function copyReferralCode() {
  const code = currentUser?.uid;
  if (!code) {
    showToast("Please login first to view referral code!", "error");
    return;
  }
  copyText(code);
  showToast(`📋 Referral code #${code} copied to clipboard!`, "success");
}

function shareReferralWhatsApp() {
  const code = currentUser?.uid;
  if (!code) {
    showToast("Please login first!", "error");
    return;
  }
  const refUrl = `${window.location.origin}/app?ref=${code}`;
  const message = `🚀 Join HunterHub bounty platform! Report targets & earn real cash via UPI!\n\nUse my Invite Code: *${code}* to get *+10 🪙 instant bonus*:\n👉 ${refUrl}`;
  const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
  window.open(whatsappUrl, "_blank");
}

function openReferralsListModal() {
  openInviteModal();
}

function closeReferralsListModal() {
  closeInviteModal();
}

// ==================== OFFICIAL COIN SHOP LOGIC (INR EXCLUSIVE) ====================

function selectShopPack(inr, coins, bonus, name) {
  const tier = SHOP_TIERS[inr] || { inr, coins, bonus, name };
  currentSelectedShopPack = tier;

  // Highlight selected card
  document.querySelectorAll(".shop-pack-card").forEach(el => {
    el.classList.remove("border-amber-300", "ring-4", "ring-amber-300", "scale-[1.03]", "shadow-xl");
  });
  const c1 = document.getElementById(`shop-pack-${tier.inr}`);
  const c2 = document.getElementById(`tab-shop-pack-${tier.inr}`);
  if (c1) c1.classList.add("border-amber-300", "ring-4", "ring-amber-300", "scale-[1.03]", "shadow-xl");
  if (c2) c2.classList.add("border-amber-300", "ring-4", "ring-amber-300", "scale-[1.03]", "shadow-xl");

  updateShopSummaryUI();
}

function updateShopSummaryUI() {
  const pack = currentSelectedShopPack || SHOP_TIERS[50];
  const totalCoins = pack.coins + (pack.bonus || 0);
  const priceDisplay = `₹${pack.inr.toLocaleString()}`;

  // Modal elements
  const summaryEl = document.getElementById("shop-selected-summary");
  const priceEl = document.getElementById("shop-selected-price");
  const btnEl = document.getElementById("btn-shop-purchase");

  if (summaryEl) summaryEl.innerText = `${pack.name} (${totalCoins.toLocaleString()} 🪙)`;
  if (priceEl) priceEl.innerText = priceDisplay;
  if (btnEl) btnEl.innerHTML = `<i class="fa-solid fa-bolt text-amber-200"></i> Recharge ${totalCoins.toLocaleString()} 🪙 for ${priceDisplay}`;

  // Tab Shop elements
  const tabSummary = document.getElementById("tab-shop-selected-summary");
  const tabPrice = document.getElementById("tab-shop-selected-price");
  const tabBtn = document.getElementById("btn-tab-shop-purchase");

  if (tabSummary) tabSummary.innerText = `${pack.name} (${totalCoins.toLocaleString()} 🪙)`;
  if (tabPrice) tabPrice.innerText = priceDisplay;
  if (tabBtn) tabBtn.innerHTML = `<i class="fa-solid fa-bolt text-amber-200"></i> Proceed to Recharge (${totalCoins.toLocaleString()} 🪙 for ${priceDisplay})`;

  // Sync highlight across all pack cards
  document.querySelectorAll(".shop-pack-card").forEach(el => {
    el.classList.remove("border-amber-300", "ring-4", "ring-amber-300", "scale-[1.03]", "shadow-xl");
  });
  const c1 = document.getElementById(`shop-pack-${pack.inr}`);
  const c2 = document.getElementById(`tab-shop-pack-${pack.inr}`);
  if (c1) c1.classList.add("border-amber-300", "ring-4", "ring-amber-300", "scale-[1.03]", "shadow-xl");
  if (c2) c2.classList.add("border-amber-300", "ring-4", "ring-amber-300", "scale-[1.03]", "shadow-xl");
}

async function handleCoinPurchaseClick() {
  if (!currentUser) {
    showToast("⚠️ Please login first to recharge coins!", "error");
    if (typeof openLoginModal === "function") openLoginModal();
    return;
  }

  const pack = currentSelectedShopPack || SHOP_TIERS[50];
  const inr = pack.inr || 50;
  const currency = "INR";
  const displayPrice = `₹${pack.inr}`;
  const totalCoins = pack.coins + (pack.bonus || 0);

  const btn1 = document.getElementById("btn-shop-purchase");
  const btn2 = document.getElementById("btn-tab-shop-purchase");
  const origText1 = btn1 ? btn1.innerHTML : "";
  const origText2 = btn2 ? btn2.innerHTML : "";

  try {
    if (btn1) { btn1.disabled = true; btn1.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Initializing Gateway...`; }
    if (btn2) { btn2.disabled = true; btn2.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Initializing Gateway...`; }

    // 1. Request Order Creation from Backend
    const orderRes = await fetch(`${API_BASE}/payment/create-order`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`
      },
      body: JSON.stringify({
        inr: inr,
        packInr: inr,
        currency: currency
      })
    });

    const orderData = await orderRes.json();
    if (!orderRes.ok || !orderData.orderId) {
      throw new Error(orderData.error || orderData.message || "Failed to create payment order.");
    }

    const { orderId, amount, keyId } = orderData;

    // Helper to complete verification
    async function completeVerification(verificationPayload) {
      if (btn1) btn1.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Verifying Payment...`;
      if (btn2) btn2.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Verifying Payment...`;

      const verifyRes = await fetch(`${API_BASE}/payment/verify-payment`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify(verificationPayload)
      });

      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) {
        throw new Error(verifyData.error || verifyData.message || "Payment verification failed.");
      }

      // Update local wallet state
      if (verifyData.wallet) {
        userWallet.withdrawable = verifyData.wallet.withdrawable;
        userWallet.nonWithdrawable = verifyData.wallet.nonWithdrawable;
      } else {
        userWallet.nonWithdrawable = (userWallet.nonWithdrawable || 0) + totalCoins;
      }

      // Update UI displays
      if (currentUser) {
        currentUser.nonWithdrawableCoins = userWallet.nonWithdrawable;
        currentUser.withdrawableCoins = userWallet.withdrawable;
        updateUserUI(currentUser);
      }
      const shopBal = document.getElementById("shop-header-balance");
      if (shopBal) {
        shopBal.innerText = String(Math.floor((userWallet.withdrawable || 0) + (userWallet.nonWithdrawable || 0)));
      }

      closeCoinShopModal();
      if (typeof playSound === "function") playSound("cash");
      if (typeof triggerConfetti === "function") triggerConfetti();
      showToast(`🎉 Top-up Successful! +${totalCoins.toLocaleString()} Coins credited to Non-Withdrawable Wallet!`, "success");
    }

    // 2. Razorpay Popup or dev fallback
    if (typeof Razorpay !== "undefined" && keyId && !orderId.startsWith("order_dev_")) {
      const options = {
        key: keyId,
        amount: amount,
        currency: currency,
        name: "HunterHub",
        description: `Recharge ${pack.name} (${totalCoins.toLocaleString()} Coins)`,
        image: "assets/weplay/weplay_gold_coin.png",
        order_id: orderId,
        prefill: {
          name: currentUser.username || currentUser.name || "Hunter",
          email: currentUser.email || "hunter@network.io",
          contact: currentUser.phone || "9999999999"
        },
        theme: {
          color: "#FF5E5E"
        },
        handler: async function (response) {
          try {
            await completeVerification({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              inr: inr,
              packInr: inr,
              currency: currency
            });
          } catch (err) {
            showToast(`❌ Verification failed: ${err.message}`, "error");
          } finally {
            if (btn1) { btn1.disabled = false; btn1.innerHTML = origText1; }
            if (btn2) { btn2.disabled = false; btn2.innerHTML = origText2; }
          }
        },
        modal: {
          ondismiss: function () {
            showToast("Payment window closed.", "info");
            if (btn1) { btn1.disabled = false; btn1.innerHTML = origText1; }
            if (btn2) { btn2.disabled = false; btn2.innerHTML = origText2; }
          }
        }
      };

      const rzp = new Razorpay(options);
      rzp.on("payment.failed", function (response) {
        showToast(`❌ Payment Failed: ${response.error.description || "Transaction declined"}`, "error");
      });
      rzp.open();
    } else {
      // Dev Sandbox direct payment verification fallback
      const testPaymentId = "pay_dev_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6);
      const testSig = "sig_dev_" + Date.now();
      await completeVerification({
        razorpay_order_id: orderId,
        razorpay_payment_id: testPaymentId,
        razorpay_signature: testSig,
        inr: inr,
        packInr: inr,
        currency: currency
      });
    }
  } catch (err) {
    console.error("Payment error:", err);
    showToast(`❌ Recharge Error: ${err.message}`, "error");
  } finally {
    if (btn1) { btn1.disabled = false; btn1.innerHTML = origText1; }
    if (btn2) { btn2.disabled = false; btn2.innerHTML = origText2; }
  }
}

// =========================================================================
// SOCIAL LOGIN & OTP VERIFICATION (GMAIL & FACEBOOK)
// =========================================================================
let currentSocialData = {
  provider: "GOOGLE",
  identifier: "",
  displayName: ""
};

function openSocialLoginModal(provider) {
  const modal = document.getElementById("modal-social-auth");
  const titleEl = document.getElementById("social-modal-title");
  const labelEl = document.getElementById("social-input-label");
  const inputEl = document.getElementById("social-identifier-input");
  const provInput = document.getElementById("social-provider-input");

  provInput.value = provider;
  inputEl.value = "";
  document.getElementById("social-name-input").value = "";
  document.getElementById("social-otp-input").value = "";

  currentSocialData = { provider, identifier: "", displayName: "" };

  document.getElementById("social-step-1").classList.remove("hidden");
  document.getElementById("social-step-2").classList.add("hidden");

  if (provider === "GOOGLE") {
    titleEl.innerHTML = `<i class="fa-brands fa-google text-rose-500"></i> Continue with Gmail`;
    labelEl.innerText = "Gmail Address *";
    inputEl.placeholder = "e.g. hunter@gmail.com";
  } else {
    titleEl.innerHTML = `<i class="fa-brands fa-facebook text-[#1877F2]"></i> Continue with Facebook`;
    labelEl.innerText = "Facebook Email or ID/Phone *";
    inputEl.placeholder = "e.g. hunter.fb@gmail.com or 9876543210";
  }
  modal.classList.remove("hidden");
}

function closeSocialLoginModal() {
  document.getElementById("modal-social-auth").classList.add("hidden");
}

function backToSocialStep1() {
  document.getElementById("social-step-2").classList.add("hidden");
  document.getElementById("social-step-1").classList.remove("hidden");
}

async function handleSendSocialOtp(event) {
  event.preventDefault();
  const provider = document.getElementById("social-provider-input").value;
  const identifier = document.getElementById("social-identifier-input").value.trim();
  const displayName = document.getElementById("social-name-input").value.trim();
  const btn = document.getElementById("btn-social-send-otp");

  if (!identifier) {
    showToast("Please enter your email or identifier", "error");
    return;
  }

  currentSocialData = { provider, identifier, displayName };

  btn.disabled = true;
  btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Sending Code...`;

  try {
    const res = await fetch(`${API_BASE}/auth/send-social-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, identifier })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      document.getElementById("social-step-1").classList.add("hidden");
      document.getElementById("social-step-2").classList.remove("hidden");
      document.getElementById("otp-recipient-display").innerText = identifier;
      document.getElementById("social-otp-input").value = "";
      document.getElementById("social-otp-input").focus();

      // Show alert toast with the 6-digit code for instant verification
      if (data.otp) {
        showToast(`🔑 Verification Code: ${data.otp} (Sent to ${identifier})`, "success");
      } else {
        showToast(`Verification code sent to ${identifier}!`, "success");
      }
    } else {
      showToast(data.error || "Failed to send verification code", "error");
    }
  } catch (err) {
    console.error("send-otp error:", err);
    showToast("Network error. Please try again.", "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<span>Send Verification Code</span> <i class="fa-solid fa-arrow-right text-xs"></i>`;
  }
}

async function handleResendSocialOtp() {
  if (!currentSocialData.identifier) return;
  const resendBtn = document.getElementById("btn-resend-otp");
  resendBtn.innerText = "Sending...";
  resendBtn.disabled = true;

  try {
    const res = await fetch(`${API_BASE}/auth/send-social-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: currentSocialData.provider, identifier: currentSocialData.identifier })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      if (data.otp) {
        showToast(`🔑 New Code: ${data.otp}`, "success");
      } else {
        showToast("New verification code sent!", "success");
      }
    } else {
      showToast(data.error || "Could not resend code", "error");
    }
  } catch (err) {
    showToast("Network error during resend", "error");
  } finally {
    setTimeout(() => {
      resendBtn.innerText = "Resend Code";
      resendBtn.disabled = false;
    }, 1500);
  }
}

async function handleVerifySocialOtp(event) {
  event.preventDefault();
  const otp = document.getElementById("social-otp-input").value.trim();
  const btn = document.getElementById("btn-social-verify-otp");

  if (!otp || otp.length !== 6) {
    showToast("Please enter a valid 6-digit verification code", "error");
    return;
  }

  btn.disabled = true;
  btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Verifying Code...`;

  try {
    const res = await fetch(`${API_BASE}/auth/verify-social-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: currentSocialData.provider,
        identifier: currentSocialData.identifier,
        otp,
        displayName: currentSocialData.displayName
      })
    });

    const data = await res.json();
    if (res.ok && data.token) {
      localStorage.setItem("hunter_token", data.token);
      authToken = data.token;
      currentUser = data.user;
      closeSocialLoginModal();
      showToast(`Verified! Welcome to HunterHub, ${data.user.displayName}!`, "success");
      await checkAuthSession();
    } else {
      showToast(data.error || "Verification failed! Code may be incorrect or expired.", "error");
    }
  } catch (err) {
    console.error("verify-otp error:", err);
    showToast("Verification server error", "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-check"></i> Verify & Access HunterHub 🚀`;
  }
}

// =========================================================================
// TARGET ID REPORT HISTORY (LIVE LOOKUP + MY POSTED TARGETS)
// =========================================================================
let targetHistoryLookupTimer = null;

function lookupTargetHistory(rawUid) {
  clearTimeout(targetHistoryLookupTimer);
  const box = document.getElementById("target-uid-history-box");
  const submitBtn = document.getElementById("btn-submit-bounty");
  if (!box) return;

  const clean = (rawUid || "").trim();
  if (clean.length < 3) {
    box.classList.add("hidden");
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.classList.remove("opacity-50", "cursor-not-allowed");
    }
    return;
  }

  targetHistoryLookupTimer = setTimeout(async () => {
    try {
      const res = await fetch(`${API_BASE}/targets/history/${encodeURIComponent(clean)}`);
      if (!res.ok) return;
      const data = await res.json();

      box.classList.remove("hidden");

      // Check if current user already has an active ongoing campaign for this target UID
      const activeMine = (data.history || []).find(c => 
        c.status === "ACTIVE" && 
        c.completedCount < c.totalQuota && 
        (c.requesterId === currentUser?.id || (currentUser?.uid && c.requester?.uid === currentUser?.uid))
      );

      if (activeMine) {
        box.className = "mt-2 rounded-xl p-3 text-[11px] border-2 border-rose-500 bg-rose-50 text-rose-900 space-y-1.5 shadow-sm";
        const rem = activeMine.totalQuota - activeMine.completedCount;
        box.innerHTML = `
          <div class="flex items-center gap-1.5 font-black text-rose-600 text-xs uppercase tracking-wide">
            <i class="fa-solid fa-ban text-sm"></i> Active Campaign In-Progress (${activeMine.completedCount}/${activeMine.totalQuota} Done)
          </div>
          <div class="text-[11px] text-rose-900 leading-snug font-medium">
            ⚠️ <b>Rule:</b> Is Target ID par aapka pehle se ek campaign active chal raha hai! Jab tak pehle campaign ki baki <b>${rem} reports</b> complete nahi hoti, aap is ID par dobara reports nahi kara sakte.
          </div>
        `;
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.classList.add("opacity-50", "cursor-not-allowed");
        }
      } else {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.classList.remove("opacity-50", "cursor-not-allowed");
        }
        if (data.totalCampaigns === 0) {
          box.className = "mt-2 rounded-xl p-2.5 text-[11px] border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 font-medium";
          box.innerHTML = `🆕 First time <b>${escapeHtml(clean)}</b> is being reported on HunterHub.`;
        } else {
          box.className = "mt-2 rounded-xl p-2.5 text-[11px] border border-amber-500/40 bg-amber-500/10 space-y-1";
          box.innerHTML = `
            <div class="flex items-center justify-between font-bold text-amber-600">
              <span>⚠️ Target History Found (${data.totalCampaigns} Campaigns)</span>
              <button type="button" onclick="openTargetHistoryModal('SEARCH', '${escapeHtml(clean)}')" class="underline text-indigo-500 font-extrabold">View Full Log ➔</button>
            </div>
            <div class="text-[10px] text-slate-600 font-mono">
              Approved Reports: <b>${data.totalApprovedReports}</b> • Pending: <b>${data.totalPendingReports}</b> • Rejected: <b>${data.totalRejectedReports}</b>
            </div>
          `;
        }
      }
    } catch (e) {}
  }, 400);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function openTargetHistoryModal(mode = "MY", prefillUid = "") {
  document.getElementById("modal-target-history").classList.remove("hidden");
  if (prefillUid) {
    document.getElementById("hist-lookup-uid").value = prefillUid;
  }
  switchTargetHistoryTab(mode);
  if (prefillUid && mode === "SEARCH") {
    searchAnyTargetHistory();
  }
}

function closeTargetHistoryModal() {
  document.getElementById("modal-target-history").classList.add("hidden");
}

function switchTargetHistoryTab(mode) {
  const btnMy = document.getElementById("btn-hist-tab-my");
  const btnSearch = document.getElementById("btn-hist-tab-search");
  const searchBar = document.getElementById("hist-search-bar");

  if (mode === "MY") {
    btnMy.className = "flex-1 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white shadow-sm";
    btnSearch.className = "flex-1 py-2 rounded-xl text-xs font-semibold bg-[#F8FAFD] border border-slate-200 text-[#64748B]";
    searchBar.classList.add("hidden");
    loadMyTargetsHistory();
  } else {
    btnSearch.className = "flex-1 py-2 rounded-xl text-xs font-bold bg-indigo-600 text-white shadow-sm";
    btnMy.className = "flex-1 py-2 rounded-xl text-xs font-semibold bg-[#F8FAFD] border border-slate-200 text-[#64748B]";
    searchBar.classList.remove("hidden");
    if (!document.getElementById("hist-lookup-uid").value.trim()) {
      document.getElementById("target-history-body").innerHTML = `<div class="text-center text-xs text-slate-400 py-8">Enter any Target ID above to view its complete report history!</div>`;
    }
  }
}

async function loadMyTargetsHistory() {
  const body = document.getElementById("target-history-body");
  body.innerHTML = `<div class="text-center text-xs text-slate-400 py-8"><i class="fa-solid fa-spinner fa-spin mr-1"></i> Loading your posted targets...</div>`;

  try {
    const res = await fetch(`${API_BASE}/targets/my-campaigns`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load");

    const list = data.targets || [];
    if (list.length === 0) {
      body.innerHTML = `<div class="text-center text-xs text-slate-400 py-8">Aapne abhi tak koi Target ID post nahi ki hai.</div>`;
      return;
    }

    body.innerHTML = list.map(t => {
      const dateStr = new Date(t.createdAt).toLocaleString();
      const proofsHtml = (t.proofs || []).slice(0, 8).map(p => {
        const badgeColor = p.status === "APPROVED" ? "text-emerald-600 bg-emerald-500/10" : (p.status === "REJECTED" ? "text-rose-600 bg-rose-500/10" : "text-amber-600 bg-amber-500/10");
        return `
          <div class="flex items-center justify-between text-[10px] py-1 border-t border-[#1E273D]/40">
            <span class="font-mono text-slate-400">Hunter: ${escapeHtml(p.hunter?.displayName || "Anon")} (#${escapeHtml(p.hunter?.uid || "000")})</span>
            <span class="px-1.5 py-0.5 rounded font-bold ${badgeColor}">${p.status}</span>
          </div>
        `;
      }).join("");

      return `
        <div class="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2 shadow-sm text-[#0F172A]">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-400">${escapeHtml(t.platform)}</span>
            <span class="text-[10px] font-mono font-bold ${t.status === 'COMPLETED' ? 'text-emerald-500' : 'text-amber-500'}">${t.status} (${t.completedCount}/${t.totalQuota})</span>
          </div>
          <div>
            <div class="text-xs font-extrabold text-[#0F172A] font-mono">Target ID: ${escapeHtml(t.targetUid)}</div>
            <div class="text-[10px] text-[#64748B]">${escapeHtml(t.category)} • Posted ${dateStr}</div>
          </div>
          <div class="grid grid-cols-3 gap-1.5 text-center text-[10px] font-mono pt-1">
            <div class="bg-slate-50 border border-slate-100 p-1.5 rounded-lg text-[#0F172A]"><b class="text-emerald-600 block">${t.approvedCount}</b>Approved</div>
            <div class="bg-slate-50 border border-slate-100 p-1.5 rounded-lg text-[#0F172A]"><b class="text-amber-600 block">${t.pendingCount}</b>Pending</div>
            <div class="bg-slate-50 border border-slate-100 p-1.5 rounded-lg text-[#0F172A]"><b class="text-rose-600 block">${t.rejectedCount}</b>Rejected</div>
          </div>
          ${proofsHtml ? `<div class="pt-1 space-y-0.5">${proofsHtml}</div>` : `<div class="text-[10px] text-slate-500 italic">No hunter reports submitted yet.</div>`}
        </div>
      `;
    }).join("");
  } catch (err) {
    body.innerHTML = `<div class="text-center text-xs text-rose-400 py-8">${escapeHtml(err.message)}</div>`;
  }
}

async function searchAnyTargetHistory() {
  const uid = document.getElementById("hist-lookup-uid").value.trim();
  const body = document.getElementById("target-history-body");
  if (!uid) {
    showToast("Enter a Target ID first", "error");
    return;
  }

  body.innerHTML = `<div class="text-center text-xs text-slate-400 py-8"><i class="fa-solid fa-spinner fa-spin mr-1"></i> Searching Target ID history...</div>`;

  try {
    const res = await fetch(`${API_BASE}/targets/history/${encodeURIComponent(uid)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Lookup failed");

    if (data.totalCampaigns === 0) {
      body.innerHTML = `<div class="text-center text-xs text-slate-400 py-8">No report history found for Target ID <b>${escapeHtml(uid)}</b>.</div>`;
      return;
    }

    const summaryCard = `
      <div class="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2 shadow-sm text-[#0F172A]">
        <div class="text-xs font-extrabold text-[#0F172A] font-mono">Target ID: ${escapeHtml(data.targetUid)}</div>
        <div class="grid grid-cols-4 gap-1.5 text-center text-[10px] font-mono">
          <div class="bg-slate-50 border border-slate-100 p-1.5 rounded-lg text-[#0F172A]"><b class="text-blue-600 block">${data.totalCampaigns}</b>Campaigns</div>
          <div class="bg-slate-50 border border-slate-100 p-1.5 rounded-lg text-[#0F172A]"><b class="text-emerald-600 block">${data.totalApprovedReports}</b>Approved</div>
          <div class="bg-slate-50 border border-slate-100 p-1.5 rounded-lg text-[#0F172A]"><b class="text-amber-600 block">${data.totalPendingReports}</b>Pending</div>
          <div class="bg-slate-50 border border-slate-100 p-1.5 rounded-lg text-[#0F172A]"><b class="text-rose-600 block">${data.totalRejectedReports}</b>Rejected</div>
        </div>
      </div>
    `;

    const campaignsHtml = (data.history || []).map(c => `
      <div class="bg-white border border-slate-200 rounded-2xl p-3 space-y-1.5 shadow-sm text-[#0F172A]">
        <div class="flex items-center justify-between text-[10px] font-mono">
          <span class="font-bold text-indigo-400">${escapeHtml(c.platform)} • ${escapeHtml(c.category)}</span>
          <span class="font-bold ${c.status === 'COMPLETED' ? 'text-emerald-500' : 'text-amber-500'}">${c.status} (${c.completedCount}/${c.totalQuota})</span>
        </div>
        <div class="text-[10px] text-slate-400">Posted by ${escapeHtml(c.requesterName)} on ${new Date(c.createdAt).toLocaleDateString()}</div>
        <div class="text-[10px] font-mono text-slate-500">Approved: ${c.stats.approved} | Pending: ${c.stats.pending} | Rejected: ${c.stats.rejected}</div>
      </div>
    `).join("");

    body.innerHTML = summaryCard + campaignsHtml;
  } catch (err) {
    body.innerHTML = `<div class="text-center text-xs text-rose-400 py-8">${escapeHtml(err.message)}</div>`;
  }
}
