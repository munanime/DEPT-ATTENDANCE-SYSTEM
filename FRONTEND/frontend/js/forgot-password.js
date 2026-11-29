const forgotPasswordForm =
    document.getElementById("forgotPasswordForm");

if (forgotPasswordForm) {

    forgotPasswordForm.addEventListener("submit", async function(event) {

        event.preventDefault();

        const email =
            document.getElementById("email").value.trim();

        const formMessage =
            document.getElementById("formMessage");

        const button =
            forgotPasswordForm.querySelector('button[type="submit"]');

        try {

            button.disabled = true;
            button.textContent = "Sending...";

            formMessage.textContent = "";

            const response = await fetch(
                API_ORIGIN + "/api/auth/forgot-password",
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({ email })
                }
            );

            const result = await response.json();

            if (!response.ok || !result.success) {
                throw new Error(result.message);
            }

            formMessage.textContent = result.message;

            formMessage.className =
                "form-message success";

        } catch (error) {

            formMessage.textContent = error.message;

            formMessage.className =
                "form-message error";

        } finally {

            button.disabled = false;
            button.textContent = "Send Recovery Link";

        }

    });

}