(() => {
    "use strict";

    const OPTION_KEYS = ["A", "B", "C", "D", "E"];
    const MUTE_KEY = "examora_voice_muted";
    const TTS_ENDPOINT = "/api/tts";
    const SILENT_WAV = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

    const ttsCache = new Map();
    const sharedAudio = new Audio();
    sharedAudio.preload = "auto";

    let playToken = 0;
    let activeAbort = null;
    let muted = false;
    let testConfig = {
        mode: "off",
        voiceName: "",
        nextAudio: "",
        submitAudio: "",
        enabled: false
    };

    try {
        muted = localStorage.getItem(MUTE_KEY) === "1";
    } catch (_) {}

    function cleanForSpeech(text, lang) {
        const isHindi = lang === "hindi";
        let s = String(text ?? "");
        if (isHindi) {
            s = s
                .replace(/Ω/g, " ओम ")
                .replace(/\bkVA\b/gi, " के वी ए ")
                .replace(/\bMVA\b/gi, " एम वी ए ")
                .replace(/\bkV\b/gi, " किलोवोल्ट ")
                .replace(/\bHz\b/gi, " हर्ट्ज़ ")
                .replace(/\bRPM\b/gi, " आर पी एम ")
                .replace(/°/g, " डिग्री ")
                .replace(/²/g, " स्क्वायर ")
                .replace(/√/g, " रूट ")
                .replace(/∝/g, " समानुपाती ")
                .replace(/\//g, " बटा ");
        } else {
            s = s
                .replace(/Ω/g, " ohm ")
                .replace(/\bkV\b/gi, " kilovolt ")
                .replace(/\bHz\b/gi, " hertz ")
                .replace(/°/g, " degrees ")
                .replace(/²/g, " squared ")
                .replace(/√/g, " root ")
                .replace(/∝/g, " proportional to ");
        }
        return s.replace(/\s+/g, " ").trim();
    }

    function buildGeminiScript(questionObj, index, lang) {
        const isHindi = lang === "hindi";
        const qPrefix = isHindi ? `प्रश्न ${index + 1}। ` : `Question ${index + 1}. `;
        const parts = [`${qPrefix}${cleanForSpeech(questionObj.question, lang)}`];
        const opts = Array.isArray(questionObj.options) ? questionObj.options : [];
        opts.forEach((opt, i) => {
            const key = OPTION_KEYS[i] || String(i + 1);
            const optPrefix = isHindi ? `विकल्प ${key}। ` : `Option ${key}. `;
            parts.push(`${optPrefix}${cleanForSpeech(opt, lang)}`);
        });
        return parts.join(" <short pause> ");
    }

    function configure(activeTest) {
        stop();
        const rawMode = String(activeTest?.voice || "").trim().toLowerCase();
        const hasAnyAudio = Array.isArray(activeTest?.questions) && activeTest.questions.some((q) => Boolean(q?.audio));

        let mode = "off";
        if (rawMode === "gemini" || rawMode === "hybrid" || activeTest?.voiceEnabled === true) {
            mode = "gemini";
        } else if (rawMode === "mp3" || hasAnyAudio) {
            mode = "mp3";
        }

        testConfig = {
            mode,
            voiceName: String(activeTest?.voiceName || "").trim(),
            nextAudio: String(activeTest?.nextAudio || "").trim(),
            submitAudio: String(activeTest?.submitAudio || "").trim(),
            enabled: mode !== "off"
        };

        mountMuteButton();
    }

    function stop() {
        playToken++;
        if (activeAbort) {
            try {
                activeAbort.abort();
            } catch (_) {}
            activeAbort = null;
        }
        try {
            sharedAudio.pause();
            sharedAudio.currentTime = 0;
        } catch (_) {}
    }

    function unlock() {
        try {
            sharedAudio.src = SILENT_WAV;
            const p = sharedAudio.play();
            if (p && typeof p.catch === "function") p.catch(() => {});
        } catch (_) {}
    }

    function playAudioUrl(url, token) {
        return new Promise((resolve) => {
            if (!url || muted || token !== playToken) {
                resolve(false);
                return;
            }
            sharedAudio.onended = () => resolve(true);
            sharedAudio.onerror = () => resolve(false);
            sharedAudio.src = url;
            const p = sharedAudio.play();
            if (p && typeof p.catch === "function") {
                p.catch(() => resolve(false));
            }
        });
    }

    async function fetchGeminiAudio(text, lang, token) {
        const cacheKey = `${lang}::${testConfig.voiceName}::${text}`;
        if (ttsCache.has(cacheKey)) {
            return ttsCache.get(cacheKey);
        }

        const controller = new AbortController();
        activeAbort = controller;

        try {
            const payload = { text, lang };
            if (testConfig.voiceName) payload.voice = testConfig.voiceName;

            const res = await fetch(TTS_ENDPOINT, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
                signal: controller.signal
            });

            if (token !== playToken || !res.ok) return null;

            const blob = await res.blob();
            if (token !== playToken || !blob || blob.size < 100) return null;

            const blobUrl = URL.createObjectURL(blob);
            ttsCache.set(cacheKey, blobUrl);
            return blobUrl;
        } catch {
            return null;
        } finally {
            if (activeAbort === controller) activeAbort = null;
        }
    }

    async function speakQuestion({ questionObj, index, lang }) {
        stop();
        if (!testConfig.enabled || muted || !questionObj) return;

        const token = playToken;

        if (questionObj.audio) {
            const playedMp3 = await playAudioUrl(questionObj.audio, token);
            if (playedMp3 || token !== playToken) return;
        }

        if (testConfig.mode !== "gemini") return;

        const geminiText = buildGeminiScript(questionObj, index, lang);
        const geminiUrl = await fetchGeminiAudio(geminiText, lang, token);
        if (token !== playToken || !geminiUrl) return;

        await playAudioUrl(geminiUrl, token);
    }

    async function onOptionSelected({ lang, isLast }) {
        stop();
        if (!testConfig.enabled || muted) return;

        const token = playToken;
        const customMp3 = isLast ? testConfig.submitAudio : testConfig.nextAudio;
        if (customMp3) {
            const playedMp3 = await playAudioUrl(customMp3, token);
            if (playedMp3 || token !== playToken) return;
        }

        if (testConfig.mode !== "gemini") return;

        const isHindi = lang === "hindi";
        const msg = isLast
            ? (isHindi ? "आपने अंतिम प्रश्न का उत्तर चुन लिया है। अब टेस्ट सबमिट करें।" : "Final answer recorded. Please submit the test.")
            : (isHindi ? "उत्तर दर्ज हो गया है। अब अगले प्रश्न की तरफ़ बढ़ें।" : "Answer recorded. Please move to the next question.");

        const geminiUrl = await fetchGeminiAudio(msg, lang, token);
        if (token !== playToken || !geminiUrl) return;

        await playAudioUrl(geminiUrl, token);
    }

    function updateMuteButton() {
        const btn = document.getElementById("exmVoiceMuteBtn");
        if (!btn) return;
        btn.style.display = testConfig.enabled ? "inline-flex" : "none";
        btn.textContent = muted ? "🔇" : "🔊";
        btn.title = muted ? "Voice Chalu Karein" : "Voice Band Karein";
        btn.style.opacity = muted ? "0.65" : "1";
    }

    function toggleMute() {
        muted = !muted;
        try {
            localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
        } catch (_) {}
        if (muted) stop();
        updateMuteButton();
    }

    function mountMuteButton() {
        if (document.getElementById("exmVoiceMuteBtn")) {
            updateMuteButton();
            return;
        }
        const badge = document.getElementById("cheatBadge") || document.getElementById("examTimer");
        if (!badge || !badge.parentNode) return;

        const btn = document.createElement("button");
        btn.id = "exmVoiceMuteBtn";
        btn.type = "button";
        btn.style.cssText = "background:rgba(59,130,246,0.16);border:1px solid rgba(59,130,246,0.38);color:#e2e8f0;border-radius:10px;padding:4px 9px;font-size:0.9rem;cursor:pointer;line-height:1.2;align-items:center;";
        btn.addEventListener("click", toggleMute);
        badge.parentNode.insertBefore(btn, badge);
        updateMuteButton();
    }

    window.ExamoraVoice = {
        configure,
        unlock,
        stop,
        speakQuestion,
        onOptionSelected,
        toggleMute,
        mountMuteButton,
        isMuted: () => muted
    };
})();
