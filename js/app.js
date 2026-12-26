/* =========================================================
   EXAMORA — Main Application JavaScript (Upgraded)
   File: js/app.js
   ========================================================= */

(() => {
    "use strict";

    // In-memory cache for JSON tests & components
    const jsonCache = new Map();

    /* =========================
       COMPONENT LOADER
    ========================= */
    async function loadComponent(elementId, componentPath) {
        const element = document.getElementById(elementId);

        if (!element) {
            console.warn(`[Examora] Container not found: #${elementId}`);
            return false;
        }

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
       JSON LOADER (For /test/.../1.json)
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
       LOAD ALL COMPONENTS IN PARALLEL
    ========================= */
    async function loadComponents() {
        const components = [
            ["header", "components/header.html"],
            ["menu", "components/menu.html"],
            ["hero", "components/hero.html"],
            ["category", "components/category.html"],
            ["tests", "components/test.html"],
            ["footer", "components/footer.html"]
        ];

        const results = await Promise.all(
            components.map(([id, path]) => loadComponent(id, path))
        );

        const menuLoaded = results[1];

        // Initialize Menu safely after menu.html is mounted
        if (menuLoaded && typeof window.initializeMenu === "function") {
            window.initializeMenu();
        }

        // Notify other scripts (e.g. test/category JSON loaders) that DOM is ready
        document.dispatchEvent(new CustomEvent("examora:ready"));
    }

    // Expose clean global helpers without polluting window
    window.loadComponent = loadComponent;
    window.Examora = {
        loadComponent,
        fetchJSON,
        clearCache: () => jsonCache.clear()
    };

    /* =========================
       START APPLICATION
    ========================= */
    document.addEventListener("DOMContentLoaded", loadComponents);
})();
