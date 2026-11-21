// ======================================
// LECTURER DASHBOARD
// ======================================

const API_URL = "http://localhost:3000/api";

const token = sessionStorage.getItem("attendanceToken");
const storedUser = sessionStorage.getItem("attendanceUser");

let user;
let courseMap = new Map();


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
// DISPLAY DATE
// ======================================

document.getElementById("currentDate").textContent =
    new Date().toLocaleDateString("en-NG", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
    });


// ======================================
// LOAD LECTURER DASHBOARD
// ======================================

async function loadLecturerDashboard() {

    const message = document.getElementById("dashboardMessage");

    const coursesContainer =
        document.getElementById("coursesContainer");

    try {

        message.textContent = "Loading dashboard...";

        const response = await fetch(
            `${API_URL}/lecturer/dashboard`,
            {
                method: "GET",

                headers: {
                    "Authorization": `Bearer ${token}`,
                    "Content-Type": "application/json"
                }
            }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {

            throw new Error(
                result.message || "Unable to load lecturer dashboard."
            );

        }


        // LECTURER INFORMATION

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


        // BUILD COURSE LOOKUP MAP

        courseMap.clear();

        courses.forEach(course => {

            const courseId = course.id || course.course_id;

            if (courseId) {

                courseMap.set(String(courseId), course);

            }

        });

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


    // POPULATE COURSE SELECTION DROPDOWN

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


    // CHECK ASSIGNED COURSES

    if (!courses.length) {

        container.innerHTML =
            "<p>No courses have been assigned to you yet.</p>";

        return;

    }


    // DISPLAY COURSE CARDS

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

        card.append(title, code, students, sessions);

        container.appendChild(card);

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

        return (
            `${course.course_code || ""} - ${course.course_title || course.title || ""}`.trim()
        );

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

        const response = await fetch(
            `${API_URL}/lecturer/sessions`,
            {
                method: "GET",

                headers: {
                    "Authorization": `Bearer ${token}`,
                    "Content-Type": "application/json"
                }
            }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {

            throw new Error(
                result.message || "Unable to load sessions."
            );

        }

        const sessions = result.sessions || [];

        table.innerHTML = "";

        if (!sessions.length) {

            table.innerHTML = `
                <tr>
                    <td colspan="7">
                        No attendance sessions available.
                    </td>
                </tr>
            `;

            return;

        }


        // DISPLAY EACH SESSION

        sessions.forEach(session => {

            const row = document.createElement("tr");


            // COURSE

            const courseCell = document.createElement("td");

            courseCell.textContent = getCourseName(session);


            // DATE

            const dateCell = document.createElement("td");

            dateCell.textContent = session.session_date
                ? new Date(session.session_date + "T00:00:00").toLocaleDateString("en-NG")
                : "N/A";


            // OPENING TIME

            const openingCell = document.createElement("td");

            openingCell.textContent =
                session.start_time || "N/A";


            // CLOSING TIME

            const closingCell = document.createElement("td");

            closingCell.textContent =
                session.end_time || "N/A";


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

            if (session.is_ended === true) {

                const endedMessage = document.createElement("span");

                endedMessage.textContent = "Permanently closed";

                endedMessage.className = "ended-message";

                actionsCell.appendChild(endedMessage);

            } else {

                // START OR END BUTTON

                const actionButton = document.createElement("button");

                if (session.is_active === true) {

                    actionButton.textContent = "End Attendance";

                    actionButton.className = "end-session-button";

                    actionButton.addEventListener("click", function() {

                        updateAttendanceSession(
                            session.id,
                            "deactivate"
                        );

                    });

                } else {

                    actionButton.textContent = "Start Attendance";

                    actionButton.className = "start-session-button";

                    actionButton.addEventListener("click", function() {

                        updateAttendanceSession(
                            session.id,
                            "activate"
                        );

                    });

                }

                actionsCell.appendChild(actionButton);


                // CLOSE PERMANENTLY BUTTON

                const closeButton = document.createElement("button");

                closeButton.textContent = "Close Permanently";

                closeButton.className = "close-session-button";

                closeButton.addEventListener("click", function() {

                    permanentlyCloseSession(session.id);

                });

                actionsCell.appendChild(closeButton);

            }


            // ADD ALL SEVEN CELLS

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
                <td colspan="7">
                    Unable to load attendance sessions.
                </td>
            </tr>
        `;

    }

}


// ======================================
// START OR TEMPORARILY END ATTENDANCE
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


    const confirmed = confirm(confirmationMessage);

    if (!confirmed) {

        return;

    }


    try {

        const response = await fetch(
            `${API_URL}/lecturer/sessions/${encodeURIComponent(sessionId)}/${action}`,
            {
                method: "PATCH",

                headers: {
                    "Authorization": `Bearer ${token}`,
                    "Content-Type": "application/json"
                }
            }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {

            throw new Error(
                result.message || "Unable to update attendance session."
            );

        }


        alert(
            result.message ||
            (action === "activate"
                ? "Attendance started successfully!"
                : "Attendance ended successfully!")
        );


        await loadAttendanceSessions();

        await loadLecturerDashboard();

    } catch (error) {

        console.error("Attendance update error:", error);

        alert(error.message);

    }

}


// ======================================
// PERMANENTLY CLOSE ATTENDANCE SESSION
// ======================================

async function permanentlyCloseSession(sessionId) {

    const confirmed = confirm(
        "WARNING!\n\n" +
        "You are about to PERMANENTLY CLOSE this attendance session.\n\n" +
        "Students will no longer be able to mark attendance.\n\n" +
        "You will NOT be able to restart this session.\n\n" +
        "Are you absolutely sure you want to continue?"
    );

    if (!confirmed) {

        return;

    }


    const secondConfirmation = confirm(
        "Final confirmation: permanently close this attendance session?"
    );

    if (!secondConfirmation) {

        return;

    }


    try {

        const response = await fetch(
            `${API_URL}/lecturer/sessions/${encodeURIComponent(sessionId)}/close`,
            {
                method: "PATCH",

                headers: {
                    "Authorization": `Bearer ${token}`,
                    "Content-Type": "application/json"
                }
            }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {

            throw new Error(
                result.message || "Unable to permanently close session."
            );

        }


        alert(
            result.message ||
            "Attendance session permanently closed successfully."
        );


        await loadAttendanceSessions();

        await loadLecturerDashboard();

    } catch (error) {

        console.error("Permanent closure error:", error);

        alert(error.message);

    }

}


// ======================================
// CREATE ATTENDANCE SESSION
// ======================================

const createSessionForm =
    document.getElementById("createSessionForm");

if (createSessionForm) {

    createSessionForm.addEventListener("submit", async function(event) {

        event.preventDefault();

        const courseId =
            document.getElementById("courseSelect").value;

        const sessionDate =
            document.getElementById("sessionDate").value;

        const startTime =
            document.getElementById("startTime").value;

        const endTime =
            document.getElementById("endTime").value;

        const message =
            document.getElementById("createSessionMessage");

        const button =
            document.getElementById("createSessionButton");

        const generatedCodeContainer =
            document.getElementById("generatedCodeContainer");

        const generatedAttendanceCode =
            document.getElementById("generatedAttendanceCode");


        // VALIDATE FORM

        if (!courseId || !sessionDate || !startTime || !endTime) {

            message.textContent =
                "Please complete all fields.";

            message.style.color = "red";

            return;

        }


        // VALIDATE TIME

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


            const response = await fetch(
                `${API_URL}/lecturer/sessions`,
                {
                    method: "POST",

                    headers: {
                        "Authorization": `Bearer ${token}`,
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({

                        course_id: courseId,

                        session_date: sessionDate,

                        start_time: startTime,

                        end_time: endTime

                    })

                }
            );


            const result = await response.json();


            if (!response.ok || !result.success) {

                throw new Error(
                    result.message ||
                    "Unable to create attendance session."
                );

            }


            message.textContent =
                result.message ||
                "Attendance session created successfully!";

            message.style.color = "green";


            // DISPLAY GENERATED ATTENDANCE CODE

            const attendanceCode =
                result.session?.attendance_code ||
                result.attendance_code;

            if (attendanceCode) {

                generatedAttendanceCode.textContent =
                    String(attendanceCode);

                generatedCodeContainer.style.display = "block";

            } else {

                generatedCodeContainer.style.display = "none";

                console.error(
                    "Attendance code was not returned by backend:",
                    result
                );

                message.textContent +=
                    " However, no attendance code was returned. Please check the backend response.";

            }


            createSessionForm.reset();


            await loadLecturerDashboard();

            await loadAttendanceSessions();


            // BRING GENERATED CODE INTO VIEW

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

        } finally {

            this.disabled = false;

            this.textContent = "Refresh";

        }

    });

}


// ======================================
// LOGOUT
// ======================================

document.getElementById("logoutButton")
    .addEventListener("click", function() {

        sessionStorage.removeItem("attendanceToken");

        sessionStorage.removeItem("attendanceUser");

        window.location.href = "login.html";

    });


// ======================================
// INITIALIZE DASHBOARD
// ======================================

async function initializeDashboard() {

    await loadLecturerDashboard();

    await loadAttendanceSessions();

}

initializeDashboard();