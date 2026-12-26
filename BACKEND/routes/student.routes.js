const express = require("express");
const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");

const router = express.Router();

// ======================================
// SUPABASE CONFIGURATION
// ======================================

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

const supabase = createClient(
    supabaseUrl,
    supabaseAnonKey
);

// Server-side privileged client. Only use after the student's JWT and
// all attendance/session/enrollment checks have been validated.
const supabaseAdmin = require("../config/supabaseAdmin");

// Calculate the great-circle distance between two GPS coordinates (metres).
function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
    const earthRadiusMeters = 6371000;
    const toRadians = value => value * (Math.PI / 180);

    const dLat = toRadians(lat2 - lat1);
    const dLon = toRadians(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(lat1)) *
        Math.cos(toRadians(lat2)) *
        Math.sin(dLon / 2) ** 2;

    const safeA = Math.min(1, Math.max(0, a));
    return earthRadiusMeters * 2 * Math.atan2(
        Math.sqrt(safeA),
        Math.sqrt(1 - safeA)
    );
}


// ======================================
// NIGERIAN TIME (WAT) HELPERS
// ======================================

function getLagosDateTime() {
    const formatter = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Lagos",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        fractionalSecondDigits: 3,
        hourCycle: "h23"
    });

    const parts = formatter.formatToParts(new Date());
    const values = {};

    for (const part of parts) {
        if (part.type !== "literal") {
            values[part.type] = part.value;
        }
    }

    const year = Number(values.year);
    const month = Number(values.month);
    const day = Number(values.day);
    const hour = Number(values.hour);
    const minute = Number(values.minute);
    const second = Number(values.second);
    const millisecond = Number(values.fractionalSecond || 0);

    return {
        date: `${values.year}-${values.month}-${values.day}`,
        time: `${values.hour}:${values.minute}:${values.second}`,
        timestamp: Date.UTC(
            year, month - 1, day, hour, minute, second, millisecond
        )
    };
}


// Convert Nigerian local session date/time into a comparable timestamp.
function getSessionTimestamp(sessionDate, sessionTime) {
    if (
        typeof sessionDate !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(sessionDate) ||
        typeof sessionTime !== "string" ||
        !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(sessionTime)
    ) {
        return null;
    }

    const [year, month, day] = sessionDate.split("-").map(Number);
    const [hour, minute, second = 0] = sessionTime.split(":").map(Number);

    const timestamp = Date.UTC(
        year, month - 1, day, hour, minute, second, 0
    );

    if (new Date(timestamp).toISOString().slice(0, 10) !== sessionDate) {
        return null;
    }

    return timestamp;
}


// ======================================
// AUTHENTICATION MIDDLEWARE
// ======================================

async function authenticateStudent(req, res, next) {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !/^Bearer\s+/i.test(authHeader)) {
            return res.status(401).json({
                success: false,
                message: "Authentication token is required."
            });
        }

        const token = authHeader.replace(/^Bearer\s+/i, "").trim();

        if (!token || token === "undefined" || token === "null") {
            return res.status(401).json({
                success: false,
                message: "Invalid authentication token. Please log in again."
            });
        }

        // Verify the supplied access token directly with Supabase.
        const { data: authData, error: authError } =
            await supabase.auth.getUser(token);

        if (authError || !authData || !authData.user) {
            console.error("Student token verification failed:", authError?.message || "No user returned");
            return res.status(401).json({
                success: false,
                message: "Invalid or expired token. Please log in again."
            });
        }

        const userId = authData.user.id;

        // Use the same verified token for all RLS-protected queries.
        const studentSupabase = createClient(
            supabaseUrl,
            supabaseAnonKey,
            {
                auth: {
                    persistSession: false,
                    autoRefreshToken: false,
                    detectSessionInUrl: false
                },
                global: {
                    headers: {
                        Authorization: `Bearer ${token}`
                    }
                }
            }
        );

        const { data: student, error: studentError } =
            await studentSupabase
                .from("profiles")
                .select("*")
                .eq("id", userId)
                .single();

        if (studentError || !student) {
            console.error("Student profile lookup failed:", studentError);
            return res.status(404).json({
                success: false,
                message: "Student profile not found."
            });
        }

        if (student.role !== "student") {
            return res.status(403).json({
                success: false,
                message: "Access denied. Students only."
            });
        }

        if (student.is_active === false) {
            return res.status(403).json({
                success: false,
                message: "Your student account is deactivated. Contact your department administrator."
            });
        }

        // Students must change their initial or administrator-reset password
        // before accessing dashboard, attendance, or other student features.
        if (student.must_change_password === true) {
            return res.status(403).json({
                success: false,
                code: "PASSWORD_CHANGE_REQUIRED",
                must_change_password: true,
                message: "You must change your password before accessing student features."
            });
        }

        req.student = student;
        req.studentId = userId;
        req.studentSupabase = studentSupabase;

        return next();

    } catch (error) {
        console.error("Student Authentication Error:", error);
        return res.status(500).json({
            success: false,
            message: "Authentication failed."
        });
    }
}


// ======================================
// 1. STUDENT DASHBOARD
// ======================================

router.get("/dashboard", authenticateStudent, async (req, res) => {
    try {
        const studentSupabase = req.studentSupabase;
        const student = req.student;
        const userId = req.studentId;

        // Get department information
        let department = null;

        if (student.department_id) {
            const { data } = await studentSupabase
                .from("departments")
                .select("*")
                .eq("id", student.department_id)
                .maybeSingle();

            department = data;
        }

        // Get enrolled courses
        const { data: enrollments, error: enrollmentError } =
            await studentSupabase
                .from("course_enrollments")
                .select("course_id, courses(*)")
                .eq("student_id", userId);

        if (enrollmentError) {
            throw enrollmentError;
        }

        const courses = (enrollments || [])
            .map(enrollment => enrollment.courses)
            .filter(Boolean);

        // Get attendance records
        const { data: attendanceRecords, error: attendanceError } =
            await studentSupabase
                .from("attendance")
                .select("*")
                .eq("student_id", userId);

        if (attendanceError) {
            throw attendanceError;
        }

        const records = attendanceRecords || [];

        // Calculate statistics
        const totalClasses = records.length;

        const attendedClasses = records.filter(
            record => record.status === "present"
        ).length;

        const missedClasses = records.filter(
            record => record.status === "absent"
        ).length;

        const attendancePercentage = totalClasses > 0
            ? Number(
                ((attendedClasses / totalClasses) * 100).toFixed(2)
            )
            : 0;

        // Sort attendance history
        const attendanceHistory = [...records].sort(
            (a, b) =>
                new Date(b.recorded_at) - new Date(a.recorded_at)
        );

        return res.status(200).json({
            success: true,
            message: "Student dashboard loaded successfully.",

            student: {
                id: student.id,
                full_name: student.full_name,
                matric_number: student.matric_number,
                email: student.email,
                role: student.role,
                department
            },

            courses,

            statistics: {
                total_classes: totalClasses,
                attended_classes: attendedClasses,
                missed_classes: missedClasses,
                attendance_percentage: attendancePercentage
            },

            attendance_history: attendanceHistory
        });

    } catch (error) {
        console.error("Student Dashboard Error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load student dashboard.",
            error: error.message
        });
    }
});


// ======================================
// 2. AVAILABLE ATTENDANCE SESSIONS
// GET /available-sessions
// ======================================

router.get(
    "/available-sessions",
    authenticateStudent,
    async (req, res) => {
        try {
            const db = req.studentSupabase;
            const studentId = req.studentId;

            // Get enrolled courses
            const { data: enrollments, error: enrollmentError } =
                await db
                    .from("course_enrollments")
                    .select("course_id")
                    .eq("student_id", studentId);

            if (enrollmentError) {
                throw enrollmentError;
            }

            const courseIds = (enrollments || [])
                .map(item => item.course_id);

            if (courseIds.length === 0) {
                return res.status(200).json({
                    success: true,
                    message: "You are not enrolled in any courses.",
                    sessions: []
                });
            }

            // Get active sessions that have NOT been permanently closed.
            // attendance_code is excluded for security.

            const { data: sessions, error: sessionError } =
                await db
                    .from("sessions")
                    .select(`
                        id,
                        course_id,
                        lecturer_id,
                        session_date,
                        start_time,
                        end_time,
                        is_active,
                        is_ended,
                        created_at,
                        venue_id
                    `)
                    .in("course_id", courseIds)
                    .eq("is_active", true)
                    .eq("is_ended", false)
                    .order("session_date", { ascending: false });

            if (sessionError) {
                throw sessionError;
            }

            return res.status(200).json({
                success: true,
                message: "Available sessions retrieved successfully.",
                total_sessions: sessions.length,
                sessions
            });

        } catch (error) {
            console.error("Available Sessions Error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve available sessions.",
                error: error.message
            });
        }
    }
);


// ======================================
// 3. VIEW SESSION DETAILS
// GET /sessions/:id
// ======================================

router.get(
    "/sessions/:id",
    authenticateStudent,
    async (req, res) => {
        try {
            const db = req.studentSupabase;
            const studentId = req.studentId;
            const sessionId = req.params.id;

            // Get session
            const { data: session, error: sessionError } =
                await db
                    .from("sessions")
                    .select(`
                        id,
                        course_id,
                        lecturer_id,
                        session_date,
                        start_time,
                        end_time,
                        is_active,
                        is_ended,
                        venue_id,
                        location_source,
                        venue_latitude,
                        venue_longitude,
                        allowed_radius_m
                    `)
                    .eq("id", sessionId)
                    .maybeSingle();

            if (sessionError) {
                throw sessionError;
            }

            if (!session) {
                return res.status(404).json({
                    success: false,
                    message: "Session not found."
                });
            }

            // Verify course enrollment
            const { data: enrollment, error: enrollmentError } =
                await db
                    .from("course_enrollments")
                    .select("id")
                    .eq("student_id", studentId)
                    .eq("course_id", session.course_id)
                    .maybeSingle();

            if (enrollmentError) {
                throw enrollmentError;
            }

            if (!enrollment) {
                return res.status(403).json({
                    success: false,
                    message: "You are not enrolled in this course."
                });
            }

            // Get course information
            const { data: course, error: courseError } =
                await db
                    .from("courses")
                    .select("*")
                    .eq("id", session.course_id)
                    .maybeSingle();

            if (courseError) {
                throw courseError;
            }

            return res.status(200).json({
                success: true,
                message: "Session details retrieved successfully.",
                session,
                course
            });

        } catch (error) {
            console.error("Session Details Error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve session details.",
                error: error.message
            });
        }
    }
);


// ======================================
// 4. MARK ATTENDANCE
// POST /mark-attendance
// ======================================

router.post(
    "/mark-attendance",
    authenticateStudent,
    async (req, res) => {
        try {
            const db = req.studentSupabase;
            const studentId = req.studentId;

            const {
                session_id,
                attendance_code,
                qr_token,
                latitude,
                longitude,
                accuracy
            } = req.body;

            // Validate required fields and GPS values.
            if (!session_id || (!attendance_code && !qr_token)) {
                return res.status(400).json({
                    success: false,
                    message: "Session ID and a valid QR token or attendance code are required."
                });
            }

            if (
                typeof latitude !== "number" ||
                typeof longitude !== "number" ||
                typeof accuracy !== "number" ||
                !Number.isFinite(latitude) ||
                !Number.isFinite(longitude) ||
                !Number.isFinite(accuracy) ||
                latitude < -90 || latitude > 90 ||
                longitude < -180 || longitude > 180 ||
                accuracy <= 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Valid GPS coordinates and accuracy are required."
                });
            }

            // Keep GPS measurement quality separate from the venue geofence:
            // venues now allow a 200m attendance radius, but we still require
            // the device's reported GPS accuracy to be 200m or better.
            if (accuracy > 200) {
                return res.status(403).json({
                    success: false,
                    message: "Your GPS reading must be accurate to 200m or better. This is separate from the venue's 200m attendance radius. Enable location services and try again in a clearer area.",
                    accuracy_m: Math.round(accuracy)
                });
            }

            // Fetch session by ID.
            // Do NOT filter by is_active here because we need to
            // distinguish inactive sessions from permanently ended ones.

            const { data: session, error: sessionError } =
                await db
                    .from("sessions")
                    .select(`
                        id,
                        course_id,
                        attendance_code,
                        is_active,
                        is_ended,
                        session_date,
                        start_time,
                        end_time,
                        venue_id,
                        venue_latitude,
                        venue_longitude,
                        allowed_radius_m
                    `)
                    .eq("id", session_id)
                    .maybeSingle();

            if (sessionError) {
                throw sessionError;
            }

            if (!session) {
                return res.status(404).json({
                    success: false,
                    message: "Attendance session not found."
                });
            }

            // ======================================
            // PERMANENT SESSION CLOSURE VALIDATION
            // ======================================

            if (session.is_ended === true) {
                return res.status(403).json({
                    success: false,
                    message: "This attendance session has been permanently closed. Attendance can no longer be marked."
                });
            }

            // ======================================
            // TEMPORARY SESSION DEACTIVATION CHECK
            // ======================================

            if (session.is_active !== true) {
                return res.status(403).json({
                    success: false,
                    message: "Attendance is not currently active."
                });
            }

            // ======================================
            // ATTENDANCE TIME VALIDATION (WAT)
            // ======================================

            const currentLagosTime = getLagosDateTime();

            const sessionStartTimestamp = getSessionTimestamp(
                session.session_date,
                session.start_time
            );

            const sessionEndTimestamp = getSessionTimestamp(
                session.session_date,
                session.end_time
            );

            if (
                sessionStartTimestamp === null ||
                sessionEndTimestamp === null ||
                sessionEndTimestamp <= sessionStartTimestamp
            ) {
                console.error("Invalid session date/time configuration:", {
                    session_id: session.id,
                    session_date: session.session_date,
                    start_time: session.start_time,
                    end_time: session.end_time
                });

                return res.status(500).json({
                    success: false,
                    message: "This session has an invalid date or time configuration. Please contact the lecturer."
                });
            }

            // Attendance is available only on the scheduled date.
            if (currentLagosTime.date !== session.session_date) {
                return res.status(403).json({
                    success: false,
                    message: "Attendance is only available on the scheduled session date.",
                    session_date: session.session_date,
                    current_date: currentLagosTime.date
                });
            }

            // Reject requests before the exact scheduled start time.
            if (currentLagosTime.timestamp < sessionStartTimestamp) {
                return res.status(403).json({
                    success: false,
                    message: "Attendance has not started yet.",
                    attendance_opens_at: session.start_time,
                    current_time: currentLagosTime.time,
                    timezone: "Africa/Lagos"
                });
            }

            // Permit attendance through the exact end time.
            if (currentLagosTime.timestamp > sessionEndTimestamp) {
                return res.status(403).json({
                    success: false,
                    message: "Attendance time has expired.",
                    attendance_closed_at: session.end_time,
                    current_time: currentLagosTime.time,
                    timezone: "Africa/Lagos"
                });
            }

            // ======================================
// VERIFY QR TOKEN OR ATTENDANCE CODE
// ======================================

if (qr_token) {

    // QR tokens generated by the lecturer are 64-character hex strings.
    if (
        typeof qr_token !== "string" ||
        !/^[a-f0-9]{64}$/i.test(qr_token)
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid QR token."
        });
    }

    // Hash the submitted token.
    const submittedTokenHash = crypto
        .createHash("sha256")
        .update(qr_token)
        .digest("hex");

    // Retrieve the stored hash using the privileged server-side client.
    const { data: storedSession, error: tokenError } =
        await supabaseAdmin
            .from("sessions")
            .select("qr_token_hash")
            .eq("id", session.id)
            .maybeSingle();

    if (tokenError) {
        throw tokenError;
    }

    const storedHash = storedSession?.qr_token_hash;

if (
    !storedHash ||
    typeof storedHash !== "string" ||
    !/^[a-f0-9]{64}$/i.test(storedHash) ||
    !crypto.timingSafeEqual(
        Buffer.from(submittedTokenHash, "hex"),
        Buffer.from(storedHash, "hex")
    )
) {
        return res.status(403).json({
            success: false,
            message: "Invalid or expired QR code. Please scan the current lecturer QR code."
        });
    }

} else {

    // Preserve the existing attendance-code method.
    if (
        String(session.attendance_code).trim() !==
        String(attendance_code).trim()
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid attendance code."
        });
    }

}

            // ======================================
            // VERIFY COURSE ENROLLMENT
            // ======================================

            const { data: enrollment, error: enrollmentError } =
                await db
                    .from("course_enrollments")
                    .select("id")
                    .eq("student_id", studentId)
                    .eq("course_id", session.course_id)
                    .maybeSingle();

            if (enrollmentError) {
                throw enrollmentError;
            }

            if (!enrollment) {
                return res.status(403).json({
                    success: false,
                    message: "You are not enrolled in this course."
                });
            }

            // ======================================
            // VERIFY STUDENT IS INSIDE SESSION GEOFENCE
            // ======================================

            if (
                !session.venue_id ||
                !Number.isFinite(session.venue_latitude) ||
                !Number.isFinite(session.venue_longitude) ||
                !Number.isFinite(session.allowed_radius_m) ||
                session.allowed_radius_m <= 0
            ) {
                return res.status(403).json({
                    success: false,
                    message: "This session has no valid registered GPS venue. Please contact your lecturer."
                });
            }

            const distanceMeters = calculateDistanceMeters(
                latitude,
                longitude,
                session.venue_latitude,
                session.venue_longitude
            );

            if (distanceMeters > session.allowed_radius_m) {
                return res.status(403).json({
                    success: false,
                    message: "You are outside the permitted attendance area.",
                    distance_m: Math.round(distanceMeters),
                    allowed_radius_m: session.allowed_radius_m
                });
            }

            // ======================================
            // CHECK DUPLICATE ATTENDANCE
            // ======================================

            const { data: existingAttendance, error: existingError } =
                await db
                    .from("attendance")
                    .select("id")
                    .eq("session_id", session_id)
                    .eq("student_id", studentId)
                    .maybeSingle();

            if (existingError) {
                throw existingError;
            }

            if (existingAttendance) {
                return res.status(409).json({
                    success: false,
                    message: "You have already marked attendance for this session."
                });
            }

            // ======================================
            // RECORD ATTENDANCE
            // ======================================

            // Use the server-side client only after JWT, session, code,
            // enrollment, time-window and GPS checks have all succeeded.
            const { data: attendance, error: insertError } =
                await supabaseAdmin
                    .from("attendance")
                    .insert({
                        session_id,
                        student_id: studentId,
                        status: "present"
                    })
                    .select()
                    .single();

            if (insertError) {

                // Handle duplicate attendance constraint
                if (insertError.code === "23505") {
                    return res.status(409).json({
                        success: false,
                        message: "Attendance has already been recorded."
                    });
                }

                throw insertError;
            }

            return res.status(201).json({
                success: true,
                message: "Attendance marked successfully.",
                attendance
            });

        } catch (error) {
            console.error("Mark Attendance Error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to mark attendance.",
                error: error.message
            });
        }
    }
);


// ======================================
// 5. ATTENDANCE HISTORY
// GET /attendance-history
// ======================================

router.get(
    "/attendance-history",
    authenticateStudent,
    async (req, res) => {
        try {
            const db = req.studentSupabase;
            const studentId = req.studentId;

            const { data: records, error } =
                await db
                    .from("attendance")
                    .select(`
                        id,
                        session_id,
                        student_id,
                        status,
                        recorded_at,
                        sessions (
                            id,
                            course_id,
                            session_date,
                            start_time,
                            end_time
                        )
                    `)
                    .eq("student_id", studentId)
                    .order("recorded_at", { ascending: false });

            if (error) {
                throw error;
            }

            return res.status(200).json({
                success: true,
                message: "Attendance history retrieved successfully.",
                total_records: records.length,
                attendance_history: records
            });

        } catch (error) {
            console.error("Attendance History Error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve attendance history.",
                error: error.message
            });
        }
    }
);


// ======================================
// 6. ATTENDANCE STATISTICS
// GET /attendance-statistics
// ======================================

router.get(
    "/attendance-statistics",
    authenticateStudent,
    async (req, res) => {
        try {
            const db = req.studentSupabase;
            const studentId = req.studentId;

            const { data: records, error } =
                await db
                    .from("attendance")
                    .select("status")
                    .eq("student_id", studentId);

            if (error) {
                throw error;
            }

            const attendance = records || [];

            const totalClasses = attendance.length;

            const attendedClasses = attendance.filter(
                record => record.status === "present"
            ).length;

            const missedClasses = attendance.filter(
                record => record.status === "absent"
            ).length;

            const attendancePercentage = totalClasses > 0
                ? Number(
                    ((attendedClasses / totalClasses) * 100).toFixed(2)
                )
                : 0;

            return res.status(200).json({
                success: true,
                message: "Attendance statistics retrieved successfully.",

                statistics: {
                    total_classes: totalClasses,
                    attended_classes: attendedClasses,
                    missed_classes: missedClasses,
                    attendance_percentage: attendancePercentage
                }
            });

        } catch (error) {
            console.error("Attendance Statistics Error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve attendance statistics.",
                error: error.message
            });
        }
    }
);




// ======================================
// STUDENT COURSE REGISTRATION
// ======================================

// GET /available-courses
router.get("/available-courses", authenticateStudent, async (req, res) => {
    try {
        const student = req.student;
        if (!student.department_id) return res.status(400).json({ success: false, message: "Your profile has no department assigned. Contact your administrator." });

        const { data: courses, error: coursesError } = await supabaseAdmin
            .from("courses").select("id, course_code, course_title, department_id, lecturer_id, is_active")
            .eq("department_id", student.department_id).eq("is_active", true).order("course_code");
        if (coursesError) throw coursesError;

        const { data: enrollments, error: enrollmentError } = await supabaseAdmin
            .from("course_enrollments").select("course_id, created_at").eq("student_id", req.studentId);
        if (enrollmentError) throw enrollmentError;
        const enrolled = new Map((enrollments || []).map(item => [item.course_id, item.created_at]));

        return res.json({ success: true, courses: (courses || []).map(course => ({
            ...course, is_enrolled: enrolled.has(course.id), enrolled_at: enrolled.get(course.id) || null
        })) });
    } catch (error) {
        console.error("Available Courses Error:", error);
        return res.status(500).json({ success: false, message: "Unable to retrieve available courses.", error: error.message });
    }
});

// POST /register-course/:courseId
router.post("/register-course/:courseId", authenticateStudent, async (req, res) => {
    try {
        const student = req.student;
        const courseId = req.params.courseId;
        if (!student.department_id) return res.status(400).json({ success: false, message: "Your profile has no department assigned. Contact your administrator." });

        const { data: course, error: courseError } = await supabaseAdmin
            .from("courses").select("id, course_code, department_id, is_active, semester_id").eq("id", courseId).maybeSingle();
        if (courseError) throw courseError;
        if (!course) return res.status(404).json({ success: false, message: "Course not found." });
        if (course.is_active === false) return res.status(409).json({ success: false, message: "This course is inactive and cannot accept registrations." });
        if (course.department_id !== student.department_id) return res.status(403).json({ success: false, message: "You can only register for courses in your department." });

        const { data: existing, error: existingError } = await supabaseAdmin
            .from("course_enrollments").select("id").eq("student_id", req.studentId).eq("course_id", courseId).maybeSingle();
        if (existingError) throw existingError;
        if (existing) return res.status(409).json({ success: false, message: "You are already registered for this course." });

        const { data: enrollment, error: insertError } = await supabaseAdmin
            .from("course_enrollments").insert({ student_id: req.studentId, course_id: courseId, semester_id: course.semester_id || null })
            .select("id, student_id, course_id, created_at").single();
        if (insertError) {
            if (insertError.code === "23505") return res.status(409).json({ success: false, message: "You are already registered for this course." });
            throw insertError;
        }
        return res.status(201).json({ success: true, message: `Successfully registered for ${course.course_code}.`, enrollment });
    } catch (error) {
        console.error("Student Course Registration Error:", error);
        return res.status(500).json({ success: false, message: "Unable to register for this course.", error: error.message });
    }
});

// DELETE /drop-course/:courseId — blocked if this student has attendance in the course.
router.delete("/drop-course/:courseId", authenticateStudent, async (req, res) => {
    try {
        const courseId = req.params.courseId;
        const { data: enrollment, error: enrollmentError } = await supabaseAdmin
            .from("course_enrollments").select("id").eq("student_id", req.studentId).eq("course_id", courseId).maybeSingle();
        if (enrollmentError) throw enrollmentError;
        if (!enrollment) return res.status(404).json({ success: false, message: "You are not registered for this course." });

        const { data: sessions, error: sessionsError } = await supabaseAdmin
            .from("sessions").select("id").eq("course_id", courseId);
        if (sessionsError) throw sessionsError;
        const sessionIds = (sessions || []).map(item => item.id);
        if (sessionIds.length) {
            const { count, error: attendanceError } = await supabaseAdmin
                .from("attendance").select("id", { count: "exact", head: true })
                .eq("student_id", req.studentId).in("session_id", sessionIds);
            if (attendanceError) throw attendanceError;
            if (count > 0) return res.status(409).json({ success: false, message: "You cannot drop this course because attendance has already been recorded for it. Contact your department administrator." });
        }

        const { error: deleteError } = await supabaseAdmin.from("course_enrollments").delete().eq("id", enrollment.id);
        if (deleteError) throw deleteError;
        return res.json({ success: true, message: "Course registration removed successfully." });
    } catch (error) {
        console.error("Drop Course Error:", error);
        return res.status(500).json({ success: false, message: "Unable to remove course registration.", error: error.message });
    }
});


// ======================================
// EXPORT ROUTER
// ======================================

module.exports = router;
