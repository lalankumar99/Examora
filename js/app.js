/* =========================================================
   EXAMORA — Main Application JavaScript (Full Auto-Sync)
   File: js/app.js
   ========================================================= */

(() => {
    "use strict";

    const jsonCache = new Map();

    async function loadComponent(elementId, componentPath) {
        const element = document.getElementById(elementId);
        if (!element) return false;

        try {
            const response = await fetch(componentPath);
            if (!response.ok) throw new Error(`HTTP ${response.status} on ${componentPath}`);
            element.innerHTML = await response.text();
            return true;
        } catch (error) {
            console.error(`[Examora] Component failed (${componentPath}):`, error);
            return false;
        }
    }

    async function fetchJSON(path, { useCache = true } = {}) {
        if (useCache && jsonCache.has(path)) return jsonCache.get(path);
        const response = await fetch(path);
        if (!response.ok) throw new Error(`HTTP ${response.status} on ${path}`);
        const data = await response.json();
        if (useCache) jsonCache.set(path, data);
        return data;
    }

    // Auto-read real questionsCount & durationMinutes from actual test JSON
    async function syncTestFromJSON(examId, test) {
        const lang = (test.languages && test.languages[0]) || "hindi";
        const path = `/data/test/${examId}/${lang}/${test.id}.json`;
        try {
            const data = await fetchJSON(path);
            return {
                ...test,
                title: data.title || test.title,
                questionsCount: Array.isArray(data.questions) ? data.questions.length : test.questionsCount,
                durationMinutes: data.durationMinutes ?? test.durationMinutes,
                marksPerQuestion: data.marksPerQuestion ?? test.marksPerQuestion,
                negativeMarks: data.negativeMarks ?? test.negativeMarks
            };
        } catch {
            return test; // Fallback cleanly if JSON not uploaded yet
        }
    }

    async function hydrateHomeFromCatalog() {
        const categoryGrid = document.getElementById("categoryGrid");
        const testGrid = document.getElementById("testGrid");
        if (!categoryGrid && !testGrid) return;

        try {
            const catalog = await fetchJSON("/data/test/catalog.json");
            const exams = catalog.exams || [];

            if (categoryGrid) {
                const cardsHTML = exams.map((exam) => `
                    <a href="/tests/tests.html?exam=${encodeURIComponent(exam.id)}" class="category-card" data-category="${exam.id}">
                        <div class="category-top">
                            <span class="category-icon" aria-hidden="true">${exam.icon || "📁"}</span>
                            <span class="category-arrow" aria-hidden="true">↗</span>
                        </div>
                        <h3>${exam.name}</h3>
                        <p>${exam.subtitle || `${(exam.tests || []).length} Tests`}</p>
                    </a>
                `).join("");

                categoryGrid.innerHTML = cardsHTML + `
                    <a href="/tests/tests.html" class="category-card" data-category="all">
                        <div class="category-top">
                            <span class="category-icon" aria-hidden="true">🎯</span>
                            <span class="category-arrow" aria-hidden="true">↗</span>
                        </div>
                        <h3>All Exams</h3>
                        <p>Explore All ${exams.length} Categories</p>
                    </a>
                `;
            }

            if (testGrid) {
                const flatTests = [];
                exams.forEach((exam) => {
                    (exam.tests || []).forEach((test) => flatTests.push({ exam, test }));
                });

                const topSix = flatTests.slice(0, 6);
                const syncedTests = await Promise.all(
                    topSix.map(async ({ exam, test }) => ({
                        exam,
                        test: await syncTestFromJSON(exam.id, test)
                    }))
                );

                testGrid.innerHTML = syncedTests.map(({ exam, test }) => {
                    const statusLabel = test.isPaid
                        ? `₹${test.price || 49} Paid${test.certificate ? " • 🏆" : ""}`
                        : `Free${test.certificate ? " • 🏆" : ""}`;

                    return `
                        <article class="test-card" data-category="${exam.id}">
                            <div class="test-card-header">
                                <span class="test-category">${exam.name}</span>
                                <span class="test-status">${statusLabel}</span>
                            </div>
                            <div class="test-card-body">
                                <h3>${test.title}</h3>
                                <p>${test.description || ""}</p>
                                <div class="test-info">
                                    <span>
                                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                            <polyline points="14 2 14 8 20 8" />
                                            <line x1="9" y1="13" x2="15" y2="13" />
                                            <line x1="9" y1="17" x2="13" y2="17" />
                                        </svg>
                                        ${test.questionsCount} Questions
                                    </span>
                                    <span>
                                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                            <circle cx="12" cy="12" r="10" />
                                            <polyline points="12 6 12 12 16 14" />
                                        </svg>
                                        ${test.durationMinutes} Minutes
                                    </span>
                                </div>
                            </div>
                            <div class="test-card-footer">
                                <a href="/tests/tests.html?exam=${encodeURIComponent(exam.id)}">
                                    <span>Start Test</span>
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                        <line x1="5" y1="12" x2="19" y2="12" />
                                        <polyline points="12 5 19 12 12 19" />
                                    </svg>
                                </a>
                            </div>
                        </article>
                    `;
                }).join("");
            }
        } catch (error) {
            console.error("[Examora] Catalog load failed:", error);
        }
    }

    async function loadComponents() {
        const components = [
            ["header", "/components/header.html"],
            ["menu", "/components/menu.html"],
            ["hero", "/components/hero.html"],
            ["category", "/components/category.html"],
            ["tests", "/components/test.html"],
            ["footer", "/components/footer.html"]
        ];

        await Promise.all(components.map(([id, path]) => loadComponent(id, path)));
        await hydrateHomeFromCatalog();
        document.dispatchEvent(new CustomEvent("examora:ready"));
    }

    window.loadComponent = loadComponent;
    window.Examora = { loadComponent, fetchJSON, clearCache: () => jsonCache.clear() };

    document.addEventListener("DOMContentLoaded", loadComponents);
})();
