/* =========================================================
   EXAMORA — Menu Component JavaScript (Upgraded)
   File: js/menu.js
   ========================================================= */

function initializeMenu() {
    const menuToggle = document.getElementById("menuToggle");
    const menuDropdown = document.getElementById("menuDropdown");
    const headerMenuBtn = document.querySelector(".menu-btn");

    if (!menuDropdown || (!menuToggle && !headerMenuBtn)) {
        return;
    }

    // Prevent duplicate listeners if called more than once
    if (menuDropdown.dataset.initialized === "true") {
        return;
    }
    menuDropdown.dataset.initialized = "true";

    const triggers = [menuToggle, headerMenuBtn].filter(Boolean);

    function setExpanded(isOpen) {
        if (isOpen) {
            menuDropdown.removeAttribute("hidden");
        } else {
            menuDropdown.setAttribute("hidden", "");
        }

        triggers.forEach((btn) => {
            btn.setAttribute("aria-expanded", String(isOpen));
        });
    }

    function toggleMenu(event) {
        event.stopPropagation();
        const isOpen = !menuDropdown.hasAttribute("hidden");
        setExpanded(!isOpen);
    }

    // Toggle from either #menuToggle or header .menu-btn
    triggers.forEach((btn) => {
        btn.addEventListener("click", toggleMenu);
    });

    // Close when clicking a menu link
    menuDropdown.addEventListener("click", (event) => {
        if (event.target.closest("a")) {
            setExpanded(false);
        }
    });

    // Close on outside click
    document.addEventListener("click", (event) => {
        const clickedTrigger = triggers.some((btn) => btn.contains(event.target));
        if (!menuDropdown.contains(event.target) && !clickedTrigger) {
            if (!menuDropdown.hasAttribute("hidden")) {
                setExpanded(false);
            }
        }
    });

    // Close with Escape key (only when open)
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !menuDropdown.hasAttribute("hidden")) {
            setExpanded(false);
            (menuToggle || headerMenuBtn)?.focus();
        }
    });
}

// Expose globally for js/app.js
window.initializeMenu = initializeMenu;

// Auto-init if menu is already in static HTML
document.addEventListener("DOMContentLoaded", initializeMenu);
