const express = require("express");
const { createClient } = require("@supabase/supabase-js");
const supabaseAdmin = require("../config/supabaseAdmin");
const { normalizeMatricNumber } = require("../utils/student-identity");

const router = express.Router();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;


function createAuthClient() {
    return createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false
        }
    });
}

function createTokenClient(accessToken) {
    return createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
        auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false
        }
    });
}

async function authenticateAndRespond({ identifier, password, role, res }) {
    const normalizedIdentifier = String(identifier || "").trim();

    if (!normalizedIdentifier || !password) {
        return res.status(400).json({
            success: false,
            message: role === "student"
                ? "Matriculation number and password are required."
                : "Email and password are required."
        });
    }

    // Resolve the profile before authentication so each login page can only
    // authenticate the account type it is intended for.
    let profile = null;
    let profileError = null;

    if (role === "student") {
        let normalizedMatric;
        try {
            normalizedMatric = normalizeMatricNumber(normalizedIdentifier);
        } catch (error) {
            return res.status(400).json({ success: false, message: "A valid matriculation number is required." });
        }

        const result = await supabaseAdmin
            .from("profiles")
            .select("id, full_name, email, role, matric_number, is_active, must_change_password")
            .eq("role", "student");
        profileError = result.error;
        profile = (result.data || []).find(candidate => {
            try {
                return candidate.matric_number && normalizeMatricNumber(candidate.matric_number) === normalizedMatric;
            } catch (_) {
                return false;
            }
        }) || null;
    } else {
        const result = await supabaseAdmin
            .from("profiles")
            .select("id, full_name, email, role, matric_number, is_active, must_change_password")
            .eq("email", normalizedIdentifier.toLowerCase())
            .in("role", ["admin", "lecturer"])
            .maybeSingle();
        profile = result.data;
        profileError = result.error;
    }

    if (profileError) {
        console.error("Authentication profile lookup failed:", profileError.message);
        return res.status(500).json({ success: false, message: "Unable to verify account details. Please try again." });
    }

    // Use a generic response to avoid revealing whether a matriculation number/email is registered.
    if (!profile || !profile.email) {
        return res.status(401).json({ success: false, message: "Invalid login credentials." });
    }

    if (["student", "lecturer"].includes(profile.role) && profile.is_active === false) {
        return res.status(403).json({
            success: false,
            message: "Your account is currently deactivated. Please contact your department administrator."
        });
    }

    const supabase = createAuthClient();
    const { data, error } = await supabase.auth.signInWithPassword({
        email: profile.email,
        password
    });

    if (error || !data.session?.access_token || data.user?.id !== profile.id) {
        return res.status(401).json({ success: false, message: "Invalid login credentials." });
    }

    // Verify the exact token returned by Supabase before passing it to the client.
    const { data: verified, error: verifyError } = await supabase.auth.getUser(data.session.access_token);
    if (verifyError || !verified?.user || verified.user.id !== profile.id) {
        console.error("Login token verification failed:", verifyError?.message);
        return res.status(401).json({ success: false, message: "Unable to verify login session. Please try again." });
    }

    return res.status(200).json({
        success: true,
        message: "Login successful.",
        token: data.session.access_token,
        must_change_password: profile.role === "student" && profile.must_change_password === true,
        user: {
            id: profile.id,
            email: profile.email,
            role: profile.role,
            profile
        }
    });
}

// Student login: matriculation number + password.
router.post("/student-login", async (req, res) => {
    try {
        const { matric_number, password } = req.body;
        return await authenticateAndRespond({
            identifier: matric_number,
            password,
            role: "student",
            res
        });
    } catch (error) {
        console.error("Student login error:", error);
        return res.status(500).json({ success: false, message: "An unexpected error occurred." });
    }
});

// Staff login: email + password. Only admin and lecturer profiles are accepted.
router.post("/staff-login", async (req, res) => {
    try {
        const { email, password } = req.body;
        return await authenticateAndRespond({ identifier: email, password, role: "staff", res });
    } catch (error) {
        console.error("Staff login error:", error);
        return res.status(500).json({ success: false, message: "An unexpected error occurred." });
    }
});

// Backward-compatible endpoint for the existing frontend during the transition.
// It intentionally follows the new staff-only login rule.
router.post("/login", async (req, res) => {
    try {
        const { email, password } = req.body;
        return await authenticateAndRespond({ identifier: email, password, role: "staff", res });
    } catch (error) {
        console.error("Login error:", error);
        return res.status(500).json({ success: false, message: "An unexpected error occurred." });
    }
});

// Change password for the currently authenticated user.
router.post("/change-password", async (req, res) => {
    try {
        const authorization = req.headers.authorization || "";

        const accessToken = authorization.startsWith("Bearer ")
            ? authorization.slice(7).trim()
            : "";

        const {
            current_password,
            new_password,
            confirm_password
        } = req.body;

        // 1. Validate authentication token
        if (!accessToken) {
            return res.status(401).json({
                success: false,
                message: "Authentication session missing. Please log in again."
            });
        }

        // 2. Validate password fields
        if (!current_password || !new_password || !confirm_password) {
            return res.status(400).json({
                success: false,
                message: "All password fields are required."
            });
        }

        if (new_password.length < 8) {
            return res.status(400).json({
                success: false,
                message: "New password must contain at least 8 characters."
            });
        }

        if (new_password !== confirm_password) {
            return res.status(400).json({
                success: false,
                message: "New passwords do not match."
            });
        }

        if (new_password === current_password) {
            return res.status(400).json({
                success: false,
                message: "Your new password must be different from your current password."
            });
        }

        // 3. Verify the authenticated user using their access token
        const supabase = createTokenClient(accessToken);

        const {
            data: authData,
            error: authError
        } = await supabase.auth.getUser(accessToken);

        if (authError || !authData?.user) {
            return res.status(401).json({
                success: false,
                message: "Your session is invalid or expired. Please log in again."
            });
        }

        // 4. Verify the current password
        const reauth = createAuthClient();

        const {
            error: currentPasswordError
        } = await reauth.auth.signInWithPassword({
            email: authData.user.email,
            password: current_password
        });

        if (currentPasswordError) {
            return res.status(401).json({
                success: false,
                message: "Your current password is incorrect."
            });
        }

        // 5. Update password using Supabase Admin API
        // This avoids the missing-session error from updateUser().
        const {
            error: updateError
        } = await supabaseAdmin.auth.admin.updateUserById(
            authData.user.id,
            {
                password: new_password
            }
        );

        if (updateError) {
            console.error("Password update failed:", updateError.message);

            return res.status(400).json({
                success: false,
                message: "Unable to update password. Please try again."
            });
        }

        // 6. Clear mandatory password-change flag
        const {
            error: profileUpdateError
        } = await supabaseAdmin
            .from("profiles")
            .update({
                must_change_password: false
            })
            .eq("id", authData.user.id);

        if (profileUpdateError) {
            console.error(
                "Password changed but profile update failed:",
                profileUpdateError.message
            );

            return res.status(500).json({
                success: false,
                message: "Password changed, but account status could not be updated. Contact your administrator."
            });
        }

        // 7. Return success
        return res.status(200).json({
            success: true,
            message: "Password changed successfully."
        });

    } catch (error) {
        console.error("Change password error:", error);

        return res.status(500).json({
            success: false,
            message: "An unexpected error occurred."
        });
    }
});

module.exports = router;
