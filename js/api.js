import { appState } from './state.js';

// Lightweight API helpers
export function getAuthHeaders() {
  const token = localStorage.getItem("admin_token");
  return token ? { "Authorization": `Bearer ${token}` } : {};
}

export function getCurrentUser() {
  const token = localStorage.getItem("admin_token");
  if (token) return { role: "admin" };
  return null;
}

export function getPaperFileUrl(paper) {
  if (!paper) return '#';
  return `/uploads/${paper.storagePath || paper.fileName}`;
}
