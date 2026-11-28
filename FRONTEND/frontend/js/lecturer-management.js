const API_URL = "http://localhost:3000/api";
const token = sessionStorage.getItem("attendanceToken");

let currentUser = null;
let lecturers = [];
let departments = [];
let courses = [];
let selectedLecturerForCourses = null;
let searchTimer = null;

try {
    currentUser = JSON.parse(sessionStorage.getItem("attendanceUser") || "null");
} catch (_) {
    currentUser = null;
}

const $ = id => document.getElementById(id);

if (!token || !currentUser || currentUser.role !== "admin") {
    sessionStorage.removeItem("attendanceToken");
    sessionStorage.removeItem("attendanceUser");
    window.location.href = "login.html";
}

$("adminDisplayName").textContent =
    currentUser?.profile?.full_name || "Administrator";

function showMessage(text, isError = false) {
    $("pageMessage").textContent = text;
    $("pageMessage").classList.toggle("error", isError);
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[character]));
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

    if (!response.ok || !data.success) {
        throw new Error(data.message || `Request failed (${response.status}).`);
    }

    return data;
}

function departmentName(id) {
    const department = departments.find(item => item.id === id);
    return department?.department_name || department?.name || "—";
}

function populateDepartmentOptions() {
    const options = departments.map(department => {
        const label = department.department_name || department.name || "Department";
        return `<option value="${escapeHtml(department.id)}">${escapeHtml(label)}</option>`;
    }).join("");

    $("departmentFilter").innerHTML =
        '<option value="">All departments</option>' + options;

    $("departmentId").innerHTML =
        '<option value="">Select department</option>' + options;
}

async function loadLecturers() {
    showMessage("Loading lecturer accounts…");

    try {
        const data = await api("/admin/lecturers");

        lecturers = data.lecturers || [];
        departments = data.departments || [];
        courses = data.courses || [];

        populateDepartmentOptions();
        renderLecturers();
        showMessage(`${lecturers.length} lecturer account(s) found.`);
    } catch (error) {
        console.error("Load lecturers error:", error);
        showMessage(error.message, true);
        $("lecturersTable").innerHTML =
            '<tr><td colspan="6">Unable to load lecturer accounts.</td></tr>';
    }
}

function getFilteredLecturers() {
    const search = $("searchInput").value.trim().toLowerCase();
    const departmentId = $("departmentFilter").value;
    const status = $("statusFilter").value;

    return lecturers.filter(lecturer => {
        const matchesSearch =
            !search ||
            (lecturer.full_name || "").toLowerCase().includes(search) ||
            (lecturer.email || "").toLowerCase().includes(search);

        const matchesDepartment =
            !departmentId || lecturer.department_id === departmentId;

        const active = lecturer.is_active !== false;
        const matchesStatus =
            status === "all" ||
            (status === "active" && active) ||
            (status === "inactive" && !active);

        return matchesSearch && matchesDepartment && matchesStatus;
    });
}

function renderLecturers() {
    const rows = getFilteredLecturers();

    $("lecturersTable").innerHTML = rows.length
        ? rows.map(lecturer => {
            const active = lecturer.is_active !== false;
            const courseCount = courses.filter(
                course => course.lecturer_id === lecturer.id
            ).length;

            return `
                <tr>
                    <td>
                        <span class="lecturer-name">${escapeHtml(lecturer.full_name || "Unnamed lecturer")}</span>
                    </td>
                    <td>${escapeHtml(lecturer.email || "—")}</td>
                    <td>${escapeHtml(departmentName(lecturer.department_id))}</td>
                    <td>${courseCount}</td>
                    <td>
                        <span class="status-pill ${active ? "status-active" : "status-inactive"}">
                            ${active ? "Active" : "Deactivated"}
                        </span>
                    </td>
                    <td>
                        <div class="action-group">
                            <button class="small-button edit-button" data-action="edit" data-id="${escapeHtml(lecturer.id)}">Edit</button>
                            <button class="small-button assign-button" data-action="assign" data-id="${escapeHtml(lecturer.id)}">Courses</button>
                            <button class="small-button ${active ? "deactivate-button" : "activate-button"}"
                                data-action="toggle" data-id="${escapeHtml(lecturer.id)}">
                                ${active ? "Deactivate" : "Reactivate"}
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join("")
        : '<tr><td colspan="6">No lecturers match your filters.</td></tr>';
}

function openLecturerModal(lecturer = null) {
    $("lecturerForm").reset();
    $("lecturerId").value = lecturer?.id || "";
    $("modalTitle").textContent = lecturer ? "Edit lecturer" : "Register lecturer";
    $("saveButton").textContent = lecturer ? "Save changes" : "Register lecturer";
    $("fullName").value = lecturer?.full_name || "";
    $("email").value = lecturer?.email || "";
    $("departmentId").value = lecturer?.department_id || "";

    $("passwordField").classList.toggle("hidden", Boolean(lecturer));
    $("password").required = !lecturer;

    $("lecturerModal").classList.remove("hidden");
}

function closeLecturerModal() {
    $("lecturerModal").classList.add("hidden");
}

$("lecturerForm").addEventListener("submit", async event => {
    event.preventDefault();

    const id = $("lecturerId").value;
    const payload = {
        full_name: $("fullName").value.trim(),
        email: $("email").value.trim(),
        department_id: $("departmentId").value
    };

    $("saveButton").disabled = true;

    try {
        if (id) {
            await api(`/admin/lecturers/${encodeURIComponent(id)}`, {
                method: "PUT",
                body: JSON.stringify(payload)
            });
            showMessage("Lecturer information updated.");
        } else {
            payload.password = $("password").value;
            await api("/lecturer/register", {
                method: "POST",
                body: JSON.stringify(payload)
            });
            showMessage("Lecturer registered successfully.");
        }

        closeLecturerModal();
        await loadLecturers();
    } catch (error) {
        showMessage(error.message, true);
    } finally {
        $("saveButton").disabled = false;
    }
});

function openCoursesModal(lecturer) {
    selectedLecturerForCourses = lecturer;

    const departmentCourses = courses.filter(course =>
        course.department_id === lecturer.department_id &&
        (!course.lecturer_id || course.lecturer_id === lecturer.id)
    );

    $("coursesModalTitle").textContent = `Courses for ${lecturer.full_name}`;
    $("coursesModalDescription").textContent =
        `Select the courses assigned to ${lecturer.full_name}. Courses assigned to another lecturer are not shown.`;

    $("courseChoices").innerHTML = departmentCourses.length
        ? departmentCourses.map(course => `
            <label class="course-choice">
                <input type="checkbox" value="${escapeHtml(course.id)}"
                    ${course.lecturer_id === lecturer.id ? "checked" : ""}>
                <span>
                    <strong>${escapeHtml(course.course_code || "Course")}</strong>
                    <small>${escapeHtml(course.course_title || "Untitled course")}</small>
                </span>
            </label>
        `).join("")
        : '<p class="empty-state">No available courses were found in this lecturer’s department.</p>';

    $("coursesModal").classList.remove("hidden");
}

function closeCoursesModal() {
    $("coursesModal").classList.add("hidden");
    selectedLecturerForCourses = null;
}

async function saveCourseAssignments() {
    if (!selectedLecturerForCourses) return;

    const courseIds = [...$("courseChoices").querySelectorAll(
        'input[type="checkbox"]:checked'
    )].map(input => input.value);

    $("saveCoursesButton").disabled = true;

    try {
        await api(`/admin/lecturers/${encodeURIComponent(selectedLecturerForCourses.id)}/courses`, {
            method: "PUT",
            body: JSON.stringify({ course_ids: courseIds })
        });

        closeCoursesModal();
        showMessage("Lecturer course assignments updated.");
        await loadLecturers();
    } catch (error) {
        showMessage(error.message, true);
    } finally {
        $("saveCoursesButton").disabled = false;
    }
}

$("lecturersTable").addEventListener("click", async event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    const lecturer = lecturers.find(item => item.id === button.dataset.id);
    if (!lecturer) return;

    if (button.dataset.action === "edit") {
        return openLecturerModal(lecturer);
    }

    if (button.dataset.action === "assign") {
        return openCoursesModal(lecturer);
    }

    if (button.dataset.action === "toggle") {
        const nextActive = lecturer.is_active === false;
        const prompt = nextActive
            ? `Reactivate ${lecturer.full_name}? They will be able to log in again.`
            : `Deactivate ${lecturer.full_name}? They will lose lecturer access, but course assignments and attendance history will be preserved.`;

        if (!window.confirm(prompt)) return;

        button.disabled = true;

        try {
            const result = await api(
                `/admin/lecturers/${encodeURIComponent(lecturer.id)}/status`,
                {
                    method: "PATCH",
                    body: JSON.stringify({ is_active: nextActive })
                }
            );

            showMessage(result.message);
            await loadLecturers();
        } catch (error) {
            showMessage(error.message, true);
            button.disabled = false;
        }
    }
});

$("showRegisterButton").addEventListener("click", () => openLecturerModal());
$("closeModalButton").addEventListener("click", closeLecturerModal);
$("cancelButton").addEventListener("click", closeLecturerModal);
$("lecturerModal").addEventListener("click", event => {
    if (event.target === $("lecturerModal")) closeLecturerModal();
});

$("closeCoursesModalButton").addEventListener("click", closeCoursesModal);
$("cancelCoursesButton").addEventListener("click", closeCoursesModal);
$("saveCoursesButton").addEventListener("click", saveCourseAssignments);
$("coursesModal").addEventListener("click", event => {
    if (event.target === $("coursesModal")) closeCoursesModal();
});

$("refreshButton").addEventListener("click", loadLecturers);
$("departmentFilter").addEventListener("change", renderLecturers);
$("statusFilter").addEventListener("change", renderLecturers);
$("searchInput").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderLecturers, 250);
});

$("logoutButton").addEventListener("click", () => {
    sessionStorage.removeItem("attendanceToken");
    sessionStorage.removeItem("attendanceUser");
    window.location.href = "login.html";
});

loadLecturers();
