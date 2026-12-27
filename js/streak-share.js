(() => {
    "use strict";

    const SITE_URL = "https://examoratest.vercel.app/";
    const USER_KEY = "examora_current_user";
    const STREAK_PREFIX = "examora_streak_v1_";
    const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

    function getUser() {
        try {
            if (window.ExamoraAuth && typeof window.ExamoraAuth.getCurrentUser === "function") {
                const u = window.ExamoraAuth.getCurrentUser();
                if (u) return u;
            }
            const raw = localStorage.getItem(USER_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    }

    function getScopeKey() {
        const user = getUser();
        const id = (user?.email || "guest").trim().toLowerCase();
        return `${STREAK_PREFIX}${id}`;
    }

    function formatDateKey(dateObj) {
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, "0");
        const d = String(dateObj.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }

    function getTodayKey() {
        return formatDateKey(new Date());
    }

    function getYesterdayKey() {
        const d = new Date();
        d.setDate(d.getDate() - 1);
        return formatDateKey(d);
    }

    function readRawStreak() {
        try {
            const raw = localStorage.getItem(getScopeKey());
            if (!raw) {
                return {
                    currentStreak: 0,
                    bestStreak: 0,
                    lastActiveDate: "",
                    activeDates: []
                };
            }
            const parsed = JSON.parse(raw);
            return {
                currentStreak: Number(parsed.currentStreak || 0),
                bestStreak: Number(parsed.bestStreak || 0),
                lastActiveDate: String(parsed.lastActiveDate || ""),
                activeDates: Array.isArray(parsed.activeDates) ? parsed.activeDates : []
            };
        } catch {
            return {
                currentStreak: 0,
                bestStreak: 0,
                lastActiveDate: "",
                activeDates: []
            };
        }
    }

    function getStreak() {
        const data = readRawStreak();
        const today = getTodayKey();
        const yesterday = getYesterdayKey();
        const alive = data.lastActiveDate === today || data.lastActiveDate === yesterday;
        return {
            currentStreak: alive ? data.currentStreak : 0,
            bestStreak: data.bestStreak,
            lastActiveDate: data.lastActiveDate,
            studiedToday: data.lastActiveDate === today,
            totalDays: data.activeDates.length,
            activeDates: data.activeDates
        };
    }

    function recordStudyDay() {
        const data = readRawStreak();
        const today = getTodayKey();
        const yesterday = getYesterdayKey();

        if (data.lastActiveDate !== today) {
            if (data.lastActiveDate === yesterday) {
                data.currentStreak = (data.currentStreak || 0) + 1;
            } else {
                data.currentStreak = 1;
            }
            data.lastActiveDate = today;
            if (data.currentStreak > data.bestStreak) {
                data.bestStreak = data.currentStreak;
            }
        }

        if (!data.activeDates.includes(today)) {
            data.activeDates.push(today);
            if (data.activeDates.length > 90) {
                data.activeDates = data.activeDates.slice(-90);
            }
        }

        try {
            localStorage.setItem(getScopeKey(), JSON.stringify(data));
        } catch (_) {}

        mountHeaderBadge();
        mountProfileStreakPanel();
        return getStreak();
    }

    function drawRoundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
    }

    function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
        const words = String(text || "").split(/\s+/);
        let line = "";
        let lines = 0;

        for (let i = 0; i < words.length; i++) {
            const testLine = line ? `${line} ${words[i]}` : words[i];
            if (ctx.measureText(testLine).width > maxWidth && line) {
                lines++;
                if (lines >= maxLines) {
                    ctx.fillText(`${line}...`, x, y);
                    return y + lineHeight;
                }
                ctx.fillText(line, x, y);
                line = words[i];
                y += lineHeight;
            } else {
                line = testLine;
            }
        }
        if (line) {
            ctx.fillText(line, x, y);
            y += lineHeight;
        }
        return y;
    }

    function generateScoreCardCanvas(result, streakInfo) {
        const canvas = document.createElement("canvas");
        canvas.width = 1080;
        canvas.height = 1350;
        const ctx = canvas.getContext("2d");

        const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
        bg.addColorStop(0, "#060911");
        bg.addColorStop(0.55, "#0e1525");
        bg.addColorStop(1, "#081226");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, 1080, 1350);

        const glow1 = ctx.createRadialGradient(200, 180, 20, 200, 180, 420);
        glow1.addColorStop(0, "rgba(59, 130, 246, 0.28)");
        glow1.addColorStop(1, "rgba(59, 130, 246, 0)");
        ctx.fillStyle = glow1;
        ctx.fillRect(0, 0, 1080, 1350);

        const glow2 = ctx.createRadialGradient(880, 1140, 20, 880, 1140, 440);
        glow2.addColorStop(0, "rgba(6, 182, 212, 0.24)");
        glow2.addColorStop(1, "rgba(6, 182, 212, 0)");
        ctx.fillStyle = glow2;
        ctx.fillRect(0, 0, 1080, 1350);

        drawRoundRect(ctx, 56, 56, 968, 1238, 40);
        ctx.fillStyle = "rgba(14, 21, 37, 0.84)";
        ctx.fill();
        ctx.lineWidth = 3;
        const borderGrad = ctx.createLinearGradient(56, 56, 1024, 1294);
        borderGrad.addColorStop(0, "rgba(59, 130, 246, 0.7)");
        borderGrad.addColorStop(0.5, "rgba(6, 182, 212, 0.6)");
        borderGrad.addColorStop(1, "rgba(139, 92, 246, 0.7)");
        ctx.strokeStyle = borderGrad;
        ctx.stroke();

        ctx.fillStyle = "#38bdf8";
        ctx.font = "800 44px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText("EXAMORA", 112, 146);

        ctx.fillStyle = "#94a3b8";
        ctx.font = "600 26px 'Inter', sans-serif";
        ctx.fillText("SMART MOCK TEST SCORE CARD", 112, 188);

        const streakCount = streakInfo?.currentStreak || 1;
        drawRoundRect(ctx, 700, 108, 268, 66, 33);
        ctx.fillStyle = "rgba(249, 115, 22, 0.2)";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "rgba(251, 146, 60, 0.75)";
        ctx.stroke();
        ctx.fillStyle = "#fed7aa";
        ctx.font = "700 28px 'Plus Jakarta Sans', sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(`🔥 ${streakCount} Day Streak`, 834, 151);
        ctx.textAlign = "left";

        const user = getUser();
        const studentName = (user?.name || "Examora Student").trim();

        ctx.fillStyle = "#94a3b8";
        ctx.font = "600 26px 'Inter', sans-serif";
        ctx.fillText("STUDENT", 112, 276);

        ctx.fillStyle = "#f8fafc";
        ctx.font = "800 46px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText(studentName.slice(0, 28), 112, 332);

        drawRoundRect(ctx, 112, 368, 856, 130, 24);
        ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
        ctx.stroke();

        ctx.fillStyle = "#06b6d4";
        ctx.font = "700 24px 'Inter', sans-serif";
        ctx.fillText(String(result.examName || "MOCK TEST").toUpperCase(), 144, 412);

        ctx.fillStyle = "#f1f5f9";
        ctx.font = "700 32px 'Plus Jakarta Sans', sans-serif";
        wrapText(ctx, result.testTitle || "Practice Mock Test", 144, 460, 792, 38, 1);

        const cx = 540;
        const cy = 690;
        const radius = 148;
        const pct = Math.max(0, Math.min(100, Number(result.scorePercent || 0)));

        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.lineWidth = 24;
        ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
        ctx.stroke();

        const ringGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
        ringGrad.addColorStop(0, "#3b82f6");
        ringGrad.addColorStop(0.5, "#06b6d4");
        ringGrad.addColorStop(1, "#34d399");

        ctx.beginPath();
        ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pct) / 100);
        ctx.lineWidth = 24;
        ctx.lineCap = "round";
        ctx.strokeStyle = ringGrad;
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 72px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText(`${pct}%`, cx, cy + 12);

        ctx.fillStyle = "#94a3b8";
        ctx.font = "700 28px 'Inter', sans-serif";
        ctx.fillText(`Score: ${result.score} / ${result.maxScore}`, cx, cy + 62);
        ctx.textAlign = "left";

        const stats = [
            { label: "ACCURACY", value: `${result.accuracy ?? 0}%`, color: "#38bdf8" },
            { label: "CORRECT", value: String(result.correct ?? 0), color: "#34d399" },
            { label: "WRONG", value: String(result.wrong ?? 0), color: "#f87171" },
            { label: "SKIPPED", value: String(result.skipped ?? 0), color: "#cbd5e1" }
        ];

        const cardW = 198;
        const gap = 21;
        const startX = 112;
        const startY = 900;

        stats.forEach((st, idx) => {
            const x = startX + idx * (cardW + gap);
            drawRoundRect(ctx, x, startY, cardW, 148, 22);
            ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
            ctx.stroke();

            ctx.textAlign = "center";
            ctx.fillStyle = st.color;
            ctx.font = "800 44px 'Plus Jakarta Sans', sans-serif";
            ctx.fillText(st.value, x + cardW / 2, startY + 72);

            ctx.fillStyle = "#94a3b8";
            ctx.font = "700 20px 'Inter', sans-serif";
            ctx.fillText(st.label, x + cardW / 2, startY + 116);
        });

        ctx.textAlign = "center";
        const todayText = new Date().toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        });
        ctx.fillStyle = "#64748b";
        ctx.font = "600 24px 'Inter', sans-serif";
        ctx.fillText(`Completed on ${todayText}`, 540, 1130);

        drawRoundRect(ctx, 210, 1166, 660, 74, 37);
        ctx.fillStyle = "rgba(59, 130, 246, 0.16)";
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(59, 130, 246, 0.45)";
        ctx.stroke();

        ctx.fillStyle = "#e2e8f0";
        ctx.font = "700 26px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText("Practice Free Mock Tests: examoratest.vercel.app", 540, 1212);
        ctx.textAlign = "left";

        return canvas;
    }

    function buildShareMessage(result, streakInfo) {
        const user = getUser();
        const name = user?.name ? ` (${user.name})` : "";
        const streak = streakInfo?.currentStreak || 1;
        return [
            `🎯 *Examora Mock Test Score Card*${name}`,
            `📘 *Test:* ${result.testTitle}`,
            `🏆 *Score:* ${result.score}/${result.maxScore} (${result.scorePercent}%)`,
            `✅ *Correct:* ${result.correct ?? 0} | ❌ *Wrong:* ${result.wrong ?? 0} | 🎯 *Accuracy:* ${result.accuracy ?? 0}%`,
            `🔥 *Daily Study Streak:* ${streak} Day${streak > 1 ? "s" : ""}`,
            ``,
            `Aap bhi apna score check karein 👇`,
            SITE_URL
        ].join("\n");
    }

    function canvasToBlob(canvas) {
        return new Promise((resolve) => {
            canvas.toBlob((blob) => resolve(blob), "image/png", 1);
        });
    }

    async function shareOnWhatsApp(result, statusEl) {
        const streakInfo = getStreak();
        const text = buildShareMessage(result, streakInfo);

        try {
            const canvas = generateScoreCardCanvas(result, streakInfo);
            const blob = await canvasToBlob(canvas);
            if (blob && navigator.share && typeof File !== "undefined") {
                const safeName = String(result.examId || "exam").replace(/[^a-z0-9_-]/gi, "");
                const file = new File([blob], `examora-score-${safeName}.png`, { type: "image/png" });
                if (navigator.canShare && navigator.canShare({ files: [file] })) {
                    await navigator.share({
                        title: `Examora Score: ${result.scorePercent}%`,
                        text,
                        files: [file]
                    });
                    if (statusEl) statusEl.textContent = "✓ Score Card share ho gaya!";
                    return;
                }
            }
        } catch (err) {
            if (err && err.name === "AbortError") return;
        }

        const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
        window.open(waUrl, "_blank", "noopener,noreferrer");
        if (statusEl) statusEl.textContent = "✓ WhatsApp share open ho gaya!";
    }

    function downloadScoreCard(result, statusEl) {
        const streakInfo = getStreak();
        const canvas = generateScoreCardCanvas(result, streakInfo);
        const link = document.createElement("a");
        const safeName = String(result.examId || "mock").replace(/[^a-z0-9_-]/gi, "");
        link.download = `Examora-ScoreCard-${safeName}.png`;
        link.href = canvas.toDataURL("image/png");
        link.click();
        if (statusEl) statusEl.textContent = "✓ HD Score Card PNG download ho gaya!";
    }

    async function copyScoreText(result, statusEl) {
        const text = buildShareMessage(result, getStreak());
        try {
            await navigator.clipboard.writeText(text);
            if (statusEl) statusEl.textContent = "✓ Score text copy ho gaya — WhatsApp me paste karein!";
        } catch {
            const ta = document.createElement("textarea");
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
            if (statusEl) statusEl.textContent = "✓ Score text copy ho gaya!";
        }
    }

    function renderResultShareCard(result, streakInfo) {
        const resultView = document.getElementById("resultView");
        if (!resultView) return;

        let card = document.getElementById("exmShareCard");
        if (!card) {
            card = document.createElement("section");
            card.id = "exmShareCard";
            card.className = "exm-share-card";
            const certBox = document.getElementById("certClaimBox");
            if (certBox && certBox.parentNode) {
                certBox.parentNode.insertBefore(card, certBox.nextSibling);
            } else {
                resultView.appendChild(card);
            }
        }

        const days = streakInfo.currentStreak || 1;
        card.innerHTML = `
            <div class="exm-share-top">
                <div class="exm-share-head">
                    <h3>🚀 Share Your Score Card</h3>
                    <p>Dosto ke saath WhatsApp par apna HD Score Card & Streak share karein.</p>
                </div>
                <div class="exm-streak-chip">
                    <span class="exm-flame">🔥</span>
                    <span>${days} Day Streak • Best ${streakInfo.bestStreak}</span>
                </div>
            </div>
            <div class="exm-share-actions">
                <button type="button" class="exm-btn exm-btn-wa" id="exmWaShareBtn">💬 WhatsApp Share</button>
                <button type="button" class="exm-btn exm-btn-img" id="exmDownloadCardBtn">🖼️ Download Card</button>
                <button type="button" class="exm-btn exm-btn-copy" id="exmCopyScoreBtn">📋 Copy Score</button>
            </div>
            <div class="exm-share-status" id="exmShareStatus"></div>
        `;

        const statusEl = document.getElementById("exmShareStatus");
        document.getElementById("exmWaShareBtn")?.addEventListener("click", () => shareOnWhatsApp(result, statusEl));
        document.getElementById("exmDownloadCardBtn")?.addEventListener("click", () => downloadScoreCard(result, statusEl));
        document.getElementById("exmCopyScoreBtn")?.addEventListener("click", () => copyScoreText(result, statusEl));
    }

    function mountHeaderBadge() {
        const header = document.getElementById("header");
        if (!header) return;

        const target =
            header.querySelector(".header-actions") ||
            header.querySelector(".nav-actions") ||
            header.querySelector("nav") ||
            header.querySelector(".header-inner") ||
            header.firstElementChild;

        if (!target) return;

        const info = getStreak();
        let pill = document.getElementById("exmHeaderStreak");
        if (!pill) {
            pill = document.createElement("a");
            pill.id = "exmHeaderStreak";
            pill.href = "/pages/profile.html";
            pill.title = "Daily Study Streak";
            target.insertBefore(pill, target.firstChild);
        }

        pill.className = `exm-streak-pill${info.currentStreak > 0 ? "" : " cold"}`;
        pill.innerHTML = `<span class="exm-flame">🔥</span><span>${info.currentStreak}d</span>`;
    }

    function mountProfileStreakPanel() {
        const isProfile = window.location.pathname.toLowerCase().includes("profile");
        const explicitMount = document.getElementById("streakMount");
        if (!isProfile && !explicitMount) return;

        const host =
            explicitMount ||
            document.querySelector(".profile-dashboard") ||
            document.querySelector(".profile-wrap") ||
            document.querySelector("main");

        if (!host) return;

        const info = getStreak();
        let panel = document.getElementById("exmProfileStreakPanel");
        if (!panel) {
            panel = document.createElement("section");
            panel.id = "exmProfileStreakPanel";
            panel.className = "exm-streak-panel";
            if (explicitMount) {
                explicitMount.innerHTML = "";
                explicitMount.appendChild(panel);
            } else {
                const firstCard = host.firstElementChild;
                if (firstCard && firstCard.nextSibling) {
                    host.insertBefore(panel, firstCard.nextSibling);
                } else {
                    host.appendChild(panel);
                }
            }
        }

        const todayKey = getTodayKey();
        const activeSet = new Set(info.activeDates);
        const cells = [];

        for (let offset = 6; offset >= 0; offset--) {
            const d = new Date();
            d.setDate(d.getDate() - offset);
            const key = formatDateKey(d);
            const isActive = activeSet.has(key);
            const isToday = key === todayKey;
            cells.push(`
                <div class="exm-day-cell${isActive ? " active" : ""}${isToday ? " today" : ""}">
                    <span>${DAY_LABELS[d.getDay()]}</span>
                    <span class="exm-day-dot">${isActive ? "🔥" : "•"}</span>
                </div>
            `);
        }

        const subText = info.studiedToday
            ? "Aaj ka study goal complete hai — kal bhi streak banaye rakhein!"
            : "Aaj ek mock test dekar apni Daily Streak chalu rakhein.";

        panel.innerHTML = `
            <div class="exm-streak-panel-head">
                <div class="exm-streak-main">
                    <div class="exm-streak-orb">🔥</div>
                    <div>
                        <h3>${info.currentStreak} Day Study Streak</h3>
                        <p>${subText}</p>
                    </div>
                </div>
                <div class="exm-streak-best">
                    Best Streak
                    <strong>🏆 ${info.bestStreak} Days</strong>
                </div>
            </div>
            <div class="exm-week-grid">${cells.join("")}</div>
        `;
    }

    function onTestCompleted(result) {
        if (!result) return;
        const streakInfo = recordStudyDay();
        renderResultShareCard(result, streakInfo);
    }

    function init() {
        mountHeaderBadge();
        mountProfileStreakPanel();
    }

    document.addEventListener("DOMContentLoaded", () => {
        init();
        setTimeout(mountHeaderBadge, 600);
    });

    document.addEventListener("examora:ready", init);

    window.ExamoraSocial = {
        getStreak,
        recordStudyDay,
        onTestCompleted,
        shareOnWhatsApp,
        downloadScoreCard,
        copyScoreText
    };
})();
