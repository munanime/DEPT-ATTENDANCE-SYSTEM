// ======================================
// STUDENT DASHBOARD
// ======================================

const API_URL = "http://localhost:3000/api";

const token = sessionStorage.getItem("attendanceToken");
const storedUser = sessionStorage.getItem("attendanceUser");

let loggedInUser = null;


// ======================================
// PROTECT DASHBOARD
// ======================================

if (!token || !storedUser) {

    window.location.href = "login.html";

} else {

    try {

        loggedInUser = JSON.parse(storedUser);

        if (!loggedInUser) {
            throw new Error("Invalid user information.");
        }

        if (loggedInUser.role !== "student") {
            throw new Error("This dashboard is for students only.");
        }

    } catch (error) {

        console.error("Authentication Error:", error);

        sessionStorage.removeItem("attendanceToken");
        sessionStorage.removeItem("attendanceUser");

        window.location.href = "login.html";

    }

}


// ======================================
// API REQUEST HELPER
// ======================================

async function apiRequest(endpoint, options = {}) {

    const response = await fetch(
        `${API_URL}/student${endpoint}`,
        {
            ...options,

            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`,
                ...options.headers
            }
        }
    );

    let data;

    try {
        data = await response.json();
    } catch (error) {
        throw new Error("Server returned an invalid response.");
    }

    console.log("API RESPONSE:", endpoint, data);

    if (!response.ok) {

        throw new Error(
            data.message || "Something went wrong."
        );

    }

    return data;

}


// ======================================
// LOAD STUDENT DASHBOARD
// ======================================

async function loadStudentDashboard() {

    try {

        const data = await apiRequest("/dashboard");

        console.log("STUDENT DASHBOARD DATA:", data);

        const student =
            data.student ||
            data.profile ||
            data.user?.profile ||
            loggedInUser?.profile;

        if (!student) {

            throw new Error(
                "Student information was not found in the API response."
            );

        }


        // ======================================
        // STUDENT INFORMATION
        // ======================================

        const fullName =
            student.full_name ||
            student.name ||
            "Not available";

        document.getElementById("studentName").textContent =
            fullName.split(" ")[0];

        document.getElementById("fullName").textContent =
            fullName;

        document.getElementById("matricNumber").textContent =
            student.matric_number ||
            student.matric_no ||
            "Not available";

        document.getElementById("department").textContent =
            student.department?.department_name ||
            student.department?.name ||
            student.department_name ||
            "Not available";

        document.getElementById("studentRole").textContent =
            student.role ||
            loggedInUser?.role ||
            "Student";


        // ======================================
        // ATTENDANCE STATISTICS
        // ======================================

        const statistics = data.statistics || {};

        document.getElementById("totalClasses").textContent =
            statistics.total_classes ?? 0;

        document.getElementById("classesAttended").textContent =
            statistics.attended_classes ?? 0;

        document.getElementById("classesMissed").textContent =
            statistics.missed_classes ?? 0;

        document.getElementById("attendanceRate").textContent =
            `${statistics.attendance_percentage ?? 0}%`;


        // ======================================
        // ATTENDANCE HISTORY
        // ======================================

        displayAttendanceHistory(
            data.attendance_history || [],
            data.courses || []
        );


    } catch (error) {

        console.error("Dashboard Error:", error);

        document.getElementById("studentName").textContent =
            "Student";

        document.getElementById("fullName").textContent =
            "Unable to load";

        document.getElementById("matricNumber").textContent =
            "Unable to load";

        document.getElementById("department").textContent =
            "Unable to load";

        document.getElementById("studentRole").textContent =
            "Student";

        document.getElementById("attendanceHistory").innerHTML = `
            <tr>
                <td colspan="3">
                    Unable to load attendance information.
                </td>
            </tr>
        `;

    }

}


// ======================================
// DISPLAY ATTENDANCE HISTORY
// ======================================

function displayAttendanceHistory(records, courses) {

    const historyContainer =
        document.getElementById("attendanceHistory");

    if (!historyContainer) return;

    if (!records || records.length === 0) {

        historyContainer.innerHTML = `
            <tr>
                <td colspan="3">
                    No attendance records available yet.
                </td>
            </tr>
        `;

        return;

    }

    historyContainer.innerHTML = "";

    records.forEach(record => {

        const course = courses.find(
            item => String(item.id) === String(record.course_id)
        );

        const courseName = course
            ? `${course.course_code} - ${course.course_title}`
            : "Course";

        const date = record.recorded_at
            ? new Date(record.recorded_at).toLocaleDateString()
            : "Not available";

        const status = record.status || "Unknown";

        const row = document.createElement("tr");

        const courseCell = document.createElement("td");
        courseCell.textContent = courseName;

        const dateCell = document.createElement("td");
        dateCell.textContent = date;

        const statusCell = document.createElement("td");

        statusCell.textContent =
            status.charAt(0).toUpperCase() + status.slice(1);

        statusCell.className =
            `attendance-status ${status.toLowerCase()}`;

        row.append(
            courseCell,
            dateCell,
            statusCell
        );

        historyContainer.appendChild(row);

    });

}


// ======================================
// LOAD AVAILABLE ATTENDANCE SESSIONS
// ======================================

async function loadAvailableSessions() {

    const container =
        document.getElementById("availableSessions");

    const sessionSelect =
        document.getElementById("sessionSelect");

    if (!container || !sessionSelect) return;

    try {

        const data = await apiRequest("/available-sessions");

        const sessions = data.sessions || [];

        container.innerHTML = "";

        sessionSelect.innerHTML = `
            <option value="">
                Select an available session
            </option>
        `;

        if (sessions.length === 0) {

            container.innerHTML = `
                <div class="no-sessions">
                    <p>No active attendance sessions available.</p>
                </div>
            `;

            return;

        }


        // ======================================
        // DISPLAY AVAILABLE SESSIONS
        // ======================================

        for (const session of sessions) {

            let courseName = "Course";

            try {

                const details = await apiRequest(
                    `/sessions/${session.id}`
                );

                if (details.course) {

                    courseName =
                        `${details.course.course_code} - ${details.course.course_title}`;

                }

            } catch (error) {

                console.error(
                    "Unable to load course details:",
                    error
                );

            }


            // SESSION CARD

            const card = document.createElement("div");

            card.className = "available-session-card";

            const heading = document.createElement("h3");

            heading.textContent = courseName;

            const date = document.createElement("p");

            date.textContent =
                `Date: ${session.session_date || "Not available"}`;

            const time = document.createElement("p");

            time.textContent =
                `Time: ${session.start_time || ""} - ${session.end_time || ""}`;

            const status = document.createElement("span");

            status.className = "active-session-badge";

            status.textContent = "Attendance Active";


            // SELECT SESSION BUTTON

            const selectButton = document.createElement("button");

            selectButton.type = "button";

            selectButton.textContent = "Select Session";

            selectButton.className = "select-session-button";

            selectButton.addEventListener("click", function () {

                sessionSelect.value = session.id;

                document.getElementById("attendanceCode").focus();

            });


            card.append(
                heading,
                date,
                time,
                status,
                selectButton
            );

            container.appendChild(card);


            // ADD SESSION TO DROPDOWN

            const option = document.createElement("option");

            option.value = session.id;

            option.textContent = courseName;

            sessionSelect.appendChild(option);

        }

    } catch (error) {

        console.error("Available Sessions Error:", error);

        container.innerHTML = `
            <p class="error-message">
                Unable to load available sessions.
                Please refresh the page.
            </p>
        `;

    }

}


// ======================================
// MARK ATTENDANCE
// ======================================

const attendanceForm =
    document.getElementById("attendanceForm");

if (attendanceForm) {

    attendanceForm.addEventListener("submit", async function(event) {

        event.preventDefault();

        const sessionId =
            document.getElementById("sessionSelect").value;

        const attendanceCode =
            document.getElementById("attendanceCode").value.trim();

        const message =
            document.getElementById("attendanceMessage");

        const submitButton =
            document.getElementById("submitAttendanceButton");


        // VALIDATE SESSION

        if (!sessionId) {

            message.textContent =
                "Please select a course session.";

            message.style.color = "red";

            return;

        }


        // VALIDATE ATTENDANCE CODE

        if (!/^\d{6}$/.test(attendanceCode)) {

            message.textContent =
                "Please enter a valid 6-digit attendance code.";

            message.style.color = "red";

            return;

        }


        try {

            submitButton.disabled = true;

            submitButton.textContent = "Submitting...";

            message.textContent = "";


            // SEND ATTENDANCE REQUEST

            const data = await apiRequest("/mark-attendance", {

                method: "POST",

                body: JSON.stringify({

                    session_id: sessionId,

                    attendance_code: attendanceCode

                })

            });


            message.textContent =
                data.message || "Attendance marked successfully.";

            message.style.color = "green";


            // CLEAR FORM

            attendanceForm.reset();


            // REFRESH DASHBOARD

            await loadStudentDashboard();

            await loadAvailableSessions();


        } catch (error) {

            console.error("Mark Attendance Error:", error);

            message.textContent = error.message;

            message.style.color = "red";

        } finally {

            submitButton.disabled = false;

            submitButton.textContent = "Mark Attendance";

        }

    });

}


// ======================================
// LOGOUT
// ======================================

const logoutButton =
    document.getElementById("logoutButton");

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

loadStudentDashboard();

loadAvailableSessions();