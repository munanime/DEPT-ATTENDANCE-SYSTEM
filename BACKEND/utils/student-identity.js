const crypto = require('crypto');

/**
 * Normalize a matriculation number before using it as a stable identity key.
 * Case and whitespace differences do not create different student identities.
 */
function normalizeMatricNumber(matricNumber) {
    if (matricNumber === null || matricNumber === undefined) {
        throw new Error('Matriculation number is required.');
    }

    const normalized = String(matricNumber)
        .normalize('NFKC')
        .trim()
        .replace(/\s+/g, '')
        .toUpperCase();

    if (!normalized) {
        throw new Error('Matriculation number is required.');
    }

    return normalized;
}

/**
 * Generate a deterministic, non-deliverable internal email identity.
 * This function does not create or modify a Supabase Auth account.
 */
function generateStudentEmail(matricNumber) {
    const normalized = normalizeMatricNumber(matricNumber);
    const hash = crypto
        .createHash('sha256')
        .update(normalized, 'utf8')
        .digest('hex');

    return `student.${hash}@attendance.invalid`;
}

module.exports = {
    normalizeMatricNumber,
    generateStudentEmail
};
