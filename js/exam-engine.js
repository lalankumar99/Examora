/* =========================================================
   EXAMORA — Auto-Sync Catalog, Paid Unlock, PWA & Anti-Cheat
   File: js/exam-engine.js
   ========================================================= */

(() => {
    "use strict";

    const MAX_WARNINGS = 3;
    const OPTION_KEYS = ["A", "B", "C", "D", "E"];
    const UNLOCK_STORAGE_KEY = "examora_unlocked_tests";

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
        examActive: false,
        secondsLeft: 0,
        timerId: null,
        deferredInstallPrompt: null
    };

    const $ = (id) => document.getElementById(id);

    function isInstalledPWA() {
        return (
            window.matchMedia("(display-mode: standalone)").matches ||
            window.navigator.standalone === true ||
            document.referrer.includes("android-app://")
        );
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
        if (!testMeta.isPaid) return true;
        return getUnlockedSet().has(getTestKey(examId, testMeta.id));
    }

    function markTestUnlocked(examId, testId) {
        const set = getUnlockedSet();
        set.add(getTestKey(examId, testId));
        localStorage.setItem(UNLOCK_STORAGE_KEY, JSON.stringify([...set]));
    }

    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        state.deferredInstallPrompt = e;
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

    // Auto-read exact count, duration & marks from actual test JSON
    async function syncTestFromJSON(examId, test) {
        const lang = (test.languages && test.languages[0]) || "hindi";
        const path = `/data/test/${examId}/${lang}/${test.id}.json`;
        try {
            const res = await fetch(path);
            if (!res.ok) return test;
            const data = await res.json();
            return {
                ...test,
                title: data.title || test.title,
                questionsCount: Array.isArray(data.questions) ? data.questions.length : test.questionsCount,
                durationMinutes: data.durationMinutes ?? test.durationMinutes,
                marksPerQuestion: data.marksPerQuestion ?? test.marksPerQuestion,
                negativeMarks: data.negativeMarks ?? test.negativeMarks
            };
        } catch {
            return test;
        }
    }

    async function loadCatalog() {
        const res = await fetch("/data/test/catalog.json");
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
        grid.innerHTML = "";

        state.catalog.exams.forEach((exam) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "folder-card";
            btn.innerHTML = `
                <div class="folder-card-top">
                    <span class="folder-icon">${exam.icon || "📁"}</span>
                    <span class="folder-count">${exam.tests.length} Tests</span>
                </div>
                <h3>${exam.name}</h3>
                <p>${exam.subtitle || ""}</p>
            `;
            btn.addEventListener("click", () => openExamFolder(exam.id));
            grid.appendChild(btn);
        });
    }

    async function openExamFolder(examId) {
        const exam = state.catalog.exams.find((e) => e.id === examId);
        if (!exam) return;

        state.selectedExam = exam;
        $("selectedExamTitle").textContent = `${exam.name} Mock Tests`;
        $("selectedExamSubtitle").textContent = exam.subtitle || "";

        $("foldersView").classList.add("hidden");
        $("resultView").classList.add("hidden");
        $("testsView").classList.remove("hidden");

        const grid = $("examTestGrid");
        grid.innerHTML = `<div class="exam-test-card skeleton" style="min-height:220px;"></div>`;

        const syncedTests = await Promise.all(
            exam.tests.map((test) => syncTestFromJSON(exam.id, test))
        );

        grid.innerHTML = "";

        syncedTests.forEach((test) => {
            const unlocked = isTestUnlocked(exam.id, test);
            let priceBadge = `<span class="badge-free">Free</span>`;
            if (test.isPaid) {
                priceBadge = unlocked
                    ? `<span class="badge-unlocked">✓ Unlocked</span>`
                    : `<span class="badge-paid">👑 Paid • ₹${test.price || 49}</span>`;
            }

            const certBadge = test.certificate ? `<span class="badge-cert">🏆 Certificate</span>` : "";
            const ctaText = test.isPaid && !unlocked
                ? `Unlock Test (₹${test.price || 49}) →`
                : `Select Language & Start →`;

            const card = document.createElement("article");
            card.className = "exam-test-card";
            card.innerHTML = `
                <div class="test-card-badges">
                    ${priceBadge}
                    ${certBadge}
                </div>
                <h3>${test.title}</h3>
                <p>${test.description || ""}</p>
                <div class="test-chips">
                    <span>📝 ${test.questionsCount} Qs</span>
                    <span>⏱️ ${test.durationMinutes} Min</span>
                    <span>🎯 +${test.marksPerQuestion} / -${test.negativeMarks || 0}</span>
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
        $("paidModalPrice").innerHTML = `Is premium test ki fees <strong>₹${testMeta.price || 49}</strong> hai. Payment complete karke apna Unlock / Promo Code neeche enter karein.`;
        $("payNowLink").href = testMeta.paymentUrl || "#";
        $("unlockCodeInput").value = "";
        $("unlockError").textContent = "";
        $("paidModal").classList.remove("hidden");
    }

    function verifyUnlockCode() {
        const entered = $("unlockCodeInput").value.trim().toUpperCase();
        const errEl = $("unlockError");

        if (!entered) {
            errEl.textContent = "Please apna Unlock ya Promo Code enter karein.";
            return;
        }

        // Signed Time-Limited Promo Code + Static Catalog Code verification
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

        // Fallback agar promo-validator.js load na ho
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
            installBtn.style.display = state.deferredInstallPrompt ? "inline-flex" : "none";
            $("pwaModal").classList.remove("hidden");
            return;
        }

        openWarningModal();
    }

    function openWarningModal() {
        const t = state.selectedTestMeta;
        $("warnTestTitle").textContent = t.title;
        $("warnMeta").innerHTML = `
            <span>${state.selectedLang.toUpperCase()}</span>
            <span>${t.questionsCount} Questions</span>
            <span>${t.durationMinutes} Minutes</span>
            <span>Negative: -${t.negativeMarks || 0}</span>
            ${t.certificate ? `<span>🏆 Cert ≥ ${t.passPercent || 60}%</span>` : ""}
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

            const res = await fetch(jsonPath);
            if (!res.ok) throw new Error(`Test JSON file nahi mili: ${jsonPath}`);
            const data = await res.json();

            state.activeTest = data;
            state.currentIndex = 0;
            state.answers = {};
            state.marked = new Set();
            state.warnings = 0;
            state.examActive = true;
            state.secondsLeft = (data.durationMinutes || state.selectedTestMeta.durationMinutes || 10) * 60;

            $("warningModal").classList.add("hidden");
            $("examTopTitle").textContent = data.title || state.selectedTestMeta.title;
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

            btn.innerHTML = `<span class="opt-key">${OPTION_KEYS[idx] || idx + 1}</span><span>${opt}</span>`;
            btn.addEventListener("click", () => {
                state.answers[state.currentIndex] = idx;
                renderQuestion();
            });
            list.appendChild(btn);
        });

        $("prevQBtn").disabled = state.currentIndex === 0;
        $("nextQBtn").textContent = state.currentIndex === questions.length - 1 ? "Finish ✓" : "Next →";

        renderPalette();
    }

    function renderPalette() {
        const grid = $("paletteGrid");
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
        el.textContent = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
        el.classList.toggle("danger", state.secondsLeft <= 120);
    }

    function triggerCheatViolation(reason) {
        if (!state.examActive) return;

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
        const blocked =
            e.key === "F12" ||
            e.key === "PrintScreen" ||
            ((e.ctrlKey || e.metaKey) && ["c", "v", "x", "u", "p", "s", "a"].includes(e.key.toLowerCase())) ||
            ((e.ctrlKey || e.metaKey) && e.shiftKey && ["i", "j", "c"].includes(e.key.toLowerCase()));
        if (blocked) {
            e.preventDefault();
            triggerCheatViolation("Restricted shortcut press detect hua!");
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
                <h4>Q${idx + 1}. ${q.question}</h4>
                <div class="review-meta" style="color:${color}">
                    <strong>${statusText}</strong> •
                    Your Answer: ${chosen !== undefined ? q.options[chosen] : "Not Attempted"} •
                    Correct: <span style="color:#34d399">${q.options[q.answer]}</span>
                </div>
                ${q.explanation ? `<div class="review-exp">💡 ${q.explanation}</div>` : ""}
            `;
            reviewList.appendChild(item);
        });

        const score = Number((correct * pos - wrong * neg).toFixed(2));
        const attempted = correct + wrong;
        const accuracy = attempted ? Math.round((correct / attempted) * 100) : 0;
        const scorePercent = maxScore > 0 ? Math.max(0, Math.round((score / maxScore) * 100)) : 0;

        state.lastResult = {
            examName: state.selectedExam.name,
            testTitle: state.activeTest.title || state.selectedTestMeta.title,
            score,
            maxScore,
            accuracy,
            scorePercent
        };

        $("resultTitle").textContent = state.lastResult.testTitle;
        $("resultReason").textContent = reason;
        $("resScore").textContent = `${score}/${maxScore}`;
        $("resAccuracy").textContent = `${accuracy}%`;
        $("resCorrect").textContent = correct;
        $("resWrong").textContent = wrong;
        $("resSkipped").textContent = skipped;

        const certBox = $("certClaimBox");
        const meta = state.selectedTestMeta;
        $("certStatusMsg").textContent = "";

        if (meta.certificate) {
            const passReq = Number(meta.passPercent || 60);
            certBox.classList.remove("hidden");

            if (scorePercent >= passReq) {
                $("certClaimTitle").textContent = "🏆 Congratulations! Certificate Unlocked";
                $("certClaimDesc").textContent = `Aapne ${scorePercent}% score kiya hai (Required: ${passReq}%). Apna naam daal kar HD Certificate download karein.`;
                $("certInputWrap").classList.remove("hidden");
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
        $("backToFoldersBtn").addEventListener("click", () => {
            $("testsView").classList.add("hidden");
            $("foldersView").classList.remove("hidden");
        });

        $("closePaidModal").addEventListener("click", () => $("paidModal").classList.add("hidden"));
        $("verifyUnlockBtn").addEventListener("click", verifyUnlockCode);
        $("unlockCodeInput").addEventListener("keydown", (e) => {
            if (e.key === "Enter") verifyUnlockCode();
        });

        $("closeLangModal").addEventListener("click", () => $("langModal").classList.add("hidden"));
        $("closePwaModal").addEventListener("click", () => $("pwaModal").classList.add("hidden"));
        $("closeWarningModal").addEventListener("click", () => $("warningModal").classList.add("hidden"));

        $("installPwaBtn").addEventListener("click", async () => {
            if (!state.deferredInstallPrompt) return;
            state.deferredInstallPrompt.prompt();
            await state.deferredInstallPrompt.userChoice;
            state.deferredInstallPrompt = null;
            $("pwaModal").classList.add("hidden");
        });

        $("agreeCheck").addEventListener("change", (e) => {
            $("startLockedTestBtn").disabled = !e.target.checked;
        });

        $("startLockedTestBtn").addEventListener("click", startLockedExam);

        $("returnFullscreenBtn").addEventListener("click", async () => {
            if (document.documentElement.requestFullscreen) {
                await document.documentElement.requestFullscreen().catch(() => {});
            }
            $("cheatOverlay").classList.add("hidden");
        });

        $("markReviewBtn").addEventListener("click", () => {
            if (state.marked.has(state.currentIndex)) {
                state.marked.delete(state.currentIndex);
            } else {
                state.marked.add(state.currentIndex);
            }
            renderQuestion();
        });

        $("clearOptBtn").addEventListener("click", () => {
            delete state.answers[state.currentIndex];
            renderQuestion();
        });

        $("prevQBtn").addEventListener("click", () => {
            if (state.currentIndex > 0) {
                state.currentIndex--;
                renderQuestion();
            }
        });

        $("nextQBtn").addEventListener("click", () => {
            if (state.currentIndex < state.activeTest.questions.length - 1) {
                state.currentIndex++;
                renderQuestion();
            } else if (confirm("Kya aap test submit karna chahte hain?")) {
                submitExam("Test submitted successfully.");
            }
        });

        $("paletteToggleBtn").addEventListener("click", () => $("paletteDrawer").classList.toggle("hidden"));
        $("closePaletteBtn").addEventListener("click", () => $("paletteDrawer").classList.add("hidden"));

        $("submitExamBtn").addEventListener("click", () => {
            if (confirm("Kya aap test submit karna chahte hain?")) {
                submitExam("Test submitted successfully.");
            }
        });

        $("downloadCertBtn").addEventListener("click", () => {
            const name = $("certNameInput").value.trim();
            if (!name) {
                $("certStatusMsg").textContent = "Please pehle apna poora naam enter karein.";
                return;
            }
            $("certStatusMsg").textContent = "";
            if (window.ExamoraCertificate && state.lastResult) {
                const certId = window.ExamoraCertificate.download({
                    studentName: name,
                    ...state.lastResult
                });
                $("certStatusMsg").style.color = "#34d399";
                $("certStatusMsg").textContent = `✓ Certificate (${certId}) download ho gaya!`;
            }
        });

        $("retakeTestBtn").addEventListener("click", () => openWarningModal());
        $("backToHubBtn").addEventListener("click", () => {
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
            $("folderGrid").innerHTML = `<p class="text-muted">${err.message}</p>`;
        }
        document.dispatchEvent(new CustomEvent("examora:ready"));
    });
})();
