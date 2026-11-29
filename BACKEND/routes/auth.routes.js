const express = require("express");
const { createClient } = require("@supabase/supabase-js");

const router = express.Router();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

// Set SITE_URL (e.g. https://your-app.onrender.com) when deployed
const resetRedirectUrl = process.env.SITE_URL
    ? `${process.env.SITE_URL}/reset-password.html`
    : "http://127.0.0.1:5500/FRONTEND/frontend/reset-password.html";


// LOGIN ENDPOINT
router.post("/login", async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required."
            });
        }

        // Create Supabase client
        const supabase = createClient(
            supabaseUrl,
            supabaseAnonKey,
            {
                auth: {
                    persistSession: false,
                    autoRefreshToken: false,
                    detectSessionInUrl: false
                }
            }
        );

        // Authenticate user
        const { data, error } =
            await supabase.auth.signInWithPassword({
                email,
                password
            });

        if (error) {
            return res.status(401).json({
                success: false,
                message: error.message
            });
        }

        const accessToken = data.session?.access_token;

        if (!accessToken || !data.user?.id) {
            return res.status(401).json({
                success: false,
                message: "Supabase did not return a valid login session. Please try again."
            });
        }

        // Confirm that Supabase accepts the exact access token returned at login.
        const { data: verified, error: verifyError } =
            await supabase.auth.getUser(accessToken);

        if (verifyError || !verified?.user) {
            console.error("Login token verification failed:", verifyError?.message);
            return res.status(401).json({
                success: false,
                message: "Unable to verify login session. Please try again."
            });
        }

        // Create authenticated client using the verified user's access token
        const authenticatedSupabase = createClient(
            supabaseUrl,
            supabaseAnonKey,
            {
                global: {
                    headers: {
                        Authorization: `Bearer ${accessToken}`
                    }
                },
                auth: {
                    persistSession: false,
                    autoRefreshToken: false,
                    detectSessionInUrl: false
                }
            }
        );

        // Retrieve user's profile
        const { data: profile, error: profileError } =
            await authenticatedSupabase
                .from("profiles")
                .select("*")
                .eq("id", data.user.id)
                .single();

        if (profileError || !profile) {
            console.error("Profile retrieval error:", profileError);

            return res.status(403).json({
                success: false,
                message: "User profile not found. Contact your administrator."
            });
        }

        // Prevent deactivated students from starting a new session.
        if (["student", "lecturer"].includes(profile.role) && profile.is_active === false) {
            await supabase.auth.signOut();
            return res.status(403).json({
                success: false,
                message: "Your account is currently deactivated. Please contact your department administrator."
            });
        }

        // Successful login response
        return res.status(200).json({
            success: true,
            message: "Login successful.",
            token: accessToken,
            user: {
                id: data.user.id,
                email: data.user.email,
                role: profile.role,
                profile: profile
            }
        });

    } catch (error) {
        console.error("Login error:", error);

        return res.status(500).json({
            success: false,
            message: "An unexpected error occurred."
        });
    }
});


// FORGOT PASSWORD ENDPOINT
router.post("/forgot-password", async (req, res) => {
    try {
        const { email } = req.body;

        if (!email) {
            return res.status(400).json({
                success: false,
                message: "Email address is required."
            });
        }

        const supabase = createClient(
            supabaseUrl,
            supabaseAnonKey
        );

        const { error } =
            await supabase.auth.resetPasswordForEmail(email, {
                redirectTo: resetRedirectUrl
            });

        if (error) {
            throw error;
        }

        return res.status(200).json({
            success: true,
            message: "If an account exists for this email, a password recovery link has been sent."
        });

    } catch (error) {
        console.error("Password recovery error:", error);

        return res.status(400).json({
            success: false,
            message: "Unable to send recovery email. Please try again."
        });
    }
});


// RESET PASSWORD ENDPOINT
router.post("/reset-password", async (req, res) => {
    try {
        const {
            access_token,
            refresh_token,
            password
        } = req.body;

        if (!access_token || !refresh_token || !password) {
            return res.status(400).json({
                success: false,
                message: "Recovery session and new password are required."
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                success: false,
                message: "Password must contain at least 8 characters."
            });
        }

        const supabase = createClient(
            supabaseUrl,
            supabaseAnonKey,
            {
                auth: {
                    persistSession: false,
                    autoRefreshToken: false,
                    detectSessionInUrl: false
                }
            }
        );

        // Restore password recovery session
        const { error: sessionError } =
            await supabase.auth.setSession({
                access_token,
                refresh_token
            });

        if (sessionError) {
            return res.status(401).json({
                success: false,
                message: "Recovery link is invalid or expired. Request a new one."
            });
        }

        // Update password
        const { error } = await supabase.auth.updateUser({
            password
        });

        if (error) {
            throw error;
        }

        return res.status(200).json({
            success: true,
            message: "Password updated successfully. You can now log in."
        });

    } catch (error) {
        console.error("Password update error:", error);

        return res.status(400).json({
            success: false,
            message: error.message
        });
    }
});


module.exports = router;
