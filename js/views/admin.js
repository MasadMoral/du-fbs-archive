import { appState } from '../state.js';
import { DOM } from '../dom.js';
import { formatBytes, formatDate, showToast, escapeHtml } from '../utils.js';
import { getAuthHeaders, getPaperFileUrl, getCurrentUser } from '../api.js';
import * as Auth from '../auth.js';
import * as Archive from './archive.js';

// Admin-specific helpers (moved from app.js)
export function updateBulkActionsPanel(type) {
  if (type === "pending") {
    const bar = DOM.pendingBulkActions;
    const selected = appState.selectedPendingIds;
    if (selected.length > 0) {
      bar.style.display = "flex";
      bar.querySelector(".selected-count").textContent = selected.length;
    } else {
      bar.style.display = "none";
    }
    DOM.selectAllPending.checked = appState.pendingPapers.length > 0 && selected.length === appState.pendingPapers.length;
  } else if (type === "approved") {
    const bar = DOM.approvedBulkActions;
    const selected = appState.selectedApprovedIds;
    const allCbs = DOM.adminApprovedTableBody.querySelectorAll(".approved-row-checkbox");
    const visibleIds = Array.from(allCbs).map(cb => cb.getAttribute("data-id"));
    
    if (selected.length > 0) {
      bar.style.display = "flex";
      bar.querySelector(".selected-count").textContent = selected.length;
    } else {
      bar.style.display = "none";
    }
    DOM.selectAllApproved.checked = visibleIds.length > 0 && visibleIds.every(id => selected.includes(id));
  }
}

// Render pending table
export function renderPendingTable() {
  const tbody = DOM.pendingTableBody;
  
  if (appState.pendingPapers.length === 0) {
    tbody.innerHTML = "";
    DOM.pendingEmptyState.style.display = "flex";
    DOM.pendingBulkActions.style.display = "none";
    DOM.selectAllPending.checked = false;
    return;
  }

  DOM.pendingEmptyState.style.display = "none";
  const esc = escapeHtml;
  tbody.innerHTML = appState.pendingPapers.map((paper) => {
    const isChecked = appState.selectedPendingIds.includes(paper.id);
    const isLfreq = paper.type === "large_file_request";

    if (isLfreq) {
      return `
        <tr class="lfreq-row">
          <td style="text-align: left; vertical-align: middle;">
            <input type="checkbox" class="pending-row-checkbox admin-checkbox" data-id="${esc(paper.id)}" ${isChecked ? 'checked' : ''}>
          </td>
          <td>
            <div class="meta-col">
              <span class="meta-col-title"><i class="fa-solid fa-file-circle-exclamation" style="color:#f59e0b;margin-right:0.3rem;"></i>${esc(paper.fileName) || 'Unknown file'}</span>
              <div class="table-badge-row">
                <span class="badge-lfreq"><i class="fa-solid fa-triangle-exclamation"></i> Large File Request</span>
                ${paper.courseCode ? `<span class="badge badge-exam">${esc(paper.courseCode)}</span>` : ''}
              </div>
            </div>
          </td>
          <td>
            <div class="meta-col">
              <span>${esc(paper.subject) || '—'}</span>
              <span class="meta-col-sub">${esc(paper.courseTitle) || '—'}</span>
            </div>
          </td>
          <td>
            <div class="meta-col">
              <span>${esc(paper.contactInfo) || 'No contact'}</span>
              <span class="meta-col-sub">${formatDate(paper.createdAt)}</span>
              ${paper.notes ? `<span class="meta-col-sub" title="${esc(paper.notes)}">Notes: ${esc(paper.notes.substring(0, 40))}${paper.notes.length > 40 ? '…' : ''}</span>` : ''}
            </div>
          </td>
          <td>
            <div class="table-actions">
              <span style="font-size:0.72rem; color:var(--text-muted); flex:1;">${formatBytes(paper.fileSize || 0)}</span>
              <button class="btn btn-danger btn-action-icon btn-reject" data-id="${esc(paper.id)}" title="Dismiss request">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    }

    return `
      <tr>
        <td style="text-align: left; vertical-align: middle;">
          <input type="checkbox" class="pending-row-checkbox admin-checkbox" data-id="${esc(paper.id)}" ${isChecked ? 'checked' : ''}>
        </td>
        <td>
          <div class="meta-col">
            <span class="meta-col-title">${esc(paper.courseCode)} - ${esc(paper.courseTitle)}</span>
            <div class="table-badge-row">
              <span class="badge badge-exam">${esc(paper.examType)}</span>
              <span class="badge badge-status pending">Pending</span>
            </div>
          </div>
        </td>
        <td>
          <div class="meta-col">
            <span>${esc(paper.subject)}</span>
            <span class="meta-col-sub">${esc(paper.semester)} Semester, ${esc(paper.year)}</span>
          </div>
        </td>
        <td>
          <div class="meta-col">
            <span>${esc(paper.uploaderName) || "Anonymous"}</span>
            <span class="meta-col-sub">${formatDate(paper.createdAt)}</span>
          </div>
        </td>
        <td>
          <div class="table-actions">
            <a href="${getPaperFileUrl(paper)}" target="_blank" class="btn btn-secondary btn-action-icon" title="View File">
              <i class="fa-solid fa-eye"></i>
            </a>
            <button class="btn btn-success btn-action-icon btn-approve" data-id="${esc(paper.id)}" title="Approve">
              <i class="fa-solid fa-check"></i>
            </button>
            <button class="btn btn-danger btn-action-icon btn-reject" data-id="${esc(paper.id)}" title="Reject">
              <i class="fa-solid fa-trash-can"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join("");

  // Bind checkboxes
  tbody.querySelectorAll(".pending-row-checkbox").forEach(cb => {
    cb.addEventListener("change", (e) => {
      const id = cb.getAttribute("data-id");
      if (cb.checked) {
        if (!appState.selectedPendingIds.includes(id)) appState.selectedPendingIds.push(id);
      } else {
        appState.selectedPendingIds = appState.selectedPendingIds.filter(x => x !== id);
      }
      updateBulkActionsPanel("pending");
    });
  });

  // Bind pending click elements
  tbody.querySelectorAll(".btn-approve").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const id = e.currentTarget.getAttribute("data-id");
      if (confirm("Are you sure you want to approve this question paper? It will immediately appear in the public archive.")) {
        await handleApprove(id);
      }
    });
  });

  tbody.querySelectorAll(".btn-reject").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const id = e.currentTarget.getAttribute("data-id");
      if (confirm("Are you sure you want to reject and permanently delete this submission? This cannot be undone.")) {
        await handleReject(id);
      }
    });
  });
  
  updateBulkActionsPanel("pending");
}

export function renderApprovedAdminTable(allApproved) {
  const tbody = DOM.adminApprovedTableBody;
  const searchVal = DOM.adminApprovedSearch.value.trim().toLowerCase();
  
  const filtered = allApproved.filter((p) => {
    return !searchVal || 
      p.courseCode.toLowerCase().includes(searchVal) ||
      p.courseTitle.toLowerCase().includes(searchVal) ||
      p.subject.toLowerCase().includes(searchVal);
  });

  // Sort: papers with correction reports first (most reports first), then newest
  filtered.sort((a, b) => {
    const aSug = (a.suggestions || []).length;
    const bSug = (b.suggestions || []).length;
    if (bSug !== aSug) return bSug - aSug; // more reports → top
    // secondary: newest submission first
    return new Date(b.createdAt) - new Date(a.createdAt);
  });

  // Clear selections that are no longer visible in list filter
  const visibleIds = filtered.map(x => x.id);
  appState.selectedApprovedIds = appState.selectedApprovedIds.filter(id => visibleIds.includes(id));

  if (filtered.length === 0) {
    tbody.innerHTML = "";
    DOM.approvedAdminEmptyState.style.display = "flex";
    DOM.approvedBulkActions.style.display = "none";
    DOM.selectAllApproved.checked = false;
    return;
  }

  DOM.approvedAdminEmptyState.style.display = "none";
  tbody.innerHTML = filtered.map((paper) => {
    const isChecked = appState.selectedApprovedIds.includes(paper.id);
    
    // Correction Suggestions indicator
    const sugCount = (paper.suggestions || []).length;
    const esc = escapeHtml;
    const badgeHtml = sugCount > 0 ? `<span class="corrections-badge btn-view-corrections" data-id="${esc(paper.id)}"><i class="fa-solid fa-triangle-exclamation"></i> ${sugCount} reports</span>` : "";

    return `
      <tr>
        <td style="text-align: left; vertical-align: middle;">
          <input type="checkbox" class="approved-row-checkbox admin-checkbox" data-id="${esc(paper.id)}" ${isChecked ? 'checked' : ''}>
        </td>
        <td>
          <div class="meta-col">
            <span class="meta-col-title">${esc(paper.courseCode)} - ${esc(paper.courseTitle)}</span>
            <div class="table-badge-row">
              <span class="badge badge-exam">${esc(paper.examType)}</span>
              <span class="badge badge-status approved">Approved</span>
              ${badgeHtml}
            </div>
          </div>
        </td>
        <td>
          <div class="meta-col">
            <span>${esc(paper.subject)}</span>
            <span class="meta-col-sub">${esc(paper.semester)} Semester, ${esc(paper.year)}</span>
          </div>
        </td>
        <td>
          <div class="meta-col">
            <span>${formatDate(paper.createdAt)}</span>
            <span class="meta-col-sub">by ${esc(paper.uploaderName) || "Anonymous"}</span>
          </div>
        </td>
        <td>
          <div class="table-actions">
            <a href="${getPaperFileUrl(paper)}" target="_blank" class="btn btn-secondary btn-action-icon" title="View File">
              <i class="fa-solid fa-eye"></i>
            </a>
            <button class="btn btn-secondary btn-action-icon btn-edit-approved" data-id="${esc(paper.id)}" title="Edit details">
              <i class="fa-solid fa-pen-to-square"></i>
            </button>
            <button class="btn btn-danger btn-action-icon btn-remove-approved" data-id="${esc(paper.id)}" title="Remove paper">
              <i class="fa-solid fa-trash-can"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join("");

  // Bind checkboxes
  tbody.querySelectorAll(".approved-row-checkbox").forEach(cb => {
    cb.addEventListener("change", (e) => {
      const id = cb.getAttribute("data-id");
      if (cb.checked) {
        if (!appState.selectedApprovedIds.includes(id)) appState.selectedApprovedIds.push(id);
      } else {
        appState.selectedApprovedIds = appState.selectedApprovedIds.filter(x => x !== id);
      }
      updateBulkActionsPanel("approved");
    });
  });

  // Bind view corrections trigger click
  tbody.querySelectorAll(".btn-view-corrections").forEach((badge) => {
    badge.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = badge.getAttribute("data-id");
      openViewCorrectionsModal(id);
    });
  });

  // Bind edit details click
  tbody.querySelectorAll(".btn-edit-approved").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      const id = btn.getAttribute("data-id");
      openEditModal(id);
    });
  });

  // Bind remove item click
  tbody.querySelectorAll(".btn-remove-approved").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const id = e.currentTarget.getAttribute("data-id");
      if (confirm("Are you sure you want to remove this paper from the database? It will delete the record and its file.")) {
        await handleReject(id);
      }
    });
  });
  
  updateBulkActionsPanel("approved");
}

export async function handleApprove(id) {
  try {
    const headers = getAuthHeaders();
    const res = await fetch(`/api/admin/approve/${id}`, {
      method: "POST",
      headers
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "Failed to approve paper.");
    }
    showToast("Paper approved and published to public archive!", "success");
    await loadAdminDashboardData();
  } catch (error) {
    showToast("Approval failed: " + error.message, "error");
  }
}

export async function handleReject(id) {
  try {
    const headers = getAuthHeaders();
    const res = await fetch(`/api/admin/delete/${id}`, {
      method: "DELETE",
      headers
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "Failed to delete paper.");
    }
    showToast("Paper has been permanently deleted.", "info");
    await loadAdminDashboardData();
  } catch (error) {
    showToast("Deletion failed: " + error.message, "error");
  }
}

export function findPaperById(id) {
  return appState.papers.find(p => p.id === id)
    || appState.pendingPapers.find(p => p.id === id)
    || appState._adminApproved && appState._adminApproved.find(p => p.id === id);
}

export function openEditModal(id) {
  const paper = findPaperById(id);
  if (!paper) return;
  
  DOM.editPaperId.value = paper.id;
  DOM.editSubject.value = paper.subject;
  DOM.editYear.value = paper.year;
  DOM.editCourseCode.value = paper.courseCode;
  DOM.editCourseTitle.value = paper.courseTitle;
  DOM.editSemester.value = paper.semester;
  DOM.editExamType.value = paper.examType;
  
  DOM.editModal.classList.add("active");
  document.body.style.overflow = "hidden";
}

export function closeEditModal() {
  DOM.editModal.classList.remove("active");
  DOM.editPaperForm.reset();
  document.body.style.overflow = "";
}

export async function handleSaveEdit() {
  if (!DOM.editPaperForm.checkValidity()) {
    DOM.editPaperForm.reportValidity();
    return;
  }
  
  const id = DOM.editPaperId.value;
  const payload = {
    subject: DOM.editSubject.value,
    year: DOM.editYear.value,
    courseCode: DOM.editCourseCode.value,
    courseTitle: DOM.editCourseTitle.value,
    semester: DOM.editSemester.value,
    examType: DOM.editExamType.value
  };
  
  try {
    const headers = {
      ...getAuthHeaders(),
      "Content-Type": "application/json"
    };
    const res = await fetch(`/api/admin/edit/${id}`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "Failed to save edits.");
    }
    showToast("Paper metadata updated successfully!", "success");
    closeEditModal();
    await loadAdminDashboardData();
  } catch (err) {
    showToast(err.message, "error");
  }
}

export function openCorrectionModal(id) {
  DOM.correctionPaperId.value = id;
  const user = appState.googleUser || {};
  if (DOM.correctionReporterName) DOM.correctionReporterName.value = user.name || "";
  if (DOM.correctionReporterEmail) DOM.correctionReporterEmail.value = user.email || "";
  DOM.correctionModal.classList.add("active");
  document.body.style.overflow = "hidden";
}

export function closeCorrectionModal() {
  DOM.correctionModal.classList.remove("active");
  DOM.correctionForm.reset();
  document.body.style.overflow = "";
}

export async function handleCorrectionSubmit() {
  if (!DOM.correctionForm.checkValidity()) {
    DOM.correctionForm.reportValidity();
    return;
  }
  
  const id = DOM.correctionPaperId.value;
  const text = DOM.correctionText.value.trim();
  const reporterName = (DOM.correctionReporterName ? DOM.correctionReporterName.value.trim() : "") || "Anonymous";
  const reporterEmail = DOM.correctionReporterEmail ? DOM.correctionReporterEmail.value.trim() : "";
  
  try {
    const res = await fetch(`/api/papers/suggest-correction/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        correctionText: text,
        reporterName: reporterName,
        reporterEmail: reporterEmail
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "Failed to submit report.");
    }
    showToast("Correction suggestion submitted successfully! Thanks for helping.", "success");
    closeCorrectionModal();
  } catch (err) {
    showToast(err.message, "error");
  }
}

let _currentCommentPaperId = null;
let _currentCommentsList = [];

export async function openCommentsModal(paperId) {
  const paper = findPaperById(paperId);
  if (!paper) return;
  _currentCommentPaperId = paperId;

  if (DOM.commentsModalTitle) {
    DOM.commentsModalTitle.textContent = `${paper.courseCode} — Comments`;
  }

  const canComment = appState.googleUser && appState.googleUser.email;
  if (DOM.commentsCompose) {
    DOM.commentsCompose.style.display = canComment ? "" : "none";
  }

  DOM.commentsModal.classList.add("active");
  document.body.style.overflow = "hidden";
  DOM.commentsBody.innerHTML = `<div class="comments-empty"><i class="fa-solid fa-spinner fa-spin"></i><p>Loading comments…</p></div>`;

  try {
    const res = await fetch(`/api/papers/${paperId}/comments`);
    if (!res.ok) throw new Error("Failed to load comments.");
    _currentCommentsList = await res.json();
    renderCommentsInModal();
  } catch (err) {
    DOM.commentsBody.innerHTML = `<div class="comments-empty"><i class="fa-solid fa-circle-exclamation"></i><p></p></div>`;
    DOM.commentsBody.querySelector("p").textContent = err.message;
  }
}

export function closeCommentsModal() {
  DOM.commentsModal.classList.remove("active");
  document.body.style.overflow = "";
  DOM.commentsBody.innerHTML = "";
  if (DOM.commentTextarea) DOM.commentTextarea.value = "";
  if (DOM.commentCharCount) DOM.commentCharCount.textContent = "0 / 1000";
  _currentCommentPaperId = null;
  _currentCommentsList = [];
}

export function renderCommentsInModal() {
  if (!DOM.commentsBody) return;
  const isAdmin = !!(appState.currentUser && appState.currentUser.role === "admin");

  if (_currentCommentsList.length === 0) {
    DOM.commentsBody.innerHTML = `
      <div class="comments-empty">
        <i class="fa-regular fa-comments"></i>
        <p>No comments yet. Be the first to say something!</p>
      </div>`;
    return;
  }

  const esc = escapeHtml;
  DOM.commentsBody.innerHTML = _currentCommentsList.map(c => {
    const safePic = esc(c.authorPicture);
    const avatarHtml = c.authorPicture
      ? `<img class="comment-avatar" src="${safePic}" alt="" loading="lazy">`
      : `<div class="comment-avatar-placeholder">${esc((c.authorName || c.authorEmail || "?")[0]).toUpperCase()}</div>`;
    const deleteBtn = isAdmin
      ? `<button class="comment-delete-btn" data-comment-id="${esc(c.id)}" title="Delete comment"><i class="fa-solid fa-trash"></i></button>`
      : "";
    const safeEmail = esc(c.authorEmail || "");
    const emailHtml = c.authorEmail
      ? `<a class="comment-author-email" href="mailto:${safeEmail}">${safeEmail}</a>`
      : "";
    return `
      <div class="comment-item" data-comment-id="${esc(c.id)}">
        ${avatarHtml}
        <div class="comment-content">
          <div class="comment-author-row">
            <span class="comment-author-name">${esc(c.authorName) || "Anonymous"}</span>
            ${emailHtml}
            <span class="comment-time">${formatDate(c.createdAt)}</span>
          </div>
          <div class="comment-text">${esc(c.text)}</div>
        </div>
        ${deleteBtn}
      </div>`;
  }).join("");

  DOM.commentsBody.querySelectorAll(".comment-delete-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
      const cid = btn.getAttribute("data-comment-id");
      if (!confirm("Delete this comment?")) return;
      try {
        const res = await fetch(`/api/admin/papers/${_currentCommentPaperId}/comments/${cid}`, {
          method: "DELETE",
          headers: getAuthHeaders()
        });
        if (!res.ok) throw new Error("Failed to delete comment.");
        _currentCommentsList = _currentCommentsList.filter(c => c.id !== cid);
        const paper = findPaperById(_currentCommentPaperId);
        if (paper) paper.comments = _currentCommentsList;
        renderCommentsInModal();
        Archive.renderPapersGrid();
        showToast("Comment deleted.", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });
}

export async function submitComment() {
  if (!_currentCommentPaperId) return;
  const text = (DOM.commentTextarea.value || "").trim();
  if (!text) { showToast("Please write something first.", "info"); return; }

  const user = appState.googleUser || {};
  DOM.btnSubmitComment.disabled = true;
  try {
    const res = await fetch(`/api/papers/${_currentCommentPaperId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        authorName: user.name || "Anonymous",
        authorEmail: user.email || "",
        authorPicture: user.picture || ""
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "Failed to post comment.");
    }
    const data = await res.json();
    _currentCommentsList.push(data.comment);
    const paper = findPaperById(_currentCommentPaperId);
    if (paper) paper.comments = _currentCommentsList;
    DOM.commentTextarea.value = "";
    if (DOM.commentCharCount) DOM.commentCharCount.textContent = "0 / 1000";
    renderCommentsInModal();
    if (DOM.commentsBody) DOM.commentsBody.scrollTop = DOM.commentsBody.scrollHeight;
    Archive.renderPapersGrid();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    DOM.btnSubmitComment.disabled = false;
  }
}

let _allUsers = [];
let _usersFilter = "all";

export async function loadUsersTab() {
  try {
    const res = await fetch("/api/admin/users", { headers: getAuthHeaders() });
    if (!res.ok) throw new Error("Failed to load users.");
    _allUsers = await res.json();
    if (DOM.usersTabCount) DOM.usersTabCount.textContent = _allUsers.length;
    renderUsersTable();
  } catch (err) {
    showToast(err.message, "error");
  }
}

export function renderUsersTable() {
  const searchVal = (DOM.usersSearch ? DOM.usersSearch.value.trim().toLowerCase() : "");
  let filtered = _allUsers.filter(u => {
    const matchSearch = !searchVal ||
      (u.name || "").toLowerCase().includes(searchVal) ||
      (u.email || "").toLowerCase().includes(searchVal);
    const matchFilter = _usersFilter === "all" || (_usersFilter === "banned" && u.banned);
    return matchSearch && matchFilter;
  });

  filtered.sort((a, b) => {
    if (a.banned !== b.banned) return a.banned ? -1 : 1;
    return new Date(b.lastSeen) - new Date(a.lastSeen);
  });

  if (!DOM.usersTableBody) return;

  if (filtered.length === 0) {
    DOM.usersTableBody.innerHTML = "";
    if (DOM.usersEmptyState) DOM.usersEmptyState.style.display = "flex";
    return;
  }
  if (DOM.usersEmptyState) DOM.usersEmptyState.style.display = "none";

  const esc = escapeHtml;
  DOM.usersTableBody.innerHTML = filtered.map(u => {
    const safePic = esc(u.picture);
    const avatar = u.picture
      ? `<img src="${safePic}" alt="" style="width:34px;height:34px;border-radius:50%;object-fit:cover;border:2px solid var(--border);">`
      : `<span style="width:34px;height:34px;border-radius:50%;background:var(--primary);display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:1rem;color:#fff;">${esc((u.name||u.email||"?")[0]).toUpperCase()}</span>`;
    const statusBadge = u.banned
      ? `<span class="badge" style="background:rgba(239,68,68,0.15);color:#f87171;border:1px solid rgba(239,68,68,0.3);"><i class="fa-solid fa-ban" style="margin-right:0.25rem;"></i>Banned</span>`
      : `<span class="badge badge-status approved" style="font-size:0.7rem;"><i class="fa-solid fa-circle-check" style="margin-right:0.25rem;"></i>Active</span>`;
    const safeEmail = esc(u.email);
    const banBtn = u.banned
      ? `<button class="btn btn-secondary btn-action-icon btn-unban-user" data-email="${safeEmail}" title="Unban user" style="font-size:0.75rem;"><i class="fa-solid fa-lock-open"></i></button>`
      : `<button class="btn btn-danger btn-action-icon btn-ban-user" data-email="${safeEmail}" title="Ban user" style="font-size:0.75rem;"><i class="fa-solid fa-ban"></i></button>`;
    const bannedReason = u.banned && u.bannedReason
      ? `<div style="font-size:0.72rem;color:#f87171;margin-top:0.15rem;"><i class="fa-solid fa-circle-exclamation" style="margin-right:0.2rem;"></i>${esc(u.bannedReason)}</div>`
      : "";
    return `
      <tr class="${u.banned ? 'banned-user-row' : ''}">
        <td>
          <div style="display:flex;align-items:center;gap:0.6rem;">
            ${avatar}
            <span style="font-weight:600;">${esc(u.name) || "—"}</span>
          </div>
        </td>
        <td>
          <a href="mailto:${safeEmail}" style="color:var(--accent);font-size:0.85rem;">${safeEmail}</a>
          ${bannedReason}
        </td>
        <td style="font-size:0.82rem;color:var(--text-muted);">${formatDate(u.firstSeen)}</td>
        <td style="font-size:0.82rem;color:var(--text-muted);">${formatDate(u.lastSeen)}</td>
        <td>
          <div class="table-actions" style="justify-content:flex-end;">
            ${statusBadge}
            ${banBtn}
          </div>
        </td>
      </tr>
    `;
  }).join("");

  DOM.usersTableBody.querySelectorAll(".btn-ban-user").forEach(btn => {
    btn.addEventListener("click", () => handleBanUser(btn.getAttribute("data-email")));
  });
  DOM.usersTableBody.querySelectorAll(".btn-unban-user").forEach(btn => {
    btn.addEventListener("click", () => handleUnbanUser(btn.getAttribute("data-email")));
  });
}

export async function handleBanUser(email) {
  const reason = prompt(`Ban reason for ${email} (shown to the user):`, "Violation of platform policy.");
  if (reason === null) return; // cancelled
  try {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(email)}/ban`, {
      method: "POST",
      headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason.trim() || "Banned by administrator." })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to ban user.");
    showToast(`${email} has been banned.`, "success");
    log_admin_action_locally("BAN_USER", email);
    await loadUsersTab();
  } catch (err) {
    showToast(err.message, "error");
  }
}

export async function handleUnbanUser(email) {
  if (!confirm(`Unban ${email}? They will regain access to the archive.`)) return;
  try {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(email)}/unban`, {
      method: "POST",
      headers: getAuthHeaders()
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to unban user.");
    showToast(`${email} has been unbanned.`, "success");
    await loadUsersTab();
  } catch (err) {
    showToast(err.message, "error");
  }
}

export function log_admin_action_locally(action, target) {
  // No-op helper — actual logging is done server-side
}

export async function handleBulkApprove() {
  const ids = appState.selectedPendingIds.filter(id =>
    !appState.pendingPapers.find(p => p.id === id && p.type === "large_file_request")
  );
  if (ids.length === 0) {
    showToast("No regular pending papers selected to approve.", "info");
    return;
  }
  
  if (!confirm(`Are you sure you want to approve all ${ids.length} selected question papers?`)) return;
  
  try {
    const headers = {
      ...getAuthHeaders(),
      "Content-Type": "application/json"
    };
    const res = await fetch("/api/admin/bulk-approve", {
      method: "POST",
      headers,
      body: JSON.stringify({ ids })
    });
    if (!res.ok) throw new Error("Bulk approval request failed.");
    const data = await res.json();
    showToast(`Successfully approved ${data.count} papers!`, "success");
    appState.selectedPendingIds = [];
    await loadAdminDashboardData();
  } catch (err) {
    showToast(err.message, "error");
  }
}

export async function handleBulkReject() {
  const ids = appState.selectedPendingIds;
  if (ids.length === 0) return;
  
  if (!confirm(`Are you sure you want to reject and permanently delete all ${ids.length} selected papers? This action is irreversible.`)) return;
  
  try {
    const headers = {
      ...getAuthHeaders(),
      "Content-Type": "application/json"
    };
    const res = await fetch("/api/admin/bulk-delete", {
      method: "POST",
      headers,
      body: JSON.stringify({ ids })
    });
    if (!res.ok) throw new Error("Bulk rejection request failed.");
    const data = await res.json();
    showToast(`Successfully rejected and deleted ${data.deleted} papers!`, "success");
    appState.selectedPendingIds = [];
    await loadAdminDashboardData();
  } catch (err) {
    showToast(err.message, "error");
  }
}

export async function handleBulkDeleteApproved() {
  const ids = appState.selectedApprovedIds;
  if (ids.length === 0) return;
  
  if (!confirm(`Are you sure you want to permanently remove all ${ids.length} selected papers from the database? This will delete both records and files.`)) return;
  
  try {
    const headers = {
      ...getAuthHeaders(),
      "Content-Type": "application/json"
    };
    const res = await fetch("/api/admin/bulk-delete", {
      method: "POST",
      headers,
      body: JSON.stringify({ ids })
    });
    if (!res.ok) throw new Error("Bulk delete request failed.");
    const data = await res.json();
    showToast(`Successfully deleted ${data.deleted} approved papers!`, "success");
    appState.selectedApprovedIds = [];
    await loadAdminDashboardData();
  } catch (err) {
    showToast(err.message, "error");
  }
}

export function handleScroll() {
  if (window.scrollY > 300) {
    DOM.backToTopBtn.classList.add("show");
  } else {
    DOM.backToTopBtn.classList.remove("show");
  }
}

export async function handleAdminLogout() {
  localStorage.removeItem("admin_token");
  Auth.updateAdminTabVisibility(false);
  appState.currentUser = null;
}

// Placeholder: actual dashboard loader should be implemented here or imported if present in another module.
export async function loadAdminDashboardData() {
  // minimal safe implementation: fetch approved + pending lists
  try {
    const res1 = await fetch('/api/papers');
    const approved = res1.ok ? await res1.json() : [];
    appState._adminApproved = approved;
  } catch (e) { appState._adminApproved = []; }
  try {
    const res2 = await fetch('/api/admin/pending', { headers: getAuthHeaders() });
    const pending = res2.ok ? await res2.json() : [];
    appState.pendingPapers = pending;
  } catch (e) { appState.pendingPapers = []; }
  // Trigger UI updates
  Archive.renderPapersGrid();
  renderPendingTable();
  renderApprovedAdminTable(appState._adminApproved || []);
}

export function checkAdminAuthState() {
  const user = getCurrentUser();
  if (user) {
    appState.currentUser = user;
    if (DOM.adminDashboard) DOM.adminDashboard.style.display = "flex";
    if (DOM.adminLoginCard) DOM.adminLoginCard.style.display = "none";
    if (DOM.adminUserText) DOM.adminUserText.textContent = "Administrator";
    loadAdminDashboardData();
  } else {
    appState.currentUser = null;
    if (DOM.adminDashboard) DOM.adminDashboard.style.display = "none";
    if (DOM.adminLoginCard) DOM.adminLoginCard.style.display = "block";
  }
}

export function openViewCorrectionsModal(id) {
  const paper = findPaperById(id);
  if (!paper) return;

  const reports = paper.suggestions || [];
  const body = DOM.viewCorrectionsBody;

  if (reports.length === 0) {
    body.innerHTML = `<div class="comments-empty"><i class="fa-regular fa-circle-check"></i><p>No correction reports for this paper.</p></div>`;
    DOM.viewCorrectionsModal.classList.add("active");
    document.body.style.overflow = "hidden";
    return;
  }

  const esc = escapeHtml;
  body.innerHTML = reports.map(r => `
    <div class="correction-report-item" style="padding:0.75rem;border-bottom:1px solid var(--border);">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span style="font-weight:600;font-size:0.85rem;">${esc(r.reporterName) || "Anonymous"}</span>
        <span style="font-size:0.72rem;color:var(--text-muted);">${formatDate(r.createdAt)}</span>
      </div>
      <div style="margin:0.35rem 0 0.5rem;font-size:0.85rem;color:var(--text);">${esc(r.correctionText || r.text || "")}</div>
      <button class="btn btn-danger btn-action-icon btn-delete-report" data-paper-id="${esc(id)}" data-report-id="${esc(r.id)}" title="Dismiss report" style="font-size:0.72rem;padding:0.25rem 0.5rem;">
        <i class="fa-solid fa-check"></i> Dismiss
      </button>
    </div>
  `).join("");

  DOM.viewCorrectionsModal.classList.add("active");
  document.body.style.overflow = "hidden";
}

export function closeViewCorrectionsModal() {
  if (DOM.viewCorrectionsModal) {
    DOM.viewCorrectionsModal.classList.remove("active");
    DOM.viewCorrectionsBody.innerHTML = "";
    document.body.style.overflow = "";
  }
}

export async function handleDeleteReport(e) {
  const btn = e.target.closest(".btn-delete-report");
  if (!btn) return;

  const paperId = btn.getAttribute("data-paper-id");
  const reportId = btn.getAttribute("data-report-id");

  if (!confirm("Are you sure you want to delete this correction report?")) return;

  try {
    const res = await fetch(`/api/admin/dismiss-suggestion/${paperId}/${reportId}`, {
      method: "DELETE",
      headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error("Failed to delete report.");

    showToast("Report deleted successfully.", "success");

    const paper = findPaperById(paperId);
    if (paper && paper.suggestions) {
      paper.suggestions = paper.suggestions.filter(s => s.id !== reportId);
      openViewCorrectionsModal(paperId);

      fetch("/api/papers").then(r => {
        if (r.ok) return r.json();
        throw new Error();
      }).then(papers => {
        appState.papers = papers;
        renderApprovedAdminTable(papers);
      }).catch(() => {});
    }
  } catch (err) {
    showToast(err.message, "error");
  }
}

export async function loadAdminLogs() {
  const feed = document.getElementById("logsFeed");
  if (!feed) return;

  feed.innerHTML = "<div class='empty-state' style='margin-top:1rem;'><i class='fa-solid fa-spinner fa-spin empty-state-icon'></i><h3>Loading Logs...</h3></div>";

  try {
    const res = await fetch("/api/admin/logs", {
      headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error("Failed to load logs.");

    const logs = await res.json();
    if (logs.length === 0) {
      feed.innerHTML = "<div class='empty-state' style='margin-top:1rem;'><i class='fa-solid fa-receipt empty-state-icon'></i><h3>No Activity Recorded</h3><p>There are no administrator actions recorded in the activity log yet.</p></div>";
      return;
    }

    const esc = escapeHtml;
    feed.innerHTML = logs.map(log => {
      const actionClass = (log.action || "").toLowerCase();
      return `
        <div class="log-item">
          <div class="log-header-row">
            <div>
              <span class="log-action-badge ${actionClass}">${esc(log.action)}</span>
              <span style="margin-left: 0.5rem; font-weight: 600;">${esc(log.admin)}</span>
            </div>
            <div>
              <span>${formatDate(log.timestamp)} ${new Date(log.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
              <span style="margin-left: 0.5rem; opacity: 0.75;">(IP: ${esc(log.ip)})</span>
            </div>
          </div>
          <div class="log-details">${esc(log.details)}</div>
        </div>
      `;
    }).join("");
  } catch (err) {
    feed.innerHTML = `<div class='empty-state' style='margin-top:1rem;'><i class='fa-solid fa-circle-exclamation empty-state-icon' style='color:#ef4444;'></i><h3>Error Loading Logs</h3><p></p></div>`;
    feed.querySelector("p").textContent = err.message;
  }
}

export function setUsersFilter(filter) {
  _usersFilter = filter;
}
