import { appState } from '../state.js';
import { DOM } from '../dom.js';
import { formatBytes, formatDate, showToast, escapeHtml } from '../utils.js';
import { getPaperFileUrl } from '../api.js';
import * as Admin from './admin.js';

export let deepLinkChecked = false;

export async function loadApprovedPapers() {
  if (DOM.archiveSkeletonLoader) DOM.archiveSkeletonLoader.style.display = "grid";
  if (DOM.papersGrid) DOM.papersGrid.style.display = "none";
  if (DOM.archiveEmptyState) DOM.archiveEmptyState.style.display = "none";

  try {
    const res = await fetch("/api/papers");
    if (!res.ok) throw new Error("Failed to fetch approved question papers.");
    appState.papers = await res.json();
    renderPapersGrid();
    updateDepartmentPillCounts();
    checkDeepLink();
  } catch (error) {
    console.error("Failed to load papers:", error);
    if (DOM.papersCount) DOM.papersCount.textContent = "Error loading papers.";
    if (DOM.archiveSkeletonLoader) DOM.archiveSkeletonLoader.style.display = "none";
  }
}

export function updateDepartmentPillCounts() {
  const counts = {};
  const pills = DOM.deptFilterBar.querySelectorAll(".dept-pill");
  pills.forEach(pill => { const dept = pill.getAttribute("data-dept"); if (dept) counts[dept] = 0; });
  appState.papers.forEach(paper => { if (paper.subject && counts[paper.subject] !== undefined) counts[paper.subject]++; });
  const totalCount = appState.papers.length;
  pills.forEach(pill => {
    const dept = pill.getAttribute("data-dept");
    if (!pill.dataset.originalName) pill.dataset.originalName = pill.textContent;
    const baseText = pill.dataset.originalName;
    pill.textContent = !dept ? `${baseText} (${totalCount})` : `${baseText} (${counts[dept] || 0})`;
  });
}

export function checkDeepLink() {
  if (deepLinkChecked) return;
  const urlParams = new URLSearchParams(window.location.search);
  const paperId = urlParams.get("id");
  if (paperId) {
    const paper = appState.papers.find(p => p.id === paperId);
    if (paper) {
      openPreviewModal(paperId);
      deepLinkChecked = true;
    } else {
      showToast("Requested question paper could not be found.", "error");
    }
  }
}

export function openPreviewModal(id) {
  const paper = appState.papers.find(p => p.id === id);
  if (!paper) return;
  DOM.previewTitle.textContent = `${paper.courseCode} - ${paper.courseTitle} (${paper.examType})`;
  DOM.previewDownloadBtn.href = getPaperFileUrl(paper);
  DOM.previewDownloadBtn.setAttribute("download", paper.fileName);
  const fileUrl = getPaperFileUrl(paper);
  const ext = (paper.fileName || "").split(".").pop().toLowerCase();
  DOM.previewBody.innerHTML = "";
  if (ext === "pdf") {
    const iframe = document.createElement("iframe");
    iframe.src = fileUrl;
    iframe.className = "preview-iframe";
    DOM.previewBody.appendChild(iframe);
  } else if (["png","jpg","jpeg"].includes(ext)) {
    const img = document.createElement("img");
    img.src = fileUrl;
    img.className = "preview-image";
    DOM.previewBody.appendChild(img);
  } else {
    const fallback = document.createElement("div");
    fallback.className = "preview-fallback";
    fallback.innerHTML = `
      <i class="fa-regular fa-file-word"></i>
      <h4>Preview Not Available</h4>
      <p>Preview is not supported for Microsoft Word documents or office files. Please click the button below to download the file directly.</p>
      <a href="${fileUrl}" download class="btn btn-primary" style="margin-top: 0.5rem; width: auto;">
        <i class="fa-solid fa-download"></i> Download ${escapeHtml(paper.fileName)}
      </a>
    `;
    DOM.previewBody.appendChild(fallback);
  }
  DOM.previewModal.classList.add("active");
  document.body.style.overflow = "hidden";
}

export function closePreviewModal() {
  DOM.previewModal.classList.remove("active");
  DOM.previewBody.innerHTML = "";
  document.body.style.overflow = "";
}

export function copyPaperShareLink(id) {
  const shareUrl = `${window.location.origin}${window.location.pathname}?id=${id}`;
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(shareUrl)
      .then(() => showToast("Share link copied to clipboard!", "success"))
      .catch(() => _fallbackCopy(shareUrl));
  } else {
    _fallbackCopy(shareUrl);
  }
}

function _fallbackCopy(text) {
  const el = document.createElement("textarea");
  el.value = text;
  el.setAttribute("readonly", "");
  el.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0;";
  document.body.appendChild(el);
  el.focus();
  el.select();
  try {
    const ok = document.execCommand("copy");
    showToast(ok ? "Share link copied to clipboard!" : "Could not auto-copy — link: " + text, ok ? "success" : "info");
  } catch {
    showToast("Could not copy. Share link: " + text, "info");
  }
  document.body.removeChild(el);
}

function getYearTagColor(year) {
  const colors = {
    '25-26': { bg: 'rgba(99,102,241,0.15)', text: '#818cf8', border: 'rgba(99,102,241,0.3)' },
    '24-25': { bg: 'rgba(139,92,246,0.15)', text: '#a78bfa', border: 'rgba(139,92,246,0.3)' },
    '23-24': { bg: 'rgba(236,72,153,0.15)', text: '#f472b6', border: 'rgba(236,72,153,0.3)' },
    '22-23': { bg: 'rgba(244,63,94,0.15)', text: '#fb7185', border: 'rgba(244,63,94,0.3)' },
    '21-22': { bg: 'rgba(249,115,22,0.15)', text: '#fb923c', border: 'rgba(249,115,22,0.3)' },
    '20-21': { bg: 'rgba(234,179,8,0.15)', text: '#facc15', border: 'rgba(234,179,8,0.3)' },
    '19-20': { bg: 'rgba(34,197,94,0.15)', text: '#4ade80', border: 'rgba(34,197,94,0.3)' },
    '18-19': { bg: 'rgba(20,184,166,0.15)', text: '#2dd4bf', border: 'rgba(20,184,166,0.3)' },
    '17-18': { bg: 'rgba(6,182,212,0.15)', text: '#22d3ee', border: 'rgba(6,182,212,0.3)' },
  };
  return colors[year] || { bg: 'var(--bg-raised)', text: 'var(--text-secondary)', border: 'transparent' };
}

function getSemesterTagColor(sem) {
  const colors = {
    '1st': { bg: 'rgba(99,102,241,0.15)', text: '#818cf8', border: 'rgba(99,102,241,0.3)' },
    '2nd': { bg: 'rgba(139,92,246,0.15)', text: '#a78bfa', border: 'rgba(139,92,246,0.3)' },
    '3rd': { bg: 'rgba(236,72,153,0.15)', text: '#f472b6', border: 'rgba(236,72,153,0.3)' },
    '4th': { bg: 'rgba(244,63,94,0.15)', text: '#fb7185', border: 'rgba(244,63,94,0.3)' },
    '5th': { bg: 'rgba(249,115,22,0.15)', text: '#fb923c', border: 'rgba(249,115,22,0.3)' },
    '6th': { bg: 'rgba(234,179,8,0.15)', text: '#facc15', border: 'rgba(234,179,8,0.3)' },
    '7th': { bg: 'rgba(34,197,94,0.15)', text: '#4ade80', border: 'rgba(34,197,94,0.3)' },
    '8th': { bg: 'rgba(20,184,166,0.15)', text: '#2dd4bf', border: 'rgba(20,184,166,0.3)' },
    'MBA': { bg: 'rgba(6,182,212,0.15)', text: '#22d3ee', border: 'rgba(6,182,212,0.3)' },
    'Mixed': { bg: 'rgba(160,160,163,0.15)', text: '#a0a0a3', border: 'rgba(160,160,163,0.3)' },
  };
  return colors[sem] || { bg: 'var(--bg-raised)', text: 'var(--text-secondary)', border: 'transparent' };
}

export function renderPapersGrid() {
  const filtered = appState.papers.filter((paper) => {
    const filters = appState.activeFilters;
    const matchesSearch = !filters.search
      || (paper.courseCode && paper.courseCode.toLowerCase().includes(filters.search.toLowerCase()))
      || (paper.courseTitle && paper.courseTitle.toLowerCase().includes(filters.search.toLowerCase()))
      || (paper.subject && paper.subject.toLowerCase().includes(filters.search.toLowerCase()))
      || (paper.uploaderName && paper.uploaderName.toLowerCase().includes(filters.search.toLowerCase()));
    const matchesDept = !filters.dept || paper.subject === filters.dept;
    const matchesYear = !filters.year || paper.year === filters.year;
    const matchesSemester = !filters.semester || paper.semester === filters.semester;
    const matchesExam = !filters.examType || paper.examType === filters.examType;
    return matchesSearch && matchesDept && matchesYear && matchesSemester && matchesExam;
  });

  const sortBy = appState.activeFilters.sortBy;
  filtered.sort((a, b) => {
    if (sortBy === "newest") return new Date(b.createdAt) - new Date(a.createdAt);
    if (sortBy === "oldest") return new Date(a.createdAt) - new Date(b.createdAt);
    if (sortBy === "course_asc") return a.courseCode.localeCompare(b.courseCode);
    if (sortBy === "course_desc") return b.courseCode.localeCompare(a.courseCode);
    if (sortBy === "year_desc") return b.year.localeCompare(a.year);
    if (sortBy === "year_asc") return a.year.localeCompare(b.year);
    return 0;
  });

  const pag = appState.pagination;
  pag.total = filtered.length;
  pag.pages = Math.ceil(pag.total / pag.limit);
  if (pag.page > pag.pages) pag.page = Math.max(1, pag.pages);

  if (DOM.archiveSkeletonLoader) DOM.archiveSkeletonLoader.style.display = "none";
  if (DOM.papersCount) DOM.papersCount.textContent = `Showing ${filtered.length} paper${filtered.length === 1 ? "" : "s"}`;

  if (filtered.length === 0) {
    if (DOM.papersGrid) DOM.papersGrid.style.display = "none";
    if (DOM.archiveEmptyState) DOM.archiveEmptyState.style.display = "flex";
    if (DOM.paginationContainer) DOM.paginationContainer.style.display = "none";
    return;
  }

  if (DOM.archiveEmptyState) DOM.archiveEmptyState.style.display = "none";
  if (DOM.papersGrid) DOM.papersGrid.style.display = "grid";

  const start = (pag.page - 1) * pag.limit;
  const end = start + pag.limit;
  const paginated = filtered.slice(start, end);

  DOM.papersGrid.innerHTML = paginated.map((paper) => {
    const dateFormatted = formatDate(paper.createdAt);
    const uploader = paper.uploaderName || "Anonymous";
    const fileUrl = getPaperFileUrl(paper);
    const refTime = new Date(paper.approvedAt || paper.createdAt).getTime();
    const oneWeekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const isNew = refTime > oneWeekAgo;
    const newBadgeHtml = isNew ? '<span class="badge badge-new">New</span>' : "";

    let fileIconClass = "fa-file-pdf";
    let fileIconColor = "#ef4444";
    const ext = (paper.fileName || "").split(".").pop().toLowerCase();
    if (ext === "doc" || ext === "docx") {
      fileIconClass = "fa-file-word";
      fileIconColor = "#2563eb";
    } else if (["png","jpg","jpeg"].includes(ext)) {
      fileIconClass = "fa-file-image";
      fileIconColor = "#3b82f6";
    }

    const commentBadge = (paper.comments && paper.comments.length > 0)
      ? '<span class="comment-count">' + paper.comments.length + '</span>'
      : "";
    const canComment = appState.googleUser && appState.googleUser.email;
    const commentBtnHtml = canComment
      ? `<button class="btn-comment-card btn-open-comments" data-id="${paper.id}" title="Comments">
          <i class="fa-regular fa-comment"></i>
          ${commentBadge}
        </button>`
      : "";

    const yc = getYearTagColor(paper.year);
    const sc = getSemesterTagColor(paper.semester);
    const yearStyle = `background:${yc.bg};color:${yc.text};border:1px solid ${yc.border};`;
    const semStyle = `background:${sc.bg};color:${sc.text};border:1px solid ${sc.border};`;

    const esc = escapeHtml;
    return `
      <article class="paper-card" data-id="${esc(paper.id)}">
        <div class="card-top">
          <div class="card-top-left">
            <span class="card-subject">${esc(paper.subject)}</span>
            <span class="badge badge-exam">${esc(paper.examType)}</span>
            ${newBadgeHtml}
          </div>
          <div style="display:flex;align-items:center;gap:0.25rem;">
            <button class="btn-suggest-correction" data-id="${esc(paper.id)}" title="Suggest Correction">
              <i class="fa-solid fa-triangle-exclamation"></i>
            </button>
            <button class="btn-share-card" data-id="${esc(paper.id)}" title="Share / Copy Link">
              <i class="fa-solid fa-share-nodes"></i>
            </button>
          </div>
        </div>
        <div class="card-title-row">
          <h3 class="card-title">
            <i class="fa-regular ${fileIconClass}" style="color:${fileIconColor};margin-right:0.35rem;"></i>
            ${esc(paper.courseCode)} - ${esc(paper.courseTitle)}
          </h3>
        </div>
        <div class="card-meta-list">
          <div class="card-meta-item" style="${yearStyle}">
            <i class="fa-solid fa-calendar-days"></i>
            <span>${esc(paper.year)}</span>
          </div>
          <div class="card-meta-item" style="${semStyle}">
            <i class="fa-solid fa-graduation-cap"></i>
            <span>${esc(paper.semester)} Sem</span>
          </div>
          <div class="card-meta-item" title="${esc(paper.fileName)}">
            <i class="fa-solid fa-paperclip"></i>
            <span>${formatBytes(paper.fileSize)}</span>
          </div>
          <div class="card-meta-item" title="Downloads">
            <i class="fa-solid fa-download"></i>
            <span>${paper.downloads || 0}</span>
          </div>
        </div>
        <div class="card-uploader">
          <span>By: <strong>${esc(uploader)}</strong></span>
          <span>${dateFormatted}</span>
        </div>
        <div class="card-actions">
          <button class="btn btn-primary btn-preview-paper" data-id="${esc(paper.id)}">
            <i class="fa-solid fa-eye"></i> View Paper
          </button>
          ${commentBtnHtml}
          <a href="${fileUrl}" download="${esc(paper.fileName)}" class="btn btn-secondary btn-download-direct" data-id="${esc(paper.id)}" title="Download Directly">
            <i class="fa-solid fa-download"></i>
          </a>
        </div>
      </article>
    `;
  }).join("");

  renderPagination();

  DOM.papersGrid.querySelectorAll(".btn-preview-paper").forEach((btn) => btn.addEventListener("click", () => {
    const id = btn.getAttribute("data-id");
    incrementDownloadCount(id);
    openPreviewModal(id);
  }));
  DOM.papersGrid.querySelectorAll(".btn-download-direct").forEach((btn) => btn.addEventListener("click", () => {
    incrementDownloadCount(btn.getAttribute("data-id"));
  }));
  DOM.papersGrid.querySelectorAll(".btn-share-card").forEach((btn) => btn.addEventListener("click", (e) => {
    e.stopPropagation();
    copyPaperShareLink(btn.getAttribute("data-id"));
  }));
  DOM.papersGrid.querySelectorAll(".btn-suggest-correction").forEach((btn) => btn.addEventListener("click", (e) => {
    e.stopPropagation();
    Admin.openCorrectionModal(btn.getAttribute("data-id"));
  }));
  DOM.papersGrid.querySelectorAll(".btn-open-comments").forEach((btn) => btn.addEventListener("click", (e) => {
    e.stopPropagation();
    Admin.openCommentsModal(btn.getAttribute("data-id"));
  }));
}

export function handleFilterChange() {
  appState.activeFilters.search = DOM.searchInput.value.trim();
  appState.activeFilters.dept = (document.getElementById("deptStripSelect") || {}).value || "";
  appState.activeFilters.year = DOM.yearFilter.value;
  appState.activeFilters.semester = DOM.semesterFilter.value;
  appState.activeFilters.examType = DOM.examFilter.value;
  appState.activeFilters.sortBy = DOM.sortSelect.value;
  appState.pagination.page = 1;
  const hasFilter = appState.activeFilters.search || appState.activeFilters.dept || appState.activeFilters.year || appState.activeFilters.semester || appState.activeFilters.examType;
  const clearBtn = document.getElementById("resetFiltersBtn");
  if (clearBtn) clearBtn.style.display = hasFilter ? "flex" : "none";
  renderPapersGrid();
}

export function resetFilters() {
  DOM.searchInput.value = "";
  DOM.yearFilter.value = "";
  DOM.semesterFilter.value = "";
  DOM.examFilter.value = "";
  DOM.sortSelect.value = "newest";
  const deptStrip = document.getElementById("deptStripSelect");
  if (deptStrip) deptStrip.value = "";
  appState.activeFilters = { search: "", dept: "", year: "", semester: "", examType: "", sortBy: "newest" };
  const clearBtn = document.getElementById("resetFiltersBtn");
  if (clearBtn) clearBtn.style.display = "none";
  document.querySelectorAll("#deptFilterBar .dept-pill").forEach(p => p.classList.remove("active"));
  const allPill = document.querySelector("#deptFilterBar .dept-pill[data-dept='']");
  if (allPill) allPill.classList.add("active");
  renderPapersGrid();
}

export function scrollDepartmentFilters(direction) {
  const scrollAmount = Math.max(DOM.deptFilterBar.clientWidth * 0.8, 180);
  DOM.deptFilterBar.scrollBy({ left: direction * scrollAmount, behavior: "smooth" });
}

export function updateDepartmentScrollButtons() {
  const maxScroll = DOM.deptFilterBar.scrollWidth - DOM.deptFilterBar.clientWidth;
  DOM.deptScrollLeft.disabled = DOM.deptFilterBar.scrollLeft <= 0;
  DOM.deptScrollRight.disabled = DOM.deptFilterBar.scrollLeft >= maxScroll - 1;
}

export function renderPagination() {
  const pag = appState.pagination;
  if (pag.pages <= 1) {
    DOM.paginationContainer.style.display = "none";
    return;
  }
  DOM.paginationContainer.style.display = "flex";
  DOM.paginationInfo.textContent = `Page ${pag.page} of ${pag.pages}`;
  DOM.prevPageBtn.disabled = pag.page <= 1;
  DOM.nextPageBtn.disabled = pag.page >= pag.pages;
}

export function handlePageChange(direction) {
  const pag = appState.pagination;
  const targetPage = pag.page + direction;
  if (targetPage >= 1 && targetPage <= pag.pages) {
    pag.page = targetPage;
    renderPapersGrid();
    const targetY = DOM.papersCount.getBoundingClientRect().top + window.scrollY - 80;
    window.scrollTo({ top: targetY, behavior: "smooth" });
  }
}

export async function incrementDownloadCount(id) {
  try {
    const res = await fetch(`/api/papers/download/${id}`, { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      const paper = appState.papers.find(p => p.id === id);
      if (paper) {
        paper.downloads = data.downloads;
        const card = DOM.papersGrid.querySelector(`.paper-card[data-id="${id}"]`);
        if (card) {
          const dlText = card.querySelector('[title="Downloads"] span');
          if (dlText) dlText.textContent = data.downloads;
        }
      }
    }
  } catch (err) {
    console.error("Failed to increment download count:", err);
  }
}
