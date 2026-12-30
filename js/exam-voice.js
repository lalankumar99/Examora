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
    let pauseTimer = null;
    let cachedVoices = [];
    let muted = false;

    try {
        muted = localStorage.getItem(MUTE_KEY) === "1";
    } catch (_) {}

    function loadVoices() {
        if (!("speechSynthesis" in window)) return [];
        cachedVoices = window.speechSynthesis.getVoices() || [];
        return cachedVoices;
    }

    if ("speechSynthesis" in window) {
        loadVoices();
        window.speechSynthesis.onvoiceschanged = loadVoices;
    }

    function pickBestVoice(lang) {
        const voices = cachedVoices.length ? cachedVoices : loadVoices();
        if (!voices.length) return null;

        const isHindi = lang === "hindi";
        const targetPrefix = isHindi ? "hi" : "en-in";
        const priority = isHindi
            ? ["madhur", "swara", "google हिन्दी", "google hindi", "neural", "natural"]
            : ["prabhat", "neerja", "google english", "ravi", "heera", "neural", "natural"];

        const langMatched = voices.filter((v) => {
            const lc = (v.lang || "").toLowerCase();
            return isHindi ? lc.startsWith("hi") : lc.startsWith("en-in") || lc.startsWith("en");
        });

        for (const kw of priority) {
            const found = langMatched.find((v) => (v.name || "").toLowerCase().includes(kw));
            if (found) return found;
        }

        const exact = langMatched.find((v) => (v.lang || "").toLowerCase().startsWith(targetPrefix));
        return exact || langMatched[0] || voices[0];
    }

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

    function stop() {
        playToken++;
        if (activeAbort) {
            try {
                activeAbort.abort();
            } catch (_) {}
            activeAbort = null;
        }
        if (pauseTimer) {
            clearTimeout(pauseTimer);
            pauseTimer = null;
        }
        try {
            sharedAudio.pause();
            sharedAudio.currentTime = 0;
        } catch (_) {}
        if ("speechSynthesis" in window) {
            try {
                window.speechSynthesis.cancel();
            } catch (_) {}
        }
    }

    function unlock() {
        try {
            sharedAudio.src = SILENT_WAV;
            const p = sharedAudio.play();
            if (p && typeof p.catch === "function") p.catch(() => {});
        } catch (_) {}

        if ("speechSynthesis" in window) {
            loadVoices();
            try {
                window.speechSynthesis.cancel();
                const prime = new SpeechSynthesisUtterance(" ");
                prime.volume = 0;
                window.speechSynthesis.speak(prime);
            } catch (_) {}
        }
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
        const cacheKey = `${lang}::${text}`;
        if (ttsCache.has(cacheKey)) {
            return ttsCache.get(cacheKey);
        }

        const controller = new AbortController();
        activeAbort = controller;

        try {
            const res = await fetch(TTS_ENDPOINT, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text, lang }),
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

    function speakChunkBrowser(text, lang, token) {
        return new Promise((resolve) => {
            if (!text || muted || token !== playToken || !("speechSynthesis" in window)) {
                resolve();
                return;
            }

            const utter = new SpeechSynthesisUtterance(cleanForSpeech(text, lang));
            const voice = pickBestVoice(lang);
            if (voice) utter.voice = voice;
            utter.lang = lang === "hindi" ? "hi-IN" : "en-IN";
            utter.rate = 0.96;
            utter.pitch = 1.0;

            utter.onend = () => resolve();
            utter.onerror = () => resolve();

            try {
                window.speechSynthesis.speak(utter);
            } catch (_) {
                resolve();
            }
        });
    }

    function waitPause(ms, token) {
        return new Promise((resolve) => {
            if (muted || token !== playToken) {
                resolve();
                return;
            }
            pauseTimer = setTimeout(() => {
                pauseTimer = null;
                resolve();
            }, ms);
        });
    }

    async function speakQuestion({ questionObj, index, lang }) {
        stop();
        if (muted || !questionObj) return;

        const token = playToken;
        const isHindi = lang === "hindi";

        if (questionObj.audio) {
            const playedStatic = await playAudioUrl(questionObj.audio, token);
            if (playedStatic || token !== playToken) return;
        }

        const geminiText = buildGeminiScript(questionObj, index, lang);
        const geminiUrl = await fetchGeminiAudio(geminiText, lang, token);
        if (token !== playToken) return;

        if (geminiUrl) {
            const playedGemini = await playAudioUrl(geminiUrl, token);
            if (playedGemini || token !== playToken) return;
        }

        const qPrefix = isHindi ? `प्रश्न ${index + 1}। ` : `Question ${index + 1}. `;
        await speakChunkBrowser(`${qPrefix}${questionObj.question}`, lang, token);
        if (token !== playToken) return;

        await waitPause(480, token);
        if (token !== playToken) return;

        const opts = Array.isArray(questionObj.options) ? questionObj.options : [];
        for (let i = 0; i < opts.length; i++) {
            if (token !== playToken) return;
            const key = OPTION_KEYS[i] || String(i + 1);
            const optPrefix = isHindi ? `विकल्प ${key}। ` : `Option ${key}. `;
            await speakChunkBrowser(`${optPrefix}${opts[i]}`, lang, token);
            if (token !== playToken) return;
            if (i < opts.length - 1) {
                await waitPause(320, token);
            }
        }
    }

    async function onOptionSelected({ lang, isLast }) {
        stop();
        if (muted) return;

        const token = playToken;
        const isHindi = lang === "hindi";
        const msg = isLast
            ? (isHindi ? "आपने अंतिम प्रश्न का उत्तर चुन लिया है। अब टेस्ट सबमिट करें।" : "Final answer recorded. Please submit the test.")
            : (isHindi ? "उत्तर दर्ज हो गया है। अब अगले प्रश्न की तरफ़ बढ़ें।" : "Answer recorded. Please move to the next question.");

        const geminiUrl = await fetchGeminiAudio(msg, lang, token);
        if (token !== playToken) return;

        if (geminiUrl) {
            const playedGemini = await playAudioUrl(geminiUrl, token);
            if (playedGemini || token !== playToken) return;
        }

        await speakChunkBrowser(msg, lang, token);
    }

    function updateMuteButton() {
        const btn = document.getElementById("exmVoiceMuteBtn");
        if (!btn) return;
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
        btn.style.cssText = "background:rgba(59,130,246,0.16);border:1px solid rgba(59,130,246,0.38);color:#e2e8f0;border-radius:10px;padding:4px 9px;font-size:0.9rem;cursor:pointer;line-height:1.2;";
        btn.addEventListener("click", toggleMute);
        badge.parentNode.insertBefore(btn, badge);
        updateMuteButton();
    }

    document.addEventListener("DOMContentLoaded", mountMuteButton);

    window.ExamoraVoice = {
        unlock,
        stop,
        speakQuestion,
        onOptionSelected,
        toggleMute,
        mountMuteButton,
        isMuted: () => muted
    };
})();
