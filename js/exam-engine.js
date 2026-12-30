(() => {
    "use strict";

    const Core = window.ExamoraCore;
    if (!Core) return;

    const {
        $,
        on,
        escHtml,
        prepareDynamicQuestions,
        isInstalledPWA,
        getCurrentUserName,
        isTestUnlocked,
        markTestUnlocked,
        updateUrlExam,
        mountLayout,
        fetchJsonSafe,
        syncTestFromJSON,
        discoverExtraTests
    } = Core;

    const MAX_WARNINGS = 3;
    const VIOLATION_COOLDOWN_MS = 1500;
    const OPTION_KEYS = ["A", "B", "C", "D", "E"];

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

    function handleAnswerSelect(optIdx) {
        state.answers[state.currentIndex] = optIdx;
        renderQuestion(false);
        if (window.ExamoraVoice) {
            window.ExamoraVoice.onOptionSelected({
                lang: state.selectedLang || "hindi",
                isLast: state.currentIndex === state.activeTest.questions.length - 1
            });
        }
    }

    async function startLockedExam() {
        const examId = state.selectedExam.id;
        const lang = state.selectedLang;
        const testId = state.selectedTestMeta.id;
        const jsonPath = `/data/test/${examId}/${lang}/${testId}.json`;

        if (window.ExamoraProgress) ExamoraProgress.start();
        if (window.ExamoraVoice) {
            window.ExamoraVoice.unlock();
        }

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

            if (window.ExamoraVoice && window.ExamoraVoice.configure) {
                window.ExamoraVoice.configure(state.activeTest);
            }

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

            renderQuestion(true);
            startTimer();
        } catch (err) {
            alert(err.message);
        } finally {
            if (window.ExamoraProgress) ExamoraProgress.complete();
        }
    }

    function renderQuestion(shouldSpeak = false) {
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
            btn.addEventListener("click", () => handleAnswerSelect(idx));
            list.appendChild(btn);
        });

        $("prevQBtn").disabled = state.currentIndex === 0;
        $("nextQBtn").textContent = state.currentIndex === questions.length - 1 ? "Finish ✓" : "Next →";

        const arenaBody = $("examArena");
        if (arenaBody) arenaBody.scrollTop = 0;

        renderPalette();

        if (shouldSpeak && window.ExamoraVoice) {
            window.ExamoraVoice.speakQuestion({
                questionObj: q,
                index: state.currentIndex,
                lang: state.selectedLang || "hindi"
            });
        }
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
                renderQuestion(true);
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

        if (window.ExamoraVoice) window.ExamoraVoice.stop();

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
            renderQuestion(true);
        } else if (e.key === "ArrowLeft" && state.currentIndex > 0) {
            state.currentIndex--;
            renderQuestion(true);
        } else if (keyLower === "m") {
            if (state.marked.has(state.currentIndex)) {
                state.marked.delete(state.currentIndex);
            } else {
                state.marked.add(state.currentIndex);
            }
            renderQuestion(false);
        } else if (/^[1-5]$/.test(e.key)) {
            const idx = Number(e.key) - 1;
            const opts = state.activeTest.questions[state.currentIndex]?.options || [];
            if (idx < opts.length) {
                handleAnswerSelect(idx);
            }
        }
    });

    function submitExam(reason = "") {
        if (!state.examActive) return;
        state.examActive = false;
        clearInterval(state.timerId);
        document.body.style.overflow = "";

        if (window.ExamoraVoice) window.ExamoraVoice.stop();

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
            renderQuestion(false);
        });

        on("clearOptBtn", "click", () => {
            delete state.answers[state.currentIndex];
            renderQuestion(false);
        });

        on("prevQBtn", "click", () => {
            if (state.currentIndex > 0) {
                state.currentIndex--;
                renderQuestion(true);
            }
        });

        on("nextQBtn", "click", () => {
            if (state.currentIndex < state.activeTest.questions.length - 1) {
                state.currentIndex++;
                renderQuestion(true);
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
