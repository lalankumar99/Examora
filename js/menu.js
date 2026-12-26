/* =========================================================
   EXAMORA — Bulletproof Menu Controller (Event Delegation)
   File: js/menu.js
   ========================================================= */

(() => {
    "use strict";

    if (window.__examoraMenuBound) return;
    window.__examoraMenuBound = true;

    function closeMenu() {
        const dropdown = document.getElementById("menuDropdown");
        if (!dropdown || dropdown.hasAttribute("hidden")) return;

        dropdown.setAttribute("hidden", "");
        document.querySelectorAll(".menu-btn, #menuToggle").forEach((btn) => {
            btn.setAttribute("aria-expanded", "false");
        });
    }

    document.addEventListener("click", (event) => {
        const dropdown = document.getElementById("menuDropdown");
        if (!dropdown) return;

        const trigger = event.target.closest(".menu-btn, #menuToggle");

        if (trigger) {
            event.preventDefault();
            event.stopPropagation();

            const isOpen = !dropdown.hasAttribute("hidden");
            if (isOpen) {
                closeMenu();
            } else {
                dropdown.removeAttribute("hidden");
                document.querySelectorAll(".menu-btn, #menuToggle").forEach((btn) => {
                    btn.setAttribute("aria-expanded", "true");
                });
            }
            return;
        }

        if (!dropdown.hasAttribute("hidden")) {
            if (event.target.closest("#menuDropdown a") || !dropdown.contains(event.target)) {
                closeMenu();
            }
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeMenu();
        }
    });

    window.initializeMenu = () => {};
})();
