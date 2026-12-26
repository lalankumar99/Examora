/* =========================================================
   EXAMORA — Auth & Inner Page Shell Helper
   File: js/auth.js
   ========================================================= */

window.ExamoraAuth = (() => {
    const USERS_KEY = "examora_users";
    const CURRENT_KEY = "examora_current_user";

    function getUsers() {
        try {
            return JSON.parse(localStorage.getItem(USERS_KEY) || "[]");
        } catch {
            return [];
        }
    }

    function getCurrentUser() {
        try {
            return JSON.parse(localStorage.getItem(CURRENT_KEY) || "null");
        } catch {
            return null;
        }
    }

    function register({ name, email, password, targetExam }) {
        const cleanEmail = email.trim().toLowerCase();
        const users = getUsers();

        if (users.some((u) => u.email === cleanEmail)) {
            return { ok: false, message: "Is email se account pehle se bana hua hai." };
        }

        const user = {
            name: name.trim(),
            email: cleanEmail,
            password,
            targetExam: targetExam || "UPSC",
            joinedAt: new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
        };

        users.push(user);
        localStorage.setItem(USERS_KEY, JSON.stringify(users));
        localStorage.setItem(CURRENT_KEY, JSON.stringify(user));
        return { ok: true, user };
    }

    function login({ email, password }) {
        const cleanEmail = email.trim().toLowerCase();
        const user = getUsers().find((u) => u.email === cleanEmail && u.password === password);
        if (!user) {
            return { ok: false, message: "Email ya password galat hai." };
        }
        localStorage.setItem(CURRENT_KEY, JSON.stringify(user));
        return { ok: true, user };
    }

    function logout() {
        localStorage.removeItem(CURRENT_KEY);
        window.location.href = "/pages/login.html";
    }

    async function mountShell() {
        const parts = [
            ["header", "/components/header.html"],
            ["menu", "/components/menu.html"],
            ["footer", "/components/footer.html"]
        ];

        await Promise.all(
            parts.map(async ([id, path]) => {
                const el = document.getElementById(id);
                if (!el) return;
                try {
                    const res = await fetch(path);
                    if (res.ok) el.innerHTML = await res.text();
                } catch (_) {}
            })
        );

        document.dispatchEvent(new CustomEvent("examora:ready"));
    }

    return { getCurrentUser, register, login, logout, mountShell };
})();
