// Application Logic Controller (split modules)
import { appState } from './state.js';
import { DOM } from './dom.js';
import { formatBytes, formatDate, debounce, showToast } from './utils.js';
import { getAuthHeaders, getCurrentUser, getPaperFileUrl } from './api.js';
import * as Auth from './auth.js';
import * as Archive from './views/archive.js';
import * as Submit from './views/submit.js';
import * as Admin from './views/admin.js';

// ==========================================
// Theme Management (Dark / Light)
// ==========================================
function initializeTheme() {
  const savedTheme = localStorage.getItem("theme") || "dark";
  document.documentElement.setAttribute("data-theme", savedTheme);
  updateThemeIcon(savedTheme);
}

function toggleTheme() {
  const currentTheme = document.documentElement.getAttribute("data-theme");
  const newTheme = currentTheme === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", newTheme);
  localStorage.setItem("theme", newTheme);
  updateThemeIcon(newTheme);
}

function updateThemeIcon(theme) {
  if (theme === "dark") {
    DOM.themeIcon.className = "fa-solid fa-sun";
  } else {
    DOM.themeIcon.className = "fa-solid fa-moon";
  }
}

// ==========================================
// Router (View Switcher)
// ==========================================
function switchView(viewName) {
  appState.currentView = viewName;
  
  // Update Navbar UI
  DOM.navButtons.forEach(btn => {
    if (btn.getAttribute("data-view") === viewName) {
      btn.classList.add("active");
    } else {
      btn.classList.remove("active");
    }
  });

  // Toggle View Containers
  DOM.viewSections.forEach(section => {
    if (section.id === `${viewName}View`) {
      section.classList.add("active");
    } else {
      section.classList.remove("active");
    }
  });

  // Reload data context depending on navigation
  if (viewName === "archive") {
    Archive.loadApprovedPapers();
  } else if (viewName === "admin") {
    Admin.checkAdminAuthState();
  }
}

// Global JS Error Boundary
window.addEventListener("error", (e) => {
  console.error("Unhandled error caught in boundary:", e.error);
  showToast(`An unexpected error occurred: ${e.message}`, "error");
});

// ==========================================
// Event Listeners Initialization
// ==========================================
function initializeAppController() {
  initializeTheme();
  DOM.themeToggleBtn.addEventListener("click", toggleTheme);

  // View 1 (Archive) Search / Filters
  DOM.searchInput.addEventListener("input", debounce(Archive.handleFilterChange, 300));
  DOM.yearFilter.addEventListener("change", Archive.handleFilterChange);
  DOM.semesterFilter.addEventListener("change", Archive.handleFilterChange);
  DOM.examFilter.addEventListener("change", Archive.handleFilterChange);
  DOM.sortSelect.addEventListener("change", Archive.handleFilterChange);
  DOM.resetFiltersBtn.addEventListener("click", Archive.resetFilters);
  const deptStripEl = document.getElementById("deptStripSelect");
  if (deptStripEl) deptStripEl.addEventListener("change", Archive.handleFilterChange);

  // Pagination buttons
  DOM.prevPageBtn.addEventListener("click", () => Archive.handlePageChange(-1));
  DOM.nextPageBtn.addEventListener("click", () => Archive.handlePageChange(1));

  // Back to Top button
  window.addEventListener("scroll", Admin.handleScroll);
  DOM.backToTopBtn.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

  // Collapsible filters toggle (Mobile)
  DOM.toggleFiltersBtn.addEventListener("click", () => {
    DOM.filtersPanel.classList.toggle("open");
  });
  
  // Custom Preview Modal Event Listeners
  DOM.closePreviewBtn.addEventListener("click", Archive.closePreviewModal);
  DOM.previewModal.addEventListener("click", (e) => {
    if (e.target === DOM.previewModal) {
      Archive.closePreviewModal();
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (DOM.previewModal.classList.contains("active")) Archive.closePreviewModal();
      if (DOM.editModal.classList.contains("active")) Admin.closeEditModal();
      if (DOM.correctionModal.classList.contains("active")) Admin.closeCorrectionModal();
      if (DOM.viewCorrectionsModal.classList.contains("active")) Admin.closeViewCorrectionsModal();
      if (DOM.largeFileModal.classList.contains("active")) Submit.closeLargeFileModal();
    }
  });

  // Custom Edit Modal Event Listeners
  DOM.closeEditBtn.addEventListener("click", Admin.closeEditModal);
  DOM.btnCancelEdit.addEventListener("click", Admin.closeEditModal);
  DOM.btnSaveEdit.addEventListener("click", Admin.handleSaveEdit);
  DOM.editModal.addEventListener("click", (e) => {
    if (e.target === DOM.editModal) {
      Admin.closeEditModal();
    }
  });

  // Suggest Correction Modal Event Listeners
  DOM.closeCorrectionBtn.addEventListener("click", Admin.closeCorrectionModal);
  DOM.btnCancelCorrection.addEventListener("click", Admin.closeCorrectionModal);
  DOM.btnSaveCorrection.addEventListener("click", Admin.handleCorrectionSubmit);
  DOM.correctionModal.addEventListener("click", (e) => {
    if (e.target === DOM.correctionModal) {
      Admin.closeCorrectionModal();
    }
  });

  // View Corrections Modal Event Listeners
  DOM.closeViewCorrectionsBtn.addEventListener("click", Admin.closeViewCorrectionsModal);
  DOM.btnDismissCorrections.addEventListener("click", Admin.closeViewCorrectionsModal);
  DOM.viewCorrectionsModal.addEventListener("click", (e) => {
    if (e.target === DOM.viewCorrectionsModal) {
      Admin.closeViewCorrectionsModal();
    }
  });

  // Delegate click for deleting individual reports
  DOM.viewCorrectionsBody.addEventListener("click", Admin.handleDeleteReport);

  // Keyboard shortcut to focus search input (Ctrl+K or Slash)
  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey && e.key.toLowerCase() === "k") || (e.key === "/" && document.activeElement !== DOM.searchInput && document.activeElement && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "SELECT" && document.activeElement.tagName !== "TEXTAREA")) {
      e.preventDefault();
      DOM.searchInput.focus();
      DOM.searchInput.select();
    }
  });
  
  // Department pills filter bar click triggers
  DOM.deptFilterBar.addEventListener("click", (e) => {
    if (e.target.classList.contains("dept-pill")) {
      DOM.deptFilterBar.querySelectorAll(".dept-pill").forEach((p) => p.classList.remove("active"));
      e.target.classList.add("active");
      appState.activeFilters.dept = e.target.getAttribute("data-dept");
      Archive.renderPapersGrid();
    }
  });
  DOM.deptScrollLeft.addEventListener("click", () => Archive.scrollDepartmentFilters(-1));
  DOM.deptScrollRight.addEventListener("click", () => Archive.scrollDepartmentFilters(1));
  DOM.deptFilterBar.addEventListener("scroll", Archive.updateDepartmentScrollButtons);
  window.addEventListener("resize", Archive.updateDepartmentScrollButtons);
  Archive.updateDepartmentScrollButtons();

  // View 2 (Submission form file selection)
  Submit.setupDragAndDrop();
  Submit.initMixedUploadMode();
  DOM.paperSubmitForm.addEventListener("submit", (e) => {
    e.preventDefault();
    Submit.handlePaperSubmission();
  });

  // Hamburger menu toggle
  DOM.hamburgerBtn.addEventListener("click", () => {
    const isOpen = DOM.navMenu.classList.toggle("open");
    DOM.hamburgerBtn.classList.toggle("open", isOpen);
    DOM.hamburgerBtn.setAttribute("aria-expanded", isOpen);
  });

  // Close nav menu when a nav item is clicked (mobile)
  DOM.navButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      DOM.navMenu.classList.remove("open");
      DOM.hamburgerBtn.classList.remove("open");
      DOM.hamburgerBtn.setAttribute("aria-expanded", "false");
      switchView(btn.getAttribute("data-view"));
    });
  });

  // View 3 (Admin Portal)
  DOM.btnAdminLogout.addEventListener("click", Admin.handleAdminLogout);
  DOM.adminApprovedSearch.addEventListener("input", debounce(() => {
    fetch("/api/papers").then(res => {
      if (!res.ok) throw new Error();
      return res.json();
    }).then(Admin.renderApprovedAdminTable).catch(() => showToast("Failed to refresh approved table.", "error"));
  }, 300));

  // Bulk action triggers (Admin)
  DOM.selectAllPending.addEventListener("change", (e) => {
    const isChecked = e.target.checked;
    if (isChecked) {
      appState.selectedPendingIds = appState.pendingPapers.map(p => p.id);
    } else {
      appState.selectedPendingIds = [];
    }
    DOM.pendingTableBody.querySelectorAll(".pending-row-checkbox").forEach(cb => {
      cb.checked = isChecked;
    });
    Admin.updateBulkActionsPanel("pending");
  });

  DOM.selectAllApproved.addEventListener("change", (e) => {
    const isChecked = e.target.checked;
    const allCbs = DOM.adminApprovedTableBody.querySelectorAll(".approved-row-checkbox");
    allCbs.forEach(cb => {
      cb.checked = isChecked;
      const id = cb.getAttribute("data-id");
      if (isChecked) {
        if (!appState.selectedApprovedIds.includes(id)) appState.selectedApprovedIds.push(id);
      } else {
        appState.selectedApprovedIds = appState.selectedApprovedIds.filter(x => x !== id);
      }
    });
    Admin.updateBulkActionsPanel("approved");
  });

  DOM.btnBulkApprove.addEventListener("click", Admin.handleBulkApprove);
  DOM.btnBulkReject.addEventListener("click", Admin.handleBulkReject);
  DOM.btnBulkDeleteApproved.addEventListener("click", Admin.handleBulkDeleteApproved);

  // Dashboard Tabs layout navigation
  DOM.dashboardTabs.forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => {
      DOM.dashboardTabs.forEach(t => t.classList.remove("active"));
      tabBtn.classList.add("active");
      
      const tabId = tabBtn.getAttribute("data-tab");
      DOM.dashboardViews.forEach(v => {
        if (v.id === tabId) {
          v.classList.add("active");
        } else {
          v.classList.remove("active");
        }
      });
      
      if (tabId === "logsTab") {
        Admin.loadAdminLogs();
      }
      if (tabId === "usersTab") {
        Admin.loadUsersTab();
      }
      
      // Clear selections when switching tabs
      appState.selectedPendingIds = [];
      appState.selectedApprovedIds = [];
      Admin.updateBulkActionsPanel("pending");
      Admin.updateBulkActionsPanel("approved");
      
      // Reset select-all checkboxes
      DOM.selectAllPending.checked = false;
      DOM.selectAllApproved.checked = false;
      DOM.pendingTableBody.querySelectorAll(".pending-row-checkbox").forEach(cb => cb.checked = false);
      DOM.adminApprovedTableBody.querySelectorAll(".approved-row-checkbox").forEach(cb => cb.checked = false);
    });
  });

  // Users tab search + filter chips
  if (DOM.usersSearch) {
    DOM.usersSearch.addEventListener("input", debounce(Admin.renderUsersTable, 250));
  }
  document.querySelectorAll(".users-filter-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      document.querySelectorAll(".users-filter-chip").forEach(c => c.classList.remove("active"));
      chip.classList.add("active");
      Admin.setUsersFilter(chip.getAttribute("data-filter"));
      Admin.renderUsersTable();
    });
  });

  // Comments Modal event listeners
  if (DOM.closeCommentsBtn) {
    DOM.closeCommentsBtn.addEventListener("click", Admin.closeCommentsModal);
  }
  if (DOM.commentsModal) {
    DOM.commentsModal.addEventListener("click", (e) => {
      if (e.target === DOM.commentsModal) Admin.closeCommentsModal();
    });
  }
  if (DOM.btnSubmitComment) {
    DOM.btnSubmitComment.addEventListener("click", Admin.submitComment);
  }
  if (DOM.commentTextarea) {
    // Char counter
    DOM.commentTextarea.addEventListener("input", () => {
      const len = DOM.commentTextarea.value.length;
      if (DOM.commentCharCount) DOM.commentCharCount.textContent = `${len} / 1000`;
    });
    // Ctrl+Enter to submit
    DOM.commentTextarea.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        Admin.submitComment();
      }
    });
  }

  // Large File Modal listeners
  DOM.closeLargeFileBtn.addEventListener("click", Submit.closeLargeFileModal);
  DOM.btnCancelLargeFile.addEventListener("click", Submit.closeLargeFileModal);
  DOM.btnSendLargeFileRequest.addEventListener("click", Submit.handleSendLargeFileRequest);
  DOM.largeFileModal.addEventListener("click", (e) => {
    if (e.target === DOM.largeFileModal) Submit.closeLargeFileModal();
  });

  // Google Sign-Out listener
  const btnGoogleSignOut = document.getElementById("btnGoogleSignOut");
  if (btnGoogleSignOut) {
    btnGoogleSignOut.addEventListener("click", Auth.handleGoogleSignOut);
  }

  // Public Sign-In button (shown in public access mode)
  const btnPublicSignIn = document.getElementById("btnPublicSignIn");
  if (btnPublicSignIn) {
    btnPublicSignIn.addEventListener("click", Auth.showAuthOverlay);
  }

  // Configure auth module callbacks
  Auth.configureAuth({
    onAdminLogin: Admin.loadAdminDashboardData
  });

  // Fetch config then set up auth
  initializeAuth();
}

async function initializeAuth() {
  // Fetch public_access config
  try {
    const res = await fetch('/api/config');
    if (res.ok) {
      const config = await res.json();
      appState.publicAccess = config.public_access;
    }
  } catch (e) {
    appState.publicAccess = false;
  }

  if (appState.publicAccess) {
    const authOverlay = document.getElementById("authOverlay");
    if (authOverlay) authOverlay.classList.add("hidden");
    appState.googleUser = { name: "Guest", email: "", picture: "" };
    Auth.updateGoogleUserUI();
    const hasAdminToken = localStorage.getItem("admin_token");
    if (hasAdminToken) {
      appState.currentUser = { role: "admin" };
      Auth.updateAdminTabVisibility(true);
    } else {
      appState.currentUser = null;
      Auth.updateAdminTabVisibility(false);
    }
    Auth.initGoogleSignIn();
  } else {
    const storedUser = localStorage.getItem("gsi_user");
    const hasAdminToken = localStorage.getItem("admin_token");
    if (storedUser) {
      try {
        appState.googleUser = JSON.parse(storedUser);
        const authOverlay = document.getElementById("authOverlay");
        if (authOverlay) authOverlay.classList.add("hidden");
        Auth.updateGoogleUserUI();
        
        if (hasAdminToken) {
          appState.currentUser = { role: "admin" };
          Auth.updateAdminTabVisibility(true);
        } else {
          appState.currentUser = null;
          Auth.updateAdminTabVisibility(false);
        }
      } catch (e) {
        console.error("Failed to parse stored GSI user", e);
        localStorage.removeItem("gsi_user");
        localStorage.removeItem("admin_token");
        Auth.initGoogleSignIn();
        Auth.updateAdminTabVisibility(false);
      }
    } else {
      Auth.initGoogleSignIn();
      Auth.updateAdminTabVisibility(false);
    }
  }

  // Load Initial View Data
  switchView("archive");
}

// Bootstrap
window.addEventListener("DOMContentLoaded", initializeAppController);
