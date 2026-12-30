(() => {
    "use strict";

    const MAX_AUTO_SCAN = 50;
    const UNLOCK_STORAGE_KEY = "examora_unlocked_tests";
    const CURRENT_USER_KEY = "examora_current_user";
    const SEEN_QS_PREFIX = "examora_seen_qs_";
    const KEEP_OPTION_ORDER_RE = /all of the above|none of these|none of the above|both\s|उपर्युक्त|उपरोक्त सभी|इनमें से कोई नहीं|ये सभी|दोनों/i;

    const jsonCache = new Map();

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

    function getUnlockedSet() {
        try {
            return new Set(JSON.parse(localStorage.getItem(UNLOCK_STORAGE_KEY) || "[]"));
        } catch {
            return new Set();
        }
    }

    function isTestUnlocked(examId, testMeta) {
        if (!testMeta?.isPaid) return true;
        return getUnlockedSet().has(`${examId}:${testMeta.id}`);
    }

    function markTestUnlocked(examId, testId) {
        const set = getUnlockedSet();
        set.add(`${examId}:${testId}`);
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

    window.ExamoraCore = {
        $,
        on,
        escHtml,
        prepareDynamicQuestions,
        getDisplayQuestionCount,
        isInstalledPWA,
        getCurrentUserName,
        isTestUnlocked,
        markTestUnlocked,
        updateUrlExam,
        mountLayout,
        fetchJsonSafe,
        syncTestFromJSON,
        discoverExtraTests
    };
})();
