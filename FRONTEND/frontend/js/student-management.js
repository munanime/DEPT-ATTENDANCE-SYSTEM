const API_URL = API_ORIGIN + "/api";
const token = sessionStorage.getItem("attendanceToken");
let currentUser = null;
try { currentUser = JSON.parse(sessionStorage.getItem("attendanceUser") || "null"); } catch (_) {}

const $ = id => document.getElementById(id);
const messageBox = $("pageMessage");
let departmentMap = {};
let studentsCache = [];
let searchTimer;

if (!token || !currentUser || currentUser.role !== "admin") {
    sessionStorage.removeItem("attendanceToken");
    sessionStorage.removeItem("attendanceUser");
    window.location.href = "login.html";
}

$("adminDisplayName").textContent = currentUser?.profile?.full_name || "Administrator";

function showMessage(text, error = false) {
    messageBox.textContent = text;
    messageBox.classList.toggle("error", error);
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

async function api(path, options = {}) {
    const response = await fetch(`${API_URL}${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${token}`,
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...(options.headers || {})
        }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) throw new Error(data.message || `Request failed (${response.status}).`);
    return data;
}

async function loadStudents() {
    showMessage("Loading students…");
    const params = new URLSearchParams();
    if ($("searchInput").value.trim()) params.set("search", $("searchInput").value.trim());
    if ($("departmentFilter").value) params.set("department_id", $("departmentFilter").value);
    if ($("statusFilter").value) params.set("status", $("statusFilter").value);
    try {
        const data = await api(`/admin/students?${params.toString()}`);
        studentsCache = data.students || [];
        if (data.departments?.length && Object.keys(departmentMap).length === 0) {
            departmentMap = Object.fromEntries(data.departments.map(d => [d.id, d.department_name || d.name || "Department"]));
            const options = data.departments.map(d => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.department_name || d.name || "Department")}</option>`).join("");
            $("departmentFilter").insertAdjacentHTML("beforeend", options);
            $("departmentId").insertAdjacentHTML("beforeend", options);
        }
        renderStudents();
        showMessage(`${studentsCache.length} student account(s) found.`);
    } catch (error) {
        console.error(error);
        showMessage(error.message, true);
        $("studentsTable").innerHTML = `<tr><td colspan="5">Unable to load students.</td></tr>`;
    }
}

function renderStudents() {
    $("studentsTable").innerHTML = studentsCache.length ? studentsCache.map(student => {
        const active = student.is_active !== false;
        const department = departmentMap[student.department_id] || "—";
        return `<tr>
            <td><span class="student-name">${escapeHtml(student.full_name || "Unnamed student")}</span></td>
            <td>${escapeHtml(student.matric_number || "—")}</td>
            <td>${escapeHtml(department)}</td>
            <td><span class="status-pill ${active ? "status-active" : "status-inactive"}">${active ? "Active" : "Deactivated"}</span></td>
            <td><div class="action-group">
                <button class="small-button edit-button" data-action="edit" data-id="${escapeHtml(student.id)}">Edit</button>
                <button class="small-button reset-button" data-action="reset-password" data-id="${escapeHtml(student.id)}">Reset password</button>
                <button class="small-button ${active ? "deactivate-button" : "activate-button"}" data-action="toggle" data-id="${escapeHtml(student.id)}">${active ? "Deactivate" : "Reactivate"}</button>
            </div></td>
        </tr>`;
    }).join("") : `<tr><td colspan="5">No students match your search.</td></tr>`;
}

function openModal(student = null) {
    $("studentForm").reset();
    $("studentId").value = student?.id || "";
    $("modalTitle").textContent = student ? "Edit student" : "Register student";
    $("saveButton").textContent = student ? "Save changes" : "Register student";
    $("fullName").value = student?.full_name || "";
    $("email").value = student?.email || "";
    $("matricNumber").value = student?.matric_number || "";
    $("departmentId").value = student?.department_id || "";
    $("passwordField").classList.toggle("hidden", Boolean(student));
    $("password").required = !student;
    $("studentModal").classList.remove("hidden");
}

function closeModal() { $("studentModal").classList.add("hidden"); }

$("studentForm").addEventListener("submit", async event => {
    event.preventDefault();
    const id = $("studentId").value;
    const payload = {
        full_name: $("fullName").value.trim(),
        email: $("email").value.trim(),
        matric_number: $("matricNumber").value.trim(),
        department_id: $("departmentId").value
    };
    if (!id) payload.password = $("password").value;
    $("saveButton").disabled = true;
    try {
        await api(id ? `/admin/students/${encodeURIComponent(id)}` : "/admin/students", {
            method: id ? "PUT" : "POST", body: JSON.stringify(payload)
        });
        closeModal();
        showMessage(id ? "Student details updated." : "Student registered successfully.");
        await loadStudents();
    } catch (error) { showMessage(error.message, true); }
    finally { $("saveButton").disabled = false; }
});

$("studentsTable").addEventListener("click", async event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const student = studentsCache.find(item => item.id === button.dataset.id);
    if (!student) return;
    if (button.dataset.action === "edit") return openModal(student);

    if (button.dataset.action === "reset-password") {
        const matricNumber = String(student.matric_number || "").trim();
        if (!matricNumber) {
            showMessage("This student has no matriculation number. Update the record before resetting the password.", true);
            return;
        }
        const confirmed = window.confirm(
            `Reset ${student.full_name}'s password?\n\nTheir temporary password will be their matriculation number (${matricNumber}). They must choose a new password at their next login.`
        );
        if (!confirmed) return;

        button.disabled = true;
        try {
            const data = await api(`/admin/students/${encodeURIComponent(student.id)}/reset-password`, {
                method: "POST"
            });
            showMessage(data.message || `Password reset successfully for ${student.full_name}.`);
            await loadStudents();
        } catch (error) {
            showMessage(error.message, true);
            button.disabled = false;
        }
        return;
    }

    const nextActive = student.is_active === false;
    const action = nextActive ? "reactivate" : "deactivate";
    const warning = nextActive
        ? `Reactivate ${student.full_name}? They will be able to access their account again.`
        : `Deactivate ${student.full_name}? They will lose student access, but their attendance history will be preserved.`;
    if (!window.confirm(warning)) return;
    button.disabled = true;
    try {
        const data = await api(`/admin/students/${encodeURIComponent(student.id)}/status`, {
            method: "PATCH", body: JSON.stringify({ is_active: nextActive })
        });
        showMessage(data.message);
        await loadStudents();
    } catch (error) { showMessage(error.message, true); button.disabled = false; }
});

$("showRegisterButton").addEventListener("click", () => openModal());
$("closeModalButton").addEventListener("click", closeModal);
$("cancelButton").addEventListener("click", closeModal);
$("studentModal").addEventListener("click", event => { if (event.target === $("studentModal")) closeModal(); });
$("refreshButton").addEventListener("click", loadStudents);
$("departmentFilter").addEventListener("change", loadStudents);
$("statusFilter").addEventListener("change", loadStudents);
$("searchInput").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(loadStudents, 300); });
$("logoutButton").addEventListener("click", () => {
    sessionStorage.removeItem("attendanceToken");
    sessionStorage.removeItem("attendanceUser");
    window.location.href = "login.html";
});

loadStudents();
