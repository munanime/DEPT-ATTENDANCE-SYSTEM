const express = require("express");
const { createClient } = require("@supabase/supabase-js");
const router = express.Router();

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
});

router.get("/", async (req, res) => {
    try {
        const header = req.headers.authorization || "";
        if (!header.startsWith("Bearer ")) return res.status(401).json({ success: false, message: "Authentication token required." });
        const token = header.slice(7).trim();
        const { data: authData, error: authError } = await supabase.auth.getUser(token);
        if (authError || !authData?.user) return res.status(401).json({ success: false, message: "Invalid authentication token." });
        const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
            global: { headers: { Authorization: `Bearer ${token}` } }
        });
        const { data, error } = await client.from("semesters")
            .select("id, semester_name, academic_year, starts_on, ends_on, is_active")
            .order("created_at", { ascending: false });
        if (error) throw error;
        return res.json({ success: true, semesters: data || [] });
    } catch (error) {
        console.error("Semester list error:", error.message);
        return res.status(500).json({ success: false, message: error.message || "Unable to load semesters." });
    }
});

module.exports = router;
