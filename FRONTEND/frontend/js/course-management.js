const API_URL = "http://localhost:3000/api";
const token = sessionStorage.getItem("attendanceToken");

let currentUser = null;
let courses = [];
let departments = [];
let lecturers = [];
let students = [];
let selectedCourseForEnrolment = null;
let enrolledStudentIds = new Set();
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
    const department = departments.find(item => String(item.id) === String(id));
    return department?.department_name || department?.name || department?.code || "—";
}

function lecturerName(id) {
    const lecturer = lecturers.find(item => item.id === id);
    return lecturer?.full_name || "Not assigned";
}

function populateFiltersAndForm() {
    const departmentOptions = departments.map(department => {
        const label = department.department_name || department.name || department.code || "Department";
        return `<option value="${escapeHtml(department.id)}">${escapeHtml(label)}</option>`;
    }).join("");

    $("departmentFilter").innerHTML =
        '<option value="">All departments</option>' + departmentOptions;

    $("departmentId").innerHTML =
        '<option value="">Select department</option>' + departmentOptions;

    populateLecturerOptions();
}

function populateLecturerOptions(selectedId = "") {
    const departmentId = $("departmentId").value;
    const availableLecturers = lecturers.filter(lecturer =>
        lecturer.is_active !== false &&
        (!departmentId || String(lecturer.department_id) === String(departmentId))
    );

    $("lecturerId").innerHTML =
        '<option value="">No lecturer assigned</option>' +
        availableLecturers.map(lecturer =>
            `<option value="${escapeHtml(lecturer.id)}">${escapeHtml(lecturer.full_name)} (${escapeHtml(lecturer.email || "No email")})</option>`
        ).join("");

    $("lecturerId").value = selectedId || "";
}

async function loadCourses() {
    showMessage("Loading courses…");

    try {
        const data = await api("/admin/courses");
        courses = data.courses || [];
        departments = data.departments || [];
        lecturers = data.lecturers || [];

        populateFiltersAndForm();
        renderCourses();
        showMessage(`${courses.length} course(s) loaded.`);
    } catch (error) {
        console.error("Load courses error:", error);
        showMessage(error.message, true);
        $("coursesTable").innerHTML =
            '<tr><td colspan="7">Unable to load courses.</td></tr>';
    }
}

function getFilteredCourses() {
    const search = $("searchInput").value.trim().toLowerCase();
    const departmentId = $("departmentFilter").value;
    const status = $("statusFilter").value;

    return courses.filter(course => {
        const matchesSearch =
            !search ||
            (course.course_code || "").toLowerCase().includes(search) ||
            (course.course_title || "").toLowerCase().includes(search);

        const matchesDepartment =
            !departmentId || String(course.department_id) === String(departmentId);

        const active = course.is_active !== false;
        const matchesStatus =
            status === "all" ||
            (status === "active" && active) ||
            (status === "inactive" && !active);

        return matchesSearch && matchesDepartment && matchesStatus;
    });
}

function renderCourses() {
    const rows = getFilteredCourses();

    $("coursesTable").innerHTML = rows.length
        ? rows.map(course => {
            const active = course.is_active !== false;
            const studentCount = Number(course.enrollment_count || 0);

            return `
                <tr>
                    <td><span class="course-code">${escapeHtml(course.course_code || "—")}</span></td>
                    <td>${escapeHtml(course.course_title || "Untitled course")}</td>
                    <td>${escapeHtml(departmentName(course.department_id))}</td>
                    <td>${escapeHtml(lecturerName(course.lecturer_id))}</td>
                    <td>${studentCount}</td>
                    <td>
                        <span class="status-pill ${active ? "status-active" : "status-inactive"}">
                            ${active ? "Active" : "Deactivated"}
                        </span>
                    </td>
                    <td>
                        <div class="action-group">
                            <button class="small-button edit-button" data-action="edit" data-id="${escapeHtml(course.id)}">Edit</button>
                            <button class="small-button enrol-button" data-action="enrol" data-id="${escapeHtml(course.id)}">Enrolments</button>
                            <button class="small-button ${active ? "deactivate-button" : "activate-button"}"
                                data-action="toggle" data-id="${escapeHtml(course.id)}">
                                ${active ? "Deactivate" : "Reactivate"}
                            </button>
                            <button class="small-button delete-button"
                                data-action="delete" data-id="${escapeHtml(course.id)}">
                                Delete
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join("")
        : '<tr><td colspan="7">No courses match your filters.</td></tr>';
}

function openCourseModal(course = null) {
    $("courseForm").reset();
    $("courseId").value = course?.id || "";
    $("modalTitle").textContent = course ? "Edit course" : "Create course";
    $("saveButton").textContent = course ? "Save changes" : "Create course";
    $("courseCode").value = course?.course_code || "";
    $("courseTitle").value = course?.course_title || "";
    $("departmentId").value = course?.department_id || "";
    populateLecturerOptions(course?.lecturer_id || "");
    $("courseModal").classList.remove("hidden");
}

function closeCourseModal() {
    $("courseModal").classList.add("hidden");
}

$("courseForm").addEventListener("submit", async event => {
    event.preventDefault();

    const id = $("courseId").value;
    const payload = {
        course_code: $("courseCode").value.trim(),
        course_title: $("courseTitle").value.trim(),
        department_id: $("departmentId").value,
        lecturer_id: $("lecturerId").value || null
    };

    $("saveButton").disabled = true;

    try {
        if (id) {
            await api(`/admin/courses/${encodeURIComponent(id)}`, {
                method: "PUT",
                body: JSON.stringify(payload)
            });
            showMessage("Course information updated.");
        } else {
            await api("/admin/courses", {
                method: "POST",
                body: JSON.stringify(payload)
            });
            showMessage("Course created successfully.");
        }

        closeCourseModal();
        await loadCourses();
    } catch (error) {
        showMessage(error.message, true);
    } finally {
        $("saveButton").disabled = false;
    }
});

function getCourseById(id) {
    return courses.find(course => course.id === id);
}

async function openEnrolmentModal(course) {
    selectedCourseForEnrolment = course;
    $("enrolmentTitle").textContent = `Enrolments: ${course.course_code}`;
    $("enrolmentDescription").textContent = course.course_title || "Manage students enrolled in this course.";
    $("enrolledStudents").textContent = "Loading enrolments…";
    $("availableStudents").textContent = "Loading students…";
    $("studentSearchInput").value = "";
    $("enrolmentModal").classList.remove("hidden");

    try {
        const [enrolmentData, studentData] = await Promise.all([
            api(`/courses/${encodeURIComponent(course.id)}/students`),
            api("/admin/students")
        ]);

        const enrolled = enrolmentData.students || [];
        students = (studentData.students || []).filter(student => student.is_active !== false);
        enrolledStudentIds = new Set(enrolled.map(student => student.id));

        renderEnrolledStudents(enrolled);
        renderAvailableStudents();
    } catch (error) {
        $("enrolledStudents").innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
        $("availableStudents").innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
    }
}

function renderEnrolledStudents(enrolled) {
    $("enrolledStudents").innerHTML = enrolled.length
        ? enrolled.map(student => `
            <div class="student-row">
                <div>
                    <strong>${escapeHtml(student.full_name || "Unnamed student")}</strong>
                    <small>${escapeHtml(student.matric_number || student.email || "No student identifier")}</small>
                </div>
                <button class="small-button deactivate-button"
                    data-enrol-action="remove"
                    data-student-id="${escapeHtml(student.id)}">Remove</button>
            </div>
        `).join("")
        : '<p class="empty-state">No students are enrolled in this course yet.</p>';
}

function renderAvailableStudents() {
    const search = $("studentSearchInput").value.trim().toLowerCase();

    const available = students.filter(student => {
        if (enrolledStudentIds.has(student.id)) return false;

        const name = (student.full_name || "").toLowerCase();
        const matric = (student.matric_number || "").toLowerCase();
        const email = (student.email || "").toLowerCase();

        return !search || name.includes(search) || matric.includes(search) || email.includes(search);
    });

    $("availableStudents").innerHTML = available.length
        ? available.map(student => `
            <div class="student-row">
                <div>
                    <strong>${escapeHtml(student.full_name || "Unnamed student")}</strong>
                    <small>${escapeHtml(student.matric_number || student.email || "No student identifier")}</small>
                </div>
                <button class="small-button activate-button"
                    data-enrol-action="add"
                    data-student-id="${escapeHtml(student.id)}">Add</button>
            </div>
        `).join("")
        : '<p class="empty-state">No available students match this search.</p>';
}

async function refreshEnrolments() {
    if (!selectedCourseForEnrolment) return;
    const data = await api(`/courses/${encodeURIComponent(selectedCourseForEnrolment.id)}/students`);
    const enrolled = data.students || [];
    enrolledStudentIds = new Set(enrolled.map(student => student.id));
    renderEnrolledStudents(enrolled);
    renderAvailableStudents();

    // Update the visible count for this course after enrolment changes.
    const course = getCourseById(selectedCourseForEnrolment.id);
    if (course) course.enrollment_count = enrolled.length;
    renderCourses();
}

async function changeEnrolment(button) {
    if (!selectedCourseForEnrolment) return;

    const studentId = button.dataset.studentId;
    const action = button.dataset.enrolAction;
    button.disabled = true;

    try {
        if (action === "add") {
            await api(`/courses/${encodeURIComponent(selectedCourseForEnrolment.id)}/enroll`, {
                method: "POST",
                body: JSON.stringify({ student_id: studentId })
            });
        } else {
            await api(`/courses/${encodeURIComponent(selectedCourseForEnrolment.id)}/enroll/${encodeURIComponent(studentId)}`, {
                method: "DELETE"
            });
        }

        await refreshEnrolments();
        showMessage(action === "add" ? "Student enrolled successfully." : "Student removed from course.");
    } catch (error) {
        showMessage(error.message, true);
        button.disabled = false;
    }
}

function closeEnrolmentModal() {
    $("enrolmentModal").classList.add("hidden");
    selectedCourseForEnrolment = null;
    enrolledStudentIds = new Set();
}

$("coursesTable").addEventListener("click", async event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    const course = getCourseById(button.dataset.id);
    if (!course) return;

    if (button.dataset.action === "edit") {
        return openCourseModal(course);
    }

    if (button.dataset.action === "enrol") {
        if (course.is_active === false) {
            showMessage("Reactivate this course before managing enrolments.", true);
            return;
        }
        return openEnrolmentModal(course);
    }

    if (button.dataset.action === "toggle") {
        const nextActive = course.is_active === false;
        const prompt = nextActive
            ? `Reactivate ${course.course_code}?`
            : `Deactivate ${course.course_code}? Existing enrolments and attendance history will be preserved.`;

        if (!window.confirm(prompt)) return;

        button.disabled = true;

        try {
            const result = await api(`/admin/courses/${encodeURIComponent(course.id)}/status`, {
                method: "PATCH",
                body: JSON.stringify({ is_active: nextActive })
            });
            showMessage(result.message);
            await loadCourses();
        } catch (error) {
            showMessage(error.message, true);
            button.disabled = false;
        }
    }


    if (button.dataset.action === "delete") {
        const confirmed = window.confirm(
            `Permanently delete ${course.course_code} - ${course.course_title}?\n\n` +
            "This cannot be undone. Courses with attendance history or enrolled students cannot be deleted."
        );

        if (!confirmed) return;

        button.disabled = true;
        try {
            const result = await api(`/admin/courses/${encodeURIComponent(course.id)}`, {
                method: "DELETE"
            });
            showMessage(result.message);
            await loadCourses();
        } catch (error) {
            showMessage(error.message, true);
            button.disabled = false;
        }
    }
});

$("departmentId").addEventListener("change", () => populateLecturerOptions());
$("showCreateButton").addEventListener("click", () => openCourseModal());
$("closeModalButton").addEventListener("click", closeCourseModal);
$("cancelButton").addEventListener("click", closeCourseModal);
$("courseModal").addEventListener("click", event => {
    if (event.target === $("courseModal")) closeCourseModal();
});

$("closeEnrolmentButton").addEventListener("click", closeEnrolmentModal);
$("enrolmentModal").addEventListener("click", event => {
    if (event.target === $("enrolmentModal")) closeEnrolmentModal();
});
$("enrolledStudents").addEventListener("click", event => {
    const button = event.target.closest("button[data-enrol-action]");
    if (button) changeEnrolment(button);
});
$("availableStudents").addEventListener("click", event => {
    const button = event.target.closest("button[data-enrol-action]");
    if (button) changeEnrolment(button);
});
$("studentSearchInput").addEventListener("input", renderAvailableStudents);

$("refreshButton").addEventListener("click", loadCourses);
$("departmentFilter").addEventListener("change", renderCourses);
$("statusFilter").addEventListener("change", renderCourses);
$("searchInput").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderCourses, 250);
});

$("logoutButton").addEventListener("click", () => {
    sessionStorage.removeItem("attendanceToken");
    sessionStorage.removeItem("attendanceUser");
    window.location.href = "login.html";
});

loadCourses();
