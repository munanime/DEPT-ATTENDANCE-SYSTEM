// ======================================
// API ADDRESS
// On your own computer the backend is http://localhost:3000.
// When the site is deployed, the frontend and backend share one
// address, so the API lives on the same origin as the page.
// ======================================

const API_ORIGIN = ["localhost", "127.0.0.1", ""].includes(window.location.hostname)
    ? "http://localhost:3000"
    : window.location.origin;
