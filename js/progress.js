/* =========================================================
   EXAMORA — Page Loading Progress Controller (Upgraded)
   File: js/progress.js
   ========================================================= */

const ExamoraProgress = (() => {
    let progressElement = null;
    let progressBar = null;
    let progressValue = 0;
    let progressTimer = null;
    let resetTimer = null;

    function init() {
        progressElement = document.getElementById("pageProgress");
        if (!progressElement) return false;

        progressBar = progressElement.querySelector(".page-progress-bar");
        return Boolean(progressBar);
    }

    function applyWidth(value) {
        progressValue = Math.min(100, Math.max(0, value));
        progressBar.style.width = `${progressValue}%`;
        progressElement.setAttribute("aria-valuenow", String(Math.round(progressValue)));
    }

    function start() {
        if (!progressElement || !progressBar) {
            if (!init()) return;
        }

        clearInterval(progressTimer);
        clearTimeout(resetTimer);

        progressElement.classList.remove("complete");
        progressElement.classList.add("loading");
        progressElement.setAttribute("aria-hidden", "false");

        applyWidth(12);

        progressTimer = setInterval(() => {
            if (progressValue >= 88) {
                clearInterval(progressTimer);
                return;
            }
            const remaining = 88 - progressValue;
            const increment = Math.max(0.6, remaining * 0.09);
            applyWidth(progressValue + increment);
        }, 160);
    }

    function set(value) {
        if (!progressElement || !progressBar) {
            if (!init()) return;
        }

        clearTimeout(resetTimer);
        progressElement.classList.add("loading");
        progressElement.classList.remove("complete");
        progressElement.setAttribute("aria-hidden", "false");
        applyWidth(value);
    }

    function complete() {
        if (!progressElement || !progressBar) {
            if (!init()) return;
        }

        clearInterval(progressTimer);
        clearTimeout(resetTimer);

        applyWidth(100);
        progressElement.classList.remove("loading");
        progressElement.classList.add("complete");

        resetTimer = setTimeout(() => {
            applyWidth(0);
            progressElement.classList.remove("complete");
            progressElement.setAttribute("aria-hidden", "true");
        }, 420);
    }

    function bindNavigationLinks() {
        document.addEventListener("click", (event) => {
            const link = event.target.closest("a[href]");
            if (!link) return;

            const href = link.getAttribute("href");
            if (
                !href ||
                href.startsWith("#") ||
                href.startsWith("javascript:") ||
                link.target === "_blank" ||
                link.hasAttribute("download") ||
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey
            ) {
                return;
            }

            start();
        });
    }

    function autoLoad() {
        if (!init()) return;

        if (document.readyState === "complete") {
            start();
            setTimeout(complete, 180);
        } else {
            start();
            window.addEventListener("load", complete, { once: true });
        }

        // Also complete smoothly if Examora components finish after load
        document.addEventListener("examora:ready", complete, { once: true });
        bindNavigationLinks();
    }

    return { init, start, set, complete, autoLoad };
})();

window.ExamoraProgress = ExamoraProgress;
document.addEventListener("DOMContentLoaded", ExamoraProgress.autoLoad);
