(() => {
  "use strict";
  const API_URL = API_ORIGIN + "/api";
  const token = sessionStorage.getItem("attendanceToken");
  let currentUser = null;
  try { currentUser = JSON.parse(sessionStorage.getItem("attendanceUser") || "null"); } catch (_) {}
  if (!token || !currentUser || !["admin", "lecturer"].includes(currentUser.role)) {
    sessionStorage.removeItem("attendanceToken");
    sessionStorage.removeItem("attendanceUser");
    window.location.href = "login.html";
    return;
  }
  const $ = id => document.getElementById(id);
  const message = $("pageMessage");
  let displayedStudents = [];
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function showMessage(text, type="info") { message.textContent = text; message.className = `cl-message${type === "error" ? " error" : type === "success" ? " success" : ""}`; }
  async function request(path, options={}) {
    const response = await fetch(`${API_URL}/class-lists${path}`, { ...options, headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) } });
    let data; try { data = await response.json(); } catch (_) { throw new Error("The server returned an invalid response."); }
    if (!response.ok || !data.success) throw new Error(data.message || "The request could not be completed.");
    return data;
  }
  function dateLabel(value) { if (!value) return "—"; const date = new Date(value); return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-NG", {day:"2-digit",month:"short",year:"numeric"}); }
  async function loadLists() {
    $("classListsBody").innerHTML = '<tr><td colspan="6" class="cl-empty">Loading class lists…</td></tr>';
    try {
      const level = $("levelFilter").value;
      const data = await request(level ? `/?academic_level=${encodeURIComponent(level)}` : "/");
      const lists = data.class_lists || [];
      $("classListsBody").innerHTML = lists.length ? lists.map(list => `<tr><td><strong>${escapeHtml(list.list_name)}</strong></td><td><span class="cl-level">${escapeHtml(list.academic_level)} Level</span></td><td>${escapeHtml(list.academic_year)}</td><td>${Number(list.total_students)||0}</td><td>${dateLabel(list.created_at)}</td><td><button class="cl-action cl-view" data-action="view" data-id="${escapeHtml(list.id)}">View register</button><button class="cl-action cl-delete" data-action="delete" data-id="${escapeHtml(list.id)}">Delete</button></td></tr>`).join("") : '<tr><td colspan="6" class="cl-empty">No class lists have been uploaded yet.</td></tr>';
      showMessage(`${lists.length} class list${lists.length === 1 ? "" : "s"} found.`);
    } catch (error) { $("classListsBody").innerHTML = `<tr><td colspan="6" class="cl-empty">${escapeHtml(error.message)}</td></tr>`; showMessage(error.message, "error"); }
  }
  async function viewList(id) {
    showMessage("Loading student register…");
    try {
      const data = await request(`/${encodeURIComponent(id)}`);
      displayedStudents = data.students || [];
      const list = data.class_list;
      $("studentPanelTitle").textContent = list.list_name;
      $("studentPanelSummary").textContent = `${list.academic_level} Level · ${list.academic_year} · ${displayedStudents.length} students`;
      $("studentSearch").value = "";
      renderStudents();
      $("studentPanel").hidden = false;
      $("studentPanel").scrollIntoView({behavior:"smooth",block:"start"});
      showMessage("Student register loaded.", "success");
    } catch (error) { showMessage(error.message, "error"); }
  }
  function renderStudents() {
    const term = $("studentSearch").value.trim().toLowerCase();
    const filtered = displayedStudents.filter(s => `${s.full_name||""} ${s.matric_number||""}`.toLowerCase().includes(term));
    $("studentCount").textContent = `${filtered.length} of ${displayedStudents.length} students`;
    $("studentsBody").innerHTML = filtered.length ? filtered.map((s,index) => `<tr><td>${index+1}</td><td>${escapeHtml(s.full_name)}</td><td>${escapeHtml(s.matric_number)}</td><td>${s.account_created === true ? '<span class="cl-level">Account created</span>' : s.account_created === false && s.profile_id ? '<span class="cl-level">Existing account</span>' : s.profile_id ? '<span class="cl-level">Account linked</span>' : '<span>Not activated</span>'}</td></tr>`).join("") : '<tr><td colspan="4" class="cl-empty">No matching students.</td></tr>';
  }
  $("uploadForm").addEventListener("submit", async event => {
    event.preventDefault();
    const file = $("classFile").files[0];
    if (!file) return showMessage("Choose a spreadsheet file first.", "error");
    const formData = new FormData();
    formData.append("file", file);
    formData.append("academic_level", $("academicLevel").value);
    formData.append("list_name", $("listName").value.trim());
    formData.append("academic_year", $("academicYear").value.trim());
    const button = $("uploadButton"); button.disabled = true; button.innerHTML = '<i class="bi bi-hourglass-split"></i> Uploading…';
    showMessage(`Uploading ${file.name}. Student accounts are being processed in small parallel batches; please keep this page open…`);
    try {
      const result = await request("/upload", {method:"POST", body:formData});
      const summary = result.summary || {};
      $("uploadForm").reset();
      await loadLists();
      showMessage(`${result.message} ${summary.total_students ?? 0} students processed; ${summary.newly_created_accounts ?? 0} new accounts created; ${summary.matched_existing_accounts ?? 0} existing accounts matched.`, "success");
    } catch (error) { showMessage(error.message, "error"); }
    finally { button.disabled = false; button.innerHTML = '<i class="bi bi-cloud-upload"></i> Upload class list'; }
  });
  $("classListsBody").addEventListener("click", async event => {
    const button = event.target.closest("button[data-action]"); if (!button) return;
    const id = button.dataset.id;
    if (button.dataset.action === "view") return viewList(id);
    if (button.dataset.action === "delete") {
      if (!window.confirm("Delete this class list and its register records? Course enrolments and attendance records will not be changed.")) return;
      button.disabled = true;
      try { await request(`/${encodeURIComponent(id)}`, {method:"DELETE"}); $("studentPanel").hidden = true; showMessage("Class list deleted.", "success"); await loadLists(); }
      catch (error) { button.disabled = false; showMessage(error.message, "error"); }
    }
  });
  $("levelFilter").addEventListener("change", loadLists);
  $("refreshLists").addEventListener("click", loadLists);
  $("studentSearch").addEventListener("input", renderStudents);
  $("closeStudents").addEventListener("click", () => { $("studentPanel").hidden = true; });
  const isAdmin = currentUser.role === "admin";
  const dashboard = isAdmin ? "admin-dashboard.html" : "lecturer-dashboard.html";
  $("dashboardLink").href = dashboard; $("backLink").href = dashboard;
  const profile = currentUser.profile || currentUser;
  $("staffName").textContent = profile.full_name || (isAdmin ? "Administrator" : "Lecturer");
  $("logoutButton").addEventListener("click", () => { sessionStorage.removeItem("attendanceToken"); sessionStorage.removeItem("attendanceUser"); window.location.href = "login.html"; });
  loadLists();
})();
