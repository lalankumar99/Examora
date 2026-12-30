(() => {
    "use strict";

    const MAX_WARNINGS = 3;
    const VIOLATION_COOLDOWN_MS = 1500;
    const MAX_AUTO_SCAN = 50;
    const OPTION_KEYS = ["A", "B", "C", "D", "E"];
    const UNLOCK_STORAGE_KEY = "examora_unlocked_tests";
    const CURRENT_USER_KEY = "examora_current_user";
    const SEEN_QS_PREFIX = "examora_seen_qs_";
    const KEEP_OPTION_ORDER_RE = /all of the above|none of these|none of the above|both\s|उपर्युक्त|उपरोक्त सभी|इनमें से कोई नहीं|ये सभी|दोनों/i;

    const jsonCache = new Map();

    const state = {
        catalog: null,
        selectedExam: null,
        selectedTestMeta: null,
        selectedLang: null,
        activeTest: null,
        lastResult: null,
        currentIndex: 0,
        answers: {},
        marked: new Set(),
        warnings: 0,
        lastViolationAt: 0,
        examActive: false,
        totalDurationSec: 0,
        secondsLeft: 0,
        timerId: null,
        deferredInstallPrompt: null,
        folderLoadToken: 0
    };

    const $ = (id) => document.getElementById(id);

    function on(id, event, handler) {
        const el = $(id);
        if (el) el.addEventListener(event, handler);
    }

    function escHtml(str) {
        return String(str ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function shuffleArray(list) {
        const arr = [...list];
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    }

    function hashQuestion(q, fallbackIndex) {
        const text = String(q?.question || fallbackIndex);
        let h = 0;
        for (let i = 0; i < text.length; i++) {
            h = (h * 31 + text.charCodeAt(i)) | 0;
        }
        return String(h);
    }

    function shuffleQuestionOptions(q) {
        const opts = Array.isArray(q.options) ? q.options : [];
        if (q.shuffleOptions === false || opts.length < 2) {
            return { ...q, options: [...opts] };
        }
        const hasFixedOption = opts.some((opt) => KEEP_OPTION_ORDER_RE.test(String(opt)));
        if (hasFixedOption) {
            return { ...q, options: [...opts] };
        }
        const tagged = opts.map((text, idx) => ({
            text,
            isCorrect: idx === q.answer
        }));
        const mixed = shuffleArray(tagged);
        const newAnswer = mixed.findIndex((item) => item.isCorrect);
        return {
            ...q,
            options: mixed.map((item) => item.text),
            answer: newAnswer >= 0 ? newAnswer : q.answer
        };
    }

    function prepareDynamicQuestions(examId, testId, data) {
        const bank = Array.isArray(data.questions) ? data.questions : [];
        if (!bank.length) return [];

        const requested = Number(data.questionsToServe || 0);
        const serveCount = requested > 0 ? Math.min(bank.length, requested) : bank.length;
        const repeatRatio = Math.min(0.5, Math.max(0, Number(data.repeatRatio ?? 0.2)));
        const storageKey = `${SEEN_QS_PREFIX}${examId}:${testId}`;

        let seenSet = new Set();
        try {
            seenSet = new Set(JSON.parse(localStorage.getItem(storageKey) || "[]"));
        } catch {
            seenSet = new Set();
        }

        const taggedBank = bank.map((q, idx) => ({
            q,
            key: hashQuestion(q, idx)
        }));

        const unseen = shuffleArray(taggedBank.filter((item) => !seenSet.has(item.key)));
        const seen = shuffleArray(taggedBank.filter((item) => seenSet.has(item.key)));

        let repeatCount = 0;
        if (seen.length > 0 && unseen.length > 0 && serveCount > 4) {
            repeatCount = Math.min(seen.length, Math.max(1, Math.round(serveCount * repeatRatio)));
        }

        const freshCount = Math.min(unseen.length, serveCount - repeatCount);
        const remaining = serveCount - freshCount;
        let chosen = [
            ...unseen.slice(0, freshCount),
            ...seen.slice(0, Math.min(seen.length, remaining))
        ];

        if (chosen.length < serveCount) {
            const usedKeys = new Set(chosen.map((item) => item.key));
            const extras = shuffleArray(taggedBank.filter((item) => !usedKeys.has(item.key)));
            chosen = [...chosen, ...extras.slice(0, serveCount - chosen.length)];
        }

        chosen.forEach((item) => seenSet.add(item.key));

        if (seenSet.size >= bank.length) {
            seenSet = new Set(chosen.map((item) => item.key));
        }

        try {
            localStorage.setItem(storageKey, JSON.stringify([...seenSet]));
        } catch (_) {}

        return shuffleArray(chosen).map((item) => shuffleQuestionOptions(item.q));
    }

    function getDisplayQuestionCount(data, fallbackCount) {
        if (!Array.isArray(data?.questions)) return fallbackCount;
        const requested = Number(data.questionsToServe || 0);
        return requested > 0 ? Math.min(data.questions.length, requested) : data.questions.length;
    }

    function isInstalledPWA() {
        return (
            window.matchMedia("(display-mode: standalone)").matches ||
            window.navigator.standalone === true ||
            document.referrer.includes("android-app://")
        );
    }

    function getCurrentUserName() {
        try {
            if (window.ExamoraAuth && typeof window.ExamoraAuth.getCurrentUser === "function") {
                const u = window.ExamoraAuth.getCurrentUser();
                if (u?.name) return u.name;
            }
            const raw = localStorage.getItem(CURRENT_USER_KEY);
            if (!raw) return "";
            const parsed = JSON.parse(raw);
            return parsed?.name || "";
        } catch {
            return "";
        }
    }

    function getTestKey(examId, testId) {
        return `${examId}:${testId}`;
    }

    function getUnlockedSet() {
        try {
            return new Set(JSON.parse(localStorage.getItem(UNLOCK_STORAGE_KEY) || "[]"));
        } catch {
            return new Set();
        }
    }

    function isTestUnlocked(examId, testMeta) {
        if (!testMeta?.isPaid) return true;
        return getUnlockedSet().has(getTestKey(examId, testMeta.id));
    }

    function markTestUnlocked(examId, testId) {
        const set = getUnlockedSet();
        set.add(getTestKey(examId, testId));
        localStorage.setItem(UNLOCK_STORAGE_KEY, JSON.stringify([...set]));
    }

    function updateUrlExam(examId) {
        try {
            const url = new URL(window.location.href);
            if (examId) {
                url.searchParams.set("exam", examId);
            } else {
                url.searchParams.delete("exam");
            }
            window.history.replaceState({}, "", url.toString());
        } catch (_) {}
    }

    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        state.deferredInstallPrompt = e;
    });

    window.addEventListener("beforeunload", (e) => {
        if (state.examActive) {
            e.preventDefault();
            e.returnValue = "";
        }
    });

    async function mountLayout() {
        const parts = [
            ["header", "/components/header.html"],
            ["menu", "/components/menu.html"],
            ["footer", "/components/footer.html"]
        ];
        await Promise.all(
            parts.map(async ([id, path]) => {
                const el = $(id);
                if (!el) return;
                try {
                    const res = await fetch(path);
                    if (res.ok) el.innerHTML = await res.text();
                } catch (_) {}
            })
        );
    }

    async function fetchJsonSafe(path, useCache = true) {
        if (useCache && jsonCache.has(path)) {
            return jsonCache.get(path);
        }
        try {
            const res = await fetch(path, { cache: "no-cache" });
            if (!res.ok) {
                jsonCache.set(path, null);
                return null;
            }
            const data = await res.json();
            jsonCache.set(path, data);
            return data;
        } catch {
            return null;
        }
    }

    async function syncTestFromJSON(examId, test) {
        const tryLangs = Array.isArray(test.languages) && test.languages.length
            ? test.languages
            : ["hindi", "english"];

        let data = null;
        for (const lang of tryLangs) {
            data = await fetchJsonSafe(`/data/test/${examId}/${lang}/${test.id}.json`);
            if (data) break;
        }

        if (!data) return test;

        return {
            ...test,
            title: data.title || test.title,
            description: data.description || test.description || "",
            questionsCount: getDisplayQuestionCount(data, test.questionsCount),
            bankSize: Array.isArray(data.questions) ? data.questions.length : test.questionsCount,
            durationMinutes: data.durationMinutes ?? test.durationMinutes,
            marksPerQuestion: data.marksPerQuestion ?? test.marksPerQuestion,
            negativeMarks: data.negativeMarks ?? test.negativeMarks,
            isPaid: data.isPaid ?? test.isPaid ?? false,
            price: data.price ?? test.price ?? 0,
            paymentUrl: data.paymentUrl || test.paymentUrl || "#",
            unlockCode: data.unlockCode || test.unlockCode || "",
            certificate: data.certificate ?? test.certificate ?? true,
            passPercent: data.passPercent ?? test.passPercent ?? 60
        };
    }

    async function discoverExtraTests(exam) {
        if (exam._autoScanned) return exam.tests;

        const existingIds = new Set((exam.tests || []).map((t) => String(t.id)));
        let maxNum = 0;
        existingIds.forEach((id) => {
            const n = parseInt(id, 10);
            if (!isNaN(n) && n > maxNum) maxNum = n;
        });

        const discovered = [];
        let candidate = maxNum + 1;

        while (candidate <= maxNum + MAX_AUTO_SCAN) {
            const idStr = String(candidate);
            const [hiData, enData] = await Promise.all([
                fetchJsonSafe(`/data/test/${exam.id}/hindi/${idStr}.json`),
                fetchJsonSafe(`/data/test/${exam.id}/english/${idStr}.json`)
            ]);

            if (!hiData && !enData) break;

            const sample = hiData || enData;
            const langs = [];
            if (hiData) langs.push("hindi");
            if (enData) langs.push("english");

            discovered.push({
                id: idStr,
                title: sample.title || `${exam.name} Mock Test ${String(candidate).padStart(2, "0")}`,
                description: sample.description || `${exam.name} practice mock test with instant review.`,
                questionsCount: getDisplayQuestionCount(sample, 0),
                bankSize: Array.isArray(sample.questions) ? sample.questions.length : 0,
                durationMinutes: sample.durationMinutes ?? 30,
                marksPerQuestion: sample.marksPerQuestion ?? 1,
                negativeMarks: sample.negativeMarks ?? 0,
                languages: langs,
                isPaid: Boolean(sample.isPaid),
                price: Number(sample.price || 0),
                paymentUrl: sample.paymentUrl || "#",
                unlockCode: sample.unlockCode || "",
                certificate: sample.certificate !== undefined ? Boolean(sample.certificate) : true,
                passPercent: Number(sample.passPercent ?? 60)
            });

            candidate++;
        }

        if (discovered.length) {
            exam.tests = [...(exam.tests || []), ...discovered];
        }
        exam._autoScanned = true;
        return exam.tests;
    }

    async function loadCatalog() {
        const res = await fetch("/data/test/catalog.json", { cache: "no-cache" });
        if (!res.ok) throw new Error("catalog.json load nahi ho saka.");
        state.catalog = await res.json();

        renderFolders();

        const params = new URLSearchParams(window.location.search);
        const examParam = params.get("exam");
        if (examParam) {
            await openExamFolder(examParam.toLowerCase());
        }
    }

    function renderFolders() {
        const grid = $("folderGrid");
        if (!grid || !state.catalog?.exams) return;
        grid.innerHTML = "";

        state.catalog.exams.forEach((exam) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "folder-card";
            btn.innerHTML = `
                <div class="folder-card-top">
                    <span class="folder-icon">${escHtml(exam.icon || "📁")}</span>
                    <span class="folder-count">${(exam.tests || []).length} Tests</span>
                </div>
                <h3>${escHtml(exam.name)}</h3>
                <p>${escHtml(exam.subtitle || "")}</p>
            `;
            btn.addEventListener("click", () => openExamFolder(exam.id));
            grid.appendChild(btn);
        });
    }

    async function openExamFolder(examId) {
        const exam = state.catalog?.exams?.find((e) => e.id === examId);
        if (!exam) return;

        const token = ++state.folderLoadToken;
        state.selectedExam = exam;
        updateUrlExam(exam.id);

        $("selectedExamTitle").textContent = `${exam.name} Mock Tests`;
        $("selectedExamSubtitle").textContent = exam.subtitle || "";

        $("foldersView").classList.add("hidden");
        $("resultView").classList.add("hidden");
        $("testsView").classList.remove("hidden");

        const grid = $("examTestGrid");
        grid.innerHTML = `
            <div class="exam-test-card skeleton" style="min-height:220px;"></div>
            <div class="exam-test-card skeleton" style="min-height:220px;"></div>
        `;

        await discoverExtraTests(exam);
        if (token !== state.folderLoadToken) return;

        const syncedTests = await Promise.all(
            (exam.tests || []).map((test) => syncTestFromJSON(exam.id, test))
        );
        if (token !== state.folderLoadToken) return;

        renderFolders();
        grid.innerHTML = "";

        if (!syncedTests.length) {
            grid.innerHTML = `<p class="text-muted">Is exam me abhi koi test available nahi hai.</p>`;
            return;
        }

        syncedTests.forEach((test) => {
            const unlocked = isTestUnlocked(exam.id, test);
            let priceBadge = `<span class="badge-free">Free</span>`;
            if (test.isPaid) {
                priceBadge = unlocked
                    ? `<span class="badge-unlocked">✓ Unlocked</span>`
                    : `<span class="badge-paid">👑 Paid • ₹${escHtml(test.price || 49)}</span>`;
            }

            const certBadge = test.certificate ? `<span class="badge-cert">🏆 Certificate</span>` : "";
            const bankChip = test.bankSize > test.questionsCount
                ? `<span>🎲 ${escHtml(test.bankSize)} Q Bank</span>`
                : "";
            const ctaText = test.isPaid && !unlocked
                ? `Unlock Test (₹${escHtml(test.price || 49)}) →`
                : `Select Language & Start →`;

            const card = document.createElement("article");
            card.className = "exam-test-card";
            card.innerHTML = `
                <div class="test-card-badges">
                    ${priceBadge}
                    ${certBadge}
                </div>
                <h3>${escHtml(test.title)}</h3>
                <p>${escHtml(test.description || "")}</p>
                <div class="test-chips">
                    <span>📝 ${escHtml(test.questionsCount)} Qs</span>
                    <span>⏱️ ${escHtml(test.durationMinutes)} Min</span>
                    <span>🎯 +${escHtml(test.marksPerQuestion)} / -${escHtml(test.negativeMarks || 0)}</span>
                    ${bankChip}
                </div>
                <button class="btn btn-primary full-btn" type="button">${ctaText}</button>
            `;

            card.querySelector("button").addEventListener("click", () => {
                state.selectedTestMeta = test;
                if (test.isPaid && !isTestUnlocked(exam.id, test)) {
                    openPaidModal(test);
                } else {
                    openLanguageModal(test);
                }
            });

            grid.appendChild(card);
        });
    }

    function openPaidModal(testMeta) {
        $("paidModalTitle").textContent = testMeta.title;
        $("paidModalPrice").innerHTML = `Is premium test ki fees <strong>₹${escHtml(testMeta.price || 49)}</strong> hai. Payment complete karke apna Unlock / Promo Code neeche enter karein.`;
        $("payNowLink").href = testMeta.paymentUrl || "#";
        $("unlockCodeInput").value = "";
        $("unlockError").textContent = "";
        $("paidModal").classList.remove("hidden");
        setTimeout(() => $("unlockCodeInput")?.focus(), 80);
    }

    function verifyUnlockCode() {
        const entered = $("unlockCodeInput").value.trim().toUpperCase();
        const errEl = $("unlockError");

        if (!entered) {
            errEl.textContent = "Please apna Unlock ya Promo Code enter karein.";
            return;
        }

        if (window.ExamoraPromo && typeof window.ExamoraPromo.verifyPromoCode === "function") {
            const res = window.ExamoraPromo.verifyPromoCode(
                entered,
                state.selectedExam?.id,
                state.selectedTestMeta
            );

            if (res.valid) {
                errEl.textContent = "";
                markTestUnlocked(state.selectedExam.id, state.selectedTestMeta.id);
                $("paidModal").classList.add("hidden");
                openExamFolder(state.selectedExam.id);
                openLanguageModal(state.selectedTestMeta);
            } else {
                errEl.textContent = res.message || "Invalid Promo Code. Dobara check karein.";
            }
            return;
        }

        const expected = String(state.selectedTestMeta?.unlockCode || "").trim().toUpperCase();
        if (expected && entered === expected) {
            errEl.textContent = "";
            markTestUnlocked(state.selectedExam.id, state.selectedTestMeta.id);
            $("paidModal").classList.add("hidden");
            openExamFolder(state.selectedExam.id);
            openLanguageModal(state.selectedTestMeta);
        } else {
            errEl.textContent = "Invalid Unlock Code. Dobara check karein.";
        }
    }

    function openLanguageModal(testMeta) {
        state.selectedTestMeta = testMeta;
        $("langModalTitle").textContent = testMeta.title;

        const box = $("langButtons");
        box.innerHTML = "";

        (testMeta.languages || ["hindi", "english"]).forEach((lang) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "lang-btn";
            btn.textContent = lang === "hindi" ? "🇮🇳 हिंदी (Hindi)" : "🇬🇧 English";
            btn.addEventListener("click", () => handleLanguageChosen(lang));
            box.appendChild(btn);
        });

        $("langModal").classList.remove("hidden");
    }

    function handleLanguageChosen(lang) {
        state.selectedLang = lang;
        $("langModal").classList.add("hidden");

        if (!isInstalledPWA()) {
            const installBtn = $("installPwaBtn");
            if (installBtn) {
                installBtn.style.display = state.deferredInstallPrompt ? "inline-flex" : "none";
            }
            $("pwaModal").classList.remove("hidden");
            return;
        }

        openWarningModal();
    }

    function openWarningModal() {
        const t = state.selectedTestMeta;
        if (!t) return;
        $("warnTestTitle").textContent = t.title;
        $("warnMeta").innerHTML = `
            <span>${escHtml((state.selectedLang || "hindi").toUpperCase())}</span>
            <span>${escHtml(t.questionsCount)} Questions</span>
            <span>${escHtml(t.durationMinutes)} Minutes</span>
            <span>Negative: -${escHtml(t.negativeMarks || 0)}</span>
            ${t.certificate ? `<span>🏆 Cert ≥ ${escHtml(t.passPercent || 60)}%</span>` : ""}
        `;
        $("agreeCheck").checked = false;
        $("startLockedTestBtn").disabled = true;
        $("warningModal").classList.remove("hidden");
    }

    async function startLockedExam() {
        const examId = state.selectedExam.id;
        const lang = state.selectedLang;
        const testId = state.selectedTestMeta.id;
        const jsonPath = `/data/test/${examId}/${lang}/${testId}.json`;

        if (window.ExamoraProgress) ExamoraProgress.start();

        try {
            if (document.documentElement.requestFullscreen) {
                await document.documentElement.requestFullscreen().catch(() => {});
            }

            const rawData = await fetchJsonSafe(jsonPath, true);
            if (!rawData) throw new Error(`Test JSON file nahi mili: ${jsonPath}`);

            const servedQuestions = prepareDynamicQuestions(examId, testId, rawData);
            if (!servedQuestions.length) {
                throw new Error("Is test me koi question nahi mila.");
            }

            const durationMin = Number(rawData.durationMinutes || state.selectedTestMeta.durationMinutes || 10);
            state.activeTest = {
                ...rawData,
                questions: servedQuestions
            };
            state.currentIndex = 0;
            state.answers = {};
            state.marked = new Set();
            state.warnings = 0;
            state.lastViolationAt = Date.now();
            state.examActive = true;
            state.totalDurationSec = durationMin * 60;
            state.secondsLeft = state.totalDurationSec;

            $("warningModal").classList.add("hidden");
            $("resultView").classList.add("hidden");
            $("examTopTitle").textContent = rawData.title || state.selectedTestMeta.title;
            updateCheatBadge();
            $("examArena").classList.remove("hidden");
            document.body.style.overflow = "hidden";

            renderQuestion();
            startTimer();
        } catch (err) {
            alert(err.message);
        } finally {
            if (window.ExamoraProgress) ExamoraProgress.complete();
        }
    }

    function renderQuestion() {
        const questions = state.activeTest.questions;
        const q = questions[state.currentIndex];

        $("qCounter").textContent = `Question ${state.currentIndex + 1} / ${questions.length}`;
        $("qText").textContent = q.question;

        const markBtn = $("markReviewBtn");
        const isMarked = state.marked.has(state.currentIndex);
        markBtn.classList.toggle("active", isMarked);
        markBtn.textContent = isMarked ? "★ Marked" : "☆ Mark Review";

        const list = $("optionsList");
        list.innerHTML = "";

        q.options.forEach((opt, idx) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "option-item";
            if (state.answers[state.currentIndex] === idx) btn.classList.add("selected");

            btn.innerHTML = `<span class="opt-key">${OPTION_KEYS[idx] || idx + 1}</span><span>${escHtml(opt)}</span>`;
            btn.addEventListener("click", () => {
                state.answers[state.currentIndex] = idx;
                renderQuestion();
            });
            list.appendChild(btn);
        });

        $("prevQBtn").disabled = state.currentIndex === 0;
        $("nextQBtn").textContent = state.currentIndex === questions.length - 1 ? "Finish ✓" : "Next →";

        const arenaBody = $("examArena");
        if (arenaBody) arenaBody.scrollTop = 0;

        renderPalette();
    }

    function renderPalette() {
        const grid = $("paletteGrid");
        if (!grid) return;
        grid.innerHTML = "";

        state.activeTest.questions.forEach((_, idx) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "pal-num";
            btn.textContent = idx + 1;

            if (state.answers[idx] !== undefined) btn.classList.add("answered");
            if (state.marked.has(idx)) btn.classList.add("marked");
            if (idx === state.currentIndex) btn.classList.add("current");

            btn.addEventListener("click", () => {
                state.currentIndex = idx;
                renderQuestion();
                $("paletteDrawer").classList.add("hidden");
            });
            grid.appendChild(btn);
        });
    }

    function startTimer() {
        clearInterval(state.timerId);
        updateTimerUI();
        state.timerId = setInterval(() => {
            state.secondsLeft--;
            updateTimerUI();
            if (state.secondsLeft <= 0) {
                submitExam("Time Up — Test automatically submitted.");
            }
        }, 1000);
    }

    function updateTimerUI() {
        const mins = Math.floor(Math.max(0, state.secondsLeft) / 60);
        const secs = Math.max(0, state.secondsLeft) % 60;
        const el = $("examTimer");
        if (!el) return;
        el.textContent = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
        el.classList.toggle("danger", state.secondsLeft <= 120);
    }

    function confirmAndSubmit() {
        const total = state.activeTest?.questions?.length || 0;
        const answered = Object.keys(state.answers).length;
        const unanswered = Math.max(0, total - answered);
        const promptMsg = `Answered: ${answered}/${total} | Unanswered: ${unanswered}\nKya aap test submit karna chahte hain?`;
        if (confirm(promptMsg)) {
            submitExam("Test submitted successfully.");
        }
    }

    function triggerCheatViolation(reason) {
        if (!state.examActive) return;

        const now = Date.now();
        if (now - state.lastViolationAt < VIOLATION_COOLDOWN_MS) return;
        state.lastViolationAt = now;

        state.warnings += 1;
        updateCheatBadge();

        if (state.warnings >= MAX_WARNINGS) {
            submitExam(`Auto-Submitted: ${MAX_WARNINGS} cheat violations detected (${reason}).`);
            return;
        }

        $("cheatOverlayMsg").textContent = reason;
        $("cheatCountText").textContent = `Warning ${state.warnings} of ${MAX_WARNINGS} — ${MAX_WARNINGS - state.warnings} bachi hai!`;
        $("cheatOverlay").classList.remove("hidden");
    }

    function updateCheatBadge() {
        const badge = $("cheatBadge");
        if (!badge) return;
        badge.textContent = `🛡️ ${state.warnings}/${MAX_WARNINGS}`;
        badge.classList.toggle("warn", state.warnings > 0);
    }

    document.addEventListener("visibilitychange", () => {
        if (state.examActive && document.hidden) {
            triggerCheatViolation("App ya tab switch karna allowed nahi hai!");
        }
    });

    window.addEventListener("blur", () => {
        if (state.examActive) {
            triggerCheatViolation("Exam screen se bahar click ya switch detect hua!");
        }
    });

    document.addEventListener("fullscreenchange", () => {
        if (state.examActive && !document.fullscreenElement) {
            triggerCheatViolation("Fullscreen mode se bahar nikalna allowed nahi hai!");
        }
    });

    ["contextmenu", "copy", "cut", "paste", "selectstart"].forEach((evt) => {
        document.addEventListener(evt, (e) => {
            if (state.examActive) e.preventDefault();
        });
    });

    document.addEventListener("keydown", (e) => {
        if (!state.examActive) return;

        const keyLower = e.key.toLowerCase();
        const blocked =
            e.key === "F12" ||
            e.key === "PrintScreen" ||
            ((e.ctrlKey || e.metaKey) && ["c", "v", "x", "u", "p", "s", "a"].includes(keyLower)) ||
            ((e.ctrlKey || e.metaKey) && e.shiftKey && ["i", "j", "c"].includes(keyLower));

        if (blocked) {
            e.preventDefault();
            triggerCheatViolation("Restricted shortcut press detect hua!");
            return;
        }

        if (!$("cheatOverlay").classList.contains("hidden")) return;

        if (e.key === "ArrowRight" && state.currentIndex < state.activeTest.questions.length - 1) {
            state.currentIndex++;
            renderQuestion();
        } else if (e.key === "ArrowLeft" && state.currentIndex > 0) {
            state.currentIndex--;
            renderQuestion();
        } else if (keyLower === "m") {
            if (state.marked.has(state.currentIndex)) {
                state.marked.delete(state.currentIndex);
            } else {
                state.marked.add(state.currentIndex);
            }
            renderQuestion();
        } else if (/^[1-5]$/.test(e.key)) {
            const idx = Number(e.key) - 1;
            const opts = state.activeTest.questions[state.currentIndex]?.options || [];
            if (idx < opts.length) {
                state.answers[state.currentIndex] = idx;
                renderQuestion();
            }
        }
    });

    function submitExam(reason = "") {
        if (!state.examActive) return;
        state.examActive = false;
        clearInterval(state.timerId);
        document.body.style.overflow = "";

        $("cheatOverlay").classList.add("hidden");
        $("paletteDrawer").classList.add("hidden");
        $("examArena").classList.add("hidden");

        if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
        }

        const questions = state.activeTest.questions;
        const pos = Number(state.activeTest.marksPerQuestion ?? state.selectedTestMeta.marksPerQuestion ?? 1);
        const neg = Number(state.activeTest.negativeMarks ?? state.selectedTestMeta.negativeMarks ?? 0);
        const maxScore = Number((questions.length * pos).toFixed(2));
        const timeTakenSec = Math.max(1, state.totalDurationSec - Math.max(0, state.secondsLeft));

        let correct = 0;
        let wrong = 0;
        let skipped = 0;

        const reviewList = $("reviewList");
        reviewList.innerHTML = "";

        questions.forEach((q, idx) => {
            const chosen = state.answers[idx];
            let statusText = "Skipped";
            let color = "#94a3b8";

            if (chosen === undefined) {
                skipped++;
            } else if (chosen === q.answer) {
                correct++;
                statusText = "Correct ✓";
                color = "#34d399";
            } else {
                wrong++;
                statusText = "Wrong ✕";
                color = "#f87171";
            }

            const item = document.createElement("div");
            item.className = "review-item";
            item.innerHTML = `
                <h4>Q${idx + 1}. ${escHtml(q.question)}</h4>
                <div class="review-meta" style="color:${color}">
                    <strong>${statusText}</strong> •
                    Your Answer: ${chosen !== undefined ? escHtml(q.options[chosen]) : "Not Attempted"} •
                    Correct: <span style="color:#34d399">${escHtml(q.options[q.answer])}</span>
                </div>
                ${q.explanation ? `<div class="review-exp">💡 ${escHtml(q.explanation)}</div>` : ""}
            `;
            reviewList.appendChild(item);
        });

        const score = Number((correct * pos - wrong * neg).toFixed(2));
        const attempted = correct + wrong;
        const accuracy = attempted ? Math.round((correct / attempted) * 100) : 0;
        const scorePercent = maxScore > 0 ? Math.max(0, Math.round((score / maxScore) * 100)) : 0;
        const meta = state.selectedTestMeta;
        const passReq = Number(meta.passPercent || 60);
        const certEligible = Boolean(meta.certificate && scorePercent >= passReq);

        state.lastResult = {
            examId: state.selectedExam.id,
            examName: state.selectedExam.name,
            testId: meta.id,
            testTitle: state.activeTest.title || meta.title,
            lang: state.selectedLang || "hindi",
            score,
            maxScore,
            accuracy,
            scorePercent,
            correct,
            wrong,
            skipped,
            totalQuestions: questions.length,
            timeTakenSec,
            passPercent: passReq,
            certificateEarned: certEligible
        };

        if (window.ExamoraHistory && typeof window.ExamoraHistory.saveAttempt === "function") {
            const savedRecord = window.ExamoraHistory.saveAttempt(state.lastResult);
            if (savedRecord?.id) {
                state.lastResult.attemptId = savedRecord.id;
            }
        }

        if (window.ExamoraSocial && typeof window.ExamoraSocial.onTestCompleted === "function") {
            window.ExamoraSocial.onTestCompleted(state.lastResult);
        }

        $("resultTitle").textContent = state.lastResult.testTitle;
        $("resultReason").textContent = reason;
        $("resScore").textContent = `${score}/${maxScore}`;
        $("resAccuracy").textContent = `${accuracy}%`;
        $("resCorrect").textContent = correct;
        $("resWrong").textContent = wrong;
        $("resSkipped").textContent = skipped;

        const certBox = $("certClaimBox");
        $("certStatusMsg").textContent = "";

        if (meta.certificate) {
            certBox.classList.remove("hidden");

            if (certEligible) {
                $("certClaimTitle").textContent = "🏆 Congratulations! Certificate Unlocked";
                $("certClaimDesc").textContent = `Aapne ${scorePercent}% score kiya hai (Required: ${passReq}%). Apna naam daal kar HD Certificate download karein.`;
                $("certInputWrap").classList.remove("hidden");

                const nameInput = $("certNameInput");
                if (nameInput && !nameInput.value.trim()) {
                    const userName = getCurrentUserName();
                    if (userName) nameInput.value = userName;
                }
            } else {
                $("certClaimTitle").textContent = "🔒 Certificate Locked";
                $("certClaimDesc").textContent = `Certificate unlock karne ke liye kam se kam ${passReq}% score chahiye (Aapka score: ${scorePercent}%). Dobara practice karein!`;
                $("certInputWrap").classList.add("hidden");
            }
        } else {
            certBox.classList.add("hidden");
        }

        $("foldersView").classList.add("hidden");
        $("testsView").classList.add("hidden");
        $("resultView").classList.remove("hidden");
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function bindEvents() {
        on("backToFoldersBtn", "click", () => {
            $("testsView").classList.add("hidden");
            $("foldersView").classList.remove("hidden");
            updateUrlExam(null);
        });

        on("closePaidModal", "click", () => $("paidModal").classList.add("hidden"));
        on("verifyUnlockBtn", "click", verifyUnlockCode);
        on("unlockCodeInput", "keydown", (e) => {
            if (e.key === "Enter") verifyUnlockCode();
        });

        on("closeLangModal", "click", () => $("langModal").classList.add("hidden"));
        on("closePwaModal", "click", () => $("pwaModal").classList.add("hidden"));
        on("closeWarningModal", "click", () => $("warningModal").classList.add("hidden"));

        on("installPwaBtn", "click", async () => {
            if (!state.deferredInstallPrompt) return;
            state.deferredInstallPrompt.prompt();
            await state.deferredInstallPrompt.userChoice;
            state.deferredInstallPrompt = null;
            $("pwaModal").classList.add("hidden");
        });

        on("agreeCheck", "change", (e) => {
            $("startLockedTestBtn").disabled = !e.target.checked;
        });

        on("startLockedTestBtn", "click", startLockedExam);

        on("returnFullscreenBtn", "click", async () => {
            if (document.documentElement.requestFullscreen) {
                await document.documentElement.requestFullscreen().catch(() => {});
            }
            state.lastViolationAt = Date.now();
            $("cheatOverlay").classList.add("hidden");
        });

        on("markReviewBtn", "click", () => {
            if (state.marked.has(state.currentIndex)) {
                state.marked.delete(state.currentIndex);
            } else {
                state.marked.add(state.currentIndex);
            }
            renderQuestion();
        });

        on("clearOptBtn", "click", () => {
            delete state.answers[state.currentIndex];
            renderQuestion();
        });

        on("prevQBtn", "click", () => {
            if (state.currentIndex > 0) {
                state.currentIndex--;
                renderQuestion();
            }
        });

        on("nextQBtn", "click", () => {
            if (state.currentIndex < state.activeTest.questions.length - 1) {
                state.currentIndex++;
                renderQuestion();
            } else {
                confirmAndSubmit();
            }
        });

        on("paletteToggleBtn", "click", () => $("paletteDrawer").classList.toggle("hidden"));
        on("closePaletteBtn", "click", () => $("paletteDrawer").classList.add("hidden"));
        on("submitExamBtn", "click", confirmAndSubmit);

        on("downloadCertBtn", "click", () => {
            const name = $("certNameInput").value.trim();
            if (!name) {
                $("certStatusMsg").style.color = "#f87171";
                $("certStatusMsg").textContent = "Please pehle apna poora naam enter karein.";
                return;
            }
            $("certStatusMsg").textContent = "";
            if (window.ExamoraCertificate && state.lastResult) {
                const certId = window.ExamoraCertificate.download({
                    studentName: name,
                    ...state.lastResult
                });
                if (window.ExamoraHistory && typeof window.ExamoraHistory.saveCertificate === "function") {
                    window.ExamoraHistory.saveCertificate({
                        certId,
                        studentName: name,
                        ...state.lastResult
                    });
                }
                $("certStatusMsg").style.color = "#34d399";
                $("certStatusMsg").textContent = `✓ Certificate (${certId}) download ho gaya aur Profile me save ho gaya!`;
            }
        });

        on("retakeTestBtn", "click", () => openWarningModal());
        on("backToHubBtn", "click", () => {
            $("resultView").classList.add("hidden");
            $("testsView").classList.remove("hidden");
        });
    }

    document.addEventListener("DOMContentLoaded", async () => {
        bindEvents();
        await mountLayout();
        try {
            await loadCatalog();
        } catch (err) {
            const grid = $("folderGrid");
            if (grid) {
                grid.innerHTML = `<p class="text-muted">${escHtml(err.message)}</p>`;
            }
        }
        document.dispatchEvent(new CustomEvent("examora:ready"));
    });
})();
