/* =========================================================
   EXAMORA — Biometric Fingerprint + Device-Locked Promo Vault
   File: js/promo-builder.js
   ========================================================= */

(function () {
    /* =======================================================
       SECURITY CONFIG
       =======================================================
       1. LOCKED_DEVICE_ID:
          Pehli baar "" (blank) chhodein. Apne phone par khol kar
          Fingerprint bind karein, phir "Copy Device Lock ID" karke
          yahan paste kar dein. Uske baad kisi aur phone/laptop par
          ye page kabhi nahi khulega!
    */
    const LOCKED_DEVICE_ID = "e1addeb8c18f34d5bcb52f716488e78c0b671db54c8e0b23ea3d054e1770dabd";

    /* 2. ADMIN_PIN_HASH:
          Default Master PIN = "2026"
          Unlock hone ke baad "Device Lock" -> "Generate Hash" se
          apna secret PIN hash bana kar yahan paste kar dein.
    */
    const ADMIN_PIN_HASH = "25615e11445b4ccfd45ecb3a1bb9efc211e6b8618e8699ab9cab6845c4dada6e";

    /* 3. SECRET_PEPPER:
          Ye EXACT wahi hona chahiye jo js/promo-validator.js me hai!
    */
    const SECRET_PEPPER = "EXM#2026!BIHAR_SECURE_SIGN_91";

    const EPOCH_MIN = Math.floor(Date.UTC(2025, 0, 1, 0, 0, 0) / 60000);
    const STORAGE_CODES = "examora_promo_builder_v2";
    const STORAGE_LOCKOUT = "examora_admin_lockout";
    const STORAGE_BIO_CRED = "examora_owner_bio_cred_v1";
    const MAX_PIN_ATTEMPTS = 3;
    const LOCKOUT_MS = 15 * 60 * 1000;
    const IDLE_AUTOLOCK_MS = 10 * 60 * 1000;

    /* Light Anti-Inspect Deterrent */
    document.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("keydown", (e) => {
        const k = e.key.toLowerCase();
        if (k === "f12" || ((e.ctrlKey || e.metaKey) && (k === "u" || (e.shiftKey && (k === "i" || k === "j" || k === "c"))))) {
            e.preventDefault();
        }
    });

    /* Pure JS SHA-256 (Works everywhere: Vercel HTTPS + local preview) */
    function sha256(ascii) {
        function rightRotate(v, amt) { return (v >>> amt) | (v << (32 - amt)); }
        const maxWord = Math.pow(2, 32);
        let result = "";
        const words = [];
        const asciiBitLength = ascii.length * 8;
        let hash = sha256.h = sha256.h || [];
        const k = sha256.k = sha256.k || [];
        let primeCounter = k.length;
        const isComposite = {};
        for (let candidate = 2; primeCounter < 64; candidate++) {
            if (!isComposite[candidate]) {
                for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
                hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
                k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
            }
        }
        ascii += "\x80";
        while (ascii.length % 64 - 56) ascii += "\x00";
        for (let i = 0; i < ascii.length; i++) {
            const j = ascii.charCodeAt(i);
            if (j >> 8) return "";
            words[i >> 2] |= j << ((3 - i) % 4) * 8;
        }
        words[words.length] = ((asciiBitLength / maxWord) | 0);
        words[words.length] = (asciiBitLength);
        let h = hash.slice(0, 8);
        for (let j = 0; j < words.length;) {
            const w = words.slice(j, j += 16);
            const oldHash = h.slice(0);
            for (let i = 0; i < 64; i++) {
                const w15 = w[i - 15], w2 = w[i - 2];
                const a = h[0], e = h[4];
                const temp1 = h[7]
                    + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
                    + ((e & h[5]) ^ ((~e) & h[6]))
                    + k[i]
                    + (w[i] = (i < 16) ? w[i] : (
                        w[i - 16]
                        + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
                        + w[i - 7]
                        + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
                    ) | 0);
                const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
                    + ((a & h[1]) ^ (a & h[2]) ^ (h[1] & h[2]));
                h = [(temp1 + temp2) | 0].concat(h);
                h[4] = (h[4] + temp1) | 0;
                h.pop();
            }
            for (let i = 0; i < 8; i++) h[i] = (h[i] + oldHash[i]) | 0;
        }
        for (let i = 0; i < 8; i++) {
            for (let j = 3; j + 1; j--) {
                const b = (h[i] >> (j * 8)) & 255;
                result += ((b < 16) ? "0" : "") + b.toString(16);
            }
        }
        return result;
    }

    /* Stable Hardware/Browser Fingerprint (Orientation-Safe) */
    function getDeviceLockId() {
        const w = Math.min(screen.width || 0, screen.height || 0);
        const h = Math.max(screen.width || 0, screen.height || 0);
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "IST";
        const raw = [
            navigator.userAgent || "",
            navigator.platform || "",
            `${w}x${h}`,
            String(Math.round((window.devicePixelRatio || 1) * 10)),
            String(navigator.hardwareConcurrency || 0),
            tz,
            navigator.language || ""
        ].join("|");
        return sha256("DEV|" + raw + "|" + SECRET_PEPPER);
    }

    const CURRENT_DEVICE_ID = getDeviceLockId();

    /* Base64 <-> ArrayBuffer helpers for WebAuthn Biometrics */
    function bufToB64(buf) {
        const bytes = new Uint8Array(buf);
        let bin = "";
        bytes.forEach((b) => { bin += String.fromCharCode(b); });
        return btoa(bin);
    }

    function b64ToBuf(b64) {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes.buffer;
    }

    async function isBiometricAvailable() {
        try {
            if (!window.PublicKeyCredential || !navigator.credentials) return false;
            if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== "function") return false;
            return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
        } catch {
            return false;
        }
    }

    async function registerDeviceFingerprint() {
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const cred = await navigator.credentials.create({
            publicKey: {
                challenge,
                rp: { name: "Examora Admin Vault" },
                user: {
                    id: new TextEncoder().encode("examora-owner-device"),
                    name: "owner@examora",
                    displayName: "Examora Owner"
                },
                pubKeyCredParams: [
                    { type: "public-key", alg: -7 },
                    { type: "public-key", alg: -257 }
                ],
                authenticatorSelection: {
                    authenticatorAttachment: "platform",
                    userVerification: "required"
                },
                timeout: 60000
            }
        });
        if (!cred || !cred.rawId) throw new Error("Fingerprint registration cancelled");
        localStorage.setItem(STORAGE_BIO_CRED, bufToB64(cred.rawId));
        return true;
    }

    async function verifyDeviceFingerprint() {
        const savedId = localStorage.getItem(STORAGE_BIO_CRED);
        if (!savedId) throw new Error("No fingerprint registered on this device");
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const assertion = await navigator.credentials.get({
            publicKey: {
                challenge,
                allowCredentials: [{
                    id: b64ToBuf(savedId),
                    type: "public-key",
                    transports: ["internal"]
                }],
                userVerification: "required",
                timeout: 60000
            }
        });
        return Boolean(assertion);
    }

    /* DOM Refs */
    const deniedScreen = document.getElementById("deniedScreen");
    const authScreen = document.getElementById("authScreen");
    const appScreen = document.getElementById("appScreen");
    const bioUnlockBox = document.getElementById("bioUnlockBox");
    const pinBox = document.getElementById("pinBox");
    const gateBadge = document.getElementById("gateBadge");
    const gateTitle = document.getElementById("gateTitle");
    const gateSubtitle = document.getElementById("gateSubtitle");
    const pinInput = document.getElementById("pinInput");
    const pinSubmitBtn = document.getElementById("pinSubmitBtn");
    const backToBioBtn = document.getElementById("backToBioBtn");
    const authError = document.getElementById("authError");
    const toastEl = document.getElementById("toast");

    let idleTimer = null;

    function showToast(msg) {
        toastEl.textContent = msg;
        toastEl.classList.add("show");
        setTimeout(() => toastEl.classList.remove("show"), 2200);
    }

    function copyText(text, label = "Copied!") {
        navigator.clipboard.writeText(text)
            .then(() => showToast(label))
            .catch(() => {
                const ta = document.createElement("textarea");
                ta.value = text;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand("copy");
                ta.remove();
                showToast(label);
            });
    }

    function getLockState() {
        try { return JSON.parse(localStorage.getItem(STORAGE_LOCKOUT)) || { tries: 0, until: 0 }; }
        catch { return { tries: 0, until: 0 }; }
    }

    function isLockedOut() {
        const st = getLockState();
        if (st.until && Date.now() < st.until) {
            const mins = Math.ceil((st.until - Date.now()) / 60000);
            authError.textContent = `3 galat attempts! ${mins} minute baad try karein.`;
            pinSubmitBtn.disabled = true;
            return true;
        }
        pinSubmitBtn.disabled = false;
        return false;
    }

    function resetIdleTimer() {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
            lockVault();
            showToast("Inactivity ki wajah se Vault lock ho gaya");
        }, IDLE_AUTOLOCK_MS);
    }

    function openVault() {
        authScreen.classList.add("hidden");
        appScreen.classList.remove("hidden");
        document.getElementById("myDeviceHash").textContent = CURRENT_DEVICE_ID;

        const hasBio = Boolean(localStorage.getItem(STORAGE_BIO_CRED));
        const isHardLocked = Boolean(LOCKED_DEVICE_ID.trim());
        document.getElementById("securityStatusText").innerHTML =
            `Fingerprint: <b>${hasBio ? "Active (Registered)" : "Not Registered"}</b> • ` +
            `Hard Device Lock: <b>${isHardLocked ? "ON (Other devices blocked)" : "OFF (Neeche ka ID paste karein)"}</b>`;

        if (!isHardLocked) {
            document.getElementById("securityPanel").classList.remove("hidden");
        }

        renderCodes();
        resetIdleTimer();
    }

    async function lockVault() {
        clearTimeout(idleTimer);
        appScreen.classList.add("hidden");
        pinInput.value = "";
        authError.textContent = "";
        await initGate();
    }

    /* Main Entry Gate */
    async function initGate() {
        const lockedId = LOCKED_DEVICE_ID.trim();
        if (lockedId && CURRENT_DEVICE_ID !== lockedId) {
            authScreen.classList.add("hidden");
            appScreen.classList.add("hidden");
            deniedScreen.classList.remove("hidden");
            return;
        }

        authScreen.classList.remove("hidden");
        const bioSupported = await isBiometricAvailable();
        const hasBioCred = Boolean(localStorage.getItem(STORAGE_BIO_CRED));

        if (bioSupported && hasBioCred) {
            // Returning Owner Device -> Fingerprint Unlock
            gateBadge.textContent = lockedId ? "Owner Device Verified" : "Fingerprint Ready";
            gateBadge.className = "badge badge-green";
            gateTitle.textContent = "Fingerprint Unlock";
            gateSubtitle.textContent = "Apne phone ka fingerprint touch karke Vault kholein.";
            bioUnlockBox.classList.remove("hidden");
            pinBox.classList.add("hidden");
            backToBioBtn.classList.remove("hidden");
        } else {
            // First-Time Setup on Owner Device (or HTTP local preview)
            gateBadge.textContent = bioSupported ? "First-Time Fingerprint Bind" : "Master PIN Lock";
            gateBadge.className = "badge badge-warn";
            gateTitle.textContent = bioSupported ? "Connect Your Device" : "Examora Admin Lock";
            gateSubtitle.textContent = bioSupported
                ? "Master PIN daalein — uske baad aapke phone ka Fingerprint is Vault se bind ho jayega."
                : "Master PIN daal kar unlock karein (Fingerprint Vercel HTTPS par active hota hai).";
            pinSubmitBtn.textContent = bioSupported ? "Verify PIN & Register Fingerprint" : "Unlock Vault";
            bioUnlockBox.classList.add("hidden");
            pinBox.classList.remove("hidden");
            backToBioBtn.classList.add("hidden");
            isLockedOut();
        }
    }

    /* Biometric Unlock Button */
    document.getElementById("bioUnlockBtn").addEventListener("click", async () => {
        authError.textContent = "";
        try {
            const ok = await verifyDeviceFingerprint();
            if (ok) openVault();
        } catch (err) {
            authError.textContent = "Fingerprint verify nahi hua. Dobara try karein ya PIN use karein.";
        }
    });

    document.getElementById("showPinFallbackBtn").addEventListener("click", () => {
        bioUnlockBox.classList.add("hidden");
        pinBox.classList.remove("hidden");
        pinSubmitBtn.textContent = "Unlock with PIN";
        authError.textContent = "";
        isLockedOut();
    });

    backToBioBtn.addEventListener("click", () => {
        pinBox.classList.add("hidden");
        bioUnlockBox.classList.remove("hidden");
        authError.textContent = "";
    });

    /* PIN Verify + Auto-Bind Fingerprint on First Connect */
    async function handlePinSubmit() {
        if (isLockedOut()) return;
        const entered = pinInput.value.trim();
        if (!entered) {
            authError.textContent = "Master PIN daalein.";
            return;
        }

        const saltedHash = sha256("PIN|" + entered + "|" + SECRET_PEPPER);
        const rawHash = sha256(entered);

        if (saltedHash !== ADMIN_PIN_HASH && rawHash !== ADMIN_PIN_HASH) {
            const st = getLockState();
            st.tries = (st.tries || 0) + 1;
            if (st.tries >= MAX_PIN_ATTEMPTS) {
                st.until = Date.now() + LOCKOUT_MS;
                st.tries = 0;
                authError.textContent = "3 galat PIN! 15 minutes ke liye locked.";
            } else {
                authError.textContent = `Galat PIN! (${MAX_PIN_ATTEMPTS - st.tries} attempts bache hain)`;
            }
            localStorage.setItem(STORAGE_LOCKOUT, JSON.stringify(st));
            isLockedOut();
            return;
        }

        localStorage.removeItem(STORAGE_LOCKOUT);
        authError.textContent = "";

        // If first time & phone supports Fingerprint, bind immediately!
        const bioSupported = await isBiometricAvailable();
        const hasBioCred = Boolean(localStorage.getItem(STORAGE_BIO_CRED));
        if (bioSupported && !hasBioCred) {
            try {
                await registerDeviceFingerprint();
                showToast("Fingerprint successfully bound to this device!");
            } catch {
                showToast("PIN verified (Fingerprint baad me Device Lock se bind kar sakte hain)");
            }
        }

        openVault();
    }

    pinSubmitBtn.addEventListener("click", handlePinSubmit);
    pinInput.addEventListener("keydown", (e) => { if (e.key === "Enter") handlePinSubmit(); });

    /* Security Panel Controls */
    document.getElementById("lockNowBtn").addEventListener("click", lockVault);
    document.getElementById("toggleSecurityBtn").addEventListener("click", () => {
        document.getElementById("securityPanel").classList.toggle("hidden");
    });

    document.getElementById("copyDeviceHashBtn").addEventListener("click", () => {
        copyText(CURRENT_DEVICE_ID, "Device Lock ID Copied!");
    });

    document.getElementById("rebindBioBtn").addEventListener("click", async () => {
        const bioSupported = await isBiometricAvailable();
        if (!bioSupported) {
            showToast("Fingerprint sirf HTTPS (Vercel) + supported phone par chalta hai");
            return;
        }
        try {
            await registerDeviceFingerprint();
            showToast("Fingerprint Re-Registered!");
            openVault();
        } catch {
            showToast("Fingerprint registration cancel ho gaya");
        }
    });

    document.getElementById("makePinHashBtn").addEventListener("click", () => {
        const p = document.getElementById("newPinInput").value.trim();
        if (p.length < 4) {
            showToast("PIN kam se kam 4 digits ka rakhein");
            return;
        }
        const h = sha256("PIN|" + p + "|" + SECRET_PEPPER);
        const box = document.getElementById("generatedPinHash");
        box.textContent = h;
        box.classList.remove("hidden");
        const cBtn = document.getElementById("copyPinHashBtn");
        cBtn.classList.remove("hidden");
        cBtn.onclick = () => copyText(h, "New PIN Hash Copied!");
    });

    /* Signed Time-Limited Promo Code Engine */
    const validitySelect = document.getElementById("validitySelect");
    const customExpiryWrap = document.getElementById("customExpiryWrap");
    validitySelect.addEventListener("change", () => {
        customExpiryWrap.classList.toggle("hidden", validitySelect.value !== "custom");
    });

    function randomSalt2() {
        const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        return chars[Math.floor(Math.random() * chars.length)] +
               chars[Math.floor(Math.random() * chars.length)];
    }

    function computeExpiryMs() {
        const val = validitySelect.value;
        const now = Date.now();
        const map = {
            "15m": 15 * 60000,
            "1h": 60 * 60000,
            "6h": 6 * 3600000,
            "24h": 24 * 3600000,
            "3d": 3 * 86400000,
            "7d": 7 * 86400000,
            "30d": 30 * 86400000
        };
        if (val === "custom") {
            const dt = document.getElementById("customExpiryInput").value;
            if (!dt) return null;
            const ts = new Date(dt).getTime();
            return ts > now ? ts : null;
        }
        return now + (map[val] || 3600000);
    }

    function buildSignedCode(scope, expiryMs) {
        const expMinOffset = Math.max(1, Math.floor(expiryMs / 60000) - EPOCH_MIN);
        const exp5 = expMinOffset.toString(36).toUpperCase().padStart(5, "0");
        const salt2 = randomSalt2();
        const sig6 = sha256(`${scope}|${exp5}|${salt2}|${SECRET_PEPPER}`).slice(0, 6).toUpperCase();
        return `EXM-${scope}-${exp5}-${salt2}${sig6}`;
    }

    function loadCodes() {
        try { return JSON.parse(localStorage.getItem(STORAGE_CODES)) || []; }
        catch { return []; }
    }

    function saveCodes(list) {
        localStorage.setItem(STORAGE_CODES, JSON.stringify(list));
    }

    function formatRemaining(expiryMs) {
        const diff = expiryMs - Date.now();
        if (diff <= 0) return { active: false, label: "Expired" };
        const mins = Math.floor(diff / 60000);
        if (mins < 60) return { active: true, label: `Active • ${mins}m left` };
        const hrs = Math.floor(mins / 60);
        if (hrs < 48) return { active: true, label: `Active • ${hrs}h ${mins % 60}m left` };
        const days = Math.floor(hrs / 24);
        return { active: true, label: `Active • ${days}d ${hrs % 24}h left` };
    }

    function renderCodes() {
        const list = loadCodes();
        document.getElementById("codeCount").textContent = list.length;
        const container = document.getElementById("codesList");
        if (!list.length) {
            container.innerHTML = `<p class="meta mt-12">Abhi koi promo code nahi banaya gaya hai.</p>`;
            return;
        }

        container.innerHTML = list.map((item, idx) => {
            const st = formatRemaining(item.expiresAt);
            const expDateStr = new Date(item.expiresAt).toLocaleString("en-IN", {
                day: "2-digit", month: "short", year: "numeric",
                hour: "2-digit", minute: "2-digit"
            });
            return `
                <div class="code-item">
                    <div class="code-top">
                        <span class="code-text">${item.code}</span>
                        <span class="badge ${st.active ? "badge-green" : "badge-red"}" style="margin:0;">${st.label}</span>
                    </div>
                    <div class="meta">
                        Scope: <b>${item.scope}</b> • Valid till: <b>${expDateStr}</b>
                        ${item.note ? ` • Note: ${item.note}` : ""}
                    </div>
                    <div class="actions">
                        <button class="btn btn-ghost btn-sm" data-action="copy" data-idx="${idx}">Copy Code</button>
                        <button class="btn btn-ghost btn-sm" data-action="wa" data-idx="${idx}">WhatsApp Msg</button>
                        <button class="btn btn-danger btn-sm" data-action="del" data-idx="${idx}">Delete</button>
                    </div>
                </div>
            `;
        }).join("");
    }

    document.getElementById("codesList").addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-action]");
        if (!btn) return;
        const idx = Number(btn.dataset.idx);
        const list = loadCodes();
        const item = list[idx];
        if (!item) return;

        if (btn.dataset.action === "copy") {
            copyText(item.code, "Promo Code Copied!");
        } else if (btn.dataset.action === "wa") {
            const expStr = new Date(item.expiresAt).toLocaleString("en-IN", {
                day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"
            });
            const msg = `Examora Test Unlock Code: ${item.code}\nTarget: ${item.scope}\nValid till: ${expStr}\n(Time khatam hone ke baad code automatically expire ho jayega)`;
            copyText(msg, "WhatsApp Message Copied!");
        } else if (btn.dataset.action === "del") {
            list.splice(idx, 1);
            saveCodes(list);
            renderCodes();
        }
    });

    document.getElementById("generateBtn").addEventListener("click", () => {
        const exam = document.getElementById("examSelect").value;
        const testNum = document.getElementById("testIdInput").value.trim();
        const qty = Math.min(20, Math.max(1, parseInt(document.getElementById("qtyInput").value, 10) || 1));
        const note = document.getElementById("noteInput").value.trim();
        const expiryMs = computeExpiryMs();

        if (!expiryMs) {
            showToast("Future ka valid Date & Time select karein!");
            return;
        }

        const scope = (exam === "ALL") ? "ALL" : (exam + (testNum || "")).toUpperCase().replace(/[^A-Z0-9]/g, "");
        const list = loadCodes();

        for (let i = 0; i < qty; i++) {
            list.unshift({
                code: buildSignedCode(scope, expiryMs),
                scope,
                expiresAt: expiryMs,
                note,
                createdAt: Date.now()
            });
        }

        saveCodes(list);
        renderCodes();
        showToast(`${qty} Secure Code${qty > 1 ? "s" : ""} Generated!`);
    });

    document.getElementById("clearExpiredBtn").addEventListener("click", () => {
        const activeOnly = loadCodes().filter((c) => c.expiresAt > Date.now());
        saveCodes(activeOnly);
        renderCodes();
        showToast("Expired codes removed!");
    });

    document.getElementById("copyJsonBtn").addEventListener("click", () => {
        const active = loadCodes()
            .filter((c) => c.expiresAt > Date.now())
            .map((c) => ({ code: c.code, expiresAt: new Date(c.expiresAt).toISOString() }));
        copyText(JSON.stringify(active, null, 2), "Active Codes JSON Copied!");
    });

    ["click", "keydown", "touchstart"].forEach((ev) => {
        document.addEventListener(ev, () => {
            if (!appScreen.classList.contains("hidden")) resetIdleTimer();
        }, { passive: true });
    });

    setInterval(() => {
        if (!appScreen.classList.contains("hidden")) renderCodes();
    }, 30000);

    initGate();
})();
