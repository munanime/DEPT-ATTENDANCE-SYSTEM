const express = require("express");
const { createClient } = require("@supabase/supabase-js");
const supabaseAdmin = require("../config/supabaseAdmin");

const router = express.Router();
const authClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
});

async function authenticate(req, res, next) {
    try {
        const header = req.headers.authorization || "";
        if (!header.startsWith("Bearer ")) return res.status(401).json({ success: false, message: "Authentication token required." });
        const token = header.slice(7).trim();
        const { data, error } = await authClient.auth.getUser(token);
        if (error || !data?.user) return res.status(401).json({ success: false, message: "Invalid or expired authentication token." });
        const { data: profile, error: profileError } = await supabaseAdmin
            .from("profiles").select("id, full_name, role, department_id, is_active, must_change_password").eq("id", data.user.id).maybeSingle();
        if (profileError) throw profileError;
        if (!profile || profile.is_active === false) return res.status(403).json({ success: false, message: "Active user profile required." });
        if (profile.role === "student" && profile.must_change_password === true) {
            return res.status(403).json({
                success: false,
                code: "PASSWORD_CHANGE_REQUIRED",
                must_change_password: true,
                message: "You must change your password before accessing notifications."
            });
        }
        req.user = data.user;
        req.profile = profile;
        next();
    } catch (error) {
        console.error("Notification authentication error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to authenticate notification request." });
    }
}

router.use(authenticate);

// Return the signed-in user's latest notifications and unread count.
router.get("/", async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin.from("notifications")
            .select("id, title, message, type, link, is_read, created_at")
            .eq("user_id", req.user.id).order("created_at", { ascending: false }).limit(30);
        if (error) throw error;
        const notifications = data || [];
        return res.json({ success: true, notifications, unread_count: notifications.filter(item => !item.is_read).length });
    } catch (error) {
        console.error("Notification list error:", error.message);
        return res.status(500).json({ success: false, message: error.message || "Unable to load notifications." });
    }
});

router.patch("/read-all", async (req, res) => {
    try {
        const { error } = await supabaseAdmin.from("notifications").update({ is_read: true })
            .eq("user_id", req.user.id).eq("is_read", false);
        if (error) throw error;
        return res.json({ success: true, message: "All notifications marked as read." });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message || "Unable to update notifications." });
    }
});

router.patch("/:notificationId/read", async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin.from("notifications").update({ is_read: true })
            .eq("id", req.params.notificationId).eq("user_id", req.user.id)
            .select("id, is_read").maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ success: false, message: "Notification not found." });
        return res.json({ success: true, notification: data });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message || "Unable to mark notification as read." });
    }
});

// Admins can create a notification for one user or all active users in their department.
router.post("/", async (req, res) => {
    if (req.profile.role !== "admin") return res.status(403).json({ success: false, message: "Administrator access only." });
    try {
        const title = String(req.body.title || "").trim();
        const message = String(req.body.message || "").trim();
        const type = String(req.body.type || "info").trim();
        const link = req.body.link ? String(req.body.link).trim() : null;
        const userId = req.body.user_id ? String(req.body.user_id).trim() : null;
        if (!title || !message) return res.status(400).json({ success: false, message: "Title and message are required." });
        if (!userId) return res.status(400).json({ success: false, message: "A recipient user_id is required." });
        const { data: recipient, error: recipientError } = await supabaseAdmin.from("profiles")
            .select("id, department_id, is_active").eq("id", userId).maybeSingle();
        if (recipientError) throw recipientError;
        if (!recipient || recipient.is_active === false) return res.status(404).json({ success: false, message: "Active recipient not found." });
        if (req.profile.department_id && recipient.department_id !== req.profile.department_id) {
            return res.status(403).json({ success: false, message: "You can only notify users in your department." });
        }
        const { data, error } = await supabaseAdmin.from("notifications").insert({
            user_id: userId, title, message, type, link
        }).select().single();
        if (error) throw error;
        return res.status(201).json({ success: true, notification: data });
    } catch (error) {
        console.error("Notification create error:", error.message);
        return res.status(500).json({ success: false, message: error.message || "Unable to create notification." });
    }
});

module.exports = router;
