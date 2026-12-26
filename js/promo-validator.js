/* =========================================================
   EXAMORA — Secure Signed & Expiring Promo Code Validator
   File: js/promo-validator.js
   ========================================================= */

(function () {
    // EXACT wahi SECRET_PEPPER jo js/promo-builder.js me hai
    const SECRET_PEPPER = "EXM#2026!BIHAR_SECURE_SIGN_91";
    const EPOCH_MIN = Math.floor(Date.UTC(2025, 0, 1, 0, 0, 0) / 60000);
    const ATTEMPT_KEY = "examora_promo_attempts";
    const MAX_ATTEMPTS = 5;
    const COOLDOWN_MS = 5 * 60 * 1000;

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

    function getRateState() {
        try { return JSON.parse(localStorage.getItem(ATTEMPT_KEY)) || { count: 0, until: 0 }; }
        catch { return { count: 0, until: 0 }; }
    }

    function recordFail() {
        const st = getRateState();
        st.count = (st.count || 0) + 1;
        if (st.count >= MAX_ATTEMPTS) {
            st.until = Date.now() + COOLDOWN_MS;
            st.count = 0;
        }
        localStorage.setItem(ATTEMPT_KEY, JSON.stringify(st));
    }

    function resetFail() {
        localStorage.removeItem(ATTEMPT_KEY);
    }

    function scopeMatches(scope, examId, testObj) {
        if (scope === "ALL") return true;
        const normExam = String(examId || testObj?.exam || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (!normExam) return true;
        if (scope === normExam) return true;

        const rawId = String(testObj?.id ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        const numMatch = rawId.match(/\d+/);
        const numClean = numMatch ? String(parseInt(numMatch[0], 10)) : "";

        const candidates = new Set([
            normExam + rawId,
            rawId,
            numClean ? normExam + numClean : ""
        ]);
        return candidates.has(scope);
    }

    function verifyPromoCode(rawCode, examId, testObj) {
        const st = getRateState();
        if (st.until && Date.now() < st.until) {
            const mins = Math.ceil((st.until - Date.now()) / 60000);
            return { valid: false, message: `Bahut galat tries! ${mins} minute baad dobara try karein.` };
        }

        const code = String(rawCode || "").trim().toUpperCase();
        if (!code) {
            return { valid: false, message: "Kripya promo code daalein." };
        }

        // 1. Signed Time-Limited Code (EXM-SCOPE-EXP5-SALT2SIG6)
        const parts = code.split("-");
        if (parts.length === 4 && parts[0] === "EXM" && parts[2].length === 5 && parts[3].length === 8) {
            const scope = parts[1];
            const exp5 = parts[2];
            const salt2 = parts[3].slice(0, 2);
            const sig6 = parts[3].slice(2);

            const expectedSig = sha256(`${scope}|${exp5}|${salt2}|${SECRET_PEPPER}`).slice(0, 6).toUpperCase();
            if (sig6 !== expectedSig) {
                recordFail();
                return { valid: false, message: "Invalid ya galat promo code!" };
            }

            if (!scopeMatches(scope, examId, testObj)) {
                recordFail();
                return { valid: false, message: `Ye code (${scope}) is test ke liye valid nahi hai.` };
            }

            const expOffset = parseInt(exp5, 36);
            const expiryMs = (EPOCH_MIN + expOffset) * 60000;
            if (isNaN(expiryMs) || Date.now() > expiryMs) {
                return { valid: false, message: "Ye promo code expire ho chuka hai!" };
            }

            resetFail();
            return { valid: true, message: "Promo code verified! Test unlock ho gaya." };
        }

        // 2. Fallback: catalog.json ka static unlockCode / promoCodes
        if (testObj?.unlockCode && code === String(testObj.unlockCode).trim().toUpperCase()) {
            resetFail();
            return { valid: true, message: "Unlock code verified!" };
        }

        if (Array.isArray(testObj?.promoCodes)) {
            for (const entry of testObj.promoCodes) {
                if (typeof entry === "string" && entry.trim().toUpperCase() === code) {
                    resetFail();
                    return { valid: true, message: "Promo code verified!" };
                }
                if (entry && typeof entry === "object" && String(entry.code || "").trim().toUpperCase() === code) {
                    if (entry.expiresAt && Date.now() > new Date(entry.expiresAt).getTime()) {
                        return { valid: false, message: "Ye promo code expire ho chuka hai!" };
                    }
                    resetFail();
                    return { valid: true, message: "Promo code verified!" };
                }
            }
        }

        recordFail();
        return { valid: false, message: "Invalid promo code! Sahi code daalein." };
    }

    window.ExamoraPromo = { verifyPromoCode };
})();
