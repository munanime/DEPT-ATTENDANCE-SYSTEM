(() => {
    const token = sessionStorage.getItem("attendanceToken");
    const area = document.getElementById("notificationArea");
    if (!area || !token) return;
    const button = area.querySelector(".notification-bell");
    const badge = area.querySelector(".notification-count");
    const panel = area.querySelector(".notification-panel");
    const list = area.querySelector(".notification-list");
    const markAll = area.querySelector(".notification-mark-all");
    const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
    const api = async (path, method="GET") => {
        const response = await fetch(`http://localhost:3000/api/notifications${path}`, {
            method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
        });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || "Notification request failed.");
        return data;
    };
    const updateBadge = count => {
        const n = Number(count) || 0;
        badge.textContent = n > 99 ? "99+" : String(n);
        badge.hidden = n === 0;
        button.setAttribute("aria-label", `Notifications, ${n} unread`);
    };
    async function load() {
        try {
            const data = await api("/");
            updateBadge(data.unread_count);
            const items = data.notifications || [];
            list.innerHTML = items.length ? items.map(item => `
                <article class="notification-item ${item.is_read ? "" : "unread"}" data-id="${esc(item.id)}" data-link="${esc(item.link || "")}">
                    <strong>${esc(item.title)}</strong><p>${esc(item.message)}</p>
                    <small>${esc(new Date(item.created_at).toLocaleString())}</small>
                </article>`).join("") : '<div class="notification-empty">You have no notifications.</div>';
            list.querySelectorAll(".notification-item").forEach(item => item.addEventListener("click", async () => {
                try {
                    await api(`/${encodeURIComponent(item.dataset.id)}/read`, "PATCH");
                    item.classList.remove("unread");
                    await load();
                    if (item.dataset.link) window.location.href = item.dataset.link;
                } catch (error) { console.error(error); }
            }));
        } catch (error) {
            console.error("Notifications could not be loaded:", error.message);
            list.innerHTML = '<div class="notification-empty">Notifications are temporarily unavailable.</div>';
        }
    }
    button.addEventListener("click", async () => {
        panel.classList.toggle("open");
        button.setAttribute("aria-expanded", panel.classList.contains("open") ? "true" : "false");
        if (panel.classList.contains("open")) await load();
    });
    markAll.addEventListener("click", async () => {
        try { await api("/read-all", "PATCH"); await load(); }
        catch (error) { console.error(error); }
    });
    document.addEventListener("click", event => { if (!area.contains(event.target)) panel.classList.remove("open"); });
    load();
    window.setInterval(load, 60000);
})();
