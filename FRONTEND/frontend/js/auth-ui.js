// ======================================
// SIGN-IN PAGE EXTRAS
// - show / hide password buttons
// - password strength bar (register page)
// ======================================

document.querySelectorAll("[data-toggle-password]").forEach((button) => {
    button.addEventListener("click", () => {
        const input = document.getElementById(button.dataset.togglePassword);
        const icon = button.querySelector("i");
        if (!input) return;

        const show = input.type === "password";
        input.type = show ? "text" : "password";
        if (icon) icon.className = show ? "bi bi-eye-slash" : "bi bi-eye";
    });
});

const strengthBar = document.getElementById("strengthBar");
const strengthText = document.getElementById("strengthText");
const strengthInput = document.getElementById("password");

if (strengthBar && strengthText && strengthInput) {
    const labels = ["Use at least 8 characters.", "Weak", "Fair", "Good", "Strong"];

    strengthInput.addEventListener("input", () => {
        const value = strengthInput.value;
        let level = 0;

        if (value.length >= 8) level++;
        if (/[A-Z]/.test(value) && /[a-z]/.test(value)) level++;
        if (/\d/.test(value)) level++;
        if (/[^A-Za-z0-9]/.test(value)) level++;
        if (!value) level = 0;

        strengthBar.dataset.level = String(level);
        strengthText.textContent = labels[level];
    });
}
