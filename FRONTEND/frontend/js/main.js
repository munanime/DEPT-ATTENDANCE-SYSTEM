// ======================================
// LOGIN FORM
// ======================================

const loginForm = document.getElementById("loginForm");

if (loginForm) {
    loginForm.addEventListener("submit", async function (event) {
        event.preventDefault();

        const email = document.getElementById("email")?.value.trim();
        const password = document.getElementById("password")?.value;
        const formMessage = document.getElementById("formMessage");
        const loginButton = loginForm.querySelector('button[type="submit"], button');

        if (!email || !password) {
            if (formMessage) formMessage.textContent = "Enter your email and password.";
            return;
        }

        try {
            if (loginButton) {
                loginButton.disabled = true;
                loginButton.textContent = "Signing in...";
            }
            if (formMessage) formMessage.textContent = "";

            // Remove any stale session before starting a new login.
            sessionStorage.removeItem("attendanceToken");
            sessionStorage.removeItem("attendanceUser");

            const response = await fetch("http://localhost:3000/api/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password })
            });

            const result = await response.json().catch(() => ({}));

            if (!response.ok || !result.success) {
                throw new Error(result.message || `Login failed (${response.status}).`);
            }

            if (typeof result.token !== "string" || !result.token.trim()) {
                throw new Error("The server did not return an access token. Please try again.");
            }

            if (!result.user?.id || !result.user?.role) {
                throw new Error("The server returned incomplete account information.");
            }

            sessionStorage.setItem("attendanceToken", result.token);
            sessionStorage.setItem("attendanceUser", JSON.stringify(result.user));

            if (formMessage) {
                formMessage.textContent = "Login successful! Redirecting...";
                formMessage.className = "form-message success";
            }

            if (result.user.role === "student") {
                window.location.href = "dashboard.html";
            } else if (result.user.role === "lecturer") {
                window.location.href = "lecturer-dashboard.html";
            } else if (result.user.role === "admin") {
                window.location.href = "admin-dashboard.html";
            } else {
                sessionStorage.removeItem("attendanceToken");
                sessionStorage.removeItem("attendanceUser");
                throw new Error("Unauthorized account role.");
            }

        } catch (error) {
            console.error("Login error:", error);
            if (formMessage) {
                formMessage.textContent = error.message || "Unable to log in.";
                formMessage.className = "form-message error";
            }
        } finally {
            if (loginButton) {
                loginButton.disabled = false;
                loginButton.textContent = "Sign In";
            }
        }
    });
}
