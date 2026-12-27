/* =========================================================
   EXAMORA — Student Test History & Certificates Store
   File: js/history.js
   ========================================================= */

(() => {
    "use strict";

    const USER_KEY = "examora_current_user";
    const HISTORY_PREFIX = "examora_test_history_";

    function readJson(key, fallback) {
        try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
        catch { return fallback; }
    }

    function getCurrentUser() {
        return readJson(USER_KEY, null);
    }

    function getScopeKey() {
        const u = getCurrentUser();
        const id = (u?.email || u?.id || "guest").toLowerCase().trim();
        return HISTORY_PREFIX + id;
    }

    function getHistory() {
        const list = readJson(getScopeKey(), []);
        return Array.isArray(list) ? list : [];
    }

    function saveHistory(list) {
        localStorage.setItem(getScopeKey(), JSON.stringify(list.slice(0, 100)));
    }

    function saveAttempt(entry) {
        const list = getHistory();
        const record = {
            attemptId: "att_" + Date.now(),
            examId: entry.examId || "",
            examName: entry.examName || "Exam",
            testId: entry.testId || "1",
            testTitle: entry.testTitle || "Mock Test",
            score: Number(entry.score || 0),
            maxScore: Number(entry.maxScore || 0),
            accuracy: Number(entry.accuracy || 0),
            scorePercent: Number(entry.scorePercent || 0),
            correct: Number(entry.correct || 0),
            wrong: Number(entry.wrong || 0),
            skipped: Number(entry.skipped || 0),
            certEligible: Boolean(entry.certEligible),
            certId: entry.certId || null,
            studentName: entry.studentName || (getCurrentUser()?.name || ""),
            date: new Date().toISOString()
        };
        list.unshift(record);
        saveHistory(list);
        return record.attemptId;
    }

    function attachCertificate(attemptId, certId, studentName) {
        const list = getHistory();
        const target = attemptId
            ? list.find((x) => x.attemptId === attemptId)
            : list[0];
        if (!target) return;
        target.certId = certId;
        if (studentName) target.studentName = studentName;
        target.certEligible = true;
        saveHistory(list);
    }

    function clearHistory() {
        localStorage.removeItem(getScopeKey());
    }

    function getStats() {
        const list = getHistory();
        const total = list.length;
        if (!total) {
            return { total: 0, avgAccuracy: 0, bestPercent: 0, certCount: 0 };
        }
        const avgAccuracy = Math.round(list.reduce((s, x) => s + (x.accuracy || 0), 0) / total);
        const bestPercent = Math.max(...list.map((x) => x.scorePercent || 0));
        const certCount = list.filter((x) => x.certEligible || x.certId).length;
        return { total, avgAccuracy, bestPercent, certCount };
    }

    window.ExamoraHistory = {
        getCurrentUser,
        getHistory,
        saveAttempt,
        attachCertificate,
        clearHistory,
        getStats
    };
})();
