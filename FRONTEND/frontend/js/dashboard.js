// ======================================
// STUDENT DASHBOARD
// ======================================

const API_URL = API_ORIGIN + "/api";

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
// STUDENT COURSE REGISTRATION
// ======================================

function showCourseRegistrationMessage(message, isError = false) {
    const element = document.getElementById("courseRegistrationMessage");
    if (!element) return;
    element.textContent = message || "";
    element.className = `course-registration-message ${isError ? "error" : "success"}`;
}

function createCourseCard(course, registered) {
    const card = document.createElement("article");
    card.className = "student-course-card";

    const title = document.createElement("h4");
    title.textContent = `${course.course_code || "Course"} — ${course.course_title || ""}`;

    const department = document.createElement("p");
    department.textContent = "Department course";

    const status = document.createElement("span");
    status.className = registered ? "course-registration-badge registered" : "course-registration-badge available";
    status.textContent = registered ? "Registered" : "Available";

    const action = document.createElement("button");
    action.type = "button";
    action.className = registered ? "course-drop-button" : "course-register-button";
    action.textContent = registered ? "Drop course" : "Register";
    action.dataset.courseId = course.id;
    action.dataset.action = registered ? "drop" : "register";

    card.append(title, department, status, action);
    return card;
}

async function loadStudentCourses() {
    const availableContainer = document.getElementById("availableCourses");
    const registeredContainer = document.getElementById("myRegisteredCourses");
    if (!availableContainer || !registeredContainer) return;

    availableContainer.innerHTML = "<p>Loading available courses...</p>";
    registeredContainer.innerHTML = "<p>Loading your registered courses...</p>";

    try {
        const data = await apiRequest("/available-courses");
        const courses = data.courses || [];
        const registered = courses.filter(course => course.is_enrolled);
        const available = courses.filter(course => !course.is_enrolled);

        registeredContainer.innerHTML = "";
        availableContainer.innerHTML = "";

        if (!registered.length) {
            registeredContainer.innerHTML = "<p>You have not registered for any courses yet.</p>";
        } else {
            registered.forEach(course => registeredContainer.appendChild(createCourseCard(course, true)));
        }

        if (!available.length) {
            availableContainer.innerHTML = "<p>No additional active courses are currently available.</p>";
        } else {
            available.forEach(course => availableContainer.appendChild(createCourseCard(course, false)));
        }
    } catch (error) {
        console.error("Student Course Registration Load Error:", error);
        registeredContainer.innerHTML = "<p>Unable to load your registered courses.</p>";
        availableContainer.innerHTML = "<p>Unable to load available courses. Please refresh.</p>";
        showCourseRegistrationMessage(error.message, true);
    }
}

document.addEventListener("click", async function(event) {
    const button = event.target.closest("button[data-action][data-course-id]");
    if (!button) return;

    const action = button.dataset.action;
    const courseId = button.dataset.courseId;
    if (!courseId || !["register", "drop"].includes(action)) return;

    if (action === "drop" && !window.confirm(
        "Are you sure you want to drop this course? You cannot drop it after attendance has been recorded."
    )) return;

    button.disabled = true;
    showCourseRegistrationMessage(action === "register" ? "Registering for course..." : "Removing course registration...");

    try {
        const endpoint = action === "register"
            ? `/register-course/${encodeURIComponent(courseId)}`
            : `/drop-course/${encodeURIComponent(courseId)}`;

        const result = await apiRequest(endpoint, { method: action === "register" ? "POST" : "DELETE" });
        showCourseRegistrationMessage(result.message || "Course registration updated successfully.");
        await loadStudentCourses();
        await loadStudentDashboard();
        await loadAvailableSessions();
    } catch (error) {
        console.error("Course Registration Action Error:", error);
        showCourseRegistrationMessage(error.message, true);
        button.disabled = false;
    }
});

const refreshCoursesButton = document.getElementById("refreshCoursesButton");
if (refreshCoursesButton) {
    refreshCoursesButton.addEventListener("click", loadStudentCourses);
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
// GET STUDENT GPS LOCATION
// ======================================

function getStudentGPSLocation() {

    return new Promise((resolve, reject) => {

        if (!navigator.geolocation) {
            reject(new Error("Your browser does not support GPS location. Please use a modern browser."));
            return;
        }

        // Browser geolocation requires HTTPS, except on localhost.
        if (!window.isSecureContext) {
            reject(new Error("GPS requires a secure connection (HTTPS) or localhost. Open the website using its secure URL."));
            return;
        }

        navigator.geolocation.getCurrentPosition(
            position => {
                const { latitude, longitude, accuracy } = position.coords;

                if (
                    !Number.isFinite(latitude) ||
                    !Number.isFinite(longitude) ||
                    !Number.isFinite(accuracy) ||
                    latitude < -90 || latitude > 90 ||
                    longitude < -180 || longitude > 180 ||
                    accuracy <= 0
                ) {
                    reject(new Error("Your device returned invalid GPS information. Please try again."));
                    return;
                }

                if (accuracy > 200) {
                    reject(new Error(
                        `Your GPS reading accuracy is approximately ${Math.round(accuracy)}m. It must be 200m or better. This GPS-quality limit is separate from the venue's 200m attendance radius. Move to an open area, enable device location services, and try again.`
                    ));
                    return;
                }

                resolve({ latitude, longitude, accuracy });
            },
            error => {
                let message = "Unable to retrieve your GPS location. Please try again.";

                if (error.code === error.PERMISSION_DENIED) {
                    message = "Location permission was denied. Allow location access for this website in your browser settings, then try again.";
                } else if (error.code === error.POSITION_UNAVAILABLE) {
                    message = "Your current location is unavailable. Turn on device location services and try again.";
                } else if (error.code === error.TIMEOUT) {
                    message = "GPS location request timed out. Move to an area with a clearer GPS signal and try again.";
                }

                reject(new Error(message));
            },
            {
                enableHighAccuracy: true,
                timeout: 20000,
                maximumAge: 0
            }
        );

    });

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

            submitButton.textContent = "Getting GPS location...";

            message.textContent = "Please allow location access. We are checking your current position.";

            message.style.color = "#475569";

            // COLLECT A FRESH, HIGH-ACCURACY GPS READING
            const gps = await getStudentGPSLocation();

            message.textContent =
                `GPS acquired (accuracy: ${Math.round(gps.accuracy)}m). Verifying your distance from the lecture venue...`;

            submitButton.textContent = "Verifying location...";

            // SEND ATTENDANCE REQUEST WITH GPS COORDINATES.
            // The backend independently validates accuracy and venue distance.
            const data = await apiRequest("/mark-attendance", {

                method: "POST",

                body: JSON.stringify({

                    session_id: sessionId,

                    attendance_code: attendanceCode,

                    latitude: gps.latitude,

                    longitude: gps.longitude,

                    accuracy: gps.accuracy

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
// STUDENT QR CODE ATTENDANCE SCANNER
// ======================================

const startQrScannerButton =
    document.getElementById("startQrScannerButton");

const stopQrScannerButton =
    document.getElementById("stopQrScannerButton");

const qrScannerContainer =
    document.getElementById("qrScannerContainer");

const qrScannerMessage =
    document.getElementById("qrScannerMessage");

let qrScanner = null;
let qrScanInProgress = false;


// ======================================
// START QR SCANNER
// ======================================

if (startQrScannerButton) {

    startQrScannerButton.addEventListener("click", async function() {

        try {

            if (!window.Html5Qrcode) {
                throw new Error("QR scanner library failed to load. Refresh the page.");
            }

            qrScannerMessage.textContent =
                "Starting camera...";

            qrScannerMessage.style.color = "#475569";

            qrScannerContainer.style.display = "block";

            startQrScannerButton.style.display = "none";

            stopQrScannerButton.style.display = "inline-block";

            qrScanner = new Html5Qrcode("qrScannerContainer");

            await qrScanner.start(
                { facingMode: "environment" },

                {
                    fps: 10,
                    qrbox: {
                        width: 250,
                        height: 250
                    }
                },

                async function(decodedText) {

                    if (qrScanInProgress) return;

                    qrScanInProgress = true;

                    try {

                        await stopQrScanner();

                        qrScannerMessage.textContent =
                            "QR code detected! Verifying attendance...";

                        qrScannerMessage.style.color = "#475569";

                        let qrData;

                        try {
                            qrData = JSON.parse(decodedText);
                        } catch (error) {
                            throw new Error(
                                "Invalid attendance QR code. Please scan your lecturer's QR code."
                            );
                        }

                        if (!qrData.session_id || !qrData.qr_token) {
                            throw new Error(
                                "The QR code does not contain valid attendance information."
                            );
                        }

                        qrScannerMessage.textContent =
                            "Getting your GPS location...";

                        const gps = await getStudentGPSLocation();

                        qrScannerMessage.textContent =
                            "Verifying your attendance...";

                        const data = await apiRequest(
                            "/mark-attendance",
                            {
                                method: "POST",
                                body: JSON.stringify({
                                    session_id: qrData.session_id,
                                    qr_token: qrData.qr_token,
                                    latitude: gps.latitude,
                                    longitude: gps.longitude,
                                    accuracy: gps.accuracy
                                })
                            }
                        );

                        qrScannerMessage.textContent =
                            data.message ||
                            "Attendance marked successfully!";

                        qrScannerMessage.style.color = "green";

                        await loadStudentDashboard();
                        await loadAvailableSessions();

                    } catch (error) {

                        console.error(
                            "QR Attendance Error:",
                            error
                        );

                        qrScannerMessage.textContent =
                            error.message;

                        qrScannerMessage.style.color = "red";

                    } finally {
                        qrScanInProgress = false;
                    }

                },

                function(errorMessage) {
                    // Ignore normal scanning errors.
                }
            );

            qrScannerMessage.textContent =
                "Camera active. Point it at your lecturer's QR code.";

            qrScannerMessage.style.color = "green";

        } catch (error) {

            console.error("QR Scanner Error:", error);

            qrScannerMessage.textContent =
                error.message;

            qrScannerMessage.style.color = "red";

            await stopQrScanner();

        }

    });

}


// ======================================
// STOP QR SCANNER
// ======================================

async function stopQrScanner() {

    try {

        if (qrScanner) {

            if (qrScanner.isScanning) {
                await qrScanner.stop();
            }

            await qrScanner.clear();
            qrScanner = null;

        }

    } catch (error) {

        console.error(
            "Unable to stop QR scanner:",
            error
        );

    }

    if (qrScannerContainer) {
        qrScannerContainer.style.display = "none";
    }

    if (startQrScannerButton) {
        startQrScannerButton.style.display = "inline-block";
    }

    if (stopQrScannerButton) {
        stopQrScannerButton.style.display = "none";
    }

}


// ======================================
// STOP SCANNER BUTTON
// ======================================

if (stopQrScannerButton) {

    stopQrScannerButton.addEventListener("click", async function() {

        await stopQrScanner();

        if (qrScannerMessage) {
            qrScannerMessage.textContent =
                "QR scanner stopped.";

            qrScannerMessage.style.color = "#475569";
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

loadStudentCourses();