const express = require("express");
const { createClient } = require("@supabase/supabase-js");

const router = express.Router();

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

// Student registration
router.post("/", async (req, res) => {
    try {
        const {
            full_name,
            matric_number,
            email,
            password,
            confirm_password
        } = req.body;

        // Validate required fields
        if (
            !full_name ||
            !matric_number ||
            !email ||
            !password ||
            !confirm_password
        ) {
            return res.status(400).json({
                success: false,
                message: "All fields are required."
            });
        }

        // Validate password
        if (password !== confirm_password) {
            return res.status(400).json({
                success: false,
                message: "Passwords do not match."
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                success: false,
                message: "Password must contain at least 8 characters."
            });
        }

        // Validate email format
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid email address."
            });
        }

        // Create Supabase authentication account
        const { data, error } = await supabase.auth.signUp({
            email: email.trim().toLowerCase(),
            password,
            options: {
                data: {
                    full_name: full_name.trim(),
                    matric_number: matric_number.trim()
                }
            }
        });

        if (error) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        // Check if account was created
        if (!data.user) {
            return res.status(400).json({
                success: false,
                message: "Registration could not be completed."
            });
        }

        // If email confirmation is enabled, Supabase sends confirmation email.
        // The database profile should be created by a database trigger.
        return res.status(201).json({
            success: true,
            message: data.session
                ? "Registration successful."
                : "Registration received. Please verify your email.",
            requires_email_verification: !data.session
        });

    } catch (error) {
        console.error("Registration error:", error);

        return res.status(500).json({
            success: false,
            message: "An unexpected error occurred."
        });
    }
});

module.exports = router;