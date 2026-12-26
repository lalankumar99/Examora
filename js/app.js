/* =========================================================
   EXAMORA — Main Application JavaScript (Auto JSON Powered)
   File: js/app.js
   ========================================================= */

(() => {
    "use strict";

    const jsonCache = new Map();

    /* =========================
       COMPONENT LOADER
    ========================= */
    async function loadComponent(elementId, componentPath) {
        const element = document.getElementById(elementId);
        if (!element) return false;

        try {
            const response = await fetch(componentPath);
            if (!response.ok) {
                throw new Error(`HTTP ${response.status} while loading ${componentPath}`);
            }
            element.innerHTML = await response.text();
            return true;
        } catch (error) {
            console.error(`[Examora] Component load failed (${componentPath}):`, error);
            return false;
        }
    }

    /* =========================
       JSON LOADER WITH CACHE
    ========================= */
    async function fetchJSON(path, { useCache = true } = {}) {
        if (useCache && jsonCache.has(path)) {
            return jsonCache.get(path);
        }

        const response = await fetch(path);
        if (!response.ok) {
            throw new Error(`Unable to load JSON: ${path} (HTTP ${response.status})`);
        }

        const data = await response.json();
        if (useCache) {
            jsonCache.set(path, data);
        }
        return data;
    }

    /* =========================
       AUTO-RENDER HOME FROM CATALOG.JSON
    ========================= */
    async function hydrateHomeFromCatalog() {
        const categoryGrid = document.getElementById("categoryGrid");
        const testGrid = document.getElementById("testGrid");
        if (!categoryGrid && !testGrid) return;

        try {
            const catalog = await fetchJSON("/data/test/catalog.json");
            const exams = catalog.exams || [];

            // 1. Auto-render ALL Exam Categories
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

            // 2. Auto-render Latest Practice Tests (top 6)
            if (testGrid) {
                const allTests = [];
                exams.forEach((exam) => {
                    (exam.tests || []).forEach((test) => {
                        allTests.push({ exam, test });
                    });
                });

                if (allTests.length === 0) {
                    testGrid.innerHTML = `<p class="text-muted text-center">No tests available right now.</p>`;
                    return;
                }

                testGrid.innerHTML = allTests.slice(0, 6).map(({ exam, test }) => {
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
            if (testGrid) {
                testGrid.innerHTML = `<p class="text-muted text-center">Tests load karne me samasya aayi. Please refresh karein.</p>`;
            }
        }
    }

    /* =========================
       LOAD ALL COMPONENTS IN PARALLEL
    ========================= */
    async function loadComponents() {
        const components = [
            ["header", "/components/header.html"],
            ["menu", "/components/menu.html"],
            ["hero", "/components/hero.html"],
            ["category", "/components/category.html"],
            ["tests", "/components/test.html"],
            ["footer", "/components/footer.html"]
        ];

        const results = await Promise.all(
            components.map(([id, path]) => loadComponent(id, path))
        );

        const menuLoaded = results[1];
        if (menuLoaded && typeof window.initializeMenu === "function") {
            window.initializeMenu();
        }

        await hydrateHomeFromCatalog();
        document.dispatchEvent(new CustomEvent("examora:ready"));
    }

    window.loadComponent = loadComponent;
    window.Examora = {
        loadComponent,
        fetchJSON,
        clearCache: () => jsonCache.clear()
    };

    document.addEventListener("DOMContentLoaded", loadComponents);
})();
