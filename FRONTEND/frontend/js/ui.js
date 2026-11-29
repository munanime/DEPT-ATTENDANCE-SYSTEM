// ======================================
// LANDING PAGE EXTRAS
// - navbar shadow after scrolling
// - fade-in on scroll (skipped for reduced motion)
// ======================================

(function () {
    const nav = document.querySelector(".site-nav");

    if (nav) {
        const toggleShadow = () => nav.classList.toggle("is-scrolled", window.scrollY > 8);
        toggleShadow();
        window.addEventListener("scroll", toggleShadow, { passive: true });
    }

    const items = document.querySelectorAll(".reveal");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!items.length) return;

    if (reduceMotion || !("IntersectionObserver" in window)) {
        items.forEach((item) => item.classList.add("is-visible"));
        return;
    }

    const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting) {
                entry.target.classList.add("is-visible");
                observer.unobserve(entry.target);
            }
        });
    }, { threshold: 0.12 });

    items.forEach((item) => observer.observe(item));
})();
