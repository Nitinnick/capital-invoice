/* ============================================================================
   OFFLINE HIGH-RESOLUTION CANVAS -> JPG & PDF 1.4 EXPORTER
   Zero external libraries, zero CDN calls, works completely offline on file://
   ============================================================================ */

(function () {
  const PAGE_W = 1700; // 8.5in * 200 DPI
  const PAGE_H = 2200; // 11.0in * 200 DPI
  const FONT_SERIF = '"Times New Roman", Times, Georgia, serif';

  function loadImage(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function wrapTextLines(ctx, text, maxWidth) {
    if (!text) return [];
    const paragraphs = String(text).replace(/\r\n/g, "\n").split("\n");
    const lines = [];
    for (const para of paragraphs) {
      if (!para) {
        lines.push("");
        continue;
      }
      const words = para.split(/(\s+)/);
      let current = "";
      for (const token of words) {
        const test = current + token;
        if (ctx.measureText(test).width <= maxWidth) {
          current = test;
        } else {
          if (current.trim().length > 0) {
            lines.push(current.trimEnd());
            current = token.trimStart();
          } else {
            // Very long single word — break cleanly
            let chunk = "";
            for (const ch of token) {
              if (ctx.measureText(chunk + ch).width <= maxWidth) {
                chunk += ch;
              } else {
                if (chunk) lines.push(chunk);
                chunk = ch;
              }
            }
            current = chunk;
          }
        }
      }
      if (current.trim().length > 0 || para === "") {
        lines.push(current.trimEnd());
      }
    }
    return lines;
  }

  function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxHeight, options) {
    const opts = options || {};
    const align = opts.align || "left";
    const lines = wrapTextLines(ctx, text, maxWidth);
    const maxLines = maxHeight ? Math.max(1, Math.floor(maxHeight / lineHeight)) : lines.length;
    ctx.save();
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    const drawX = align === "center" ? x + maxWidth / 2 : align === "right" ? x + maxWidth : x;
    let cy = y;
    for (let i = 0; i < Math.min(lines.length, maxLines); i++) {
      let line = lines[i];
      if (i === maxLines - 1 && lines.length > maxLines && line.length > 3) {
        while (line.length > 1 && ctx.measureText(line + "…").width > maxWidth) {
          line = line.slice(0, -1);
        }
        line += "…";
      }
      ctx.fillText(line, drawX, cy);
      cy += lineHeight;
    }
    ctx.restore();
    return cy;
  }

  function drawAuthParagraphWithEstimate(ctx, estText, bodyAfter, x, y, maxWidth, lineHeight) {
    const prefix = "An estimate of $";
    const baseFont = ctx.font;
    const sizeMatch = baseFont.match(/\d+(\.\d+)?px/);
    const boldFont = sizeMatch ? `bold ${sizeMatch[0]} ${FONT_SERIF}` : `bold 19px ${FONT_SERIF}`;

    ctx.save();
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    const prefixW = ctx.measureText(prefix).width;

    // Measure the underlined estimate span
    ctx.font = estText ? boldFont : baseFont;
    const estTextW = estText ? ctx.measureText(estText).width : 0;
    const lineSpan = Math.max(estTextW + 16, 112);
    ctx.font = baseFont;

    // Draw prefix + underline + estimate value
    ctx.fillText(prefix, x, y);
    const ex = x + prefixW;
    if (estText) {
      ctx.font = boldFont;
      ctx.fillText(estText, ex + (lineSpan - estTextW) / 2, y);
      ctx.font = baseFont;
    }
    ctx.beginPath();
    ctx.lineWidth = 1.6;
    ctx.moveTo(ex, y + lineHeight - 5);
    ctx.lineTo(ex + lineSpan, y + lineHeight - 5);
    ctx.stroke();

    // Flow remaining text word-by-word starting after the underline on line 0
    const restText = " includes " + (bodyAfter || "");
    const words = restText.trim().split(/\s+/);
    let cursorX = ex + lineSpan + ctx.measureText(" ").width;
    let cy = y;
    const spaceW = ctx.measureText(" ").width;

    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const wWidth = ctx.measureText(w).width;
      if (cursorX + wWidth > x + maxWidth && cursorX > x) {
        cy += lineHeight;
        cursorX = x;
      }
      ctx.fillText(w, cursorX, cy);
      cursorX += wWidth + spaceW;
    }
    ctx.restore();
    return cy + lineHeight;
  }

  function strokeLine(ctx, x1, y1, x2, y2, width) {
    ctx.save();
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  function drawTriangleArrow(ctx, cx, cy, size) {
    ctx.save();
    ctx.fillStyle = "#000000";
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.65, cy - size);
    ctx.lineTo(cx + size * 0.85, cy);
    ctx.lineTo(cx - size * 0.65, cy + size);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawCheckbox(ctx, x, y, size, checked) {
    ctx.save();
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 2.4;
    ctx.strokeRect(x, y, size, size);
    if (checked) {
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(x + size * 0.18, y + size * 0.52);
      ctx.lineTo(x + size * 0.42, y + size * 0.78);
      ctx.lineTo(x + size * 0.85, y + size * 0.18);
      ctx.stroke();
    }
    ctx.restore();
  }

  async function renderInvoiceToCanvas(data, cfg, calcs, formattedDate) {
    const canvas = document.createElement("canvas");
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    const ctx = canvas.getContext("2d");

    // Crisp white page background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    ctx.fillStyle = "#000000";
    ctx.strokeStyle = "#000000";

    const marginX = 68;
    const marginTop = 62;
    const marginBottom = 56;
    const frameW = PAGE_W - marginX * 2; // 1564

    // ---------------- HEADER ----------------
    if (cfg.showLogo) {
      if (window.CAPITOL_LOGO_DATA_URL) {
        const logoImg = await loadImage(window.CAPITOL_LOGO_DATA_URL);
        if (logoImg) {
          const boxW = 132;
          const boxH = 132;
          const ratio = Math.min(boxW / logoImg.width, boxH / logoImg.height);
          const drawW = logoImg.width * ratio;
          const drawH = logoImg.height * ratio;
          const drawX = marginX + 20 + (boxW - drawW) / 2;
          const drawY = marginTop + 12 + (boxH - drawH) / 2;
          ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
        }
      } else if (typeof window.drawCapitolLogo === "function") {
        window.drawCapitolLogo(ctx, marginX + 18, marginTop + 8, 134, 134);
      }
    }

    const centerX = PAGE_W / 2;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#000000";
    ctx.font = `bold 44px ${FONT_SERIF}`;
    ctx.fillText(cfg.companyName || "Capital HVAC Solutions", centerX, marginTop + 14);

    ctx.font = `bold 21px ${FONT_SERIF}`;
    ctx.fillText(cfg.servicesLine || "", centerX, marginTop + 74);

    ctx.font = `bold 20px ${FONT_SERIF}`;
    ctx.fillText(cfg.contactLine || "", centerX, marginTop + 100);
    ctx.fillText(cfg.website || "", centerX, marginTop + 125);
    ctx.fillText(cfg.email || "", centerX, marginTop + 150);

    // ---------------- OUTER FRAME ----------------
    const frameX = marginX;
    const frameY = marginTop + 184; // 246
    const frameBottom = PAGE_H - marginBottom; // 2144
    const frameH = frameBottom - frameY; // 1898

    const thick = 4;
    const thin = 2.6;

    // Column X boundaries
    const colCustEnd = frameX + Math.round(frameW * 0.445);
    const colPhoneEnd = frameX + Math.round(frameW * 0.655);
    const colDateEnd = frameX + Math.round(frameW * 0.795);
    const frameRight = frameX + frameW;

    // Vertical row Y boundaries
    const row1Bottom = frameY + 98;
    const footerH = 52;
    const footerTop = frameBottom - footerH;
    const bottomSplitH = 382;
    const bottomSplitTop = footerTop - bottomSplitH;
    const noticeH = 144;
    const noticeTop = bottomSplitTop - noticeH;

    // Outer thick rectangle
    ctx.lineWidth = thick;
    ctx.strokeRect(frameX, frameY, frameW, frameH);

    // -------- ROW 1: CUSTOMER NAME | CELL PHONE | DATE | INVOICE NO --------
    strokeLine(ctx, frameX, row1Bottom, frameRight, row1Bottom, thick);
    strokeLine(ctx, colCustEnd, frameY, colCustEnd, row1Bottom, thin);
    strokeLine(ctx, colPhoneEnd, frameY, colPhoneEnd, noticeTop, thick);
    strokeLine(ctx, colDateEnd, frameY, colDateEnd, row1Bottom, thin);

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.font = `bold 21px ${FONT_SERIF}`;
    ctx.fillText("CUSTOMER NAME", frameX + 12, frameY + 9);
    ctx.fillText("CELL PHONE", colCustEnd + 12, frameY + 9);

    ctx.textAlign = "center";
    ctx.fillText("DATE OF", (colPhoneEnd + colDateEnd) / 2, frameY + 11);
    ctx.fillText("SERVICE", (colPhoneEnd + colDateEnd) / 2, frameY + 34);
    ctx.fillText("INVOICE NO.", (colDateEnd + frameRight) / 2, frameY + 21);

    ctx.textAlign = "left";
    ctx.font = `25px ${FONT_SERIF}`;
    drawWrappedText(ctx, data.customerName, frameX + 12, frameY + 46, colCustEnd - frameX - 22, 28, 46);
    drawWrappedText(ctx, data.cellPhone, colCustEnd + 12, frameY + 46, colPhoneEnd - colCustEnd - 22, 28, 46);

    ctx.font = `24px ${FONT_SERIF}`;
    ctx.textAlign = "center";
    ctx.fillText(formattedDate || "", (colPhoneEnd + colDateEnd) / 2, frameY + 60);
    ctx.font = `bold 27px ${FONT_SERIF}`;
    ctx.fillText(data.invoiceNo || "", (colDateEnd + frameRight) / 2, frameY + 56);
    ctx.textAlign = "left";

    // -------- BODY LEFT COLUMN --------
    const leftW = colPhoneEnd - frameX;
    const addrBottom = row1Bottom + 132;
    const emailBottom = addrBottom + 48;

    strokeLine(ctx, frameX, addrBottom, colPhoneEnd, addrBottom, thin);
    strokeLine(ctx, frameX, emailBottom, colPhoneEnd, emailBottom, thick);

    ctx.font = `bold 21px ${FONT_SERIF}`;
    ctx.fillText("ADDRESS:-", frameX + 12, row1Bottom + 8);
    ctx.font = `23px ${FONT_SERIF}`;
    drawWrappedText(ctx, data.address, frameX + 12, row1Bottom + 38, leftW - 24, 28, 88);

    ctx.font = `bold 20px ${FONT_SERIF}`;
    ctx.fillText("EMAIL", frameX + 12, addrBottom + 14);
    ctx.font = `22px ${FONT_SERIF}`;
    ctx.fillText(data.email || "", frameX + 92, addrBottom + 13);

    // Equipment grid (Appliances 1 & 2, HVAC 3 & 4)
    const eqLblEnd = frameX + Math.round(leftW * 0.26);
    const eqMidX = eqLblEnd + Math.round((leftW * 0.74) / 2);

    const eqRowHeights = [72, 58, 58, 72, 58, 58];
    let eqY = emailBottom;
    const eqTop = emailBottom;
    for (let i = 0; i < eqRowHeights.length; i++) {
      eqY += eqRowHeights[i];
      const lw = i === eqRowHeights.length - 1 ? thick : i === 2 ? 3 : thin;
      strokeLine(ctx, frameX, eqY, colPhoneEnd, eqY, lw);
    }
    strokeLine(ctx, eqLblEnd, eqTop, eqLblEnd, eqY, thin);
    strokeLine(ctx, eqMidX, eqTop, eqMidX, eqY, thin);

    const eqData = [
      { label: ["TYPE AND BRAND", "NAME OF APPLIANCE"], a: data.app1Type, b: data.app2Type, numA: "1.", numB: "2.", h: 72 },
      { label: ["MODEL NO."], a: data.app1Model, b: data.app2Model, h: 58 },
      { label: ["SERIAL NO.", "MFG. NO."], a: data.app1Serial, b: data.app2Serial, h: 58 },
      { label: ["TYPE AND BRAND", "NAME OF HVAC"], a: data.hvac3Type, b: data.hvac4Type, numA: "3.", numB: "4.", h: 72 },
      { label: ["MODEL NO."], a: data.hvac3Model, b: data.hvac4Model, h: 58 },
      { label: ["SERIAL NO.", "MFG. NO."], a: data.hvac3Serial, b: data.hvac4Serial, h: 58 },
    ];

    let curEqY = eqTop;
    for (const r of eqData) {
      ctx.font = `18.5px ${FONT_SERIF}`;
      const lblStart = r.label.length === 2 ? curEqY + (r.h - 42) / 2 : curEqY + (r.h - 20) / 2;
      r.label.forEach((line, idx) => ctx.fillText(line, frameX + 9, lblStart + idx * 21));

      ctx.font = `21px ${FONT_SERIF}`;
      const colAW = eqMidX - eqLblEnd - 18;
      const colBW = colPhoneEnd - eqMidX - 18;
      if (r.numA) {
        ctx.fillText(r.numA, eqLblEnd + 8, curEqY + 9);
        drawWrappedText(ctx, r.a, eqLblEnd + 32, curEqY + 9, colAW - 24, 24, r.h - 14);
        ctx.fillText(r.numB, eqMidX + 8, curEqY + 9);
        drawWrappedText(ctx, r.b, eqMidX + 32, curEqY + 9, colBW - 24, 24, r.h - 14);
      } else {
        drawWrappedText(ctx, r.a, eqLblEnd + 10, curEqY + 14, colAW, 24, r.h - 16);
        drawWrappedText(ctx, r.b, eqMidX + 10, curEqY + 14, colBW, 24, r.h - 16);
      }
      curEqY += r.h;
    }

    // Nature of Service Requested
    const natureBottom = eqY + 118;
    strokeLine(ctx, frameX, natureBottom, colPhoneEnd, natureBottom, thick);
    strokeLine(ctx, eqLblEnd, eqY, eqLblEnd, natureBottom, thin);
    ctx.font = `bold 19px ${FONT_SERIF}`;
    ctx.textAlign = "center";
    ctx.fillText("NATURE OF SERVICE", (frameX + eqLblEnd) / 2, eqY + 22);
    ctx.fillText("REQUESTED", (frameX + eqLblEnd) / 2, eqY + 46);
    ctx.textAlign = "left";
    ctx.font = `22px ${FONT_SERIF}`;
    drawWrappedText(ctx, data.natureOfService, eqLblEnd + 12, eqY + 12, colPhoneEnd - eqLblEnd - 24, 27, 98);

    // Service Performed
    ctx.font = `bold 21px ${FONT_SERIF}`;
    ctx.fillText("Service Performed:", frameX + 12, natureBottom + 10);
    ctx.font = `23px ${FONT_SERIF}`;
    drawWrappedText(
      ctx,
      data.servicePerformed,
      frameX + 12,
      natureBottom + 42,
      leftW - 24,
      30,
      noticeTop - natureBottom - 54
    );

    // -------- BODY RIGHT COLUMN: LEGAL + SIGNATURES --------
    const rightX = colPhoneEnd;
    const rightW = frameRight - colPhoneEnd;
    const authHeaderBottom = row1Bottom + 40;
    const authBodyBottom = row1Bottom + 566;
    const liabHeaderBottom = authBodyBottom + 40;
    const ackTop = noticeTop - 134;

    strokeLine(ctx, rightX, authHeaderBottom, frameRight, authHeaderBottom, thin);
    strokeLine(ctx, rightX, authBodyBottom, frameRight, authBodyBottom, thick);
    strokeLine(ctx, rightX, liabHeaderBottom, frameRight, liabHeaderBottom, thin);
    strokeLine(ctx, rightX, ackTop, frameRight, ackTop, thick);

    ctx.textAlign = "center";
    ctx.font = `bold 21px ${FONT_SERIF}`;
    ctx.fillText("AUTHORIZATION TO REPAIR", rightX + rightW / 2, row1Bottom + 10);
    ctx.textAlign = "left";

    ctx.font = `19px ${FONT_SERIF}`;
    const estVal = data.syncAuthEstimate
      ? calcs.diagnosis > 0
        ? calcs.diagnosis.toFixed(2)
        : ""
      : data.authEstimateText || "";
    drawAuthParagraphWithEstimate(
      ctx,
      estVal,
      cfg.authText || "",
      rightX + 14,
      authHeaderBottom + 10,
      rightW - 28,
      23.5
    );

    // Auth signature line
    const authSigY = authBodyBottom - 68;
    ctx.font = `22px ${FONT_SERIF}`;
    ctx.fillText("X", rightX + 108, authSigY - 12);
    strokeLine(ctx, rightX + 132, authSigY + 8, frameRight - 36, authSigY + 8, 1.5);
    const authSigImg = await loadImage(data.authSigData);
    if (authSigImg) {
      drawFitImage(ctx, authSigImg, rightX + 136, authSigY - 58, frameRight - rightX - 178, 62);
    } else if (data.authSigTyped) {
      ctx.save();
      ctx.font = `italic 34px "Brush Script MT", "Segoe Script", Georgia, serif`;
      ctx.textAlign = "center";
      ctx.fillStyle = "#0b132b";
      ctx.fillText(data.authSigTyped, rightX + 132 + (frameRight - rightX - 168) / 2, authSigY - 32);
      ctx.restore();
    }
    ctx.font = `18px ${FONT_SERIF}`;
    ctx.fillText("CUSTOMER SIGNATURE", rightX + 134, authSigY + 18);

    // Limited Liability
    ctx.textAlign = "center";
    ctx.font = `bold 21px ${FONT_SERIF}`;
    ctx.fillText("LIMITED LIABILITY", rightX + rightW / 2, authBodyBottom + 10);
    ctx.textAlign = "left";

    ctx.font = `19px ${FONT_SERIF}`;
    drawWrappedText(
      ctx,
      cfg.liabilityText || "",
      rightX + 14,
      liabHeaderBottom + 12,
      rightW - 28,
      24,
      ackTop - liabHeaderBottom - 130
    );

    const compSigY = ackTop - 84;
    ctx.font = `22px ${FONT_SERIF}`;
    ctx.fillText("X", rightX + 108, compSigY - 12);
    strokeLine(ctx, rightX + 132, compSigY + 8, frameRight - 36, compSigY + 8, 1.5);
    const compSigImg = await loadImage(data.compSigData);
    if (compSigImg) {
      drawFitImage(ctx, compSigImg, rightX + 136, compSigY - 58, frameRight - rightX - 178, 62);
    } else if (data.compSigTyped) {
      ctx.save();
      ctx.font = `italic 34px "Brush Script MT", "Segoe Script", Georgia, serif`;
      ctx.textAlign = "center";
      ctx.fillStyle = "#0b132b";
      ctx.fillText(data.compSigTyped, rightX + 132 + (frameRight - rightX - 168) / 2, compSigY - 32);
      ctx.restore();
    }
    ctx.font = `18px ${FONT_SERIF}`;
    ctx.fillText("CUSTOMER SIGNATURE", rightX + 134, compSigY + 18);
    ctx.fillText("AT COMPLETION OF WORK", rightX + 134, compSigY + 40);

    // Acknowledgement
    ctx.font = `19px ${FONT_SERIF}`;
    drawWrappedText(
      ctx,
      "I hereby acknowledge proper functioning & satisfactory performance at completion of repairs.",
      rightX + 14,
      ackTop + 16,
      rightW - 28,
      24.5,
      noticeTop - ackTop - 20
    );

    // -------- ROW 3: NON-HOURLY RATE NOTICE --------
    const noticeSplitX = frameX + Math.round(frameW * 0.365);
    strokeLine(ctx, frameX, noticeTop, frameRight, noticeTop, thick);
    strokeLine(ctx, frameX, bottomSplitTop, frameRight, bottomSplitTop, thick);
    strokeLine(ctx, noticeSplitX, noticeTop, noticeSplitX, bottomSplitTop, thin);

    if (data.extraNotes) {
      ctx.font = `20px ${FONT_SERIF}`;
      drawWrappedText(ctx, data.extraNotes, frameX + 12, noticeTop + 12, noticeSplitX - frameX - 24, 24, noticeH - 20);
    }
    ctx.font = `19px ${FONT_SERIF}`;
    drawWrappedText(ctx, cfg.hourlyNotice || "", noticeSplitX + 16, noticeTop + 14, frameRight - noticeSplitX - 32, 24, noticeH - 20);

    // -------- ROW 4: PAYMENT / TERMS / TECH | TOTALS --------
    const botSplitX = frameX + Math.round(frameW * 0.525);
    strokeLine(ctx, botSplitX, bottomSplitTop, botSplitX, footerTop, thick);

    const payInfoBottom = bottomSplitTop + 196;
    const termsBottom = payInfoBottom + 114;
    strokeLine(ctx, frameX, payInfoBottom, botSplitX, payInfoBottom, thick);
    strokeLine(ctx, frameX, termsBottom, botSplitX, termsBottom, thick);

    ctx.font = `19px ${FONT_SERIF}`;
    ctx.fillText("Credit Card / Payment Info", frameX + 12, bottomSplitTop + 10);
    ctx.font = `21px ${FONT_SERIF}`;
    drawWrappedText(ctx, data.paymentInfo, frameX + 12, bottomSplitTop + 40, botSplitX - frameX - 24, 26, 146);

    // TERMS checkboxes
    ctx.font = `bold 21px ${FONT_SERIF}`;
    ctx.fillText("TERMS", frameX + 12, payInfoBottom + 10);

    const chkY = payInfoBottom + 54;
    const chkSize = 27;
    ctx.font = `bold 18.5px ${FONT_SERIF}`;
    drawCheckbox(ctx, frameX + 14, chkY, chkSize, !!data.termCash);
    ctx.fillText("CASH", frameX + 50, chkY + 4);

    drawCheckbox(ctx, frameX + 150, chkY, chkSize, !!data.termCheck);
    ctx.fillText("CHECK", frameX + 186, chkY + 4);

    drawCheckbox(ctx, frameX + 306, chkY, chkSize, !!data.termCc);
    ctx.fillText("CC", frameX + 342, chkY + 4);

    drawCheckbox(ctx, frameX + 412, chkY, chkSize, !!data.termOther);
    ctx.fillText("OTHER (EXPLAIN)", frameX + 448, chkY + 4);
    if (data.termOther && data.termOtherExplain) {
      ctx.font = `17.5px ${FONT_SERIF}`;
      ctx.fillText(data.termOtherExplain, frameX + 448, chkY + 28);
    }

    // TECHNICIAN
    ctx.font = `bold 21px ${FONT_SERIF}`;
    ctx.fillText("TECHNICIAN:", frameX + 12, termsBottom + 24);
    ctx.font = `bold 23px ${FONT_SERIF}`;
    ctx.fillText(data.technician || "", frameX + 178, termsBottom + 22);

    // Totals column
    const totRows = [
      { key: "diag", h: 78, border: thick },
      { key: "call", h: 42, border: thin },
      { key: "sub", h: 42, border: thin },
      { key: "tax", h: 42, border: thin },
      { key: "total", h: 52, border: thick },
      { key: "deposit", h: 58, border: 0 },
      { key: "pay", h: bottomSplitH - (78 + 42 + 42 + 42 + 52 + 58), border: 0 },
    ];
    let ty = bottomSplitTop;
    const totW = frameRight - botSplitX;
    const arrowX = botSplitX + Math.round(totW * 0.42);
    const valRightX = frameRight - 22;

    for (const r of totRows) {
      const midY = ty + r.h / 2;
      if (r.key === "diag") {
        ctx.textAlign = "center";
        ctx.font = `19px ${FONT_SERIF}`;
        ctx.fillText("DIAGNOSIS/", botSplitX + totW * 0.21, ty + 16);
        ctx.fillText("ESTIMATE", botSplitX + totW * 0.21, ty + 40);
        drawTriangleArrow(ctx, arrowX, midY, 18);
        if (calcs.diagnosis > 0) {
          ctx.textAlign = "right";
          ctx.font = `22px ${FONT_SERIF}`;
          ctx.fillText(formatMoney(calcs.diagnosis), valRightX, midY - 12);
        }
      } else if (r.key === "call") {
        ctx.textAlign = "left";
        ctx.font = `19px ${FONT_SERIF}`;
        ctx.fillText("SERVICE CALL", botSplitX + 18, midY - 10);
        ctx.textAlign = "right";
        ctx.font = `21px ${FONT_SERIF}`;
        ctx.fillText(formatMoney(calcs.serviceCall), valRightX, midY - 11);
      } else if (r.key === "sub") {
        ctx.textAlign = "left";
        ctx.font = `19px ${FONT_SERIF}`;
        ctx.fillText("SUB-TOTAL", botSplitX + 18, midY - 10);
        ctx.textAlign = "right";
        ctx.font = `21px ${FONT_SERIF}`;
        ctx.fillText(formatMoney(calcs.subtotal), valRightX, midY - 11);
      } else if (r.key === "tax") {
        ctx.textAlign = "left";
        ctx.font = `19px ${FONT_SERIF}`;
        const taxLbl = data.taxMode === "percent" && calcs.taxInput > 0 ? `TAX (${calcs.taxInput}%)` : "TAX";
        ctx.fillText(taxLbl, botSplitX + 18, midY - 10);
        if (calcs.tax > 0) {
          ctx.textAlign = "right";
          ctx.font = `21px ${FONT_SERIF}`;
          ctx.fillText(formatMoney(calcs.tax), valRightX, midY - 11);
        }
      } else if (r.key === "total") {
        ctx.textAlign = "left";
        ctx.font = `bold 20px ${FONT_SERIF}`;
        ctx.fillText("TOTAL", botSplitX + 18, midY - 11);
        ctx.textAlign = "right";
        ctx.font = `bold 22px ${FONT_SERIF}`;
        ctx.fillText(formatMoney(calcs.total), valRightX, midY - 12);
      } else if (r.key === "deposit") {
        ctx.textAlign = "center";
        ctx.font = `19px ${FONT_SERIF}`;
        ctx.fillText("DEPOSIT", botSplitX + totW * 0.21, midY - 10);
        drawTriangleArrow(ctx, arrowX, midY, 18);
        if (calcs.deposit > 0) {
          ctx.textAlign = "right";
          ctx.font = `22px ${FONT_SERIF}`;
          ctx.fillText(formatMoney(calcs.deposit), valRightX, midY - 12);
        }
      } else if (r.key === "pay") {
        ctx.textAlign = "center";
        ctx.font = `bold 19px ${FONT_SERIF}`;
        ctx.fillText("PAY THIS", botSplitX + totW * 0.21, ty + 10);
        ctx.fillText("AMOUNT", botSplitX + totW * 0.21, ty + 34);
        drawTriangleArrow(ctx, arrowX, midY - 2, 18);
        ctx.textAlign = "right";
        ctx.font = `bold 25px ${FONT_SERIF}`;
        ctx.fillText(formatMoney(calcs.payThisAmount), valRightX, midY - 14);
      }

      ty += r.h;
      if (r.border > 0) {
        strokeLine(ctx, botSplitX, ty, frameRight, ty, r.border);
      }
    }

    // -------- ROW 5: FOOTER BAR --------
    strokeLine(ctx, frameX, footerTop, frameRight, footerTop, thick);
    const footSplitX = frameX + Math.round(frameW * 0.44);
    strokeLine(ctx, footSplitX, footerTop, footSplitX, frameBottom, thin);

    ctx.textAlign = "left";
    ctx.font = `bold 19.5px ${FONT_SERIF}`;
    ctx.fillText(cfg.footerLeft || "WE APPRECIATE YOUR BUSINESS", frameX + 12, footerTop + 16);
    ctx.fillText(cfg.footerRight || "$35 CHARGE FOR RETURNED CHECKS", footSplitX + 26, footerTop + 16);

    return canvas;
  }

  function drawFitImage(ctx, img, x, y, maxW, maxH) {
    const ratio = Math.min(maxW / img.width, maxH / img.height);
    const w = img.width * ratio;
    const h = img.height * ratio;
    ctx.drawImage(img, x + (maxW - w) / 2, y + (maxH - h), w, h);
  }

  function formatMoney(n) {
    const num = Number(n) || 0;
    const sign = num < 0 ? "-" : "";
    return sign + "$" + Math.abs(num).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function dataUrlToUint8Array(dataUrl) {
    const base64 = dataUrl.split(",")[1];
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function concatUint8Arrays(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }

  function buildSinglePagePdfFromJpeg(jpegBytes, imgW, imgH) {
    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [0];
    let pos = 0;

    function pushBytes(arr) {
      chunks.push(arr);
      pos += arr.length;
    }
    function pushStr(s) {
      pushBytes(enc.encode(s));
    }

    // PDF 1.4 Header + binary marker
    pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    // 1: Catalog
    offsets.push(pos);
    pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

    // 2: Pages
    offsets.push(pos);
    pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

    // 3: Page (US Letter 612 x 792 pt)
    offsets.push(pos);
    pushStr("3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /XObject << /Im0 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>\nendobj\n");

    // 4: Image XObject (embedded JPEG DCTDecode)
    offsets.push(pos);
    pushStr(
      `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
    );
    pushBytes(jpegBytes);
    pushStr("\nendstream\nendobj\n");

    // 5: Content stream
    const streamContent = "q\n612 0 0 792 0 0 cm\n/Im0 Do\nQ\n";
    offsets.push(pos);
    pushStr(`5 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}endstream\nendobj\n`);

    // xref
    const xrefPos = pos;
    pushStr(`xref\n0 ${offsets.length}\n`);
    pushStr("0000000000 65535 f \n");
    for (let i = 1; i < offsets.length; i++) {
      pushStr(String(offsets[i]).padStart(10, "0") + " 00000 n \n");
    }

    pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

    return new Blob([concatUint8Arrays(chunks)], { type: "application/pdf" });
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function safeFileToken(str) {
    return String(str || "Draft")
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "Draft";
  }

  async function exportJpg(data, cfg, calcs, formattedDate) {
    const canvas = await renderInvoiceToCanvas(data, cfg, calcs, formattedDate);
    const name = `Capital-HVAC-Invoice-${safeFileToken(data.invoiceNo)}.jpg`;
    return new Promise((resolve) => {
      canvas.toBlob(
        (blob) => {
          triggerDownload(blob, name);
          resolve(name);
        },
        "image/jpeg",
        0.94
      );
    });
  }

  async function exportPdf(data, cfg, calcs, formattedDate) {
    const canvas = await renderInvoiceToCanvas(data, cfg, calcs, formattedDate);
    const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.93);
    const jpegBytes = dataUrlToUint8Array(jpegDataUrl);
    const pdfBlob = buildSinglePagePdfFromJpeg(jpegBytes, PAGE_W, PAGE_H);
    const name = `Capital-HVAC-Invoice-${safeFileToken(data.invoiceNo)}.pdf`;
    triggerDownload(pdfBlob, name);
    return name;
  }

  window.InvoiceExporter = {
    exportJpg,
    exportPdf,
    renderInvoiceToCanvas,
  };
})();
