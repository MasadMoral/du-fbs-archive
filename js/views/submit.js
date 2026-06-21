import { appState } from '../state.js';
import { DOM } from '../dom.js';
import { formatBytes, showToast } from '../utils.js';

export function openLargeFileModal(file) {
  DOM.largeFileNameInput.value = file.name;
  DOM.largeFileSizeInput.value = file.size;
  DOM.largeFileNameDisplay.textContent = file.name;
  DOM.largeFileSizeDisplay.textContent = formatBytes(file.size);
  if (DOM.submitSubject.value) DOM.largeFileSubject.value = DOM.submitSubject.value;
  if (DOM.submitCourseCode.value) DOM.largeFileCourseCode.value = DOM.submitCourseCode.value;
  if (DOM.submitCourseTitle.value) DOM.largeFileCourseTitle.value = DOM.submitCourseTitle.value;
  DOM.largeFileModal.classList.add("active");
  document.body.style.overflow = "hidden";
}

export function closeLargeFileModal() { DOM.largeFileModal.classList.remove("active"); DOM.largeFileForm.reset(); document.body.style.overflow = ""; }

export async function handleSendLargeFileRequest() {
  if (!DOM.largeFileForm.checkValidity()) { DOM.largeFileForm.reportValidity(); return; }
  const payload = { fileName: DOM.largeFileNameInput.value, fileSize: parseInt(DOM.largeFileSizeInput.value,10) || 0, subject: DOM.largeFileSubject.value, courseCode: DOM.largeFileCourseCode.value.trim().toUpperCase(), courseTitle: DOM.largeFileCourseTitle.value.trim(), contactInfo: DOM.largeFileContact.value.trim(), notes: DOM.largeFileNotes.value.trim() };
  try { DOM.btnSendLargeFileRequest.disabled = true; const res = await fetch("/api/request-large-file", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }); if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || "Failed to send request."); } showToast("Request sent! The admin will reach out to you shortly.", "success"); closeLargeFileModal(); } catch (err) { showToast(err.message, "error"); } finally { DOM.btnSendLargeFileRequest.disabled = false; }
}

export function setupDragAndDrop() {
  const dropzone = DOM.uploadDropzone; const fileInput = DOM.submitFileInput;
  ["dragenter","dragover"].forEach(eventName => dropzone.addEventListener(eventName, (e) => { e.preventDefault(); dropzone.classList.add("dragover"); }, false));
  ["dragleave","drop"].forEach(eventName => dropzone.addEventListener(eventName, (e) => { e.preventDefault(); dropzone.classList.remove("dragover"); }, false));
  dropzone.addEventListener("drop", (e) => { const dt = e.dataTransfer; const files = dt.files; if (files.length) handleFileSelected(files[0]); });
  fileInput.addEventListener("change", (e) => { if (e.target.files.length) handleFileSelected(e.target.files[0]); });
  DOM.btnRemoveFile.addEventListener("click", () => clearSelectedFile());
}

export function handleFileSelected(file) {
  if (file.size > 100 * 1024 * 1024) { openLargeFileModal(file); return; }
  appState.selectedFile = file; DOM.uploadDropzone.style.display = "none"; DOM.fileInfoPreview.style.display = "flex"; DOM.filePreviewName.textContent = file.name; DOM.filePreviewSize.textContent = formatBytes(file.size);
  const ext = file.name.split(".").pop().toLowerCase(); if (ext === "pdf") { DOM.filePreviewIcon.className = "fa-regular fa-file-pdf"; DOM.filePreviewIcon.style.color = "#ef4444"; } else if (["jpg","jpeg","png"].includes(ext)) { DOM.filePreviewIcon.className = "fa-regular fa-file-image"; DOM.filePreviewIcon.style.color = "#3b82f6"; } else { DOM.filePreviewIcon.className = "fa-regular fa-file-word"; DOM.filePreviewIcon.style.color = "#2563eb"; }
  DOM.submitFileInput.required = false;
}

export function clearSelectedFile() { appState.selectedFile = null; DOM.submitFileInput.value = ""; DOM.uploadDropzone.style.display = "flex"; DOM.fileInfoPreview.style.display = "none"; DOM.submitFileInput.required = true; }

export function showUploadAlert(msg, type) { DOM.formAlertMessage.textContent = msg; DOM.formAlertMessage.className = `form-alert ${type}`; DOM.formAlertMessage.style.display = "block"; }

let uploadMode = "single";
export function initMixedUploadMode() {
  function setMode(mode) { uploadMode = mode; const isMixed = mode === "mixed"; DOM.modeSingleBtn.classList.toggle("active", !isMixed); DOM.modeMixedBtn.classList.toggle("active", isMixed); DOM.mixedInfoBanner.style.display = isMixed ? "flex" : "none"; DOM.courseCodeGroup.style.display = isMixed ? "none" : ""; DOM.courseTitleGroup.style.display = isMixed ? "none" : ""; DOM.submitCourseCode.required = !isMixed; DOM.submitCourseTitle.required = !isMixed; DOM.semesterMixedOption.style.display = isMixed ? "" : "none"; DOM.examMixedOption.style.display = isMixed ? "" : "none"; if (isMixed) { DOM.submitSemester.value = "Mixed"; DOM.submitExamType.value = "Mixed"; DOM.dropzoneText.textContent = "Drag and drop your mixed PDF here, or click to browse"; DOM.dropzoneSubText.textContent = "Only PDF format accepted for Mixed uploads"; DOM.submitFileInput.accept = ".pdf"; } else { if (DOM.submitSemester.value === "Mixed") DOM.submitSemester.value = ""; if (DOM.submitExamType.value === "Mixed") DOM.submitExamType.value = ""; DOM.dropzoneText.textContent = "Drag and drop file here, or click to browse"; DOM.dropzoneSubText.textContent = "Accepted formats: PDF, DOC, DOCX, PNG, JPG, JPEG"; DOM.submitFileInput.accept = ".pdf,.doc,.docx,.png,.jpg,.jpeg"; } clearSelectedFile(); }
  DOM.modeSingleBtn.addEventListener("click", () => setMode("single")); DOM.modeMixedBtn.addEventListener("click", () => setMode("mixed"));
}

export async function handlePaperSubmission() {
  const isMixed = uploadMode === "mixed";
  if (!isMixed && !DOM.paperSubmitForm.checkValidity()) { DOM.paperSubmitForm.reportValidity(); return; }
  if (isMixed) { if (!DOM.submitSubject.value) { showUploadAlert("Please select your department.", "error"); return; } if (!DOM.submitYear.value) { showUploadAlert("Please select the exam year.", "error"); return; } }
  if (!appState.selectedFile) { showUploadAlert("Please upload a question paper file.", "error"); return; }
  DOM.submitBtn.disabled = true; DOM.submitProgressContainer.style.display = "block"; DOM.formAlertMessage.style.display = "none";
  const metadata = { uploaderName: DOM.submitUploader.value.trim() || "Anonymous Contributor", subject: DOM.submitSubject.value, year: DOM.submitYear.value, courseCode: isMixed ? "MIXED" : DOM.submitCourseCode.value.trim().toUpperCase(), courseTitle: isMixed ? "Mixed Question Papers" : DOM.submitCourseTitle.value.trim(), semester: isMixed ? "Mixed" : DOM.submitSemester.value, examType: isMixed ? "Mixed" : DOM.submitExamType.value, isMixed: isMixed ? "true" : "false" };
  const formData = new FormData(); formData.append("file", appState.selectedFile); for (const [key, value] of Object.entries(metadata)) formData.append(key, value);
  try { DOM.submitProgressBar.style.width = "50%"; DOM.submitProgressText.textContent = "Uploading..."; const res = await fetch("/api/submit", { method: "POST", body: formData }); if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || "Upload failed."); } DOM.submitProgressBar.style.width = "100%"; DOM.submitProgressText.textContent = "100%"; showUploadAlert(isMixed ? "Mixed PDF submitted! It will appear in the public archive once approved by the administrator." : "Submission successful! Your paper has been submitted to the queue and will appear publicly once approved by the administrator.", "success"); DOM.paperSubmitForm.reset(); clearSelectedFile(); } catch (error) { console.error("Submission failed:", error); showUploadAlert(`Failed to submit paper: ${error.message || error}`, "error"); } finally { DOM.submitBtn.disabled = false; DOM.submitProgressContainer.style.display = "none"; DOM.submitProgressBar.style.width = "0%"; DOM.submitProgressText.textContent = "0%"; }
}
