function wrapPcmToWav(pcmBuffer, sampleRate = 24000, channels = 1, bitDepth = 16) {
    const byteRate = sampleRate * channels * (bitDepth / 8);
    const blockAlign = channels * (bitDepth / 8);
    const header = Buffer.alloc(44);
    header.write("RIFF", 0);
    header.writeUInt32LE(36 + pcmBuffer.length, 4);
    header.write("WAVE", 8);
    header.write("fmt ", 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(channels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitDepth, 34);
    header.write("data", 36);
    header.writeUInt32LE(pcmBuffer.length, 40);
    return Buffer.concat([header, pcmBuffer]);
}

module.exports = async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
        return res.status(200).end();
    }

    if (req.method !== "POST") {
        return res.status(405).json({ error: "Method not allowed" });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return res.status(500).json({ error: "GEMINI_API_KEY missing in Vercel Environment Variables" });
    }

    try {
        const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
        const text = String(body.text || "").trim().slice(0, 1200);
        const lang = body.lang === "english" ? "english" : "hindi";
        const voiceName = String(body.voice || (lang === "hindi" ? "Kore" : "Puck"));

        if (!text) {
            return res.status(400).json({ error: "Text is required" });
        }

        const style = lang === "hindi"
            ? "clear, calm, natural Indian Hindi teacher voice with crisp pronunciation"
            : "clear, warm, natural Indian English teacher voice";

        const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-lite-tts:generateContent";

        const response = await fetch(endpoint, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": apiKey
            },
            body: JSON.stringify({
                contents: [
                    {
                        role: "user",
                        parts: [
                            {
                                text,
                                speechMetadata: { style }
                            }
                        ]
                    }
                ],
                generationConfig: {
                    responseModalities: ["AUDIO"],
                    speechConfig: {
                        voiceConfig: {
                            prebuiltVoiceConfig: { voiceName }
                        }
                    }
                }
            })
        });

        const data = await response.json();
        if (!response.ok) {
            return res.status(response.status).json({
                error: data?.error?.message || "Gemini TTS request failed"
            });
        }

        const part = data?.candidates?.[0]?.content?.parts?.find((p) => p?.inlineData?.data);
        if (!part) {
            return res.status(502).json({ error: "No audio returned by Gemini TTS" });
        }

        const rawBuf = Buffer.from(part.inlineData.data, "base64");
        const mime = String(part.inlineData.mimeType || "").toLowerCase();
        const isAlreadyWav = mime.includes("wav") || rawBuf.slice(0, 4).toString("ascii") === "RIFF";
        const wavBuf = isAlreadyWav ? rawBuf : wrapPcmToWav(rawBuf, 24000, 1, 16);

        res.setHeader("Content-Type", "audio/wav");
        res.setHeader("Cache-Control", "public, max-age=86400");
        return res.status(200).send(wavBuf);
    } catch (err) {
        return res.status(500).json({ error: err.message || "Internal TTS error" });
    }
};
