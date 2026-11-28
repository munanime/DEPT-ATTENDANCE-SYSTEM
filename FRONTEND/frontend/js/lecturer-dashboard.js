// Stores the most recently generated attendance report
let latestAttendanceReport = null;

// ======================================
// LECTURER DASHBOARD
// ======================================

const API_URL = "http://localhost:3000/api";

const token = sessionStorage.getItem("attendanceToken");
const storedUser = sessionStorage.getItem("attendanceUser");

let user;
let courseMap = new Map();
let selectedAttendanceSessionId = null;
let lecturerCourseRoster = [];
let activeRosterCourse = null;


// ======================================
// AUTHENTICATION CHECK
// ======================================

if (!token || !storedUser) {
    window.location.href = "login.html";
    throw new Error("Authentication required.");
}

try {
    user = JSON.parse(storedUser);

    if (!user || user.role !== "lecturer") {
        window.location.href = "login.html";
        throw new Error("Lecturer access required.");
    }

} catch (error) {
    sessionStorage.removeItem("attendanceToken");
    sessionStorage.removeItem("attendanceUser");
    window.location.href = "login.html";
    throw error;
}


// ======================================
// API REQUEST HELPER
// ======================================

async function apiRequest(endpoint, options = {}) {

    const response = await fetch(`${API_URL}${endpoint}`, {
        ...options,
        headers: {
            "Authorization": `Bearer ${token}`,
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(result.message || "Something went wrong.");
    }

    return result;
}


// ======================================
// DISPLAY CURRENT DATE
// ======================================

const currentDateElement = document.getElementById("currentDate");

if (currentDateElement) {
    currentDateElement.textContent = new Date().toLocaleDateString("en-NG", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
    });
}


// ======================================
// LOAD LECTURER DASHBOARD
// ======================================

async function loadLecturerDashboard() {

    const message = document.getElementById("dashboardMessage");
    const coursesContainer = document.getElementById("coursesContainer");

    try {

        message.textContent = "Loading dashboard...";

        const result = await apiRequest("/lecturer/dashboard");

        const lecturer = result.lecturer;

        document.getElementById("lecturerName").textContent =
            lecturer.full_name.split(" ")[0];

        document.getElementById("lecturerHeaderName").textContent =
            lecturer.full_name;

        document.getElementById("fullName").textContent =
            lecturer.full_name;

        document.getElementById("email").textContent =
            lecturer.email;

        document.getElementById("department").textContent =
            lecturer.department?.name ||
            lecturer.department?.department_name ||
            "Computer Science";

        document.getElementById("role").textContent =
            lecturer.role;


        // STATISTICS

        const stats = result.statistics || {};

        document.getElementById("totalCourses").textContent =
            stats.total_courses || 0;

        document.getElementById("totalStudents").textContent =
            stats.total_students || 0;

        document.getElementById("totalSessions").textContent =
            stats.total_sessions || 0;

        document.getElementById("attendanceRate").textContent =
            `${stats.attendance_percentage || 0}%`;


        // COURSES

        const courses = result.courses || [];

        displayCourses(courses);


        // BUILD COURSE MAP

        courseMap.clear();

        courses.forEach(course => {

            const courseId = course.id || course.course_id;

            if (courseId) {
                courseMap.set(String(courseId), course);
            }

        });


        // POPULATE ATTENDANCE REPORT COURSE SELECTOR

        const reportCourseSelect = document.getElementById(
            "reportCourseSelect"
        );

        if (reportCourseSelect) {

            reportCourseSelect.innerHTML =
                '<option value="">Select a course</option>';

            courses.forEach(course => {

                const option = document.createElement("option");

                option.value = course.id || course.course_id;

                option.textContent =
                    `${course.course_code || "N/A"} - ${course.course_title || course.title || "Untitled Course"}`;

                reportCourseSelect.appendChild(option);

            });

        }

        // Load semesters for the attendance report filter.
        const semesterSelect = document.getElementById("reportSemesterSelect");
        if (semesterSelect) {
            try {
                const semesterResponse = await fetch(`${API_URL}/semesters`, {
                    headers: { Authorization: `Bearer ${token}` }
                });
                const semesterData = await semesterResponse.json();
                if (semesterResponse.ok && semesterData.success) {
                    semesterSelect.innerHTML = '<option value="">All semesters</option>';
                    (semesterData.semesters || []).forEach(semester => {
                        const option = document.createElement("option");
                        option.value = semester.id;
                        option.textContent = `${semester.semester_name} (${semester.academic_year})${semester.is_active ? " — Active" : ""}`;
                        semesterSelect.appendChild(option);
                    });
                }
            } catch (semesterError) {
                console.warn("Could not load semester filter:", semesterError.message);
            }
        }

        message.textContent = "";

    } catch (error) {

        console.error("Dashboard error:", error);

        message.textContent = error.message;

        coursesContainer.innerHTML =
            "<p>Unable to load courses.</p>";

    }

}


// ======================================
// DISPLAY COURSES
// ======================================

function displayCourses(courses) {

    const container = document.getElementById("coursesContainer");

    container.innerHTML = "";

    const courseSelect = document.getElementById("courseSelect");

    if (courseSelect) {

        courseSelect.innerHTML =
            '<option value="">Select a course</option>';

        courses.forEach(course => {

            const option = document.createElement("option");

            option.value = course.id || course.course_id;

            option.textContent =
                `${course.course_code || "N/A"} - ${course.course_title || course.title || "Untitled Course"}`;

            courseSelect.appendChild(option);

        });

    }

    if (!courses.length) {

        container.innerHTML =
            "<p>No courses have been assigned to you yet.</p>";

        return;

    }

    courses.forEach(course => {

        const card = document.createElement("div");

        card.className = "course-card";

        const title = document.createElement("h3");

        title.textContent =
            course.course_title ||
            course.title ||
            "Untitled Course";

        const code = document.createElement("p");

        code.textContent =
            `Course Code: ${course.course_code || "N/A"}`;

        const students = document.createElement("p");

        students.textContent =
            `Enrolled Students: ${course.total_students || 0}`;

        const sessions = document.createElement("p");

        sessions.textContent =
            `Attendance Sessions: ${course.total_sessions || 0}`;

        const viewStudentsButton = document.createElement("button");
        viewStudentsButton.type = "button";
        viewStudentsButton.className = "roster-view-button";
        viewStudentsButton.textContent = "View Enrolled Students";
        viewStudentsButton.addEventListener("click", () => {
            openCourseRoster(course.id || course.course_id);
        });

        card.append(title, code, students, sessions, viewStudentsButton);

        container.appendChild(card);

    });

}



// ======================================
// LECTURER COURSE ENROLMENT ROSTER
// ======================================

async function openCourseRoster(courseId) {
    const section = document.getElementById("courseRosterSection");
    const message = document.getElementById("courseRosterMessage");
    const tbody = document.getElementById("courseRosterTableBody");

    section.style.display = "block";
    section.scrollIntoView({ behavior: "smooth", block: "start" });
    message.textContent = "Loading enrolled students...";
    tbody.innerHTML = '<tr><td colspan="4">Loading students...</td></tr>';

    try {
        const result = await apiRequest("/lecturer/courses");
        const courses = result.courses || [];
        const course = courses.find(item => String(item.id) === String(courseId));

        if (!course) {
            throw new Error("Course not found or no longer assigned to your account.");
        }

        activeRosterCourse = course;
        lecturerCourseRoster = Array.isArray(course.students) ? course.students : [];

        document.getElementById("courseRosterTitle").textContent =
            `${course.course_code || "Course"} - ${course.course_title || course.title || "Enrolled Students"}`;

        document.getElementById("courseRosterSummary").textContent =
            `${lecturerCourseRoster.length} student(s) registered for this course.`;

        document.getElementById("courseRosterSearch").value = "";
        renderCourseRoster(lecturerCourseRoster);
        message.textContent = lecturerCourseRoster.length
            ? "Enrolment list loaded successfully."
            : "No students are currently registered for this course.";
    } catch (error) {
        console.error("Course enrolment roster error:", error);
        message.textContent = error.message || "Unable to load enrolled students.";
        tbody.innerHTML = `<tr><td colspan="4">${escapeRosterText(message.textContent)}</td></tr>`;
    }
}

function escapeRosterText(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

function renderCourseRoster(students) {
    const tbody = document.getElementById("courseRosterTableBody");
    tbody.innerHTML = "";

    if (!students.length) {
        tbody.innerHTML = '<tr><td colspan="4">No students match your search.</td></tr>';
        return;
    }

    students.forEach((student, index) => {
        const row = document.createElement("tr");
        [index + 1, student.full_name || "Unknown Student",
            student.matric_number || "N/A", student.email || "N/A"
        ].forEach(value => {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.appendChild(cell);
        });
        tbody.appendChild(row);
    });
}

const courseRosterSearch = document.getElementById("courseRosterSearch");
if (courseRosterSearch) {
    courseRosterSearch.addEventListener("input", function () {
        const query = this.value.trim().toLowerCase();
        const filtered = lecturerCourseRoster.filter(student =>
            [student.full_name, student.matric_number, student.email]
                .some(value => String(value || "").toLowerCase().includes(query))
        );
        renderCourseRoster(filtered);
    });
}

const closeCourseRosterButton = document.getElementById("closeCourseRoster");
if (closeCourseRosterButton) {
    closeCourseRosterButton.addEventListener("click", () => {
        document.getElementById("courseRosterSection").style.display = "none";
    });
}

const exportRosterExcelButton = document.getElementById("exportRosterExcel");
if (exportRosterExcelButton) {
    exportRosterExcelButton.addEventListener("click", () => {
        if (!activeRosterCourse) {
            alert("Open a course enrolment list first.");
            return;
        }
        if (!window.XLSX) {
            alert("Excel export library could not load. Check your internet connection and refresh.");
            return;
        }

        const rows = lecturerCourseRoster.map((student, index) => ({
            "S/N": index + 1,
            "Student Name": student.full_name || "Unknown Student",
            "Matric Number": student.matric_number || "N/A",
            "Email Address": student.email || "N/A"
        }));
        const worksheet = XLSX.utils.json_to_sheet(rows);
        worksheet["!cols"] = [{ wch: 8 }, { wch: 30 }, { wch: 22 }, { wch: 32 }];
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Enrolled Students");
        const code = String(activeRosterCourse.course_code || "Course").replace(/[^a-z0-9_-]/gi, "_");
        XLSX.writeFile(workbook, `${code}_Enrolled_Students.xlsx`);
    });
}

const exportRosterPDFButton = document.getElementById("exportRosterPDF");
if (exportRosterPDFButton) {
    exportRosterPDFButton.addEventListener("click", () => {
        if (!activeRosterCourse) {
            alert("Open a course enrolment list first.");
            return;
        }
        if (!window.jspdf?.jsPDF) {
            alert("PDF export library could not load. Check your internet connection and refresh.");
            return;
        }

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        const courseName = `${activeRosterCourse.course_code || "Course"} - ${activeRosterCourse.course_title || activeRosterCourse.title || ""}`;
        doc.setFontSize(16);
        doc.text("COURSE ENROLMENT LIST", 14, 18);
        doc.setFontSize(10);
        doc.text(courseName, 14, 27);
        doc.text(`Total enrolled students: ${lecturerCourseRoster.length}`, 14, 34);
        doc.autoTable({
            startY: 42,
            head: [["S/N", "Student Name", "Matric Number", "Email Address"]],
            body: lecturerCourseRoster.map((student, index) => [
                index + 1,
                student.full_name || "Unknown Student",
                student.matric_number || "N/A",
                student.email || "N/A"
            ]),
            styles: { fontSize: 8 },
            headStyles: { fillColor: [30, 64, 175] }
        });
        const code = String(activeRosterCourse.course_code || "Course").replace(/[^a-z0-9_-]/gi, "_");
        doc.save(`${code}_Enrolled_Students.pdf`);
    });
}

// ======================================
// GET COURSE INFORMATION
// ======================================

function getCourseName(session) {

    const relatedCourse =
        session.courses ||
        session.course ||
        null;

    if (relatedCourse && typeof relatedCourse === "object") {

        return (
            relatedCourse.course_code ||
            relatedCourse.code ||
            relatedCourse.course_title ||
            relatedCourse.title ||
            "Course"
        );

    }

    const courseId = session.course_id;

    if (courseId && courseMap.has(String(courseId))) {

        const course = courseMap.get(String(courseId));

        return `${course.course_code || ""} - ${course.course_title || course.title || ""}`.trim();

    }

    return courseId || "Course";

}


// ======================================
// LOAD ATTENDANCE SESSIONS
// ======================================

async function loadAttendanceSessions() {

    const table = document.getElementById("sessionsTable");

    try {

        table.innerHTML = `
            <tr>
                <td colspan="7">Loading sessions...</td>
            </tr>
        `;

        const result = await apiRequest("/lecturer/sessions");

        const sessions = result.sessions || [];

        table.innerHTML = "";

        if (!sessions.length) {

            table.innerHTML = `
                <tr>
                    <td colspan="7">No attendance sessions available.</td>
                </tr>
            `;

            return;

        }

        sessions.forEach(session => {

            const row = document.createElement("tr");


            // COURSE

            const courseCell = document.createElement("td");

            courseCell.textContent = getCourseName(session);


            // DATE

            const dateCell = document.createElement("td");

            dateCell.textContent = session.session_date
                ? new Date(session.session_date + "T00:00:00")
                    .toLocaleDateString("en-NG")
                : "N/A";


            // OPENING TIME

            const openingCell = document.createElement("td");

            openingCell.textContent = session.start_time || "N/A";


            // CLOSING TIME

            const closingCell = document.createElement("td");

            closingCell.textContent = session.end_time || "N/A";


            // ATTENDANCE CODE

            const codeCell = document.createElement("td");

            const codeWrapper = document.createElement("div");

            codeWrapper.className = "session-code-wrapper";

            const codeText = document.createElement("strong");

            codeText.className = "session-attendance-code";

            const attendanceCode = session.attendance_code;

            codeText.textContent = attendanceCode || "Not available";

            codeWrapper.appendChild(codeText);

            if (attendanceCode) {

                const copyButton = document.createElement("button");

                copyButton.type = "button";

                copyButton.textContent = "Copy";

                copyButton.className = "copy-code-button";

                copyButton.addEventListener("click", async function() {

                    try {

                        await navigator.clipboard.writeText(
                            String(attendanceCode)
                        );

                        copyButton.textContent = "Copied!";

                        setTimeout(() => {
                            copyButton.textContent = "Copy";
                        }, 2000);

                    } catch (error) {

                        alert(
                            "Unable to copy code. Please copy it manually: " +
                            attendanceCode
                        );

                    }

                });

                codeWrapper.appendChild(copyButton);

            }

            codeCell.appendChild(codeWrapper);


            // STATUS

            const statusCell = document.createElement("td");

            const statusBadge = document.createElement("span");

            statusBadge.className = "status";

            if (session.is_ended === true) {

                statusBadge.classList.add("ended");

                statusBadge.textContent = "Ended";

            } else if (session.is_active === true) {

                statusBadge.classList.add("active");

                statusBadge.textContent = "Active";

            } else {

                statusBadge.classList.add("inactive");

                statusBadge.textContent = "Inactive";

            }

            statusCell.appendChild(statusBadge);


            // ACTIONS

            const actionsCell = document.createElement("td");

            const viewButton = document.createElement("button");

            viewButton.type = "button";

            viewButton.textContent = "View Attendance";

            viewButton.className = "view-attendance-button";

            viewButton.addEventListener("click", function() {
                loadSessionAttendance(session.id);
            });

            actionsCell.appendChild(viewButton);


            // SESSION CONTROLS

            if (session.is_ended === true) {

                const endedMessage = document.createElement("span");

                endedMessage.textContent = "Permanently closed";

                endedMessage.className = "ended-message";

                actionsCell.appendChild(endedMessage);

            } else {

                const actionButton = document.createElement("button");

                if (session.is_active === true) {

                    actionButton.textContent = "End Attendance";

                    actionButton.className = "end-session-button";

                    actionButton.addEventListener("click", function() {
                        updateAttendanceSession(session.id, "deactivate");
                    });

                } else {

                    actionButton.textContent = "Start Attendance";

                    actionButton.className = "start-session-button";

                    actionButton.addEventListener("click", function() {
                        updateAttendanceSession(session.id, "activate");
                    });

                }

                actionsCell.appendChild(actionButton);


                // PERMANENT CLOSE

                const closeButton = document.createElement("button");

                closeButton.textContent = "Close Permanently";

                closeButton.className = "close-session-button";

                closeButton.addEventListener("click", function() {
                    permanentlyCloseSession(session.id);
                });

                actionsCell.appendChild(closeButton);

            }

            row.append(
                courseCell,
                dateCell,
                openingCell,
                closingCell,
                codeCell,
                statusCell,
                actionsCell
            );

            table.appendChild(row);

        });

    } catch (error) {

        console.error("Session loading error:", error);

        table.innerHTML = `
            <tr>
                <td colspan="7">Unable to load attendance sessions.</td>
            </tr>
        `;

    }

}


// ======================================
// LOAD STUDENT ATTENDANCE RECORDS
// ======================================

async function loadSessionAttendance(sessionId, options = {}) {

    const silentRefresh = options.silent === true;

    const message = document.getElementById("attendanceRecordsMessage");

    const content = document.getElementById("attendanceRecordsContent");

    const table = document.getElementById("attendanceRecordsTable");

    const refreshButton = document.getElementById("refreshAttendanceRecords");

    try {

        selectedAttendanceSessionId = sessionId;

        if (!silentRefresh) {
            message.textContent = "Loading attendance records...";
            content.style.display = "none";
            refreshButton.style.display = "none";
        }

        const result = await apiRequest(
            `/lecturer/sessions/${encodeURIComponent(sessionId)}/attendance`
        );

        console.log("ATTENDANCE RECORDS RESPONSE:", result);

        const attendance =
            result.attendance ||
            result.records ||
            result.attendanceRecords ||
            [];

        const records = Array.isArray(attendance) ? attendance : [];

        const statistics = result.statistics || {};

        const session = result.session || {};


        // SESSION TITLE

        document.getElementById("attendanceSessionTitle").textContent =
            `Attendance Records - ${getCourseName(session)}`;


        // STATISTICS

        const presentCount = records.filter(record =>
            String(record.status || record.attendance_status || "present")
                .toLowerCase() === "present"
        ).length;

        const absentCount = records.filter(record =>
            String(record.status || record.attendance_status || "")
                .toLowerCase() === "absent"
        ).length;

        const lateCount = records.filter(record =>
            String(record.status || record.attendance_status || "")
                .toLowerCase() === "late"
        ).length;

        document.getElementById("recordTotal").textContent =
            statistics.total_records ?? records.length;

        document.getElementById("recordPresent").textContent =
            statistics.present ?? presentCount;

        document.getElementById("recordAbsent").textContent =
            statistics.absent ?? absentCount;

        document.getElementById("recordLate").textContent =
            statistics.late ?? lateCount;


        // DISPLAY RECORDS

        table.innerHTML = "";

        if (!records.length) {

            table.innerHTML = `
                <tr>
                    <td colspan="5">
                        No students have marked attendance for this session.
                    </td>
                </tr>
            `;

        } else {

            records.forEach(record => {

                const row = document.createElement("tr");

                const student =
                    record.student ||
                    record.students ||
                    record.profile ||
                    record.user ||
                    {};


                // NAME

                const nameCell = document.createElement("td");

                nameCell.textContent =
                    student.full_name ||
                    student.name ||
                    record.student_name ||
                    "Unknown Student";


                // MATRIC NUMBER

                const matricCell = document.createElement("td");

                matricCell.textContent =
                    student.matric_number ||
                    student.registration_number ||
                    record.matric_number ||
                    "N/A";


                // EMAIL

                const emailCell = document.createElement("td");

                emailCell.textContent =
                    student.email ||
                    record.email ||
                    "N/A";


                // STATUS

                const statusCell = document.createElement("td");

                const statusBadge = document.createElement("span");

                const status = String(
                    record.status ||
                    record.attendance_status ||
                    "present"
                ).toLowerCase();

                statusBadge.textContent =
                    status.charAt(0).toUpperCase() + status.slice(1);

                statusBadge.className = `status ${status}`;

                statusCell.appendChild(statusBadge);


                // TIME

                const timeCell = document.createElement("td");

                const recordedAt =
                    record.recorded_at ||
                    record.marked_at ||
                    record.created_at ||
                    record.timestamp;

                timeCell.textContent = recordedAt
                    ? new Date(recordedAt).toLocaleString("en-NG")
                    : "N/A";

                row.append(
                    nameCell,
                    matricCell,
                    emailCell,
                    statusCell,
                    timeCell
                );

                table.appendChild(row);

            });

        }

        content.style.display = "block";

        refreshButton.style.display = "inline-block";

        message.textContent = silentRefresh
            ? `Live updates enabled · Last checked ${new Date().toLocaleTimeString("en-NG")}`
            : "Attendance records loaded successfully.";

        if (!silentRefresh) {
            document.getElementById("attendanceRecordsSection").scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
        }

    } catch (error) {

        console.error("Attendance records error:", error);

        if (!silentRefresh) {
            message.textContent = error.message;
            content.style.display = "none";
        } else {
            console.warn("Live attendance refresh failed:", error);
        }

    }

}


// ======================================
// REFRESH ATTENDANCE RECORDS
// ======================================

const refreshAttendanceRecordsButton =
    document.getElementById("refreshAttendanceRecords");

if (refreshAttendanceRecordsButton) {

    refreshAttendanceRecordsButton.addEventListener("click", async function() {

        if (!selectedAttendanceSessionId) return;

        this.disabled = true;

        this.textContent = "Refreshing...";

        try {

            await loadSessionAttendance(selectedAttendanceSessionId);

        } finally {

            this.disabled = false;

            this.textContent = "Refresh Records";

        }

    });

}


// ======================================
// LIVE ATTENDANCE MONITORING
// Polls the protected lecturer endpoint every 5 seconds while viewing records.
// ======================================

setInterval(() => {
    const recordsSection = document.getElementById("attendanceRecordsSection");
    const recordsContent = document.getElementById("attendanceRecordsContent");

    if (
        selectedAttendanceSessionId &&
        document.visibilityState === "visible" &&
        recordsSection &&
        recordsContent &&
        recordsContent.style.display !== "none"
    ) {
        loadSessionAttendance(selectedAttendanceSessionId, { silent: true });
    }
}, 5000);


// ======================================
// START OR END ATTENDANCE
// ======================================

async function updateAttendanceSession(sessionId, action) {

    let confirmationMessage;

    if (action === "activate") {

        confirmationMessage =
            "Are you sure you want to START attendance for this session?";

    } else if (action === "deactivate") {

        confirmationMessage =
            "Are you sure you want to END attendance temporarily? You can restart this session later.";

    } else {

        alert("Invalid attendance action.");

        return;

    }

    if (!confirm(confirmationMessage)) return;

    try {

        const result = await apiRequest(
            `/lecturer/sessions/${encodeURIComponent(sessionId)}/${action}`,
            { method: "PATCH" }
        );

        // Generate and display QR code after activation
        if (action === "activate") {

            if (result.qr_token) {

                displayAttendanceQRCode(
                    sessionId,
                    result.qr_token
                );

            } else {

                alert(
                    "Attendance started, but the QR token was not returned. Please check the backend response."
                );

            }

        }

        // Hide QR code when attendance is deactivated
        if (action === "deactivate") {

            closeAttendanceQRCode();

        }

        alert(
            result.message ||
            (action === "activate"
                ? "Attendance started successfully!"
                : "Attendance ended successfully!")
        );

        await loadAttendanceSessions();

        await loadLecturerDashboard();

        await loadAttendanceHistory();

    } catch (error) {

        console.error("Attendance update error:", error);

        alert(error.message);

    }

}


// ======================================
// DISPLAY ATTENDANCE QR CODE
// ======================================

function displayAttendanceQRCode(sessionId, qrToken) {

    const qrSection = document.getElementById("qrCodeSection");

    const qrContainer = document.getElementById("qrCodeContainer");

    const sessionInfo = document.getElementById("qrCodeSessionInfo");

    if (!qrSection || !qrContainer || !sessionInfo) {

        alert("QR code display section was not found.");

        return;

    }

    if (typeof QRCode === "undefined") {

        alert("QR Code library failed to load. Please refresh the page.");

        return;

    }

    // Clear any previous QR code
    qrContainer.innerHTML = "";

    // Prepare the information students will scan
    const qrPayload = JSON.stringify({

        session_id: sessionId,

        qr_token: qrToken

    });

    // Generate QR code
    new QRCode(qrContainer, {

        text: qrPayload,

        width: 250,

        height: 250,

        colorDark: "#000000",

        colorLight: "#ffffff",

        correctLevel: QRCode.CorrectLevel.H

    });

    sessionInfo.textContent =
        `Attendance Session ID: ${sessionId}`;

    // Display QR section
    qrSection.style.display = "block";

    qrSection.scrollIntoView({

        behavior: "smooth",

        block: "center"

    });

}


// ======================================
// CLOSE QR CODE DISPLAY
// ======================================

function closeAttendanceQRCode() {

    const qrSection = document.getElementById("qrCodeSection");

    const qrContainer = document.getElementById("qrCodeContainer");

    if (qrContainer) {

        qrContainer.innerHTML = "";

    }

    if (qrSection) {

        qrSection.style.display = "none";

    }

}


// ======================================
// QR CODE CLOSE BUTTON
// ======================================

document.addEventListener("DOMContentLoaded", function () {

    const closeButton = document.getElementById("closeQrCodeButton");

    if (closeButton) {

        closeButton.addEventListener("click", closeAttendanceQRCode);

    }

});

// ======================================
// PERMANENTLY CLOSE SESSION
// ======================================

async function permanentlyCloseSession(sessionId) {

    const confirmed = confirm(
        "WARNING!\n\n" +
        "You are about to PERMANENTLY CLOSE this attendance session.\n\n" +
        "Students will no longer be able to mark attendance.\n\n" +
        "You will NOT be able to restart this session.\n\n" +
        "Are you absolutely sure you want to continue?"
    );

    if (!confirmed) return;

    const secondConfirmation = confirm(
        "Final confirmation: permanently close this attendance session?"
    );

    if (!secondConfirmation) return;

    try {

        const result = await apiRequest(
            `/lecturer/sessions/${encodeURIComponent(sessionId)}/close`,
            { method: "PATCH" }
        );

        alert(
            result.message ||
            "Attendance session permanently closed successfully."
        );

        await loadAttendanceSessions();

        await loadLecturerDashboard();

        await loadAttendanceHistory();

    } catch (error) {

        console.error("Permanent closure error:", error);

        alert(error.message);

    }

}


// ======================================
// LOAD REGISTERED LECTURE VENUES
// ======================================

async function loadLecturerVenues() {

    const venueSelect = document.getElementById("venueSelect");
    const venueInfo = document.getElementById("venueInfo");

    if (!venueSelect) return;

    venueSelect.disabled = true;
    venueSelect.innerHTML = `<option value="">Loading registered venues...</option>`;

    try {
        const result = await apiRequest("/lecturer/venues");
        const venues = Array.isArray(result.venues) ? result.venues : [];

        venueSelect.innerHTML = `<option value="">Select a lecture venue</option>`;

        if (venues.length === 0) {
            venueSelect.innerHTML = `<option value="">No registered venues available</option>`;
            if (venueInfo) {
                venueInfo.textContent = "No venues have been registered for your department.";
            }
            return;
        }

        venues.forEach(venue => {
            const option = document.createElement("option");
            option.value = venue.id;
            option.textContent = venue.venue_name;
            option.dataset.radius = venue.default_radius_m;
            venueSelect.appendChild(option);
        });

        venueSelect.disabled = false;

        if (venueInfo) {
            venueInfo.textContent = `${venues.length} registered lecture venue(s) available.`;
        }
    } catch (error) {
        console.error("Load lecturer venues error:", error);
        venueSelect.innerHTML = `<option value="">Unable to load venues</option>`;
        if (venueInfo) venueInfo.textContent = error.message;
    }
}


// ======================================
// SHOW SELECTED VENUE RADIUS
// ======================================

const venueSelectElement = document.getElementById("venueSelect");

if (venueSelectElement) {
    venueSelectElement.addEventListener("change", function() {
        const venueInfo = document.getElementById("venueInfo");
        if (!venueInfo) return;

        const selectedOption = this.options[this.selectedIndex];
        if (!this.value) {
            venueInfo.textContent = "Select the registered venue where the lecture will take place.";
            return;
        }

        const radius = selectedOption.dataset.radius;
        venueInfo.textContent = radius
            ? `Attendance GPS radius: ${radius} metres.`
            : "Venue selected. Its registered GPS radius will be applied automatically.";
    });
}


// ======================================
// CREATE ATTENDANCE SESSION
// ======================================

const createSessionForm = document.getElementById("createSessionForm");

if (createSessionForm) {

    createSessionForm.addEventListener("submit", async function(event) {

        event.preventDefault();

        const courseId = document.getElementById("courseSelect").value;

        const venueId = document.getElementById("venueSelect").value;

        const sessionDate = document.getElementById("sessionDate").value;

        const startTime = document.getElementById("startTime").value;

        const endTime = document.getElementById("endTime").value;

        const message = document.getElementById("createSessionMessage");

        const button = document.getElementById("createSessionButton");

        const generatedCodeContainer =
            document.getElementById("generatedCodeContainer");

        const generatedAttendanceCode =
            document.getElementById("generatedAttendanceCode");


        // VALIDATION

        if (!courseId || !venueId || !sessionDate || !startTime || !endTime) {

            message.textContent = "Please select a course and lecture venue, then complete all fields.";

            message.style.color = "red";

            return;

        }

        if (endTime <= startTime) {

            message.textContent =
                "Closing time must be later than opening time.";

            message.style.color = "red";

            return;

        }

        try {

            button.disabled = true;

            button.textContent = "Creating Session...";

            message.textContent = "Please wait...";

            message.style.color = "#64748b";

            generatedCodeContainer.style.display = "none";

            const result = await apiRequest("/lecturer/sessions", {

                method: "POST",

                body: JSON.stringify({
                    course_id: courseId,
                    venue_id: venueId,
                    session_date: sessionDate,
                    start_time: startTime,
                    end_time: endTime
                })

            });

            message.textContent =
                result.message ||
                "Attendance session created successfully!";

            message.style.color = "green";

            const attendanceCode =
                result.session?.attendance_code ||
                result.attendance_code;

            if (attendanceCode) {

                generatedAttendanceCode.textContent =
                    String(attendanceCode);

                generatedCodeContainer.style.display = "block";

            } else {

                generatedCodeContainer.style.display = "none";

                message.textContent +=
                    " However, no attendance code was returned.";

            }

            createSessionForm.reset();

            await loadLecturerDashboard();

            populateHistoryCourseFilter();

            await loadAttendanceSessions();

            await loadAttendanceHistory();

            if (attendanceCode) {

                generatedCodeContainer.scrollIntoView({
                    behavior: "smooth",
                    block: "center"
                });

            }

        } catch (error) {

            console.error("Create session error:", error);

            message.textContent = error.message;

            message.style.color = "red";

        } finally {

            button.disabled = false;

            button.textContent = "Create Attendance Session";

        }

    });

}


// ======================================
// COPY GENERATED ATTENDANCE CODE
// ======================================

const copyAttendanceCodeButton =
    document.getElementById("copyAttendanceCode");

if (copyAttendanceCodeButton) {

    copyAttendanceCodeButton.addEventListener("click", async function() {

        const code =
            document.getElementById("generatedAttendanceCode").textContent;

        try {

            await navigator.clipboard.writeText(code);

            this.textContent = "Copied!";

            setTimeout(() => {
                this.textContent = "Copy Code";
            }, 2000);

        } catch (error) {

            alert("Unable to copy attendance code: " + code);

        }

    });

}


// ======================================
// ATTENDANCE HISTORY
// ======================================


// POPULATE COURSE FILTER

function populateHistoryCourseFilter() {

    const select = document.getElementById("historyCourseFilter");

    if (!select) return;

    const selectedValue = select.value;

    select.innerHTML = '<option value="">All Courses</option>';

    courseMap.forEach((course, courseId) => {

        const option = document.createElement("option");

        option.value = courseId;

        option.textContent =
            `${course.course_code || "Course"} - ${course.course_title || course.title || "Untitled"}`;

        select.appendChild(option);

    });

    select.value = selectedValue;

}


// FORMAT DATE

function formatHistoryDate(dateValue) {

    if (!dateValue) return "N/A";

    const date = new Date(`${dateValue}T00:00:00`);

    if (Number.isNaN(date.getTime())) return dateValue;

    return date.toLocaleDateString("en-NG", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });

}


// FORMAT TIME

function formatHistoryTime(timeValue) {

    if (!timeValue) return "N/A";

    const parts = String(timeValue).split(":");

    if (parts.length < 2) return timeValue;

    let hours = Number(parts[0]);

    const minutes = parts[1];

    if (!Number.isFinite(hours)) return timeValue;

    const period = hours >= 12 ? "PM" : "AM";

    hours = hours % 12 || 12;

    return `${hours}:${minutes} ${period}`;

}


// ======================================
// LOAD ATTENDANCE HISTORY
// ======================================

async function loadAttendanceHistory() {

    const message =
        document.getElementById("attendanceHistoryMessage");

    const tableBody =
        document.getElementById("attendanceHistoryTableBody");

    if (!message || !tableBody) return;

    const courseId =
        document.getElementById("historyCourseFilter")?.value || "";

    const fromDate =
        document.getElementById("historyFromDate")?.value || "";

    const toDate =
        document.getElementById("historyToDate")?.value || "";


    // VALIDATE DATES

    if (fromDate && toDate && fromDate > toDate) {

        message.textContent =
            "The From Date cannot be later than the To Date.";

        message.style.color = "#dc2626";

        return;

    }


    // BUILD FILTER PARAMETERS

    const params = new URLSearchParams();

    if (courseId) params.set("course_id", courseId);

    if (fromDate) params.set("from_date", fromDate);

    if (toDate) params.set("to_date", toDate);

    const queryString = params.toString();

    const endpoint =
        `/lecturer/attendance-history${queryString ? `?${queryString}` : ""}`;


    // LOADING STATE

    message.textContent = "Loading attendance history...";

    message.style.color = "#64748b";

    tableBody.innerHTML = `
        <tr>
            <td colspan="10">Loading attendance history...</td>
        </tr>
    `;


    try {

        const result = await apiRequest(endpoint, {
            method: "GET"
        });

        console.log("ATTENDANCE HISTORY RESPONSE:", result);

        const history = Array.isArray(result.history)
            ? result.history
            : [];

        tableBody.innerHTML = "";


        // NO RECORDS

        if (history.length === 0) {

            tableBody.innerHTML = `
                <tr>
                    <td colspan="10">
                        No attendance history found for the selected filters.
                    </td>
                </tr>
            `;

            message.textContent = "No attendance history found.";

            message.style.color = "#64748b";

            return;

        }


        // DISPLAY HISTORY

        history.forEach(session => {

            const stats = session.statistics || {};

            const row = document.createElement("tr");


            // COURSE

            const courseCell = document.createElement("td");

            courseCell.textContent =
                `${session.course_code || "N/A"} - ${session.course_title || "Unknown Course"}`;


            // DATE

            const dateCell = document.createElement("td");

            dateCell.textContent =
                formatHistoryDate(session.session_date);


            // TIME

            const timeCell = document.createElement("td");

            timeCell.textContent =
                `${formatHistoryTime(session.start_time)} - ${formatHistoryTime(session.end_time)}`;


            // ENROLLED

            const enrolledCell = document.createElement("td");

            enrolledCell.textContent =
                stats.total_students ?? 0;


            // PRESENT

            const presentCell = document.createElement("td");

            presentCell.textContent =
                stats.present ?? 0;


            // ABSENT

            const absentCell = document.createElement("td");

            absentCell.textContent =
                stats.absent ?? 0;


            // LATE

            const lateCell = document.createElement("td");

            lateCell.textContent =
                stats.late ?? 0;


            // ATTENDANCE RATE

            const rateCell = document.createElement("td");

            rateCell.textContent =
                `${stats.attendance_percentage ?? 0}%`;


            // STATUS

            const statusCell = document.createElement("td");

            const statusBadge = document.createElement("span");

            if (session.is_ended) {

                statusBadge.textContent = "Completed";

                statusBadge.className = "status completed";

            } else if (session.is_active) {

                statusBadge.textContent = "Active";

                statusBadge.className = "status active";

            } else {

                statusBadge.textContent = "Inactive";

                statusBadge.className = "status inactive";

            }

            statusCell.appendChild(statusBadge);


            // VIEW RECORDS

            const recordsCell = document.createElement("td");

            const viewButton = document.createElement("button");

            viewButton.type = "button";

            viewButton.textContent = "View Records";

            viewButton.className = "history-view-button";

            viewButton.addEventListener("click", () => {
                loadSessionAttendance(session.id);
            });

            recordsCell.appendChild(viewButton);


            // ADD ROW

            row.append(
                courseCell,
                dateCell,
                timeCell,
                enrolledCell,
                presentCell,
                absentCell,
                lateCell,
                rateCell,
                statusCell,
                recordsCell
            );

            tableBody.appendChild(row);

        });


        message.textContent =
            `${history.length} attendance session(s) found.`;

        message.style.color = "#15803d";


    } catch (error) {

        console.error("Attendance history loading error:", error);

        message.textContent =
            error.message || "Unable to load attendance history.";

        message.style.color = "#dc2626";

        tableBody.innerHTML = `
            <tr>
                <td colspan="10">
                    Failed to load attendance history.
                    Check the browser console for details.
                </td>
            </tr>
        `;

    }

}


// ======================================
// ATTENDANCE HISTORY FILTER CONTROLS
// ======================================


// APPLY FILTERS

const applyHistoryFiltersButton =
    document.getElementById("applyHistoryFilters");

if (applyHistoryFiltersButton) {

    applyHistoryFiltersButton.addEventListener(
        "click",
        loadAttendanceHistory
    );

}


// CLEAR FILTERS

const clearHistoryFiltersButton =
    document.getElementById("clearHistoryFilters");

if (clearHistoryFiltersButton) {

    clearHistoryFiltersButton.addEventListener(
        "click",
        async function() {

            document.getElementById("historyCourseFilter").value = "";

            document.getElementById("historyFromDate").value = "";

            document.getElementById("historyToDate").value = "";

            await loadAttendanceHistory();

        }
    );

}


// REFRESH HISTORY

const refreshAttendanceHistoryButton =
    document.getElementById("refreshAttendanceHistory");

if (refreshAttendanceHistoryButton) {

    refreshAttendanceHistoryButton.addEventListener(
        "click",
        async function() {

            this.disabled = true;

            const originalText = this.textContent;

            this.textContent = "Refreshing...";

            try {

                await loadAttendanceHistory();

            } finally {

                this.disabled = false;

                this.textContent = originalText;

            }

        }
    );

}


// ======================================
// REFRESH DASHBOARD
// ======================================

const refreshButton =
    document.getElementById("refreshButton");

if (refreshButton) {

    refreshButton.addEventListener("click", async function() {

        this.disabled = true;

        this.textContent = "Refreshing...";

        try {

            await loadLecturerDashboard();

            await loadAttendanceSessions();

            populateHistoryCourseFilter();

            await loadAttendanceHistory();

        } finally {

            this.disabled = false;

            this.textContent = "Refresh";

        }

    });

}


// ======================================
// LOGOUT
// ======================================

const logoutButton = document.getElementById("logoutButton");

if (logoutButton) {

    logoutButton.addEventListener("click", function() {

        sessionStorage.removeItem("attendanceToken");

        sessionStorage.removeItem("attendanceUser");

        window.location.href = "login.html";

    });

}


// ======================================
// INITIALIZE DASHBOARD
// ======================================

async function initializeDashboard() {

    await loadLecturerDashboard();

    await loadLecturerVenues();

    populateHistoryCourseFilter();

    await loadAttendanceSessions();

    await loadAttendanceHistory();

}

initializeDashboard();


// ======================================
// GENERATE STUDENT ATTENDANCE REPORT
// ======================================

const generateAttendanceReportButton = document.getElementById(
    "generateAttendanceReport"
);


if (generateAttendanceReportButton) {

    generateAttendanceReportButton.addEventListener(
        "click",
        async function() {

            const courseId = document.getElementById(
                "reportCourseSelect"
            ).value;

            const fromDate = document.getElementById(
                "reportFromDate"
            ).value;

            const toDate = document.getElementById(
                "reportToDate"
            ).value;

            const message = document.getElementById(
                "attendanceReportMessage"
            );

            const summary = document.getElementById(
                "attendanceReportSummary"
            );

            const content = document.getElementById(
                "attendanceReportContent"
            );

            const tableBody = document.getElementById(
                "attendanceReportTableBody"
            );


            // VALIDATE COURSE

            if (!courseId) {

                message.textContent = "Please select a course.";

                message.style.color = "red";

                return;

            }


            // VALIDATE DATE RANGE

            if (fromDate && toDate && fromDate > toDate) {

                message.textContent =
                    "The starting date cannot be later than the ending date.";

                message.style.color = "red";

                return;

            }


            try {

                this.disabled = true;

                this.textContent = "Generating Report...";

                message.textContent =
                    "Generating attendance report. Please wait...";

                message.style.color = "#64748b";

                summary.style.display = "none";

                content.style.display = "none";


                // BUILD API REQUEST

                const params = new URLSearchParams({

                    course_id: courseId

                });


                if (fromDate) {

                    params.append("from_date", fromDate);

                }


                if (toDate) {

                    params.append("to_date", toDate);

                }

                const semesterId = document.getElementById("reportSemesterSelect")?.value || "";
                if (semesterId) params.append("semester_id", semesterId);

                // REQUEST REPORT FROM BACKEND

                const result = await apiRequest(

                    `/lecturer/attendance-report?${params.toString()}`,

                    {
                        method: "GET"
                    }

                );


                // SAVE REPORT FOR PDF EXPORT

                latestAttendanceReport = result;


                // DISPLAY SUMMARY

                document.getElementById(
                    "reportTotalStudents"
                ).textContent = result.summary.total_students;

                document.getElementById(
                    "reportTotalClasses"
                ).textContent = result.summary.total_classes;


                // DISPLAY COURSE TITLE

                document.getElementById(
                    "attendanceReportCourseTitle"
                ).textContent =

                    `${result.course.course_code} - ${result.course.course_title}`;


                // CLEAR OLD TABLE DATA

                tableBody.innerHTML = "";


                // CHECK IF STUDENTS EXIST

                if (!result.students || result.students.length === 0) {

                    tableBody.innerHTML = `
                        <tr>
                            <td colspan="7">
                                No enrolled students found for this course.
                            </td>
                        </tr>
                    `;

                } else {

                    result.students.forEach((student, index) => {

                        const row = document.createElement("tr");


                        const values = [

                            index + 1,

                            student.full_name,

                            student.matric_number,

                            student.total_classes,

                            student.classes_attended,

                            student.classes_missed,

                            `${student.attendance_percentage}%`

                        ];


                        values.forEach(value => {

                            const cell = document.createElement("td");

                            cell.textContent = value;

                            row.appendChild(cell);

                        });


                        tableBody.appendChild(row);

                    });

                }


                summary.style.display = "grid";

                content.style.display = "block";

                message.textContent =
                    "Attendance report generated successfully.";

                message.style.color = "green";


                // SCROLL TO REPORT

                content.scrollIntoView({

                    behavior: "smooth",

                    block: "start"

                });


            } catch (error) {

                console.error(
                    "Attendance report error:",
                    error
                );

                message.textContent = error.message;

                message.style.color = "red";

            } finally {

                this.disabled = false;

                this.textContent = "Generate Report";

            }

        }

    );

}


// ======================================
// EXPORT ATTENDANCE REPORT AS PDF
// ======================================

const exportReportPDFButton = document.getElementById(
    "exportReportPDF"
);

if (exportReportPDFButton) {

    exportReportPDFButton.addEventListener("click", function () {

        // CHECK IF A REPORT HAS BEEN GENERATED

        if (!latestAttendanceReport) {

            alert("Please generate an attendance report first.");

            return;

        }


        // CHECK PDF LIBRARIES

        if (!window.jspdf || !window.jspdf.jsPDF) {

            alert(
                "PDF library could not load. Please check your internet connection and refresh the page."
            );

            return;

        }


        const { jsPDF } = window.jspdf;

        const doc = new jsPDF("landscape");

        const report = latestAttendanceReport;

        const course = report.course || {};

        const summary = report.summary || {};

        const students = Array.isArray(report.students)
            ? report.students
            : [];

        const reportPeriod = report.report_period || {};


        // CHECK AUTOTABLE PLUGIN

        if (typeof doc.autoTable !== "function") {

            alert(
                "The PDF table library could not load. Please refresh the page and try again."
            );

            return;

        }


        // ======================================
        // DOCUMENT TITLE
        // ======================================

        doc.setFontSize(20);

        doc.setFont("helvetica", "bold");

        doc.text("STUDENT ATTENDANCE REPORT", 148, 18, {
            align: "center"
        });


        // ======================================
        // COURSE INFORMATION
        // ======================================

        doc.setFontSize(11);

        doc.setFont("helvetica", "normal");

        const courseCode = course.course_code || "N/A";

        const courseTitle =
            course.course_title ||
            course.title ||
            "Untitled Course";

        doc.text(
            `Course: ${courseCode} - ${courseTitle}`,
            14,
            32
        );

        doc.text(
            `Total Students: ${summary.total_students ?? students.length}`,
            14,
            40
        );

        doc.text(
            `Total Classes Held: ${summary.total_classes ?? 0}`,
            14,
            48
        );


        // REPORTING PERIOD

        const fromDate = reportPeriod.from_date || "Not specified";

        const toDate = reportPeriod.to_date || "Not specified";

        doc.text(
            `From: ${fromDate}    To: ${toDate}`,
            14,
            56
        );


        // ======================================
        // STUDENT ATTENDANCE TABLE
        // ======================================

        const tableRows = students.map((student, index) => [

            index + 1,

            student.full_name || "Unknown Student",

            student.matric_number || "N/A",

            student.total_classes ?? 0,

            student.classes_attended ?? 0,

            student.classes_missed ?? 0,

            `${student.attendance_percentage ?? 0}%`

        ]);


        doc.autoTable({

            startY: 65,

            head: [[
                "S/N",
                "Student Name",
                "Matric Number",
                "Total Classes",
                "Attended",
                "Missed",
                "Attendance"
            ]],

            body: tableRows,

            theme: "grid",

            styles: {
                fontSize: 9,
                cellPadding: 3
            },

            headStyles: {
                fillColor: [30, 64, 175],
                textColor: 255,
                fontStyle: "bold"
            },

            alternateRowStyles: {
                fillColor: [240, 245, 250]
            },

            margin: {
                left: 14,
                right: 14
            },

            didDrawPage: function () {
                // Footer is added below after all pages are created.
            }

        });


        // ======================================
        // FOOTER
        // ======================================

        const pageCount = doc.internal.getNumberOfPages();

        for (let i = 1; i <= pageCount; i++) {

            doc.setPage(i);

            doc.setFontSize(8);

            doc.setFont("helvetica", "normal");

            doc.text(
                `Generated on: ${new Date().toLocaleString("en-NG")}`,
                14,
                doc.internal.pageSize.height - 10
            );

            doc.text(
                `Page ${i} of ${pageCount}`,
                doc.internal.pageSize.width - 14,
                doc.internal.pageSize.height - 10,
                { align: "right" }
            );

        }


        // ======================================
        // DOWNLOAD PDF
        // ======================================

        const safeCourseCode = String(courseCode).replace(
            /[^a-z0-9_-]/gi,
            "_"
        );

        const fileName =
            `${safeCourseCode}_Attendance_Report.pdf`;

        doc.save(fileName);

    });

}

// ======================================
// EXPORT ATTENDANCE REPORT AS EXCEL
// ======================================

const exportReportExcelButton = document.getElementById("exportReportExcel");

if (exportReportExcelButton) {
    exportReportExcelButton.addEventListener("click", () => {
        if (!latestAttendanceReport) {
            alert("Please generate an attendance report first.");
            return;
        }

        if (!window.XLSX) {
            alert("Excel export library could not load. Check your internet connection and refresh.");
            return;
        }

        const report = latestAttendanceReport;
        const course = report.course || {};
        const summary = report.summary || {};
        const period = report.report_period || {};
        const students = Array.isArray(report.students) ? report.students : [];

        const rows = students.map((student, index) => ({
            "S/N": index + 1,
            "Student Name": student.full_name || "Unknown Student",
            "Matric Number": student.matric_number || "N/A",
            "Total Classes": student.total_classes ?? 0,
            "Attended": student.classes_attended ?? 0,
            "Missed": student.classes_missed ?? 0,
            "Attendance Percentage": `${student.attendance_percentage ?? 0}%`
        }));

        const workbook = XLSX.utils.book_new();
        const worksheet = XLSX.utils.aoa_to_sheet([
            ["STUDENT ATTENDANCE REPORT"],
            ["Course", `${course.course_code || "N/A"} - ${course.course_title || course.title || "Untitled Course"}`],
            ["Total Students", summary.total_students ?? students.length],
            ["Total Classes", summary.total_classes ?? 0],
            ["From Date", period.from_date || "Not specified"],
            ["To Date", period.to_date || "Not specified"],
            [],
            ["S/N", "Student Name", "Matric Number", "Total Classes", "Attended", "Missed", "Attendance Percentage"]
        ]);

        if (rows.length) {
            XLSX.utils.sheet_add_json(worksheet, rows, { origin: "A9", skipHeader: true });
        }

        worksheet["!cols"] = [
            { wch: 8 }, { wch: 30 }, { wch: 20 }, { wch: 15 },
            { wch: 12 }, { wch: 12 }, { wch: 24 }
        ];
        XLSX.utils.book_append_sheet(workbook, worksheet, "Attendance Report");

        const safeCourseCode = String(course.course_code || "Course").replace(/[^a-z0-9_-]/gi, "_");
        XLSX.writeFile(workbook, `${safeCourseCode}_Attendance_Report.xlsx`);
    });
}
