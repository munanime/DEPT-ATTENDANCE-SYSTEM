const express = require("express");
const { createClient } = require("@supabase/supabase-js");

const router = express.Router();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;


// Authentication middleware
async function authenticate(req, res, next) {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authentication token required."
            });
        }

        const token = authHeader.split(" ")[1];

        const supabase = createClient(
            supabaseUrl,
            supabaseAnonKey
        );

        const { data, error } = await supabase.auth.getUser(token);

        if (error || !data.user) {
            return res.status(401).json({
                success: false,
                message: "Invalid authentication token."
            });
        }

        req.user = data.user;

        req.supabase = createClient(
            supabaseUrl,
            supabaseAnonKey,
            {
                global: {
                    headers: {
                        Authorization: `Bearer ${token}`
                    }
                }
            }
        );

        const { data: profile, error: profileError } =
            await req.supabase
                .from("profiles")
                .select("id, full_name, email, role, department_id, must_change_password")
                .eq("id", data.user.id)
                .single();

        if (profileError || !profile) {
            return res.status(404).json({
                success: false,
                message: "User profile not found."
            });
        }

        req.profile = profile;

        if (profile.role === "student" && profile.must_change_password === true) {
            return res.status(403).json({
                success: false,
                code: "PASSWORD_CHANGE_REQUIRED",
                must_change_password: true,
                message: "You must change your password before accessing course features."
            });
        }

        next();

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
}


// Admin authorization middleware
function adminOnly(req, res, next) {
    if (req.profile.role !== "admin") {
        return res.status(403).json({
            success: false,
            message: "Only administrators can perform this action."
        });
    }

    next();
}


// 1. GET ALL COURSES
router.get("/", authenticate, async (req, res) => {
    try {
        const { data, error } = await req.supabase
            .from("courses")
            .select("*")
            .order("created_at", { ascending: false });

        if (error) throw error;

        res.json({
            success: true,
            message: "Courses retrieved successfully.",
            courses: data
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});


// 2. GET SINGLE COURSE
router.get("/:courseId", authenticate, async (req, res) => {
    try {
        const { data, error } = await req.supabase
            .from("courses")
            .select("*")
            .eq("id", req.params.courseId)
            .single();

        if (error) throw error;

        res.json({
            success: true,
            course: data
        });

    } catch (error) {
        res.status(404).json({
            success: false,
            message: "Course not found or access denied."
        });
    }
});


// 3. CREATE COURSE
router.post("/", authenticate, async (req, res) => {
    try {
        const {
            course_code,
            course_title,
            department_id,
            lecturer_id
        } = req.body;

        if (!course_code || !course_title || !department_id) {
            return res.status(400).json({
                success: false,
                message: "Course code, title and department are required."
            });
        }

        if (!["admin", "lecturer"].includes(req.profile.role)) {
            return res.status(403).json({
                success: false,
                message: "Only admins and lecturers can create courses."
            });
        }

        const assignedLecturer =
            req.profile.role === "admin"
                ? lecturer_id || null
                : req.user.id;

        if (
            req.profile.role === "lecturer" &&
            department_id !== req.profile.department_id
        ) {
            return res.status(403).json({
                success: false,
                message: "You can only create courses in your department."
            });
        }

        const { data: activeSemester, error: semesterError } = await req.supabase
            .from("semesters")
            .select("id")
            .eq("is_active", true)
            .maybeSingle();
        if (semesterError) throw semesterError;

        const { data, error } = await req.supabase
            .from("courses")
            .insert([{
                course_code,
                course_title,
                department_id,
                lecturer_id: assignedLecturer,
                ...(activeSemester?.id ? { semester_id: activeSemester.id } : {})
            }])
            .select()
            .single();

        if (error) throw error;

        res.status(201).json({
            success: true,
            message: "Course created successfully.",
            course: data
        });

    } catch (error) {
        res.status(400).json({
            success: false,
            message: error.message
        });
    }
});


// 4. UPDATE COURSE
router.put("/:courseId", authenticate, async (req, res) => {
    try {
        const {
            course_code,
            course_title,
            department_id,
            lecturer_id
        } = req.body;

        if (req.profile.role !== "admin" &&
            req.profile.role !== "lecturer") {
            return res.status(403).json({
                success: false,
                message: "Access denied."
            });
        }

        const updates = {};

        if (course_code !== undefined) updates.course_code = course_code;
        if (course_title !== undefined) updates.course_title = course_title;
        if (department_id !== undefined) updates.department_id = department_id;

        if (req.profile.role === "admin") {
            if (lecturer_id !== undefined) {
                updates.lecturer_id = lecturer_id;
            }
        }

        if (req.profile.role === "lecturer") {
            if (
                department_id !== undefined &&
                department_id !== req.profile.department_id
            ) {
                return res.status(403).json({
                    success: false,
                    message: "You cannot move courses to another department."
                });
            }

            updates.lecturer_id = req.user.id;
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({
                success: false,
                message: "No update information provided."
            });
        }

        const { data, error } = await req.supabase
            .from("courses")
            .update(updates)
            .eq("id", req.params.courseId)
            .select()
            .single();

        if (error) throw error;

        res.json({
            success: true,
            message: "Course updated successfully.",
            course: data
        });

    } catch (error) {
        res.status(400).json({
            success: false,
            message: error.message
        });
    }
});


// 5. DELETE COURSE
router.delete("/:courseId", authenticate, async (req, res) => {
    try {
        if (!["admin", "lecturer"].includes(req.profile.role)) {
            return res.status(403).json({
                success: false,
                message: "Access denied."
            });
        }

        const { data: course, error } = await req.supabase
            .from("courses")
            .update({ is_active: false })
            .eq("id", req.params.courseId)
            .select("id, course_code, is_active")
            .maybeSingle();

        if (error) throw error;
        if (!course) {
            return res.status(404).json({
                success: false,
                message: "Course not found."
            });
        }

        res.json({
            success: true,
            message: "Course deactivated. Enrolments and attendance history have been preserved."
        });

    } catch (error) {
        res.status(400).json({
            success: false,
            message: error.message
        });
    }
});


// 6. ENROLL STUDENT IN COURSE
router.post("/:courseId/enroll", authenticate, adminOnly, async (req, res) => {
    try {
        const { student_id } = req.body;

        if (!student_id) {
            return res.status(400).json({
                success: false,
                message: "Student ID is required."
            });
        }

        const { data: student, error: studentError } =
            await req.supabase
                .from("profiles")
                .select("id, role")
                .eq("id", student_id)
                .eq("role", "student")
                .maybeSingle();

        if (studentError) throw studentError;

        if (!student) {
            return res.status(404).json({
                success: false,
                message: "Student not found."
            });
        }

        const { data: course, error: courseError } = await req.supabase
            .from("courses")
            .select("id, is_active, semester_id")
            .eq("id", req.params.courseId)
            .maybeSingle();

        if (courseError) throw courseError;
        if (!course || course.is_active === false) {
            return res.status(400).json({
                success: false,
                message: "This course is not active and cannot accept new enrolments."
            });
        }

        const { data, error } = await req.supabase
            .from("course_enrollments")
            .insert([{
                student_id,
                course_id: req.params.courseId,
                semester_id: course.semester_id || null
            }])
            .select()
            .single();

        if (error) throw error;

        res.status(201).json({
            success: true,
            message: "Student enrolled successfully.",
            enrollment: data
        });

    } catch (error) {
        res.status(400).json({
            success: false,
            message: error.message
        });
    }
});


// 7. VIEW STUDENTS ENROLLED IN A COURSE
router.get("/:courseId/students", authenticate, async (req, res) => {
    try {
        const { data: enrollments, error } = await req.supabase
            .from("course_enrollments")
            .select("student_id, created_at")
            .eq("course_id", req.params.courseId);

        if (error) throw error;

        const studentIds = enrollments.map(
            enrollment => enrollment.student_id
        );

        let students = [];

        if (studentIds.length > 0) {
            const { data, error: profileError } =
                await req.supabase
                    .from("profiles")
                    .select("id, full_name, matric_number, email")
                    .in("id", studentIds)
                    .eq("role", "student");

            if (profileError) throw profileError;

            students = data;
        }

        res.json({
            success: true,
            total_students: students.length,
            students
        });

    } catch (error) {
        res.status(400).json({
            success: false,
            message: error.message
        });
    }
});


// 8. REMOVE STUDENT FROM COURSE
router.delete(
    "/:courseId/enroll/:studentId",
    authenticate,
    adminOnly,
    async (req, res) => {
        try {
            const { error } = await req.supabase
                .from("course_enrollments")
                .delete()
                .eq("course_id", req.params.courseId)
                .eq("student_id", req.params.studentId);

            if (error) throw error;

            res.json({
                success: true,
                message: "Student removed from course successfully."
            });

        } catch (error) {
            res.status(400).json({
                success: false,
                message: error.message
            });
        }
    }
);


module.exports = router;