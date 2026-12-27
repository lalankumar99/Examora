/* =========================================================
   EXAMORA — Account Target-Exam Auto-Synced Notifications
   File: js/notifications.js
   ========================================================= */

(() => {
    "use strict";

    const READ_KEY_PREFIX = "examora_read_notifs_";
    const PUSHED_KEY_PREFIX = "examora_pushed_notifs_";
    const CUSTOM_TARGETS_PREFIX = "examora_extra_targets_";
    const USER_KEY = "examora_current_user";

    const EXAMS = [
        { id: "je", label: "⚡ JE" },
        { id: "upsc", label: "🇮🇳 UPSC" },
        { id: "bpsc", label: "📚 BPSC" },
        { id: "ssc", label: "📝 SSC" },
        { id: "banking", label: "🏦 Banking" },
        { id: "railway", label: "🚆 Railway" },
        { id: "jee", label: "🔬 JEE" },
        { id: "neet", label: "🩺 NEET" }
    ];

    let allNotifications = [];

    function readJson(key, fallback) {
        try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
        catch { return fallback; }
    }

    function getCurrentUser() {
        return readJson(USER_KEY, null);
    }

    function getUserScopeId() {
        const u = getCurrentUser();
        return (u?.email || u?.id || "guest").toLowerCase().trim();
    }

    // Normalize Register dropdown text (e.g. "Banking", "Junior Engineer (JE)") -> exam id
    function normalizeExamId(raw) {
        const s = String(raw || "").toLowerCase().trim();
        if (!s) return "";
        if (s.includes("junior engineer") || s === "je" || s.startsWith("je ")) return "je";
        if (s.includes("upsc")) return "upsc";
        if (s.includes("bpsc")) return "bpsc";
        if (s.includes("ssc")) return "ssc";
        if (s.includes("bank") || s.includes("ibps") || s.includes("sbi")) return "banking";
        if (s.includes("rail") || s.includes("rrb")) return "railway";
        if (s.includes("jee")) return "jee";
        if (s.includes("neet")) return "neet";
        return s.replace(/[^a-z0-9]/g, "");
    }

    // Read Target Exam chosen during Register / Profile
    function getAccountPrimaryTarget() {
        const u = getCurrentUser();
        if (!u) return "";
        const raw = u.targetExam || u.exam || u.goal || u.target || "";
        return normalizeExamId(raw);
    }

    function getTargets() {
        const scope = getUserScopeId();
        const custom = readJson(CUSTOM_TARGETS_PREFIX + scope, null);
        const primary = getAccountPrimaryTarget();

        if (Array.isArray(custom)) {
            return custom;
        }
        return primary ? [primary] : [];
    }

    function saveTargets(list) {
        const scope = getUserScopeId();
        const clean = [...new Set(list.map(normalizeExamId).filter(Boolean))];
        localStorage.setItem(CUSTOM_TARGETS_PREFIX + scope, JSON.stringify(clean));

        // Sync back into current user account object too
        const u = getCurrentUser();
        if (u && typeof u === "object") {
            u.targetExams = clean;
            if (clean[0]) u.targetExam = clean[0];
            localStorage.setItem(USER_KEY, JSON.stringify(u));
        }
    }

    function getReadSet() { return new Set(readJson(READ_KEY_PREFIX + getUserScopeId(), [])); }
    function saveReadSet(set) { localStorage.setItem(READ_KEY_PREFIX + getUserScopeId(), JSON.stringify([...set])); }

    function getPushedSet() { return new Set(readJson(PUSHED_KEY_PREFIX + getUserScopeId(), [])); }
    function savePushedSet(set) { localStorage.setItem(PUSHED_KEY_PREFIX + getUserScopeId(), JSON.stringify([...set])); }

    function getFilteredNotifications() {
        const targets = getTargets();
        return allNotifications.filter((n) => {
            const exam = normalizeExamId(n.exam || "all");
            if (!exam || exam === "all") return true;
            if (!targets.length) return true;
            return targets.includes(exam);
        });
    }

    async function fireSystemNotification(item) {
        if (!("Notification" in window) || Notification.permission !== "granted") return;
        const opts = {
            body: item.message,
            icon: "/icons/icon-192.png",
            badge: "/icons/icon-192.png",
            tag: "examora-" + item.id,
            data: { url: item.url || "/tests/tests.html" }
        };
        try {
            if ("serviceWorker" in navigator) {
                const reg = await navigator.serviceWorker.ready;
                if (reg && reg.showNotification) {
                    await reg.showNotification(item.title, opts);
                    return;
                }
            }
            const n = new Notification(item.title, opts);
            n.onclick = () => { window.location.href = item.url || "/tests/tests.html"; };
        } catch (_) {}
    }

    async function notifyUnpushedMatches() {
        if (!("Notification" in window) || Notification.permission !== "granted") return;
        const pushed = getPushedSet();
        const relevant = getFilteredNotifications();
        let changed = false;
        let fired = 0;

        for (const item of relevant) {
            if (!pushed.has(item.id)) {
                if (fired < 2) {
                    await fireSystemNotification(item);
                    fired++;
                }
                pushed.add(item.id);
                changed = true;
            }
        }
        if (changed) savePushedSet(pushed);
    }

    function updateUI() {
        const badge = document.getElementById("examoraNotifBadge");
        const listEl = document.getElementById("examoraNotifList");
        const chipsEl = document.getElementById("examoraTargetChips");
        const labelEl = document.getElementById("examoraTargetHeading");
        const permBar = document.getElementById("examoraPermBar");
        if (!badge || !listEl || !chipsEl) return;

        const targets = getTargets();
        const primary = getAccountPrimaryTarget();
        const readSet = getReadSet();
        const filtered = getFilteredNotifications();
        const unreadCount = filtered.filter((n) => !readSet.has(n.id)).length;

        if (unreadCount > 0) {
            badge.textContent = unreadCount > 9 ? "9+" : String(unreadCount);
            badge.classList.remove("hidden");
        } else {
            badge.classList.add("hidden");
        }

        if (permBar) {
            const needPerm = ("Notification" in window) && Notification.permission === "default";
            permBar.classList.toggle("hidden", !needPerm);
        }

        if (labelEl) {
            labelEl.textContent = primary
                ? `🎯 आपका अकाउंट लक्ष्य: ${primary.toUpperCase()} (यहाँ से और एग्जाम भी जोड़ सकते हैं):`
                : `🎯 अपना लक्ष्य (Target Exam) चुनें — सिर्फ इन्हीं के नोटिफिकेशन आएँगे:`;
        }

        chipsEl.innerHTML = EXAMS.map((ex) => {
            const active = targets.includes(ex.id) ? "active" : "";
            return `<button type="button" class="notif-chip ${active}" data-exam="${ex.id}">${ex.label}</button>`;
        }).join("");

        if (!filtered.length) {
            listEl.innerHTML = `<div class="notif-empty">आपके चुने गए लक्ष्य (${targets.join(", ").toUpperCase() || "ALL"}) के लिए अभी कोई नया नोटिफिकेशन नहीं है।</div>`;
            return;
        }

        listEl.innerHTML = filtered.map((item) => {
            const isUnread = !readSet.has(item.id);
            return `
                <a href="${item.url || "/tests/tests.html"}" class="notif-item ${isUnread ? "unread" : ""}" data-id="${item.id}">
                    <div class="notif-item-top">
                        <span class="notif-item-title">${item.title}</span>
                        <span class="notif-exam-tag">${item.exam || "ALL"}</span>
                    </div>
                    <div class="notif-item-msg">${item.message}</div>
                    ${item.date ? `<div class="notif-item-date">📅 ${item.date}</div>` : ""}
                </a>
            `;
        }).join("");
    }

    function buildDrawer() {
        if (document.getElementById("examoraNotifDrawer")) return;
        const drawer = document.createElement("aside");
        drawer.id = "examoraNotifDrawer";
        drawer.className = "notif-drawer hidden";
        drawer.innerHTML = `
            <div class="notif-head">
                <h3>🔔 Notifications</h3>
                <div class="notif-head-actions">
                    <button id="examoraMarkAllRead" type="button" class="notif-mini-btn">Mark All Read</button>
                    <button id="examoraNotifClose" type="button" class="notif-close-btn" aria-label="Close">✕</button>
                </div>
            </div>

            <div id="examoraPermBar" class="notif-perm-bar hidden">
                <span>नए टेस्ट के Mobile Alerts चालू करें</span>
                <button id="examoraAllowNotifBtn" type="button" class="notif-mini-btn">Allow</button>
            </div>

            <div class="notif-target-box">
                <span id="examoraTargetHeading" class="notif-target-label">🎯 अपना लक्ष्य (Target Exam) चुनें:</span>
                <div id="examoraTargetChips" class="notif-chips"></div>
            </div>

            <div id="examoraNotifList" class="notif-list"></div>
        `;
        document.body.appendChild(drawer);

        drawer.addEventListener("click", (e) => {
            const chip = e.target.closest(".notif-chip");
            if (chip) {
                const examId = chip.dataset.exam;
                const current = getTargets();
                const next = current.includes(examId)
                    ? current.filter((x) => x !== examId)
                    : [...current, examId];
                saveTargets(next);
                updateUI();
                return;
            }

            const link = e.target.closest(".notif-item");
            if (link && link.dataset.id) {
                const readSet = getReadSet();
                readSet.add(link.dataset.id);
                saveReadSet(readSet);
            }
        });

        document.getElementById("examoraNotifClose").addEventListener("click", () => {
            drawer.classList.add("hidden");
        });

        document.getElementById("examoraMarkAllRead").addEventListener("click", () => {
            const readSet = getReadSet();
            getFilteredNotifications().forEach((n) => readSet.add(n.id));
            saveReadSet(readSet);
            updateUI();
        });

        document.getElementById("examoraAllowNotifBtn").addEventListener("click", async () => {
            if (!("Notification" in window)) return;
            const perm = await Notification.requestPermission();
            updateUI();
            if (perm === "granted") {
                await notifyUnpushedMatches();
            }
        });
    }

    function mountBell() {
        if (document.getElementById("examoraNotifBell")) return;

        const btn = document.createElement("button");
        btn.id = "examoraNotifBell";
        btn.type = "button";
        btn.className = "notif-bell-btn";
        btn.setAttribute("aria-label", "Notifications");
        btn.innerHTML = `🔔<span id="examoraNotifBadge" class="notif-badge hidden">0</span>`;

        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const drawer = document.getElementById("examoraNotifDrawer");
            if (drawer) {
                updateUI();
                drawer.classList.toggle("hidden");
            }
        });

        const menuBtn = document.querySelector(".menu-btn");
        if (menuBtn && menuBtn.parentElement) {
            menuBtn.parentElement.insertBefore(btn, menuBtn);
        } else {
            btn.classList.add("notif-bell-floating");
            document.body.appendChild(btn);
        }
    }

    async function loadNotifications() {
        try {
            const res = await fetch("/data/notifications.json", { cache: "no-cache" });
            if (!res.ok) return;
            const data = await res.json();
            allNotifications = Array.isArray(data.notifications) ? data.notifications : [];
            updateUI();
            await notifyUnpushedMatches();
        } catch (_) {}
    }

    document.addEventListener("click", (e) => {
        const drawer = document.getElementById("examoraNotifDrawer");
        const bell = document.getElementById("examoraNotifBell");
        if (!drawer || drawer.classList.contains("hidden")) return;
        if (!drawer.contains(e.target) && (!bell || !bell.contains(e.target))) {
            drawer.classList.add("hidden");
        }
    });

    function init() {
        buildDrawer();
        mountBell();
        loadNotifications();

        const headerWrap = document.getElementById("header");
        if (headerWrap) {
            const obs = new MutationObserver(() => {
                const menuBtn = document.querySelector(".menu-btn");
                const bell = document.getElementById("examoraNotifBell");
                if (menuBtn && bell && bell.classList.contains("notif-bell-floating")) {
                    bell.classList.remove("notif-bell-floating");
                    menuBtn.parentElement.insertBefore(bell, menuBtn);
                    obs.disconnect();
                }
            });
            obs.observe(headerWrap, { childList: true, subtree: true });
        }
    }

    document.addEventListener("DOMContentLoaded", init);
    window.ExamoraNotifications = { refresh: loadNotifications, getTargets, saveTargets };
})();
