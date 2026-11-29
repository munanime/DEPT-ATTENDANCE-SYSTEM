// ======================================
// STUDENT REGISTRATION FORM
// Sends the form to POST /api/register
// ======================================

const registerForm = document.getElementById("registerForm");

if (registerForm) {
    registerForm.addEventListener("submit", async function (event) {
        event.preventDefault();

        const fullName = document.getElementById("fullname").value.trim();
        const matricNumber = document.getElementById("regNumber").value.trim();
        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value;
        const confirmPassword = document.getElementById("confirmPassword").value;

        const formMessage = document.getElementById("formMessage");
        const submitButton = registerForm.querySelector('button[type="submit"]');

        function showMessage(text, type) {
            formMessage.textContent = text;
            formMessage.className = "form-message " + type;
        }

        if (!fullName || !matricNumber || !email || !password || !confirmPassword) {
            showMessage("All fields are required.", "error");
            return;
        }

        if (password.length < 8) {
            showMessage("Password must contain at least 8 characters.", "error");
            return;
        }

        if (password !== confirmPassword) {
            showMessage("Passwords do not match.", "error");
            return;
        }

        try {
            submitButton.disabled = true;
            submitButton.textContent = "Creating account...";
            formMessage.textContent = "";
            formMessage.className = "form-message";

            const response = await fetch(API_ORIGIN + "/api/register", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    full_name: fullName,
                    matric_number: matricNumber,
                    email: email,
                    password: password,
                    confirm_password: confirmPassword
                })
            });

            const result = await response.json().catch(() => ({}));

            if (!response.ok || !result.success) {
                throw new Error(result.message || "Registration failed (" + response.status + ").");
            }

            showMessage(result.message || "Registration successful.", "success");
            registerForm.reset();

            const strengthBar = document.getElementById("strengthBar");
            if (strengthBar) strengthBar.dataset.level = "0";

            // Only redirect straight away when no email verification is needed.
            if (!result.requires_email_verification) {
                setTimeout(function () {
                    window.location.href = "login.html";
                }, 1800);
            }

        } catch (error) {
            console.error("Registration error:", error);
            showMessage(error.message || "Unable to register.", "error");
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = "Create Account";
        }
    });
}
