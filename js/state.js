// Extracted application state
export const appState = {
  currentUser: null,
  googleUser: null,
  publicAccess: false,
  papers: [],
  pendingPapers: [],
  _adminApproved: [],
  activeFilters: {
    search: "",
    dept: "",
    year: "",
    semester: "",
    examType: "",
    sortBy: "newest"
  },
  currentView: "archive",
  selectedFile: null,
  pagination: {
    page: 1,
    limit: 12,
    total: 0,
    pages: 1
  },
  selectedPendingIds: [],
  selectedApprovedIds: []
};
