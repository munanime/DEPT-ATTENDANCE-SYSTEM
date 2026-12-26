/**
 * Internal identity helpers for student Supabase Auth accounts.
 *
 * Student-facing login remains matriculation-number based. This email is an
 * internal, non-deliverable identifier used only because Supabase Auth
 * requires an email address for email/password accounts.
 */

const INTERNAL_STUDENT_EMAIL_DOMAIN = "students.attendance.invalid";

/**
 * Normalize matriculation numbers consistently before generating identities.
 * Whitespace is removed and letters are uppercased so equivalent entries
 * produce the same internal identity.
 */
function normalizeMatricNumber(matricNumber) {
    const normalized = String(matricNumber || "")
        .trim()
        .toUpperCase()
        .replace(/\\s+/g, "");

    if (!normalized) {
        throw new Error("A matriculation number is required to generate a student identity.");
    }

    return normalized;
}

/**
 * Generate a deterministic, syntactically valid, non-deliverable email.
 *
 * Hex-encoding the normalized matriculation number avoids unsafe email
 * characters and prevents collisions caused by replacing punctuation.
 * The reserved .invalid top-level domain is not a deliverable email domain.
 */
function generateStudentInternalEmail(matricNumber) {
    const normalized = normalizeMatricNumber(matricNumber);
    const encodedMatricNumber = Buffer.from(normalized, "utf8").toString("hex");

    return `student-${encodedMatricNumber}@${INTERNAL_STUDENT_EMAIL_DOMAIN}`;
}

module.exports = {
    INTERNAL_STUDENT_EMAIL_DOMAIN,
    normalizeMatricNumber,
    generateStudentInternalEmail
};
