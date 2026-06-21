// Extracted utility functions
import { DOM } from './dom.js';

export function formatBytes(bytes, decimals = 2) {
  if (!bytes || bytes === 0) return "0 Bytes";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + " " + sizes[i];
}

export function formatDate(isoString) {
  if (!isoString) return "N/A";
  const date = new Date(isoString);
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

export function escapeHtml(str) {
  if (str == null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function debounce(func, delay = 300) {
  let timeout;
  return function(...args) {
    clearTimeout(timeout);
    timeout = setTimeout(() => func.apply(this, args), delay);
  };
}

export function showToast(message, type = "success") {
  if (!DOM.toastContainer) return;
  
  const toast = document.createElement("div");
  toast.className = `toast-item ${type}`;
  
  let iconClass = "fa-circle-check";
  if (type === "error") iconClass = "fa-circle-xmark";
  if (type === "info") iconClass = "fa-circle-info";
  
  toast.innerHTML = `\n    <i class="fa-solid ${iconClass} toast-icon"></i>\n    <div class="toast-content"></div>\n  `;
  toast.querySelector(".toast-content").textContent = message;
  
  DOM.toastContainer.appendChild(toast);
  
  // Clean up element after animation finishes
  setTimeout(() => {
    toast.remove();
  }, 4000);
}
