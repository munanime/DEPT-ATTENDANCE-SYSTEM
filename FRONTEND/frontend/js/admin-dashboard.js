const API_URL = API_ORIGIN + "/api";
const token = sessionStorage.getItem("attendanceToken");
let currentUser = null;

try {
    currentUser = JSON.parse(sessionStorage.getItem("attendanceUser") || "null");
} catch (_) {
    currentUser = null;
}

if (!token || !currentUser || currentUser.role !== "admin") {
    sessionStorage.removeItem("attendanceToken");
    sessionStorage.removeItem("attendanceUser");
    window.location.href = "login.html";
}

const byId = id => document.getElementById(id);
const message = byId("pageMessage");

function showMessage(text, isError = false) {
    message.textContent = text;
    message.classList.toggle("error", isError);
}

async function loadAdminDashboard() {
    showMessage("Loading dashboard information…");
    try {
        const response = await fetch(`${API_URL}/admin/dashboard`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || "Unable to load dashboard.");

        const stats = data.statistics || {};
        byId("studentCount").textContent = stats.students ?? 0;
        byId("lecturerCount").textContent = stats.lecturers ?? 0;
        byId("courseCount").textContent = stats.courses ?? 0;
        byId("departmentCount").textContent = stats.departments ?? 0;
        byId("attendanceCount").textContent = stats.attendance ?? 0;
        byId("adminCount").textContent = stats.admins ?? 0;
        byId("adminDisplayName").textContent = data.admin?.full_name || currentUser.profile?.full_name || "Administrator";

        const courseRows = data.recent_courses || [];
        byId("recentCourses").innerHTML = courseRows.length
            ? courseRows.map(course => `<tr><td>${escapeHtml(course.course_code || "—")}</td><td>${escapeHtml(course.course_title || "Untitled course")}</td></tr>`).join("")
            : '<tr><td colspan="2">No courses found.</td></tr>';

        const users = data.recent_users || [];
        byId("recentUsers").innerHTML = users.length
            ? users.map(user => `<div class="user-item"><div><strong>${escapeHtml(user.full_name || "Unnamed user")}</strong><small>${escapeHtml(String(user.role || "").toLowerCase() === "student" ? (user.matric_number || "Student") : (user.email || user.matric_number || "No contact details"))}</small></div><span class="role-pill">${escapeHtml(user.role || "user")}</span></div>`).join("")
            : "<p>No users found.</p>";

        showMessage("Dashboard data loaded successfully.");
    } catch (error) {
        console.error("Admin dashboard error:", error);
        showMessage(error.message || "Could not load dashboard data. Check that the backend is running.", true);
    }
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[character]));
}

byId("refreshButton").addEventListener("click", loadAdminDashboard);
byId("logoutButton").addEventListener("click", () => {
    sessionStorage.removeItem("attendanceToken");
    sessionStorage.removeItem("attendanceUser");
    window.location.href = "login.html";
});

loadAdminDashboard();
