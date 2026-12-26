// Shared handler for the separate student and staff login pages.
const loginForm = document.getElementById("loginForm");

if (loginForm) {
    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const loginType = loginForm.dataset.loginType;
        const password = document.getElementById("password")?.value || "";
        const identifierInput = loginType === "student"
            ? document.getElementById("matric_number")
            : document.getElementById("email");
        const identifier = identifierInput?.value.trim() || "";
        const message = document.getElementById("formMessage");
        const button = loginForm.querySelector('button[type="submit"]');

        if (!identifier || !password) {
            if (message) {
                message.textContent = loginType === "student"
                    ? "Enter your matriculation number and password."
                    : "Enter your email address and password.";
                message.className = "form-message error";
            }
            return;
        }

        const endpoint = loginType === "student" ? "/api/auth/student-login" : "/api/auth/staff-login";
        const payload = loginType === "student"
            ? { matric_number: identifier, password }
            : { email: identifier, password };

        try {
            if (button) {
                button.disabled = true;
                button.textContent = "Signing in...";
            }
            if (message) message.textContent = "";

            sessionStorage.removeItem("attendanceToken");
            sessionStorage.removeItem("attendanceUser");

            const response = await fetch(API_ORIGIN + endpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            const result = await response.json().catch(() => ({}));

            if (!response.ok || !result.success) {
                throw new Error(result.message || `Login failed (${response.status}).`);
            }
            if (typeof result.token !== "string" || !result.token.trim() || !result.user?.id || !result.user?.role) {
                throw new Error("The server returned incomplete login information. Please try again.");
            }

            // A student login page must never accept staff accounts, and vice versa.
            const allowedRoles = loginType === "student" ? ["student"] : ["admin", "lecturer"];
            if (!allowedRoles.includes(result.user.role)) {
                throw new Error("This account cannot sign in through this login page.");
            }

            sessionStorage.setItem("attendanceToken", result.token);
            sessionStorage.setItem("attendanceUser", JSON.stringify(result.user));

            if (message) {
                message.textContent = "Login successful! Redirecting...";
                message.className = "form-message success";
            }

            if (loginType === "student" && result.must_change_password === true) {
                window.location.href = "change-password.html";
            } else if (result.user.role === "student") {
                window.location.href = "dashboard.html";
            } else if (result.user.role === "lecturer") {
                window.location.href = "lecturer-dashboard.html";
            } else if (result.user.role === "admin") {
                window.location.href = "admin-dashboard.html";
            }
        } catch (error) {
            console.error("Login error:", error);
            sessionStorage.removeItem("attendanceToken");
            sessionStorage.removeItem("attendanceUser");
            if (message) {
                message.textContent = error.message || "Unable to log in. Please try again.";
                message.className = "form-message error";
            }
        } finally {
            if (button) {
                button.disabled = false;
                button.textContent = "Sign In";
            }
        }
    });
}
