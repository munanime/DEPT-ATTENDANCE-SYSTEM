const express = require("express");
const { createClient } = require("@supabase/supabase-js");
const supabaseAdmin = require("../config/supabaseAdmin");

const router = express.Router();
const supabaseAuth = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_ANON_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
);

// Verify the Supabase access token and ensure the caller is an administrator.
async function adminOnly(req, res, next) {
    try {
        const header = req.headers.authorization || "";
        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({ success: false, message: "Authentication token required." });
        }

        const token = header.slice(7).trim();
        const { data: authData, error: authError } = await supabaseAuth.auth.getUser(token);
        if (authError || !authData?.user) {
            return res.status(401).json({ success: false, message: "Invalid or expired login. Please sign in again." });
        }

        const { data: profile, error: profileError } = await supabaseAdmin
            .from("profiles")
            .select("id, full_name, email, role, department_id")
            .eq("id", authData.user.id)
            .maybeSingle();

        if (profileError) throw profileError;
        if (!profile) return res.status(404).json({ success: false, message: "User profile not found." });
        if (profile.role !== "admin") {
            return res.status(403).json({ success: false, message: "Administrator access only." });
        }

        req.admin = profile;
        next();
    } catch (error) {
        console.error("Admin authentication error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to verify administrator access." });
    }
}

router.get("/dashboard", adminOnly, async (req, res) => {
    try {
        const countRows = async (table, filters = []) => {
            let query = supabaseAdmin.from(table).select("id", { count: "exact", head: true });
            for (const [column, value] of filters) query = query.eq(column, value);
            const { count, error } = await query;
            if (error) throw error;
            return count || 0;
        };

        const [students, lecturers, admins, courses, departments, attendance] = await Promise.all([
            countRows("profiles", [["role", "student"]]),
            countRows("profiles", [["role", "lecturer"]]),
            countRows("profiles", [["role", "admin"]]),
            countRows("courses"),
            countRows("departments"),
            countRows("attendance")
        ]);

        const [recentCoursesResult, recentUsersResult] = await Promise.all([
            supabaseAdmin.from("courses")
                .select("id, course_code, course_title, department_id")
                .order("created_at", { ascending: false })
                .limit(5),
            supabaseAdmin.from("profiles")
                .select("id, full_name, email, role, matric_number, department_id")
                .order("created_at", { ascending: false })
                .limit(6)
        ]);

        if (recentCoursesResult.error) throw recentCoursesResult.error;
        if (recentUsersResult.error) throw recentUsersResult.error;

        return res.json({
            success: true,
            admin: req.admin,
            statistics: { students, lecturers, admins, courses, departments, attendance },
            recent_courses: recentCoursesResult.data || [],
            recent_users: recentUsersResult.data || []
        });
    } catch (error) {
        console.error("Admin dashboard error:", error.message);
        return res.status(500).json({ success: false, message: error.message || "Unable to load admin dashboard." });
    }
});


// ======================================
// STUDENT MANAGEMENT
// ======================================

// List students with optional search and department filter.
router.get("/students", adminOnly, async (req, res) => {
    try {
        const search = String(req.query.search || "").trim();
        const departmentId = String(req.query.department_id || "").trim();
        const status = String(req.query.status || "all").trim();

        let query = supabaseAdmin
            .from("profiles")
            .select("id, full_name, email, matric_number, department_id, role, is_active, created_at")
            .eq("role", "student")
            .order("full_name", { ascending: true });

        if (departmentId) query = query.eq("department_id", departmentId);
        if (status === "active") query = query.eq("is_active", true);
        if (status === "inactive") query = query.eq("is_active", false);
        if (search) {
            const safeSearch = search.replace(/[,%()]/g, " ").trim();
            if (safeSearch) {
                query = query.or(`full_name.ilike.%${safeSearch}%,email.ilike.%${safeSearch}%,matric_number.ilike.%${safeSearch}%`);
            }
        }

        const [{ data: students, error }, { data: departments, error: departmentsError }] = await Promise.all([
            query,
            supabaseAdmin.from("departments").select("*")
        ]);
        if (error) throw error;
        if (departmentsError) throw departmentsError;

        return res.json({ success: true, students: students || [], departments: departments || [] });
    } catch (error) {
        console.error("Admin student list error:", error.message);
        return res.status(500).json({ success: false, message: error.message || "Unable to retrieve students." });
    }
});

// Register a student account and profile from the admin portal.
router.post("/students", adminOnly, async (req, res) => {
    let createdUserId = null;
    try {
        const fullName = String(req.body.full_name || "").trim();
        const email = String(req.body.email || "").trim().toLowerCase();
        const matricNumber = String(req.body.matric_number || "").trim();
        const password = String(req.body.password || "");
        const departmentId = String(req.body.department_id || "").trim();

        if (!fullName || !email || !matricNumber || !password || !departmentId) {
            return res.status(400).json({ success: false, message: "Name, email, matric number, password and department are required." });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ success: false, message: "Enter a valid email address." });
        }
        if (password.length < 8) {
            return res.status(400).json({ success: false, message: "Password must contain at least 8 characters." });
        }

        const { data: department, error: departmentError } = await supabaseAdmin
            .from("departments").select("id").eq("id", departmentId).maybeSingle();
        if (departmentError) throw departmentError;
        if (!department) return res.status(404).json({ success: false, message: "Selected department was not found." });

        const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
            user_metadata: { full_name: fullName, matric_number: matricNumber }
        });
        if (authError) return res.status(400).json({ success: false, message: authError.message });
        createdUserId = authData.user.id;

        const { data: student, error: profileError } = await supabaseAdmin
            .from("profiles")
            .upsert({
                id: createdUserId,
                full_name: fullName,
                email,
                matric_number: matricNumber,
                role: "student",
                department_id: departmentId,
                is_active: true
            }, { onConflict: "id" })
            .select("id, full_name, email, matric_number, department_id, role, is_active, created_at")
            .single();
        if (profileError) throw profileError;

        return res.status(201).json({ success: true, message: "Student registered successfully.", student });
    } catch (error) {
        if (createdUserId) {
            await supabaseAdmin.auth.admin.deleteUser(createdUserId).catch(() => {});
        }
        console.error("Admin student registration error:", error.message);
        return res.status(500).json({ success: false, message: error.message || "Unable to register student." });
    }
});

// Update a student's profile. Authentication email is updated when changed.
router.put("/students/:studentId", adminOnly, async (req, res) => {
    try {
        const studentId = req.params.studentId;
        const updates = {};
        if (req.body.full_name !== undefined) updates.full_name = String(req.body.full_name).trim();
        if (req.body.matric_number !== undefined) updates.matric_number = String(req.body.matric_number).trim();
        if (req.body.department_id !== undefined) updates.department_id = req.body.department_id || null;
        if (req.body.email !== undefined) {
            const email = String(req.body.email).trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                return res.status(400).json({ success: false, message: "Enter a valid email address." });
            }
            const { error: authUpdateError } = await supabaseAdmin.auth.admin.updateUserById(studentId, { email, email_confirm: true });
            if (authUpdateError) throw authUpdateError;
            updates.email = email;
        }
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, message: "No student information was provided." });
        }
        const { data: student, error } = await supabaseAdmin
            .from("profiles")
            .update(updates)
            .eq("id", studentId)
            .eq("role", "student")
            .select("id, full_name, email, matric_number, department_id, role, is_active, created_at")
            .maybeSingle();
        if (error) throw error;
        if (!student) return res.status(404).json({ success: false, message: "Student not found." });
        return res.json({ success: true, message: "Student information updated.", student });
    } catch (error) {
        console.error("Admin student update error:", error.message);
        return res.status(400).json({ success: false, message: error.message || "Unable to update student." });
    }
});

// Reset a student's password to their matriculation number.
// The student must choose a new password at their next login.
router.post("/students/:studentId/reset-password", adminOnly, async (req, res) => {
    try {
        const studentId = String(req.params.studentId || "").trim();
        if (!studentId) {
            return res.status(400).json({ success: false, message: "Student ID is required." });
        }

        const { data: student, error: studentError } = await supabaseAdmin
            .from("profiles")
            .select("id, full_name, matric_number, role")
            .eq("id", studentId)
            .eq("role", "student")
            .maybeSingle();

        if (studentError) throw studentError;
        if (!student) {
            return res.status(404).json({ success: false, message: "Student not found." });
        }

        const initialPassword = String(student.matric_number || "").trim();
        if (!initialPassword || initialPassword.length < 6) {
            return res.status(400).json({
                success: false,
                message: "This student's matriculation number is missing or invalid. Update the student record before resetting the password."
            });
        }

        // Set the restriction first. If the Auth password update fails, the
        // student remains safely restricted and can contact the administrator.
        const { error: flagError } = await supabaseAdmin
            .from("profiles")
            .update({ must_change_password: true })
            .eq("id", student.id)
            .eq("role", "student");

        if (flagError) throw flagError;

        const { error: passwordError } = await supabaseAdmin.auth.admin.updateUserById(
            student.id,
            { password: initialPassword }
        );

        if (passwordError) {
            console.error("Admin student password reset failed:", passwordError.message);
            return res.status(502).json({
                success: false,
                message: "The account was marked to require a password change, but the password reset failed. Please retry or contact technical support."
            });
        }

        return res.json({
            success: true,
            message: "Student password reset successfully. The temporary password is the student's matriculation number; they must change it at next login.",
            student: {
                id: student.id,
                full_name: student.full_name,
                matric_number: student.matric_number,
                must_change_password: true
            }
        });
    } catch (error) {
        console.error("Admin student password reset error:", error.message);
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to reset student password."
        });
    }
});

// Soft deactivate/reactivate a student; never delete attendance history.
router.patch("/students/:studentId/status", adminOnly, async (req, res) => {
    try {
        if (typeof req.body.is_active !== "boolean") {
            return res.status(400).json({ success: false, message: "is_active must be true or false." });
        }
        const { data: student, error } = await supabaseAdmin
            .from("profiles")
            .update({ is_active: req.body.is_active })
            .eq("id", req.params.studentId)
            .eq("role", "student")
            .select("id, full_name, email, matric_number, department_id, role, is_active")
            .maybeSingle();
        if (error) throw error;
        if (!student) return res.status(404).json({ success: false, message: "Student not found." });
        return res.json({
            success: true,
            message: student.is_active ? "Student account reactivated." : "Student account deactivated. Attendance history has been preserved.",
            student
        });
    } catch (error) {
        console.error("Admin student status error:", error.message);
        return res.status(500).json({ success: false, message: error.message || "Unable to update student status." });
    }
});



// ======================================
// LECTURER MANAGEMENT
// ======================================

// List lecturers, departments and courses for the admin portal.
router.get("/lecturers", adminOnly, async (req, res) => {
    try {
        const [lecturersResult, departmentsResult, coursesResult] = await Promise.all([
            supabaseAdmin.from("profiles")
                .select("id, full_name, email, role, department_id, is_active, created_at")
                .eq("role", "lecturer")
                .order("full_name", { ascending: true }),
            supabaseAdmin.from("departments")
    .select("*"),
            supabaseAdmin.from("courses")
                .select("id, course_code, course_title, department_id, lecturer_id")
                .order("course_code", { ascending: true })
        ]);

        if (lecturersResult.error) throw lecturersResult.error;
        if (departmentsResult.error) throw departmentsResult.error;
        if (coursesResult.error) throw coursesResult.error;

        return res.json({
            success: true,
            lecturers: lecturersResult.data || [],
            departments: departmentsResult.data || [],
            courses: coursesResult.data || []
        });
    } catch (error) {
        console.error("Admin lecturer list error:", error.message);
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to retrieve lecturers."
        });
    }
});

// Update lecturer profile details.
router.put("/lecturers/:lecturerId", adminOnly, async (req, res) => {
    try {
        const lecturerId = req.params.lecturerId;
        const updates = {};

        if (req.body.full_name !== undefined) {
            const fullName = String(req.body.full_name).trim();
            if (!fullName) {
                return res.status(400).json({ success: false, message: "Lecturer name is required." });
            }
            updates.full_name = fullName;
        }

        if (req.body.department_id !== undefined) {
            const departmentId = String(req.body.department_id || "").trim();
            if (!departmentId) {
                return res.status(400).json({ success: false, message: "Department is required." });
            }
            const { data: department, error } = await supabaseAdmin
                .from("departments").select("id").eq("id", departmentId).maybeSingle();
            if (error) throw error;
            if (!department) {
                return res.status(404).json({ success: false, message: "Selected department was not found." });
            }
            updates.department_id = departmentId;
        }

        if (req.body.email !== undefined) {
            const email = String(req.body.email).trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                return res.status(400).json({ success: false, message: "Enter a valid email address." });
            }
            const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(
                lecturerId, { email, email_confirm: true }
            );
            if (authError) throw authError;
            updates.email = email;
        }

        if (!Object.keys(updates).length) {
            return res.status(400).json({ success: false, message: "No lecturer information was provided." });
        }

        const { data: lecturer, error } = await supabaseAdmin
            .from("profiles")
            .update(updates)
            .eq("id", lecturerId)
            .eq("role", "lecturer")
            .select("id, full_name, email, role, department_id, is_active, created_at")
            .maybeSingle();

        if (error) throw error;
        if (!lecturer) return res.status(404).json({ success: false, message: "Lecturer not found." });

        // If the lecturer changes department, unassign courses from the previous department.
        // Attendance and session records are not deleted.
        if (updates.department_id) {
            const { error: detachError } = await supabaseAdmin
                .from("courses")
                .update({ lecturer_id: null })
                .eq("lecturer_id", lecturerId)
                .neq("department_id", updates.department_id);
            if (detachError) throw detachError;
        }

        return res.json({ success: true, message: "Lecturer information updated.", lecturer });
    } catch (error) {
        console.error("Admin lecturer update error:", error.message);
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to update lecturer."
        });
    }
});

// Deactivate/reactivate a lecturer without deleting courses or attendance history.
router.patch("/lecturers/:lecturerId/status", adminOnly, async (req, res) => {
    try {
        if (typeof req.body.is_active !== "boolean") {
            return res.status(400).json({ success: false, message: "is_active must be true or false." });
        }

        const { data: lecturer, error } = await supabaseAdmin
            .from("profiles")
            .update({ is_active: req.body.is_active })
            .eq("id", req.params.lecturerId)
            .eq("role", "lecturer")
            .select("id, full_name, email, role, department_id, is_active")
            .maybeSingle();

        if (error) throw error;
        if (!lecturer) return res.status(404).json({ success: false, message: "Lecturer not found." });

        return res.json({
            success: true,
            message: lecturer.is_active
                ? "Lecturer account reactivated."
                : "Lecturer account deactivated. Course assignments and attendance history have been preserved.",
            lecturer
        });
    } catch (error) {
        console.error("Admin lecturer status error:", error.message);
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to update lecturer status."
        });
    }
});

// Assign selected courses to a lecturer within their department.
// Courses previously assigned to this lecturer but unchecked are unassigned.
router.put("/lecturers/:lecturerId/courses", adminOnly, async (req, res) => {
    try {
        const lecturerId = req.params.lecturerId;
        const courseIds = req.body.course_ids;

        if (!Array.isArray(courseIds) || courseIds.some(id => typeof id !== "string")) {
            return res.status(400).json({ success: false, message: "course_ids must be an array of course IDs." });
        }

        const { data: lecturer, error: lecturerError } = await supabaseAdmin
            .from("profiles")
            .select("id, department_id, role")
            .eq("id", lecturerId)
            .eq("role", "lecturer")
            .maybeSingle();

        if (lecturerError) throw lecturerError;
        if (!lecturer) return res.status(404).json({ success: false, message: "Lecturer not found." });
        if (!lecturer.department_id) {
            return res.status(400).json({ success: false, message: "Assign a department to this lecturer first." });
        }

        const uniqueCourseIds = [...new Set(courseIds)];
        if (uniqueCourseIds.length) {
            const { data: selectedCourses, error } = await supabaseAdmin
                .from("courses")
                .select("id, department_id")
                .in("id", uniqueCourseIds);

            if (error) throw error;
            if ((selectedCourses || []).length !== uniqueCourseIds.length) {
                return res.status(400).json({ success: false, message: "One or more selected courses could not be found." });
            }
            if (selectedCourses.some(course => course.department_id !== lecturer.department_id)) {
                return res.status(400).json({ success: false, message: "A lecturer can only be assigned courses from their department." });
            }
        }

        // Remove only this lecturer's existing assignments that were unchecked.
        let removeQuery = supabaseAdmin.from("courses")
            .update({ lecturer_id: null })
            .eq("lecturer_id", lecturerId)
            .eq("department_id", lecturer.department_id);

        if (uniqueCourseIds.length) {
            removeQuery = removeQuery.not("id", "in", `(${uniqueCourseIds.join(",")})`);
        }

        const { error: removeError } = await removeQuery;
        if (removeError) throw removeError;

        // Assign selected courses. Admins may intentionally reassign courses.
        if (uniqueCourseIds.length) {
            const { error: assignError } = await supabaseAdmin
                .from("courses")
                .update({ lecturer_id: lecturerId })
                .in("id", uniqueCourseIds)
                .eq("department_id", lecturer.department_id);

            if (assignError) throw assignError;
        }

        const { data: assignedCourses, error: resultError } = await supabaseAdmin
            .from("courses")
            .select("id, course_code, course_title, department_id, lecturer_id")
            .eq("lecturer_id", lecturerId)
            .order("course_code", { ascending: true });

        if (resultError) throw resultError;

        return res.json({
            success: true,
            message: "Lecturer course assignments updated.",
            courses: assignedCourses || []
        });
    } catch (error) {
        console.error("Admin lecturer course assignment error:", error.message);
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to update lecturer course assignments."
        });
    }
});




// ======================================
// COURSE MANAGEMENT
// ======================================

// List courses together with departments and lecturers for the admin portal.
router.get("/courses", adminOnly, async (req, res) => {
    try {
        const [coursesResult, departmentsResult, lecturersResult, enrolmentsResult] = await Promise.all([
            supabaseAdmin.from("courses")
                .select("id, course_code, course_title, department_id, lecturer_id, is_active, created_at")
                .order("created_at", { ascending: false }),
            supabaseAdmin.from("departments").select("*"),
            supabaseAdmin.from("profiles")
                .select("id, full_name, email, department_id, is_active")
                .eq("role", "lecturer")
                .order("full_name", { ascending: true }),
            supabaseAdmin.from("course_enrollments").select("course_id")
        ]);

        if (coursesResult.error) throw coursesResult.error;
        if (departmentsResult.error) throw departmentsResult.error;
        if (lecturersResult.error) throw lecturersResult.error;
        if (enrolmentsResult.error) throw enrolmentsResult.error;

        const enrolmentCounts = {};
        (enrolmentsResult.data || []).forEach(row => {
            enrolmentCounts[row.course_id] = (enrolmentCounts[row.course_id] || 0) + 1;
        });

        const coursesWithCounts = (coursesResult.data || []).map(course => ({
            ...course,
            enrollment_count: enrolmentCounts[course.id] || 0
        }));

        return res.json({
            success: true,
            courses: coursesWithCounts,
            departments: departmentsResult.data || [],
            lecturers: lecturersResult.data || []
        });
    } catch (error) {
        console.error("Admin course list error:", error.message);
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to retrieve courses."
        });
    }
});

// Create a course.
router.post("/courses", adminOnly, async (req, res) => {
    try {
        const courseCode = String(req.body.course_code || "").trim().toUpperCase();
        const courseTitle = String(req.body.course_title || "").trim();
        const departmentId = String(req.body.department_id || "").trim();
        const lecturerId = req.body.lecturer_id ? String(req.body.lecturer_id).trim() : null;

        if (!courseCode || !courseTitle || !departmentId) {
            return res.status(400).json({
                success: false,
                message: "Course code, course title and department are required."
            });
        }

        const { data: department, error: departmentError } = await supabaseAdmin
            .from("departments")
            .select("id")
            .eq("id", departmentId)
            .maybeSingle();

        if (departmentError) throw departmentError;
        if (!department) {
            return res.status(404).json({ success: false, message: "Selected department was not found." });
        }

        if (lecturerId) {
            const { data: lecturer, error: lecturerError } = await supabaseAdmin
                .from("profiles")
                .select("id, department_id, role, is_active")
                .eq("id", lecturerId)
                .eq("role", "lecturer")
                .maybeSingle();

            if (lecturerError) throw lecturerError;
            if (!lecturer || lecturer.is_active === false) {
                return res.status(400).json({ success: false, message: "Selected lecturer is unavailable." });
            }
            if (lecturer.department_id !== departmentId) {
                return res.status(400).json({ success: false, message: "The lecturer must belong to the selected department." });
            }
        }

        const { data: activeSemester, error: semesterError } = await supabaseAdmin
            .from("semesters").select("id").eq("is_active", true).maybeSingle();
        if (semesterError) throw semesterError;

        const { data: course, error } = await supabaseAdmin
            .from("courses")
            .insert([{
                course_code: courseCode,
                course_title: courseTitle,
                department_id: departmentId,
                lecturer_id: lecturerId,
                is_active: true,
                semester_id: activeSemester?.id || null
            }])
            .select("id, course_code, course_title, department_id, lecturer_id, is_active, created_at")
            .single();

        if (error) throw error;

        return res.status(201).json({
            success: true,
            message: "Course created successfully.",
            course
        });
    } catch (error) {
        console.error("Admin course creation error:", error.message);
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to create course."
        });
    }
});

// Update course details and lecturer assignment.
router.put("/courses/:courseId", adminOnly, async (req, res) => {
    try {
        const updates = {};

        if (req.body.course_code !== undefined) {
            const courseCode = String(req.body.course_code || "").trim().toUpperCase();
            if (!courseCode) return res.status(400).json({ success: false, message: "Course code is required." });
            updates.course_code = courseCode;
        }

        if (req.body.course_title !== undefined) {
            const courseTitle = String(req.body.course_title || "").trim();
            if (!courseTitle) return res.status(400).json({ success: false, message: "Course title is required." });
            updates.course_title = courseTitle;
        }

        if (req.body.department_id !== undefined) {
            const departmentId = String(req.body.department_id || "").trim();
            if (!departmentId) return res.status(400).json({ success: false, message: "Department is required." });

            const { data: department, error } = await supabaseAdmin
                .from("departments").select("id").eq("id", departmentId).maybeSingle();
            if (error) throw error;
            if (!department) return res.status(404).json({ success: false, message: "Selected department was not found." });
            updates.department_id = departmentId;
        }

        if (req.body.lecturer_id !== undefined) {
            updates.lecturer_id = req.body.lecturer_id || null;
        }

        if (updates.lecturer_id) {
            let targetDepartmentId = updates.department_id;
            if (!targetDepartmentId) {
                const { data: existingCourse, error: existingCourseError } = await supabaseAdmin
                    .from("courses")
                    .select("department_id")
                    .eq("id", req.params.courseId)
                    .maybeSingle();
                if (existingCourseError) throw existingCourseError;
                if (!existingCourse) return res.status(404).json({ success: false, message: "Course not found." });
                targetDepartmentId = existingCourse.department_id;
            }

            const { data: lecturer, error } = await supabaseAdmin
                .from("profiles")
                .select("id, department_id, role, is_active")
                .eq("id", updates.lecturer_id)
                .eq("role", "lecturer")
                .maybeSingle();

            if (error) throw error;
            if (!lecturer || lecturer.is_active === false) {
                return res.status(400).json({ success: false, message: "Selected lecturer is unavailable." });
            }
            if (lecturer.department_id !== targetDepartmentId) {
                return res.status(400).json({ success: false, message: "The lecturer must belong to the course department." });
            }
        }

        if (!Object.keys(updates).length) {
            return res.status(400).json({ success: false, message: "No course information was provided." });
        }

        const { data: course, error } = await supabaseAdmin
            .from("courses")
            .update(updates)
            .eq("id", req.params.courseId)
            .select("id, course_code, course_title, department_id, lecturer_id, is_active, created_at")
            .maybeSingle();

        if (error) throw error;
        if (!course) return res.status(404).json({ success: false, message: "Course not found." });

        return res.json({ success: true, message: "Course updated successfully.", course });
    } catch (error) {
        console.error("Admin course update error:", error.message);
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to update course."
        });
    }
});

// Soft-deactivate or reactivate a course. Enrolments and attendance history remain.
router.patch("/courses/:courseId/status", adminOnly, async (req, res) => {
    try {
        if (typeof req.body.is_active !== "boolean") {
            return res.status(400).json({ success: false, message: "is_active must be true or false." });
        }

        const { data: course, error } = await supabaseAdmin
            .from("courses")
            .update({ is_active: req.body.is_active })
            .eq("id", req.params.courseId)
            .select("id, course_code, course_title, department_id, lecturer_id, is_active")
            .maybeSingle();

        if (error) throw error;
        if (!course) return res.status(404).json({ success: false, message: "Course not found." });

        return res.json({
            success: true,
            message: course.is_active
                ? "Course reactivated successfully."
                : "Course deactivated. Enrolments and attendance history have been preserved.",
            course
        });
    } catch (error) {
        console.error("Admin course status error:", error.message);
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to update course status."
        });
    }
});


// Permanently delete a course only when it has no attendance sessions
// and no student enrolments. Historical attendance is always preserved.
router.delete("/courses/:courseId", adminOnly, async (req, res) => {
    try {
        const courseId = req.params.courseId;

        const { data: course, error: courseError } = await supabaseAdmin
            .from("courses")
            .select("id, course_code, course_title")
            .eq("id", courseId)
            .maybeSingle();

        if (courseError) throw courseError;
        if (!course) {
            return res.status(404).json({
                success: false,
                message: "Course not found."
            });
        }

        // A course with any attendance session must remain in the system.
        const { count: sessionCount, error: sessionError } = await supabaseAdmin
            .from("sessions")
            .select("id", { count: "exact", head: true })
            .eq("course_id", courseId);

        if (sessionError) throw sessionError;
        if (sessionCount > 0) {
            return res.status(409).json({
                success: false,
                message: "This course has attendance history and cannot be permanently deleted. Deactivate it instead."
            });
        }

        // Require enrolments to be removed explicitly before deletion.
        const { count: enrolmentCount, error: enrolmentError } = await supabaseAdmin
            .from("course_enrollments")
            .select("id", { count: "exact", head: true })
            .eq("course_id", courseId);

        if (enrolmentError) throw enrolmentError;
        if (enrolmentCount > 0) {
            return res.status(409).json({
                success: false,
                message: "This course still has enrolled students. Remove all enrolments before permanently deleting it."
            });
        }

        const { error: deleteError } = await supabaseAdmin
            .from("courses")
            .delete()
            .eq("id", courseId);

        if (deleteError) throw deleteError;

        return res.json({
            success: true,
            message: `${course.course_code} was permanently deleted.`
        });
    } catch (error) {
        console.error("Admin permanent course deletion error:", error.message);
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to delete course."
        });
    }
});


module.exports = router;

// ======================================
// SEMESTER MANAGEMENT
// ======================================

router.get("/semesters", adminOnly, async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin.from("semesters")
            .select("id, semester_name, academic_year, starts_on, ends_on, is_active, created_at")
            .order("created_at", { ascending: false });
        if (error) throw error;
        return res.json({ success: true, semesters: data || [] });
    } catch (error) {
        console.error("Admin semesters list error:", error.message);
        return res.status(500).json({ success: false, message: error.message || "Unable to load semesters." });
    }
});

router.post("/semesters", adminOnly, async (req, res) => {
    try {
        const semester_name = String(req.body.semester_name || "").trim();
        const academic_year = String(req.body.academic_year || "").trim();
        const starts_on = req.body.starts_on || null;
        const ends_on = req.body.ends_on || null;
        if (!semester_name || !academic_year) return res.status(400).json({ success: false, message: "Semester name and academic year are required." });
        if (starts_on && ends_on && starts_on > ends_on) return res.status(400).json({ success: false, message: "Start date cannot be after end date." });
        const { data, error } = await supabaseAdmin.from("semesters").insert({
            semester_name, academic_year, starts_on, ends_on, is_active: false
        }).select().single();
        if (error) {
            if (error.code === "23505") return res.status(409).json({ success: false, message: "This semester name and academic year already exist." });
            throw error;
        }
        return res.status(201).json({ success: true, semester: data, message: "Semester created. Activate it when ready." });
    } catch (error) {
        console.error("Admin semester create error:", error.message);
        return res.status(500).json({ success: false, message: error.message || "Unable to create semester." });
    }
});

router.patch("/semesters/:semesterId/activate", adminOnly, async (req, res) => {
    try {
        const { data: target, error: targetError } = await supabaseAdmin.from("semesters")
            .select("id").eq("id", req.params.semesterId).maybeSingle();
        if (targetError) throw targetError;
        if (!target) return res.status(404).json({ success: false, message: "Semester not found." });
        const { error: deactivateError } = await supabaseAdmin.from("semesters").update({ is_active: false }).eq("is_active", true);
        if (deactivateError) throw deactivateError;
        const { data, error } = await supabaseAdmin.from("semesters").update({ is_active: true })
            .eq("id", req.params.semesterId)
            .select("id, semester_name, academic_year, starts_on, ends_on, is_active").single();
        if (error) throw error;
        return res.json({ success: true, semester: data, message: "Active semester updated." });
    } catch (error) {
        console.error("Admin semester activation error:", error.message);
        return res.status(500).json({ success: false, message: error.message || "Unable to activate semester." });
    }
});
