const express = require("express");
const multer = require("multer");
const XLSX = require("xlsx");
const { createClient } = require("@supabase/supabase-js");
const supabaseAdmin = require("../config/supabaseAdmin");
const { normalizeMatricNumber, generateStudentEmail } = require("../utils/student-identity");

const router = express.Router();
const supabaseAuth = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_ANON_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
);
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 }
});

const VALID_LEVELS = [100, 200, 300, 400];

async function staffOnly(req, res, next) {
    try {
        const header = req.headers.authorization || "";
        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({ success: false, message: "Authentication token required." });
        }
        const token = header.slice(7).trim();
        const { data, error } = await supabaseAuth.auth.getUser(token);
        if (error || !data?.user) {
            return res.status(401).json({ success: false, message: "Invalid or expired login. Please sign in again." });
        }

        const { data: profile, error: profileError } = await supabaseAdmin
            .from("profiles")
            .select("id, full_name, role, department_id, is_active")
            .eq("id", data.user.id)
            .maybeSingle();

        if (profileError) throw profileError;
        if (!profile) return res.status(404).json({ success: false, message: "User profile not found." });
        if (!["admin", "lecturer"].includes(profile.role)) {
            return res.status(403).json({ success: false, message: "Only administrators and lecturers can manage class lists." });
        }
        if (profile.is_active === false) {
            return res.status(403).json({ success: false, message: "Your account is deactivated." });
        }
        if (!profile.department_id) {
            return res.status(400).json({ success: false, message: "Your profile has no department assigned." });
        }
        req.staff = profile;
        next();
    } catch (error) {
        console.error("Class-list authentication error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to verify staff access." });
    }
}

function normalizeHeader(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function parseStudentRows(buffer) {
    const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!firstSheet) throw new Error("The uploaded file has no worksheet.");
    const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: "", raw: false });
    if (!rows.length) throw new Error("The uploaded file contains no student records.");

    const parsed = [];
    for (const row of rows) {
        const normalized = {};
        for (const [key, value] of Object.entries(row)) normalized[normalizeHeader(key)] = String(value ?? "").trim();
        const matric = normalized.matricnumber || normalized.matricno || normalized.registrationnumber ||
            normalized.regnumber || normalized.regno || normalized.registrationno;
        const name = normalized.fullname || normalized.studentname || normalized.name;
        // Ignore completely blank rows, but reject partially completed student rows.
        if (!matric && !name) continue;
        if (!matric || !name) throw new Error("Each student row must contain both a full name and matriculation number. Check the spreadsheet headings.");
        parsed.push({ full_name: name, matric_number: matric });
    }
    if (!parsed.length) throw new Error("No valid student rows were found.");
    const unique = new Map();
    for (const student of parsed) {
        const key = normalizeMatricNumber(student.matric_number);
        if (!unique.has(key)) unique.set(key, student);
    }
    return [...unique.values()];
}

// Academic-level options for the upload form.
router.get("/levels", staffOnly, (req, res) => {
    return res.json({ success: true, levels: VALID_LEVELS });
});

// List class lists in the staff member's department.
router.get("/", staffOnly, async (req, res) => {
    try {
        let query = supabaseAdmin.from("class_lists")
            .select("id, department_id, uploaded_by, list_name, academic_level, academic_year, total_students, created_at, updated_at")
            .eq("department_id", req.staff.department_id)
            .order("created_at", { ascending: false });
        const level = Number(req.query.academic_level);
        if (req.query.academic_level && VALID_LEVELS.includes(level)) query = query.eq("academic_level", level);
        const { data, error } = await query;
        if (error) throw error;
        return res.json({ success: true, class_lists: data || [] });
    } catch (error) {
        console.error("List class lists error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to retrieve class lists." });
    }
});

// Upload CSV/XLS/XLSX. This stores a class register only; it does not enrol students in courses.
router.post("/upload", staffOnly, upload.single("file"), async (req, res) => {
    let createdListId = null;
    // Track only Auth users created by this upload so a failed upload can
    // clean up its own partial work without touching pre-existing students.
    const createdAuthUserIds = [];
    try {
        if (!req.file) return res.status(400).json({ success: false, message: "Choose a CSV or Excel file to upload." });
        const extension = (req.file.originalname.split(".").pop() || "").toLowerCase();
        if (!["csv", "xls", "xlsx"].includes(extension)) {
            return res.status(400).json({ success: false, message: "Only CSV, XLS and XLSX files are supported." });
        }
        const academicLevel = Number(req.body.academic_level);
        if (!VALID_LEVELS.includes(academicLevel)) {
            return res.status(400).json({ success: false, message: "Academic level must be 100, 200, 300 or 400." });
        }
        const listName = String(req.body.list_name || "").trim();
        const academicYear = String(req.body.academic_year || "").trim();
        if (!listName || !academicYear) {
            return res.status(400).json({ success: false, message: "Class-list name and academic year are required." });
        }

        const students = parseStudentRows(req.file.buffer).map(student => ({
            ...student,
            normalized_matric: normalizeMatricNumber(student.matric_number)
        }));

        // Load all student profiles so a matriculation number cannot create a
        // second account merely because an existing profile has another department value.
        const { data: profiles, error: profileError } = await supabaseAdmin
            .from("profiles")
            .select("id, full_name, email, role, matric_number, department_id, must_change_password")
            .eq("role", "student");
        if (profileError) throw profileError;

        const profileByMatric = new Map();
        for (const profile of profiles || []) {
            if (!profile.matric_number) continue;
            const key = normalizeMatricNumber(profile.matric_number);
            if (!profileByMatric.has(key)) profileByMatric.set(key, profile);
        }

        // Validate all new-account passwords before making any Auth changes.
        const newStudents = students.filter(student => !profileByMatric.has(student.normalized_matric));
        const tooShort = newStudents.find(student => student.matric_number.length < 6);
        if (tooShort) {
            throw new Error(`The matriculation number for ${tooShort.matric_number} is shorter than Supabase's minimum password length. This student account cannot be created with the matriculation number as its initial password.`);
        }

        // Process a small number of Auth operations concurrently. This avoids
        // hundreds of sequential network round-trips without flooding Supabase.
        const ACCOUNT_CONCURRENCY = 5;
        const accountResults = new Array(students.length);
        let nextIndex = 0;
        let firstWorkerError = null;

        async function createOrMatchStudent(student) {
            const existingProfile = profileByMatric.get(student.normalized_matric);
            if (existingProfile) {
                return { student, profile: existingProfile, created: false };
            }

            const internalEmail = generateStudentEmail(student.matric_number);
            const { data: createdAuth, error: createAuthError } =
                await supabaseAdmin.auth.admin.createUser({
                    email: internalEmail,
                    password: student.matric_number,
                    email_confirm: true,
                    user_metadata: {
                        full_name: student.full_name,
                        role: "student",
                        matric_number: student.matric_number,
                        department_id: req.staff.department_id
                    }
                });

            if (createAuthError || !createdAuth?.user?.id) {
                console.error("Student Auth account creation failed:", createAuthError?.message);
                throw new Error(`Could not create the student account for ${student.matric_number}. ${createAuthError?.message || "Please check Supabase Auth settings."}`);
            }

            const authUser = createdAuth.user;
            createdAuthUserIds.push(authUser.id);

            // The auth.users trigger may have already created the profile row.
            const { data: triggeredProfile, error: triggeredProfileError } =
                await supabaseAdmin.from("profiles")
                    .select("id, role")
                    .eq("id", authUser.id)
                    .maybeSingle();
            if (triggeredProfileError) throw triggeredProfileError;
            if (triggeredProfile && triggeredProfile.role !== "student") {
                throw new Error(`The newly created account for ${student.matric_number} has an unexpected profile role. Please contact technical support.`);
            }

            const profilePayload = {
                full_name: student.full_name,
                email: internalEmail,
                role: "student",
                matric_number: student.matric_number,
                department_id: req.staff.department_id,
                must_change_password: true
            };

            const profileWrite = triggeredProfile
                ? await supabaseAdmin.from("profiles")
                    .update(profilePayload)
                    .eq("id", authUser.id)
                    .eq("role", "student")
                    .select("id, full_name, email, role, matric_number, department_id, must_change_password")
                    .single()
                : await supabaseAdmin.from("profiles")
                    .insert({ id: authUser.id, ...profilePayload })
                    .select("id, full_name, email, role, matric_number, department_id, must_change_password")
                    .single();

            if (profileWrite.error || !profileWrite.data) {
                console.error("Student profile creation failed:", profileWrite.error?.message);
                throw new Error(`Auth account was created for ${student.matric_number}, but its student profile could not be saved. Do not upload this same list repeatedly; contact technical support before retrying.`);
            }

            return { student, profile: profileWrite.data, created: true };
        }

        async function accountWorker() {
            while (!firstWorkerError) {
                const index = nextIndex++;
                if (index >= students.length) return;
                try {
                    accountResults[index] = await createOrMatchStudent(students[index]);
                } catch (error) {
                    firstWorkerError = error;
                    return;
                }
            }
        }

        await Promise.all(
            Array.from(
                { length: Math.min(ACCOUNT_CONCURRENCY, students.length) },
                () => accountWorker()
            )
        );
        if (firstWorkerError) throw firstWorkerError;

        const { data: classList, error: listError } = await supabaseAdmin
            .from("class_lists")
            .insert({
                department_id: req.staff.department_id,
                uploaded_by: req.staff.id,
                list_name: listName,
                academic_level: academicLevel,
                academic_year: academicYear,
                total_students: students.length
            })
            .select("id, department_id, uploaded_by, list_name, academic_level, academic_year, total_students, created_at")
            .single();
        if (listError) throw listError;
        createdListId = classList.id;

        const studentRecords = accountResults.map(({ student, profile, created }) => ({
            class_list_id: classList.id,
            profile_id: profile.id,
            full_name: student.full_name,
            matric_number: student.matric_number,
            account_created: created
        }));
        // Insert register rows in batches to keep each PostgREST request modest.
        const REGISTER_BATCH_SIZE = 250;
        for (let offset = 0; offset < studentRecords.length; offset += REGISTER_BATCH_SIZE) {
            const batch = studentRecords.slice(offset, offset + REGISTER_BATCH_SIZE);
            const { error: studentsError } = await supabaseAdmin
                .from("class_list_students")
                .insert(batch);
            if (studentsError) throw studentsError;
        }

        return res.status(201).json({
            success: true,
            message: "Class list uploaded successfully. Students have not been enrolled in any courses.",
            class_list: classList,
            summary: {
                total_students: students.length,
                matched_existing_accounts: accountResults.filter(result => !result.created).length,
                newly_created_accounts: accountResults.filter(result => result.created).length,
                unmatched_records: 0
            }
        });
    } catch (error) {
        if (createdListId) {
            const { error: cleanupError } = await supabaseAdmin
                .from("class_lists")
                .delete()
                .eq("id", createdListId);
            if (cleanupError) {
                console.error("Class-list rollback error:", cleanupError.message);
            }
        }

        // Supabase Auth and Postgres writes are not one transaction. If a later
        // student/profile/list write fails, remove only accounts created during
        // this request so a retry does not hit duplicate internal emails.
        for (const userId of createdAuthUserIds.reverse()) {
            const { error: profileCleanupError } = await supabaseAdmin
                .from("profiles")
                .delete()
                .eq("id", userId)
                .eq("role", "student");

            if (profileCleanupError) {
                console.error(
                    `Student profile rollback failed for ${userId}:`,
                    profileCleanupError.message
                );
            }

            const { error: authCleanupError } =
                await supabaseAdmin.auth.admin.deleteUser(userId);

            if (authCleanupError) {
                console.error(
                    `Student Auth rollback failed for ${userId}:`,
                    authCleanupError.message
                );
            }
        }

        console.error("Class-list upload error:", error.message);
        return res.status(400).json({
            success: false,
            message: error.message || "Unable to upload class list."
        });
    }
});

// View one class list and its register.
router.get("/:id", staffOnly, async (req, res) => {
    try {
        const { data: classList, error } = await supabaseAdmin.from("class_lists")
            .select("id, department_id, uploaded_by, list_name, academic_level, academic_year, total_students, created_at, updated_at")
            .eq("id", req.params.id)
            .eq("department_id", req.staff.department_id)
            .maybeSingle();
        if (error) throw error;
        if (!classList) return res.status(404).json({ success: false, message: "Class list not found." });

        const { data: students, error: studentsError } = await supabaseAdmin.from("class_list_students")
            .select("id, profile_id, full_name, matric_number, account_created, created_at")
            .eq("class_list_id", classList.id)
            .order("full_name", { ascending: true });
        if (studentsError) throw studentsError;
        return res.json({ success: true, class_list: classList, students: students || [] });
    } catch (error) {
        console.error("Get class list error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to retrieve this class list." });
    }
});

// Delete a class list and its register rows (attendance/course enrolments are untouched).
router.delete("/:id", staffOnly, async (req, res) => {
    try {
        const { data: existing, error: findError } = await supabaseAdmin.from("class_lists")
            .select("id").eq("id", req.params.id)
            .eq("department_id", req.staff.department_id).maybeSingle();
        if (findError) throw findError;
        if (!existing) return res.status(404).json({ success: false, message: "Class list not found." });
        const { error } = await supabaseAdmin.from("class_lists").delete().eq("id", existing.id);
        if (error) throw error;
        return res.json({ success: true, message: "Class list deleted." });
    } catch (error) {
        console.error("Delete class list error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to delete class list." });
    }
});

module.exports = router;
