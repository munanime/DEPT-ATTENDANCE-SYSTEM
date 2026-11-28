const express = require("express");

const { createClient } = require("@supabase/supabase-js");

const crypto = require("crypto");



const router = express.Router();





// ======================================

// SUPABASE CLIENTS

// ======================================



const supabase = createClient(

    process.env.SUPABASE_URL,

    process.env.SUPABASE_ANON_KEY,

    {

        auth: {

            persistSession: false,

            autoRefreshToken: false,

            detectSessionInUrl: false

        }

    }

);



const supabaseAdmin = require("../config/supabaseAdmin");

function createAuthClient(accessToken) {
    return createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_ANON_KEY,
        {
            auth: {
                persistSession: false,
                autoRefreshToken: false,
                detectSessionInUrl: false
            },
            global: {
                headers: accessToken
                    ? { Authorization: `Bearer ${accessToken}` }
                    : {}
            }
        }
    );
}






// ======================================

// ADMIN AUTHENTICATION MIDDLEWARE

// ======================================



async function adminOnly(req, res, next) {



    try {



        const authHeader = req.headers.authorization;



        if (!authHeader || !authHeader.startsWith("Bearer ")) {

            return res.status(401).json({

                success: false,

                message: "Authentication token required."

            });

        }



        const token = authHeader.slice(7).trim();



        const { data, error } = await supabase.auth.getUser(token);



        if (error || !data.user) {

            return res.status(401).json({

                success: false,

                message: "Invalid authentication token."

            });

        }



        const { data: profile, error: profileError } =

            await supabaseAdmin

                .from("profiles")

                .select("id, full_name, email, role, department_id, is_active")

                .eq("id", data.user.id)

                .maybeSingle();



        if (profileError) {

            throw profileError;

        }



        if (!profile) {

            return res.status(404).json({

                success: false,

                message: "User profile not found."

            });

        }



        if (profile.role !== "admin") {

            return res.status(403).json({

                success: false,

                message: "Only administrators can register lecturers."

            });

        }



        req.user = data.user;

        req.profile = profile;



        next();



    } catch (error) {



        console.error("Admin authentication error:", error);



        return res.status(500).json({

            success: false,

            message: "Authentication failed."

        });

    }

}





// ======================================

// REGISTER LECTURER

// ======================================



router.post("/register", adminOnly, async (req, res) => {



    let createdUserId = null;



    try {



        const {

            full_name,

            email,

            password,

            department_id

        } = req.body;



        if (!full_name || !email || !password || !department_id) {

            return res.status(400).json({

                success: false,

                message: "All fields are required."

            });

        }



        if (

            typeof full_name !== "string" ||

            typeof email !== "string" ||

            typeof password !== "string" ||

            typeof department_id !== "string"

        ) {

            return res.status(400).json({

                success: false,

                message: "Invalid input format."

            });

        }



        const lecturerName = full_name.trim();

        const normalizedEmail = email.trim().toLowerCase();



        if (!lecturerName) {

            return res.status(400).json({

                success: false,

                message: "Lecturer name is required."

            });

        }



        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;



        if (!emailRegex.test(normalizedEmail)) {

            return res.status(400).json({

                success: false,

                message: "Please enter a valid email address."

            });

        }



        if (password.length < 8) {

            return res.status(400).json({

                success: false,

                message: "Password must contain at least 8 characters."

            });

        }



        // Check department



        const { data: department, error: departmentError } =

            await supabaseAdmin

                .from("departments")

                .select("id")

                .eq("id", department_id)

                .maybeSingle();



        if (departmentError) {

            throw departmentError;

        }



        if (!department) {

            return res.status(404).json({

                success: false,

                message: "Selected department was not found."

            });

        }



        // Create lecturer authentication account



        const { data: authData, error: authError } =

            await supabaseAdmin.auth.admin.createUser({

                email: normalizedEmail,

                password: password,

                email_confirm: true,

                user_metadata: {

                    full_name: lecturerName

                }

            });



        if (authError) {

            return res.status(400).json({

                success: false,

                message: authError.message

            });

        }



        createdUserId = authData.user.id;



        // Create lecturer profile



        const { data: lecturer, error: profileError } =

            await supabaseAdmin

                .from("profiles")

                .upsert(

                    {

                        id: createdUserId,

                        full_name: lecturerName,

                        email: normalizedEmail,

                        role: "lecturer",

                        department_id: department_id,

                        matric_number: null,
                        is_active: true

                    },

                    {

                        onConflict: "id"

                    }

                )

                .select("id, full_name, email, role, department_id, is_active")

                .single();



        if (profileError) {

            throw profileError;

        }



        return res.status(201).json({

            success: true,

            message: "Lecturer registered successfully.",

            lecturer: lecturer

        });



    } catch (error) {



        console.error("Lecturer registration error:", error);



        // Delete Auth account if profile creation fails



        if (createdUserId) {



            const { error: deleteError } =

                await supabaseAdmin.auth.admin.deleteUser(createdUserId);



            if (deleteError) {

                console.error("Account cleanup error:", deleteError);

            }

        }



        return res.status(500).json({

            success: false,

            message: error.message || "Lecturer registration failed."

        });

    }

});





// ======================================

// LECTURER LOGIN

// ======================================



router.post("/login", async (req, res) => {



    try {



        const { email, password } = req.body;



        if (

            typeof email !== "string" ||

            typeof password !== "string" ||

            !email.trim() ||

            !password

        ) {

            return res.status(400).json({

                success: false,

                message: "Email and password are required."

            });

        }



        const normalizedEmail = email.trim().toLowerCase();



        // Authenticate lecturer



        const { data: authData, error: authError } =

            await supabase.auth.signInWithPassword({

                email: normalizedEmail,

                password: password

            });



        if (authError || !authData.user || !authData.session?.access_token) {

            return res.status(401).json({

                success: false,

                message: "Invalid email or password."

            });

        }



        const userId = authData.user.id;



        // Retrieve lecturer profile



        const { data: lecturer, error: profileError } =

            await supabaseAdmin

                .from("profiles")

                .select("id, full_name, email, role, department_id, is_active")

                .eq("id", userId)

                .maybeSingle();



        if (profileError) {

            throw profileError;

        }



        if (!lecturer) {

            return res.status(404).json({

                success: false,

                message: "Lecturer profile not found."

            });

        }



        if (lecturer.role !== "lecturer") {

            return res.status(403).json({

                success: false,

                message: "Access denied. Lecturers only."

            });

        }

        if (lecturer.is_active === false) {

            return res.status(403).json({

                success: false,

                message: "Your lecturer account is deactivated. Please contact your department administrator."

            });

        }



        // Retrieve department



        let department = null;



        if (lecturer.department_id) {



            const { data: departmentData, error: departmentError } =

                await supabaseAdmin

                    .from("departments")

                    .select("*")

                    .eq("id", lecturer.department_id)

                    .maybeSingle();



            if (departmentError) {

                throw departmentError;

            }



            department = departmentData;

        }



        return res.status(200).json({

            success: true,

            message: "Lecturer login successful.",
            token: authData.session.access_token,

            lecturer: {

                id: lecturer.id,

                full_name: lecturer.full_name,

                email: lecturer.email,

                role: lecturer.role,

                department: department

            },



            session: {

                access_token: authData.session.access_token,

                refresh_token: authData.session.refresh_token,

                expires_at: authData.session.expires_at

            }

        });



    } catch (error) {



        console.error("Lecturer Login Error:", error);



        return res.status(500).json({

            success: false,

            message: "Unable to login lecturer.",

            error: error.message

        });

    }

});





// ======================================

// LECTURER AUTHENTICATION MIDDLEWARE

// ======================================



async function lecturerOnly(req, res, next) {



    try {



        const authHeader = req.headers.authorization;



        if (!authHeader || !authHeader.startsWith("Bearer ")) {

            return res.status(401).json({

                success: false,

                message: "Authentication token required."

            });

        }



        const token = authHeader.slice(7).trim();



        // Verify lecturer token



        const { data, error } = await supabase.auth.getUser(token);



        if (error || !data.user) {

            return res.status(401).json({

                success: false,

                message: "Invalid authentication token."

            });

        }



        // Retrieve lecturer profile



        const { data: lecturer, error: profileError } =

            await supabaseAdmin

                .from("profiles")

                .select("id, full_name, email, role, department_id, is_active")

                .eq("id", data.user.id)

                .maybeSingle();



        if (profileError) {

            throw profileError;

        }



        if (!lecturer) {

            return res.status(404).json({

                success: false,

                message: "Lecturer profile not found."

            });

        }



        if (lecturer.role !== "lecturer") {

            return res.status(403).json({

                success: false,

                message: "Access denied. Lecturers only."

            });

        }

        if (lecturer.is_active === false) {

            return res.status(403).json({

                success: false,

                message: "Your lecturer account is deactivated. Please contact your department administrator."

            });

        }



        req.user = data.user;

        req.lecturer = lecturer;



        next();



    } catch (error) {



        console.error("Lecturer authentication error:", error);



        return res.status(500).json({

            success: false,

            message: "Unable to authenticate lecturer."

        });

    }

}





// ======================================
// GET REGISTERED VENUES FOR LECTURER DEPARTMENT
// GET /venues
// ======================================

router.get("/venues", lecturerOnly, async (req, res) => {
    try {
        const departmentId = req.lecturer.department_id;

        if (!departmentId) {
            return res.status(400).json({
                success: false,
                message: "Your lecturer profile has no department assigned."
            });
        }

        const { data: venues, error } = await supabaseAdmin
            .from("venues")
            .select("id, venue_name, latitude, longitude, default_radius_m")
            .eq("department_id", departmentId)
            .order("venue_name", { ascending: true });

        if (error) throw error;

        return res.status(200).json({
            success: true,
            venues: venues || []
        });
    } catch (error) {
        console.error("Get lecturer venues error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve lecture venues."
        });
    }
});


// ======================================

// LECTURER DASHBOARD

// ======================================



router.get("/dashboard", lecturerOnly, async (req, res) => {



    try {



        const lecturerId = req.lecturer.id;



        // Get department



        let department = null;



        if (req.lecturer.department_id) {



            const { data, error } = await supabaseAdmin

                .from("departments")

                .select("*")

                .eq("id", req.lecturer.department_id)

                .maybeSingle();



            if (error) throw error;



            department = data;

        }



        // Get lecturer courses



        const { data: courses, error: coursesError } =

            await supabaseAdmin

                .from("courses")

                .select("*")

                .eq("lecturer_id", lecturerId);



        if (coursesError) throw coursesError;



        const lecturerCourses = courses || [];



        // Get lecturer sessions



        const { data: sessions, error: sessionsError } =

            await supabaseAdmin

                .from("sessions")

                .select("id, course_id")

                .eq("lecturer_id", lecturerId);



        if (sessionsError) throw sessionsError;



        const lecturerSessions = sessions || [];



        const sessionIds = lecturerSessions.map(session => session.id);



        // Get attendance records



        let attendanceRecords = [];



        if (sessionIds.length > 0) {



            const { data, error } = await supabaseAdmin

                .from("attendance")

                .select("session_id, status")

                .in("session_id", sessionIds);



            if (error) throw error;



            attendanceRecords = data || [];

        }



        // Calculate statistics



        const totalAttendance = attendanceRecords.length;



        const presentCount = attendanceRecords.filter(

            record => record.status === "present"

        ).length;



        const absentCount = attendanceRecords.filter(

            record => record.status === "absent"

        ).length;



        const lateCount = attendanceRecords.filter(

            record => record.status === "late"

        ).length;



        // Get course enrollment counts



        const coursesWithStats = await Promise.all(



            lecturerCourses.map(async (course) => {



                const { count, error } = await supabaseAdmin

                    .from("course_enrollments")

                    .select("*", {

                        count: "exact",

                        head: true

                    })

                    .eq("course_id", course.id);



                if (error) throw error;



                const courseSessions = lecturerSessions.filter(

                    session => session.course_id === course.id

                );



                return {

                    ...course,

                    total_students: count || 0,

                    total_sessions: courseSessions.length

                };

            })

        );



        // Calculate attendance percentage



        const attendancePercentage = totalAttendance > 0

            ? Number(

                (

                    (presentCount + lateCount) /

                    totalAttendance * 100

                ).toFixed(2)

            )

            : 0;



        return res.status(200).json({

            success: true,

            message: "Lecturer dashboard retrieved successfully.",



            lecturer: {

                id: req.lecturer.id,

                full_name: req.lecturer.full_name,

                email: req.lecturer.email,

                role: req.lecturer.role,

                department: department

            },



            statistics: {

                total_courses: lecturerCourses.length,



                total_students: coursesWithStats.reduce(

                    (total, course) => total + course.total_students,

                    0

                ),



                total_sessions: lecturerSessions.length,

                total_attendance_records: totalAttendance,

                present: presentCount,

                absent: absentCount,

                late: lateCount,

                attendance_percentage: attendancePercentage

            },



            courses: coursesWithStats

        });



    } catch (error) {



        console.error("Lecturer dashboard error:", error);



        return res.status(500).json({

            success: false,

            message: "Unable to retrieve lecturer dashboard.",

            error: error.message

        });

    }

});





// ======================================

// GET LECTURER COURSES

// ======================================



router.get("/courses", lecturerOnly, async (req, res) => {



    try {



        const lecturerId = req.lecturer.id;



        // Retrieve courses assigned to this lecturer



        const { data: courses, error: coursesError } =

            await supabaseAdmin

                .from("courses")

                .select("*")

                .eq("lecturer_id", lecturerId);



        if (coursesError) {

            throw coursesError;

        }



        const lecturerCourses = courses || [];



        // Retrieve enrolled students for each course



        const coursesWithStudents = await Promise.all(



            lecturerCourses.map(async (course) => {



                const { data: enrollments, error: enrollmentError } =

                    await supabaseAdmin

                        .from("course_enrollments")

                        .select("student_id")

                        .eq("course_id", course.id);



                if (enrollmentError) {

                    throw enrollmentError;

                }



                const studentIds = [

                    ...new Set(

                        (enrollments || []).map(item => item.student_id)

                    )

                ];



                let students = [];



                if (studentIds.length > 0) {



                    const { data: studentProfiles, error: studentsError } =

                        await supabaseAdmin

                            .from("profiles")

                            .select("id, full_name, email, matric_number")

                            .in("id", studentIds)

                            .eq("role", "student");



                    if (studentsError) {

                        throw studentsError;

                    }



                    students = studentProfiles || [];

                }



                return {

                    ...course,

                    total_students: students.length,

                    students: students

                };

            })

        );



        return res.status(200).json({

            success: true,

            message: "Lecturer courses retrieved successfully.",

            total_courses: coursesWithStudents.length,

            courses: coursesWithStudents

        });



    } catch (error) {



        console.error("Lecturer courses error:", error);



        return res.status(500).json({

            success: false,

            message: "Unable to retrieve lecturer courses.",

            error: error.message

        });

    }

});





// ======================================

// SESSION MANAGEMENT

// ======================================





// ======================================

// GENERATE ATTENDANCE CODE

// ======================================



async function generateAttendanceCode() {



    for (let i = 0; i < 5; i++) {



        const attendanceCode = crypto

            .randomInt(100000, 1000000)

            .toString();



        const { data, error } = await supabaseAdmin

            .from("sessions")

            .select("id")

            .eq("attendance_code", attendanceCode)

            .maybeSingle();



        if (error) {

            throw error;

        }



        if (!data) {

            return attendanceCode;

        }

    }



    throw new Error("Unable to generate a unique attendance code.");

}

// ======================================
// GENERATE SECURE QR TOKEN
// ======================================
function generateQrToken() {
    return crypto.randomBytes(32).toString("hex");
}

// ======================================
// HASH QR TOKEN BEFORE DATABASE STORAGE
// ======================================
function hashQrToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

// ======================================
// HIDE QR TOKEN HASH FROM API RESPONSES
// ======================================
function hideQrTokenHash(session) {
    if (!session) return session;
    const { qr_token_hash, ...safeSession } = session;
    return safeSession;
}






// ======================================

// GET LECTURER SESSION

// ======================================



async function getLecturerSession(sessionId, lecturerId) {



    const { data: session, error } = await supabaseAdmin

        .from("sessions")

        .select("*")

        .eq("id", sessionId)

        .eq("lecturer_id", lecturerId)

        .maybeSingle();



    if (error) {

        throw error;

    }



    return session;

}





// ======================================

// CREATE ATTENDANCE SESSION

// ======================================



router.post("/sessions", lecturerOnly, async (req, res) => {



    try {



        const {
            course_id,
            session_date,
            start_time,
            end_time,
            venue_id
        } = req.body;

        if (!course_id || !session_date || !start_time || !end_time || !venue_id) {

            return res.status(400).json({

                success: false,

                message: "Course, venue, session date, start time and end time are required."

            });

        }



        // Validate date format and actual calendar date



        if (

            typeof session_date !== "string" ||

            !/^\d{4}-\d{2}-\d{2}$/.test(session_date) ||

            Number.isNaN(Date.parse(session_date)) ||

            new Date(session_date + "T00:00:00Z")

                .toISOString()

                .slice(0, 10) !== session_date

        ) {

            return res.status(400).json({

                success: false,

                message: "Invalid session date. Use YYYY-MM-DD."

            });

        }



        // Validate time format



        const timeRegex = /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;



        if (

            typeof start_time !== "string" ||

            typeof end_time !== "string" ||

            !timeRegex.test(start_time) ||

            !timeRegex.test(end_time)

        ) {

            return res.status(400).json({

                success: false,

                message: "Invalid time format. Use HH:MM or HH:MM:SS."

            });

        }



        // Normalize times for comparison



        const normalizedStart = start_time.length === 5

            ? start_time + ":00"

            : start_time;



        const normalizedEnd = end_time.length === 5

            ? end_time + ":00"

            : end_time;



        if (normalizedEnd <= normalizedStart) {

            return res.status(400).json({

                success: false,

                message: "End time must be later than start time."

            });

        }



        // Confirm that this course belongs to the lecturer



        const { data: course, error: courseError } =

            await supabaseAdmin

                .from("courses")

                .select("id, course_code, course_title, department_id, semester_id")

                .eq("id", course_id)

                .eq("lecturer_id", req.lecturer.id)

                .maybeSingle();



        if (courseError) {

            throw courseError;

        }



        if (!course) {

            return res.status(404).json({

                success: false,

                message: "Course not found or not assigned to this lecturer."

            });

        }

        // The selected venue must belong to the course department and
        // the lecturer must be assigned to that same department.
        if (
            !course.department_id ||
            !req.lecturer.department_id ||
            course.department_id !== req.lecturer.department_id
        ) {
            return res.status(403).json({
                success: false,
                message: "This course does not belong to your assigned department."
            });
        }

        const { data: venue, error: venueError } = await supabaseAdmin
            .from("venues")
            .select("id, venue_name, department_id, latitude, longitude, default_radius_m")
            .eq("id", venue_id)
            .eq("department_id", course.department_id)
            .maybeSingle();

        if (venueError) throw venueError;

        if (!venue) {
            return res.status(404).json({
                success: false,
                message: "Selected venue was not found in your department."
            });
        }

        if (
            !Number.isFinite(venue.latitude) ||
            !Number.isFinite(venue.longitude) ||
            !Number.isFinite(venue.default_radius_m) ||
            venue.latitude < -90 || venue.latitude > 90 ||
            venue.longitude < -180 || venue.longitude > 180 ||
            venue.default_radius_m <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "The selected venue has invalid GPS settings."
            });
        }

        // Generate attendance code



        const attendanceCode = await generateAttendanceCode();



        // Create session



        const { data: session, error: sessionError } =

            await supabaseAdmin

                .from("sessions")

                .insert({

                    course_id: course.id,
                    semester_id: course.semester_id || null,

                    lecturer_id: req.lecturer.id,

                    session_date: session_date,

                    start_time: normalizedStart,

                    end_time: normalizedEnd,

                    attendance_code: attendanceCode,

                    venue_id: venue.id,
                    location_source: "registered_venue",
                    venue_latitude: venue.latitude,
                    venue_longitude: venue.longitude,
                    allowed_radius_m: venue.default_radius_m,

                    is_active: false,

                    is_ended: false

                })

                .select("*")

                .single();



        if (sessionError) {

            throw sessionError;

        }



        return res.status(201).json({

            success: true,

            message: "Attendance session created successfully.",

            session: session,

            course: course

        });



    } catch (error) {



        console.error("Create session error:", error);



        return res.status(500).json({

            success: false,

            message: "Unable to create attendance session.",

            error: error.message

        });

    }

});





// ======================================

// GET ALL LECTURER SESSIONS

// ======================================



router.get("/sessions", lecturerOnly, async (req, res) => {



    try {



        let query = supabaseAdmin

            .from("sessions")

            .select("*")

            .eq("lecturer_id", req.lecturer.id)

            .order("session_date", { ascending: false });



        // Optional course filter



        if (req.query.course_id) {



            const { data: course, error: courseError } =

                await supabaseAdmin

                    .from("courses")

                    .select("id")

                    .eq("id", req.query.course_id)

                    .eq("lecturer_id", req.lecturer.id)

                    .maybeSingle();



            if (courseError) {

                throw courseError;

            }



            if (!course) {

                return res.status(404).json({

                    success: false,

                    message: "Course not found or not assigned to this lecturer."

                });

            }



            query = query.eq("course_id", course.id);

        }



        const { data: sessions, error } = await query;



        if (error) {

            throw error;

        }



        return res.status(200).json({

            success: true,

            message: "Lecturer sessions retrieved successfully.",

            total_sessions: sessions.length,

            sessions: (sessions || []).map(hideQrTokenHash)

        });



    } catch (error) {



        console.error("Get sessions error:", error);



        return res.status(500).json({

            success: false,

            message: "Unable to retrieve sessions.",

            error: error.message

        });

    }

});





// ======================================

// GET SINGLE SESSION

// ======================================



router.get("/sessions/:id", lecturerOnly, async (req, res) => {



    try {



        const session = await getLecturerSession(

            req.params.id,

            req.lecturer.id

        );



        if (!session) {

            return res.status(404).json({

                success: false,

                message: "Session not found."

            });

        }



        // Get course details



        const { data: course, error: courseError } =

            await supabaseAdmin

                .from("courses")

                .select("id, course_code, course_title")

                .eq("id", session.course_id)

                .maybeSingle();



        if (courseError) {

            throw courseError;

        }



        // Get attendance records count



        const { count, error: attendanceError } =

            await supabaseAdmin

                .from("attendance")

                .select("*", {

                    count: "exact",

                    head: true

                })

                .eq("session_id", session.id);



        if (attendanceError) {

            throw attendanceError;

        }



        return res.status(200).json({

            success: true,

            message: "Session retrieved successfully.",

          session: {

                ...hideQrTokenHash(session),

                course: course,

                total_attendance_records: count || 0

            }

        });



    } catch (error) {



        console.error("Get single session error:", error);



        return res.status(500).json({

            success: false,

            message: "Unable to retrieve session.",

            error: error.message

        });

    }

});





// ======================================

// ACTIVATE ATTENDANCE SESSION

// ======================================



router.patch("/sessions/:id/activate", lecturerOnly, async (req, res) => {



    try {



        const session = await getLecturerSession(

            req.params.id,

            req.lecturer.id

        );



        if (!session) {

            return res.status(404).json({

                success: false,

                message: "Session not found."

            });

        }



        // Prevent permanently closed sessions from restarting



        if (session.is_ended === true) {

            return res.status(403).json({

                success: false,

                message: "This attendance session has been permanently closed and cannot be reactivated."

            });

        }



        if (session.is_active === true) {

            return res.status(400).json({

                success: false,

                message: "This attendance session is already active."

            });

        }



        // Generate a fresh QR token for this activation.
        // Only the SHA-256 hash is stored in the database.
        const qrToken = generateQrToken();
        const qrTokenHash = hashQrToken(qrToken);

        const { data: updatedSession, error } =
            await supabaseAdmin
                .from("sessions")
                .update({
                    is_active: true,
                    qr_token_hash: qrTokenHash
                })
                .eq("id", session.id)
                .eq("lecturer_id", req.lecturer.id)
                .eq("is_ended", false)
                .select("*")
                .single();

        if (error) throw error;

        return res.status(200).json({
            success: true,
            message: "Attendance session activated successfully.",
            session: hideQrTokenHash(updatedSession),
            qr_token: qrToken
        });



    } catch (error) {



        console.error("Activate session error:", error);



        return res.status(500).json({

            success: false,

            message: "Unable to activate attendance session.",

            error: error.message

        });

    }

});





// ======================================

// DEACTIVATE ATTENDANCE SESSION

// ======================================



router.patch("/sessions/:id/deactivate", lecturerOnly, async (req, res) => {



    try {



        const session = await getLecturerSession(

            req.params.id,

            req.lecturer.id

        );



        if (!session) {

            return res.status(404).json({

                success: false,

                message: "Session not found."

            });

        }



        if (session.is_ended === true) {

            return res.status(403).json({

                success: false,

                message: "This attendance session has already been permanently closed."

            });

        }



        if (session.is_active !== true) {

            return res.status(400).json({

                success: false,

                message: "This attendance session is already inactive."

            });

        }



        const { data: updatedSession, error } =

            await supabaseAdmin

                .from("sessions")

                .update({
                    is_active: false,
                    qr_token_hash: null
                })

                .eq("id", session.id)

                .eq("lecturer_id", req.lecturer.id)

                .eq("is_ended", false)

                .select("*")

                .single();



        if (error) {

            throw error;

        }



        return res.status(200).json({

            success: true,

            message: "Attendance session deactivated successfully.",

            session: hideQrTokenHash(updatedSession)

        });



    } catch (error) {



        console.error("Deactivate session error:", error);



        return res.status(500).json({

            success: false,

            message: "Unable to deactivate attendance session.",

            error: error.message

        });

    }

});





// ======================================

// PERMANENTLY CLOSE ATTENDANCE SESSION

// ======================================



router.patch("/sessions/:id/close", lecturerOnly, async (req, res) => {



    try {



        const session = await getLecturerSession(

            req.params.id,

            req.lecturer.id

        );



        if (!session) {

            return res.status(404).json({

                success: false,

                message: "Session not found."

            });

        }



        // Check whether session is already permanently closed



        if (session.is_ended === true) {

            return res.status(400).json({

                success: false,

                message: "This attendance session has already been permanently closed."

            });

        }



        // Permanently close session



        const { data: updatedSession, error } =

            await supabaseAdmin

                .from("sessions")

                .update({
                    is_active: false,
                    is_ended: true,
                    qr_token_hash: null
                })

                .eq("id", session.id)

                .eq("lecturer_id", req.lecturer.id)

                .eq("is_ended", false)

                .select("*")

                .single();



        if (error) {

            throw error;

        }



        return res.status(200).json({

            success: true,

            message: "Attendance session has been permanently closed. It can no longer be reactivated.",

            session: hideQrTokenHash(updatedSession)

        });



    } catch (error) {



        console.error("Permanent session closure error:", error);



        return res.status(500).json({

            success: false,

            message: "Unable to permanently close attendance session.",

            error: error.message

        });

    }

});





// ======================================

// GET SESSION ATTENDANCE RECORDS

// ======================================



router.get("/sessions/:id/attendance", lecturerOnly, async (req, res) => {



    try {



        const session = await getLecturerSession(

            req.params.id,

            req.lecturer.id

        );



        if (!session) {

            return res.status(404).json({

                success: false,

                message: "Session not found."

            });

        }



        // Get attendance records



        const { data: attendanceRecords, error: attendanceError } =

            await supabaseAdmin

                .from("attendance")

                .select("*")

                .eq("session_id", session.id)

                .order("recorded_at", { ascending: false });



        if (attendanceError) {

            throw attendanceError;

        }



        const records = attendanceRecords || [];



        // Collect student IDs



        const studentIds = [

            ...new Set(records.map(record => record.student_id))

        ];



        let students = [];



        // Get student profiles



        if (studentIds.length > 0) {



            const { data, error: studentsError } =

                await supabaseAdmin

                    .from("profiles")

                    .select("id, full_name, email, matric_number")

                    .in("id", studentIds)

                    .eq("role", "student");



            if (studentsError) {

                throw studentsError;

            }



            students = data || [];

        }



        // Attach student information to attendance records



        const attendanceWithStudents = records.map(record => {



            const student = students.find(

                item => item.id === record.student_id

            );



            return {

                ...record,

                student: student || null

            };

        });



        // Calculate attendance statistics



        const present = records.filter(

            record => record.status === "present"

        ).length;



        const absent = records.filter(

            record => record.status === "absent"

        ).length;



        const late = records.filter(

            record => record.status === "late"

        ).length;



        return res.status(200).json({

            success: true,

            message: "Session attendance retrieved successfully.",



            session: {

                id: session.id,

                course_id: session.course_id,

                session_date: session.session_date,

                start_time: session.start_time,

                end_time: session.end_time,

                is_active: session.is_active,

                is_ended: session.is_ended

            },



            statistics: {

                total_records: records.length,

                present: present,

                absent: absent,

                late: late

            },



            attendance: attendanceWithStudents

        });



    } catch (error) {



        console.error("Session attendance error:", error);



        return res.status(500).json({

            success: false,

            message: "Unable to retrieve session attendance.",

            error: error.message

        });

    }

});



// ======================================
// GET LECTURER ATTENDANCE HISTORY
// ======================================

router.get("/attendance-history", lecturerOnly, async (req, res) => {

    try {

        const lecturerId = req.lecturer.id;

        const { course_id, from_date, to_date } = req.query;

        // Get all sessions belonging to this lecturer

        let sessionsQuery = supabaseAdmin
            .from("sessions")
            .select("*")
            .eq("lecturer_id", lecturerId)
            .order("session_date", { ascending: false });

        // Optional course filter

        if (course_id) {

            const { data: course, error: courseError } =
                await supabaseAdmin
                    .from("courses")
                    .select("id")
                    .eq("id", course_id)
                    .eq("lecturer_id", lecturerId)
                    .maybeSingle();

            if (courseError) throw courseError;

            if (!course) {
                return res.status(404).json({
                    success: false,
                    message: "Course not found or not assigned to this lecturer."
                });
            }

            sessionsQuery = sessionsQuery.eq("course_id", course_id);
        }

        // Optional date filters

        if (from_date) {
            sessionsQuery = sessionsQuery.gte("session_date", from_date);
        }

        if (to_date) {
            sessionsQuery = sessionsQuery.lte("session_date", to_date);
        }

        const { data: sessions, error: sessionsError } =
            await sessionsQuery;

        if (sessionsError) throw sessionsError;

        const lecturerSessions = sessions || [];

        // Return an empty history if no sessions exist

        if (lecturerSessions.length === 0) {
            return res.status(200).json({
                success: true,
                message: "No attendance history found.",
                total_sessions: 0,
                history: []
            });
        }

        // Collect course IDs and session IDs

        const courseIds = [
            ...new Set(lecturerSessions.map(session => session.course_id))
        ];

        const sessionIds = lecturerSessions.map(session => session.id);

        // Get course details

        const { data: courses, error: coursesError } =
            await supabaseAdmin
                .from("courses")
                .select("id, course_code, course_title")
                .in("id", courseIds);

        if (coursesError) throw coursesError;

        // Get course enrollments

        const { data: enrollments, error: enrollmentError } =
            await supabaseAdmin
                .from("course_enrollments")
                .select("course_id, student_id")
                .in("course_id", courseIds);

        if (enrollmentError) throw enrollmentError;

        // Get attendance records

        const { data: attendanceRecords, error: attendanceError } =
            await supabaseAdmin
                .from("attendance")
                .select("session_id, student_id, status")
                .in("session_id", sessionIds);

        if (attendanceError) throw attendanceError;

        // Build attendance history

        const history = lecturerSessions.map(session => {

            const course = (courses || []).find(
                item => item.id === session.course_id
            );

            const courseEnrollments = (enrollments || []).filter(
                item => item.course_id === session.course_id
            );

            // Count unique enrolled students

            const totalStudents = new Set(
                courseEnrollments.map(item => item.student_id)
            ).size;

            // Get attendance records for this session

            const records = (attendanceRecords || []).filter(
                item => item.session_id === session.id
            );

            // Count unique students by attendance status

            const present = new Set(
                records
                    .filter(item => item.status === "present")
                    .map(item => item.student_id)
            ).size;

            const absent = new Set(
                records
                    .filter(item => item.status === "absent")
                    .map(item => item.student_id)
            ).size;

            const late = new Set(
                records
                    .filter(item => item.status === "late")
                    .map(item => item.student_id)
            ).size;

            // Attendance percentage is based on enrolled students

            const attendancePercentage = totalStudents > 0
                ? Number(
                    (((present + late) / totalStudents) * 100).toFixed(2)
                )
                : 0;

            return {

                id: session.id,

                course_id: session.course_id,

                course_code: course?.course_code || "N/A",

                course_title: course?.course_title || "Unknown Course",

                session_date: session.session_date,

                start_time: session.start_time,

                end_time: session.end_time,

                is_active: session.is_active,

                is_ended: session.is_ended,

                attendance_code: session.attendance_code,

                statistics: {

                    total_students: totalStudents,

                    total_records: records.length,

                    present: present,

                    absent: absent,

                    late: late,

                    attendance_percentage: attendancePercentage

                }

            };

        });

        return res.status(200).json({

            success: true,

            message: "Attendance history retrieved successfully.",

            total_sessions: history.length,

            history: history

        });

    } catch (error) {

        console.error("Attendance history error:", error);

        return res.status(500).json({

            success: false,

            message: "Unable to retrieve attendance history.",

            error: error.message

        });

    }

});
// ======================================
// GENERATE STUDENT ATTENDANCE REPORT
// ======================================

router.get("/attendance-report", lecturerOnly, async (req, res) => {

    try {

        const lecturerId = req.lecturer.id;

        const { course_id, from_date, to_date, semester_id } = req.query;


        // 1. CHECK THAT A COURSE WAS SELECTED

        if (!course_id) {

            return res.status(400).json({
                success: false,
                message: "Please select a course."
            });

        }


        // 2. VERIFY THAT THE COURSE BELONGS TO THIS LECTURER

        const { data: course, error: courseError } =
            await supabaseAdmin
                .from("courses")
                .select("id, course_code, course_title, department_id")
                .eq("id", course_id)
                .eq("lecturer_id", lecturerId)
                .maybeSingle();


        if (courseError) throw courseError;


        if (!course) {

            return res.status(404).json({
                success: false,
                message: "Course not found or not assigned to you."
            });

        }


        // 3. GET ALL STUDENTS ENROLLED IN THE COURSE

        const { data: enrollments, error: enrollmentError } =
            await supabaseAdmin
                .from("course_enrollments")
                .select("student_id")
                .eq("course_id", course_id);


        if (enrollmentError) throw enrollmentError;


        const studentIds = [
            ...new Set(
                (enrollments || []).map(item => item.student_id)
            )
        ];


        // 4. GET COMPLETED ATTENDANCE SESSIONS

        let sessionsQuery = supabaseAdmin
            .from("sessions")
            .select("id, session_date, start_time, end_time")
            .eq("course_id", course_id)
            .eq("lecturer_id", lecturerId)
            .eq("is_ended", true)
            .order("session_date", { ascending: true });


        // Optional semester filter
        if (semester_id) {
            sessionsQuery = sessionsQuery.eq("semester_id", semester_id);
        }

        // Optional starting date

        if (from_date) {

            sessionsQuery = sessionsQuery.gte(
                "session_date",
                from_date
            );

        }


        // Optional ending date

        if (to_date) {

            sessionsQuery = sessionsQuery.lte(
                "session_date",
                to_date
            );

        }


        const { data: sessions, error: sessionsError } =
            await sessionsQuery;


        if (sessionsError) throw sessionsError;


        const completedSessions = sessions || [];

        const sessionIds = completedSessions.map(
            session => session.id
        );


        // 5. GET STUDENT PROFILES

        let students = [];


        if (studentIds.length > 0) {

            const { data: profiles, error: profilesError } =
                await supabaseAdmin
                    .from("profiles")
                    .select("id, full_name, email, matric_number")
                    .in("id", studentIds)
                    .order("full_name", { ascending: true });


            if (profilesError) throw profilesError;

            students = profiles || [];

        }


        // 6. GET ATTENDANCE RECORDS

        let attendanceRecords = [];


        if (sessionIds.length > 0 && studentIds.length > 0) {

            const { data: records, error: attendanceError } =
                await supabaseAdmin
                    .from("attendance")
                    .select("session_id, student_id, status")
                    .in("session_id", sessionIds)
                    .in("student_id", studentIds);


            if (attendanceError) throw attendanceError;

            attendanceRecords = records || [];

        }


        // 7. CALCULATE EACH STUDENT'S ATTENDANCE

        const totalClasses = completedSessions.length;


        const studentReports = students.map(student => {

            const studentRecords = attendanceRecords.filter(
                record => record.student_id === student.id
            );


            // Count sessions attended

            const attendedSessions = new Set(

                studentRecords
                    .filter(record => {

                        const status = String(
                            record.status || ""
                        ).toLowerCase();

                        return status === "present" ||
                               status === "late";

                    })
                    .map(record => record.session_id)

            );


            const present = new Set(

                studentRecords
                    .filter(record =>
                        String(record.status || "").toLowerCase() === "present"
                    )
                    .map(record => record.session_id)

            ).size;


            const late = new Set(

                studentRecords
                    .filter(record =>
                        String(record.status || "").toLowerCase() === "late"
                    )
                    .map(record => record.session_id)

            ).size;


            const attended = attendedSessions.size;


            const missed = Math.max(
                totalClasses - attended,
                0
            );


            const attendancePercentage = totalClasses > 0
                ? Number(
                    ((attended / totalClasses) * 100).toFixed(2)
                )
                : 0;


            return {

                student_id: student.id,

                full_name: student.full_name || "Unknown Student",

                matric_number: student.matric_number || "N/A",

                email: student.email || "N/A",

                total_classes: totalClasses,

                classes_attended: attended,

                classes_missed: missed,

                present: present,

                late: late,

                attendance_percentage: attendancePercentage

            };

        });


        // 8. RETURN THE REPORT

        return res.status(200).json({

            success: true,

            message: "Attendance report generated successfully.",

            course: {

                id: course.id,

                course_code: course.course_code,

                course_title: course.course_title

            },

            report_period: {

                from_date: from_date || null,

                to_date: to_date || null

            },

            summary: {

                total_students: studentReports.length,

                total_classes: totalClasses

            },

            students: studentReports

        });


    } catch (error) {

        console.error("Attendance report error:", error);


        return res.status(500).json({

            success: false,

            message: "Unable to generate attendance report.",

            error: error.message

        });

    }

});
// ======================================

// EXPORT ROUTER

// ======================================



module.exports = router;