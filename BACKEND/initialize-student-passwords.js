require("dotenv").config();

const supabaseAdmin = require("./config/supabaseAdmin");

async function initializeStudents() {
    console.log("\nSTUDENT ACCOUNT INITIALIZATION\n");

    const { data: students, error } = await supabaseAdmin
        .from("profiles")
        .select("id, full_name, matric_number, must_change_password")
        .eq("role", "student");

    if (error) throw error;

    const pending = students.filter(
        student => student.must_change_password !== true
    );

    console.log(`Total students: ${students.length}`);
    console.log(`Already initialized: ${students.length - pending.length}`);
    console.log(`Pending initialization: ${pending.length}`);

    for (const student of pending) {
        if (!student.matric_number ||
            student.matric_number.trim().length < 6) {
            console.log(`SKIPPED: ${student.full_name} - Invalid matric number`);
            continue;
        }

        const { data: authData, error: authError } =
            await supabaseAdmin.auth.admin.getUserById(student.id);

        if (authError || !authData?.user) {
            console.log(`FAILED: ${student.full_name} - Auth account missing`);
            continue;
        }

        console.log(`Processing: ${student.full_name}`);

        if (!process.argv.includes("--apply")) {
            console.log("DRY RUN - No changes made.");
            continue;
        }

        const { error: passwordError } =
            await supabaseAdmin.auth.admin.updateUserById(
                student.id,
                { password: student.matric_number.trim() }
            );

        if (passwordError) {
            console.log(`FAILED: ${passwordError.message}`);
            continue;
        }

        const { error: flagError } = await supabaseAdmin
            .from("profiles")
            .update({ must_change_password: true })
            .eq("id", student.id)
            .eq("role", "student");

        if (flagError) {
            console.log(
                `PASSWORD UPDATED, BUT FLAG UPDATE FAILED: ${student.full_name}`
            );
            continue;
        }

        console.log(`SUCCESS: ${student.full_name}`);
    }

    console.log("\nINITIALIZATION PROCESS COMPLETED.");
}

initializeStudents().catch(error => {
    console.error("INITIALIZATION ERROR:", error.message);
    process.exitCode = 1;
});