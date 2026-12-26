/* =========================================================
   EXAMORA — HD Certificate Generator (Pure Canvas PNG)
   File: js/certificate.js
   ========================================================= */

window.ExamoraCertificate = (() => {
    function generateId() {
        const rand = Math.floor(100000 + Math.random() * 900000);
        return `EXM-${new Date().getFullYear()}-${rand}`;
    }

    function download({ studentName, examName, testTitle, score, maxScore, accuracy }) {
        const canvas = document.createElement("canvas");
        canvas.width = 1600;
        canvas.height = 1130;
        const ctx = canvas.getContext("2d");

        // 1. Deep Dark Luxury Background
        const bg = ctx.createLinearGradient(0, 0, 1600, 1130);
        bg.addColorStop(0, "#060a14");
        bg.addColorStop(0.5, "#0d1629");
        bg.addColorStop(1, "#070c18");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, 1600, 1130);

        // Soft Ambient Glows
        const g1 = ctx.createRadialGradient(240, 180, 20, 240, 180, 500);
        g1.addColorStop(0, "rgba(59, 130, 246, 0.2)");
        g1.addColorStop(1, "transparent");
        ctx.fillStyle = g1;
        ctx.fillRect(0, 0, 1600, 1130);

        const g2 = ctx.createRadialGradient(1360, 950, 20, 1360, 950, 520);
        g2.addColorStop(0, "rgba(6, 182, 212, 0.16)");
        g2.addColorStop(1, "transparent");
        ctx.fillStyle = g2;
        ctx.fillRect(0, 0, 1600, 1130);

        // 2. Gold & Cyan Double Border Frame
        const goldGrad = ctx.createLinearGradient(60, 60, 1540, 1070);
        goldGrad.addColorStop(0, "#f59e0b");
        goldGrad.addColorStop(0.5, "#fde68a");
        goldGrad.addColorStop(1, "#d97706");

        ctx.strokeStyle = goldGrad;
        ctx.lineWidth = 6;
        ctx.strokeRect(48, 48, 1504, 1034);

        ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
        ctx.lineWidth = 2;
        ctx.strokeRect(72, 72, 1456, 986);

        // 3. Brand Header
        ctx.textAlign = "center";
        ctx.fillStyle = "#38bdf8";
        ctx.font = "800 34px 'Plus Jakarta Sans', system-ui, sans-serif";
        ctx.fillText("EXAMORA", 800, 165);

        ctx.fillStyle = "#94a3b8";
        ctx.font = "600 18px 'Inter', system-ui, sans-serif";
        ctx.fillText("ONLINE LEARNING & EXAMINATION PLATFORM", 800, 202);

        // 4. Main Title
        ctx.fillStyle = "#fde68a";
        ctx.font = "800 66px Georgia, serif";
        ctx.fillText("CERTIFICATE OF ACHIEVEMENT", 800, 315);

        // Divider Line
        ctx.strokeStyle = "rgba(253, 230, 138, 0.45)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(520, 348);
        ctx.lineTo(1080, 348);
        ctx.stroke();

        // 5. Recipient Name
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "500 26px 'Inter', system-ui, sans-serif";
        ctx.fillText("This certificate is proudly presented to", 800, 425);

        ctx.fillStyle = "#ffffff";
        ctx.font = "800 72px 'Plus Jakarta Sans', system-ui, sans-serif";
        ctx.fillText(studentName.trim() || "Examora Scholar", 800, 525);

        // Name Underline
        ctx.strokeStyle = "#3b82f6";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(460, 555);
        ctx.lineTo(1140, 555);
        ctx.stroke();

        // 6. Achievement Details
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "400 26px 'Inter', system-ui, sans-serif";
        ctx.fillText("for successfully passing the proctored online examination", 800, 622);

        ctx.fillStyle = "#67e8f9";
        ctx.font = "700 38px 'Plus Jakarta Sans', system-ui, sans-serif";
        ctx.fillText(`${testTitle} (${examName})`, 800, 685);

        // 7. Score Pill Box
        ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
        ctx.strokeStyle = "rgba(59, 130, 246, 0.4)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(430, 735, 740, 86, 18);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#f8fafc";
        ctx.font = "700 28px 'Plus Jakarta Sans', system-ui, sans-serif";
        ctx.fillText(`Score: ${score} / ${maxScore}    •    Accuracy: ${accuracy}%`, 800, 788);

        // 8. Footer Metadata (Date, Cert ID, Authority)
        const certId = generateId();
        const today = new Date().toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        });

        ctx.textAlign = "left";
        ctx.fillStyle = "#94a3b8";
        ctx.font = "600 20px 'Inter', system-ui, sans-serif";
        ctx.fillText(`Date: ${today}`, 140, 960);
        ctx.fillText(`Certificate ID: ${certId}`, 140, 995);

        ctx.textAlign = "right";
        ctx.fillStyle = "#fde68a";
        ctx.font = "700 26px Georgia, serif";
        ctx.fillText("Examora Examination Board", 1460, 960);
        ctx.fillStyle = "#94a3b8";
        ctx.font = "500 18px 'Inter', system-ui, sans-serif";
        ctx.fillText("Verified Digital Certificate", 1460, 995);

        // Trigger PNG Download
        const link = document.createElement("a");
        link.download = `Examora-Certificate-${certId}.png`;
        link.href = canvas.toDataURL("image/png");
        link.click();

        return certId;
    }

    return { download };
})();
