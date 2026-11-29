const resetPasswordForm =
    document.getElementById("resetPasswordForm");

if (resetPasswordForm) {

    resetPasswordForm.addEventListener("submit", async function(event) {

        event.preventDefault();

        const password =
            document.getElementById("password").value;

        const confirmPassword =
            document.getElementById("confirmPassword").value;

        const formMessage =
            document.getElementById("formMessage");

        const button =
            resetPasswordForm.querySelector('button[type="submit"]');

        if (password.length < 8) {

            formMessage.textContent =
                "Password must contain at least 8 characters.";

            formMessage.className = "form-message error";

            return;
        }

        if (password !== confirmPassword) {

            formMessage.textContent =
                "Passwords do not match.";

            formMessage.className = "form-message error";

            return;
        }

        const params = new URLSearchParams(
            window.location.hash.substring(1)
        );

        const accessToken = params.get("access_token");
        const refreshToken = params.get("refresh_token");
        const recoveryType = params.get("type");

        if (!accessToken || !refreshToken || recoveryType !== "recovery") {

            formMessage.textContent =
                "Invalid or expired recovery link. Please request another.";

            formMessage.className = "form-message error";

            return;
        }

        try {

            button.disabled = true;
            button.textContent = "Updating Password...";

            const response = await fetch(
                API_ORIGIN + "/api/auth/reset-password",
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({
                        access_token: accessToken,
                        refresh_token: refreshToken,
                        password
                    })
                }
            );

            const result = await response.json();

            if (!response.ok || !result.success) {
                throw new Error(result.message);
            }

            // Remove recovery tokens from the browser URL
            window.history.replaceState(
                {},
                document.title,
                window.location.pathname
            );

            formMessage.textContent =
                "Password updated successfully! Redirecting to login...";

            formMessage.className = "form-message success";

            resetPasswordForm.reset();

            setTimeout(() => {
                window.location.href = "login.html";
            }, 2500);

        } catch (error) {

            formMessage.textContent = error.message;

            formMessage.className = "form-message error";

        } finally {

            button.disabled = false;
            button.textContent = "Update Password";

        }

    });

}