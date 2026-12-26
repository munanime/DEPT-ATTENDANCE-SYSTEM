const changePasswordForm = document.getElementById("changePasswordForm");

// This page is only available to an authenticated student who must change their password.
const savedToken = sessionStorage.getItem("attendanceToken");
let savedUser = null;
try { savedUser = JSON.parse(sessionStorage.getItem("attendanceUser") || "null"); } catch (_) {}

if (!savedToken || savedUser?.role !== "student") {
    window.location.replace("login.html");
} else if (changePasswordForm) {
    changePasswordForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const current_password = document.getElementById("current_password").value;
        const new_password = document.getElementById("new_password").value;
        const confirm_password = document.getElementById("confirm_password").value;
        const message = document.getElementById("formMessage");
        const button = changePasswordForm.querySelector('button[type="submit"]');

        if (new_password.length < 8) {
            message.textContent = "Your new password must contain at least 8 characters.";
            message.className = "form-message error";
            return;
        }
        if (new_password !== confirm_password) {
            message.textContent = "Your new passwords do not match.";
            message.className = "form-message error";
            return;
        }

        try {
            button.disabled = true;
            button.textContent = "Updating...";
            message.textContent = "";
            const response = await fetch(API_ORIGIN + "/api/auth/change-password", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${savedToken}`
                },
                body: JSON.stringify({ current_password, new_password, confirm_password })
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok || !result.success) throw new Error(result.message || "Unable to update password.");

            message.textContent = "Password updated successfully. Redirecting to your dashboard...";
            message.className = "form-message success";
            window.location.replace("dashboard.html");
        } catch (error) {
            message.textContent = error.message || "Unable to update password. Please try again.";
            message.className = "form-message error";
        } finally {
            button.disabled = false;
            button.textContent = "Update Password";
        }
    });
}
