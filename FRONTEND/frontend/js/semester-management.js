(() => {
    const API = "http://localhost:3000/api";
    const token = sessionStorage.getItem("attendanceToken");
    let user = null;
    try { user = JSON.parse(sessionStorage.getItem("attendanceUser") || "null"); } catch (_) {}
    if (!token || user?.role !== "admin") { window.location.href = "login.html"; return; }
    const message = document.getElementById("semesterMessage");
    const rows = document.getElementById("semesterRows");
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
    async function request(path, options={}) {
        const response = await fetch(`${API}${path}`, { ...options, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(options.headers || {}) } });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || "Request failed.");
        return data;
    }
    async function load() {
        try {
            const data = await request("/admin/semesters");
            rows.innerHTML = data.semesters.length ? data.semesters.map(s => `<tr><td>${esc(s.semester_name)}</td><td>${esc(s.academic_year)}</td><td>${esc(s.starts_on || "—")} – ${esc(s.ends_on || "—")}</td><td class="${s.is_active ? "semester-active" : ""}">${s.is_active ? "Active" : "Inactive"}</td><td><button class="semester-action" data-id="${esc(s.id)}" ${s.is_active ? "disabled" : ""}>${s.is_active ? "Currently active" : "Activate"}</button></td></tr>`).join("") : '<tr><td colspan="5">No semesters found.</td></tr>';
            rows.querySelectorAll("button[data-id]").forEach(button => button.addEventListener("click", async () => {
                button.disabled = true;
                try { await request(`/admin/semesters/${encodeURIComponent(button.dataset.id)}/activate`, { method: "PATCH" }); message.textContent = "Active semester updated."; await load(); }
                catch (error) { message.textContent = error.message; button.disabled = false; }
            }));
            message.textContent = "Semester list loaded.";
        } catch (error) { message.textContent = error.message; }
    }
    document.getElementById("semesterForm").addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const body = Object.fromEntries(new FormData(form).entries());
        if (!body.starts_on) body.starts_on = null;
        if (!body.ends_on) body.ends_on = null;
        try { await request("/admin/semesters", { method: "POST", body: JSON.stringify(body) }); form.reset(); message.textContent = "Semester created. Activate it when ready."; await load(); }
        catch (error) { message.textContent = error.message; }
    });
    document.getElementById("logoutButton").addEventListener("click", () => { sessionStorage.removeItem("attendanceToken"); sessionStorage.removeItem("attendanceUser"); window.location.href = "login.html"; });
    document.getElementById("adminName").textContent = user?.profile?.full_name || user?.full_name || "Administrator";
    load();
})();
