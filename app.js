/* ============================================================================
   CAPITAL HVAC SOLUTIONS — INVOICE CREATOR APP LOGIC
   ============================================================================ */

(function () {
  "use strict";

  const STORAGE_KEYS = {
    SETTINGS: "capital_hvac_settings_v1",
    DRAFT: "capital_hvac_draft_v1",
    HISTORY: "capital_hvac_history_v1",
  };

  const DEFAULT_SETTINGS = {
    companyName: "Capital HVAC Solutions",
    servicesLine: "AIR CONDITIONING - HEATING - REFRIGERATION - APPLIANCES",
    contactLine: "Serving The Greater Washington DC Metropolitan Area (703) 646-0716, (703) 397-4604",
    website: "capitalhvacsolutions.com",
    email: "capitalhvacsolutions@gmail.com",
    footerLeft: "WE APPRECIATE YOUR BUSINESS",
    footerRight: "$35 CHARGE FOR RETURNED CHECKS",
    defaultTech: "Harry",
    nextInvoiceNo: 1001,
    invoicePrefix: "",
    stripPaymentOnSave: true,
    showLogo: true,
    authText:
      "diagnosis/estimate, parts and labor. I hereby authorize repairs and agree to pay for them upon completion of job. If repairs require a part order, I agree to pay a deposit. I understand that the deposited amount will apply to the total price and that there will be no additional charge for the return trip to install parts. If customer fails to pay within 7 days, company has right to take equipment out without permission. If upon further analysis, additional repairs are found necessary, the customer will be contacted for authorization of any additional charges.",
    liabilityText:
      "Our technicians are trained to be as careful as possible, however we are not responsible for damage to appliances, floors, surrounding areas, woodwork, food, etc. If customer is not at home when an appointment has been made for free guarantee service customer will be charged for wasted trip. Liability limited only up to amount paid by customer.",
    hourlyNotice:
      "WE DO NOT USE AN HOURLY RATE, where parts or services are required as they are often unfair and misleading to both the consumers and the technician, whose technical skills, experience and knowledge cannot be measured on an hourly scale. We find, however, all consumers want the MOST HIGHLY QUALIFIED TECHNICIAN AVAILABLE. Our goal is to provide you with those technicians and the related parts and backup services necessary.",
  };

  let settings = loadJson(STORAGE_KEYS.SETTINGS, null) || { ...DEFAULT_SETTINGS };
  settings = { ...DEFAULT_SETTINGS, ...settings };

  let history = loadJson(STORAGE_KEYS.HISTORY, []);
  if (!Array.isArray(history)) history = [];

  let state = null;
  let currentZoomMode = "fit";
  let draftSaveTimer = null;

  const $ = (id) => document.getElementById(id);

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch {
      return false;
    }
  }

  function todayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatDisplayDate(iso) {
    if (!iso) return "";
    const parts = iso.split("-");
    if (parts.length !== 3) return iso;
    return `${parts[1]}/${parts[2]}/${parts[0]}`;
  }

  function formatMoney(n) {
    const num = Number(n) || 0;
    const sign = num < 0 ? "-" : "";
    return sign + "$" + Math.abs(num).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function numVal(v) {
    const n = parseFloat(v);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }

  function makeInvoiceNumber(num) {
    return `${settings.invoicePrefix || ""}${num}`;
  }

  function createBlankInvoice(useNextNo) {
    const invNo = useNextNo ? makeInvoiceNumber(settings.nextInvoiceNo || 1001) : "";
    return {
      id: "inv_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      invoiceNo: invNo,
      dateOfService: todayIso(),
      technician: settings.defaultTech || "Harry",
      status: "Draft",
      customerName: "",
      cellPhone: "",
      email: "",
      address: "",
      app1Type: "",
      app1Model: "",
      app1Serial: "",
      app2Type: "",
      app2Model: "",
      app2Serial: "",
      hvac3Type: "",
      hvac3Model: "",
      hvac3Serial: "",
      hvac4Type: "",
      hvac4Model: "",
      hvac4Serial: "",
      natureOfService: "",
      servicePerformed: "",
      extraNotes: "",
      diagnosisAmount: "",
      serviceCallAmount: "0.00",
      overrideSubtotal: false,
      manualSubtotal: "",
      taxMode: "percent",
      taxValue: "",
      depositAmount: "",
      syncAuthEstimate: true,
      authEstimateText: "",
      termCash: false,
      termCheck: false,
      termCc: false,
      termOther: false,
      termOtherExplain: "",
      paymentInfo: "",
      authSigData: "",
      authSigTyped: "",
      compSigData: "",
      compSigTyped: "",
      updatedAt: new Date().toISOString(),
    };
  }

  function computeTotals(inv) {
    const diagnosis = numVal(inv.diagnosisAmount);
    const serviceCall = numVal(inv.serviceCallAmount);
    const subtotal = inv.overrideSubtotal
      ? numVal(inv.manualSubtotal)
      : diagnosis + serviceCall;
    const taxInput = numVal(inv.taxValue);
    const tax = inv.taxMode === "percent" ? (subtotal * taxInput) / 100 : taxInput;
    const total = subtotal + tax;
    const deposit = numVal(inv.depositAmount);
    const payThisAmount = Math.max(0, total - deposit);
    return { diagnosis, serviceCall, subtotal, taxInput, tax, total, deposit, payThisAmount };
  }

  // ---------- TOASTS ----------
  function toast(msg, type) {
    const el = document.createElement("div");
    el.className = "toast" + (type ? " " + type : "");
    el.textContent = msg;
    $("toastContainer").appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.2s ease";
      setTimeout(() => el.remove(), 220);
    }, 2600);
  }

  // ---------- TABS ----------
  function switchTab(tabName) {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tabName);
    });
    document.querySelectorAll(".tab-pane").forEach((p) => {
      p.classList.toggle("active", p.id === `tab-${tabName}`);
    });
  }

  // ---------- FIELD BINDINGS ----------
  const TEXT_FIELDS = [
    "invoiceNo",
    "dateOfService",
    "technician",
    "status",
    "customerName",
    "cellPhone",
    "email",
    "address",
    "app1Type",
    "app1Model",
    "app1Serial",
    "app2Type",
    "app2Model",
    "app2Serial",
    "hvac3Type",
    "hvac3Model",
    "hvac3Serial",
    "hvac4Type",
    "hvac4Model",
    "hvac4Serial",
    "natureOfService",
    "servicePerformed",
    "extraNotes",
    "diagnosisAmount",
    "serviceCallAmount",
    "manualSubtotal",
    "taxMode",
    "taxValue",
    "depositAmount",
    "authEstimateText",
    "termOtherExplain",
    "paymentInfo",
    "authSigTyped",
    "compSigTyped",
  ];

  const BOOL_FIELDS = [
    "overrideSubtotal",
    "syncAuthEstimate",
    "termCash",
    "termCheck",
    "termCc",
    "termOther",
  ];

  function populateFormFromState() {
    for (const key of TEXT_FIELDS) {
      const el = $(key);
      if (el) el.value = state[key] ?? "";
    }
    for (const key of BOOL_FIELDS) {
      const el = $(key);
      if (el) el.checked = !!state[key];
    }
    syncConditionalInputs();
    restoreSignaturePad("authSigPad", state.authSigData);
    restoreSignaturePad("compSigPad", state.compSigData);
    renderPreview();
  }

  function syncConditionalInputs() {
    $("manualSubtotalWrap").hidden = !state.overrideSubtotal;
    $("termOtherExplainWrap").hidden = !state.termOther;
    $("taxValueLabel").textContent = state.taxMode === "percent" ? "Tax Rate (%)" : "Tax Amount ($)";
    $("authEstimateText").disabled = !!state.syncAuthEstimate;
  }

  function populateSettingsForm() {
    $("cfgCompanyName").value = settings.companyName || "";
    $("cfgServicesLine").value = settings.servicesLine || "";
    $("cfgContactLine").value = settings.contactLine || "";
    $("cfgWebsite").value = settings.website || "";
    $("cfgEmail").value = settings.email || "";
    $("cfgFooterLeft").value = settings.footerLeft || "";
    $("cfgFooterRight").value = settings.footerRight || "";
    $("cfgDefaultTech").value = settings.defaultTech || "";
    $("cfgNextInvoiceNo").value = settings.nextInvoiceNo || 1001;
    $("cfgInvoicePrefix").value = settings.invoicePrefix || "";
    $("cfgStripPaymentOnSave").checked = !!settings.stripPaymentOnSave;
    $("cfgShowLogo").checked = !!settings.showLogo;
    $("cfgAuthText").value = settings.authText || "";
    $("cfgLiabilityText").value = settings.liabilityText || "";
    $("cfgHourlyNotice").value = settings.hourlyNotice || "";
  }

  function readSettingsFromForm() {
    settings.companyName = $("cfgCompanyName").value.trim() || DEFAULT_SETTINGS.companyName;
    settings.servicesLine = $("cfgServicesLine").value.trim();
    settings.contactLine = $("cfgContactLine").value.trim();
    settings.website = $("cfgWebsite").value.trim();
    settings.email = $("cfgEmail").value.trim();
    settings.footerLeft = $("cfgFooterLeft").value.trim();
    settings.footerRight = $("cfgFooterRight").value.trim();
    settings.defaultTech = $("cfgDefaultTech").value.trim() || "Harry";
    const nxt = parseInt($("cfgNextInvoiceNo").value, 10);
    settings.nextInvoiceNo = Number.isFinite(nxt) && nxt > 0 ? nxt : 1001;
    settings.invoicePrefix = $("cfgInvoicePrefix").value;
    settings.stripPaymentOnSave = $("cfgStripPaymentOnSave").checked;
    settings.showLogo = $("cfgShowLogo").checked;
    settings.authText = $("cfgAuthText").value.trim();
    settings.liabilityText = $("cfgLiabilityText").value.trim();
    settings.hourlyNotice = $("cfgHourlyNotice").value.trim();
  }

  // ---------- LIVE PREVIEW RENDER ----------
  function renderPreview() {
    const calcs = computeTotals(state);

    // Company Header & Static Copy
    $("pvCompanyName").textContent = settings.companyName;
    $("pvServicesLine").textContent = settings.servicesLine;
    $("pvContactLine").textContent = settings.contactLine;
    $("pvWebsite").textContent = settings.website;
    $("pvEmail").textContent = settings.email;
    $("pvFooterLeft").textContent = settings.footerLeft;
    $("pvFooterRight").textContent = settings.footerRight;
    $("pvLogo").classList.toggle("hidden-logo", !settings.showLogo);
    $("pvHourlyNotice").textContent = settings.hourlyNotice;
    $("pvLiabilityParagraph").textContent = settings.liabilityText;

    // Authorization paragraph with underline estimate slot
    const estVal = state.syncAuthEstimate
      ? calcs.diagnosis > 0
        ? calcs.diagnosis.toFixed(2)
        : ""
      : state.authEstimateText.trim();
    const authPara = $("pvAuthParagraph");
    authPara.textContent = "";
    authPara.appendChild(document.createTextNode("An estimate of $"));
    const span = document.createElement("span");
    span.className = "inv-est-blank";
    span.textContent = estVal || "\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0";
    authPara.appendChild(span);
    authPara.appendChild(document.createTextNode(" includes " + settings.authText));

    // Customer & Job
    $("pvCustomerName").textContent = state.customerName;
    $("pvCellPhone").textContent = state.cellPhone;
    $("pvDateOfService").textContent = formatDisplayDate(state.dateOfService);
    $("pvInvoiceNo").textContent = state.invoiceNo;
    $("pvAddress").textContent = state.address;
    $("pvCustomerEmail").textContent = state.email;

    // Equipment
    $("pvApp1Type").textContent = state.app1Type;
    $("pvApp1Model").textContent = state.app1Model;
    $("pvApp1Serial").textContent = state.app1Serial;
    $("pvApp2Type").textContent = state.app2Type;
    $("pvApp2Model").textContent = state.app2Model;
    $("pvApp2Serial").textContent = state.app2Serial;
    $("pvHvac3Type").textContent = state.hvac3Type;
    $("pvHvac3Model").textContent = state.hvac3Model;
    $("pvHvac3Serial").textContent = state.hvac3Serial;
    $("pvHvac4Type").textContent = state.hvac4Type;
    $("pvHvac4Model").textContent = state.hvac4Model;
    $("pvHvac4Serial").textContent = state.hvac4Serial;

    // Service text
    $("pvNatureOfService").textContent = state.natureOfService;
    $("pvServicePerformed").textContent = state.servicePerformed;
    $("pvExtraNotes").textContent = state.extraNotes;

    // Payment & Terms
    $("pvPaymentInfo").textContent = state.paymentInfo;
    $("pvChkCash").classList.toggle("checked", !!state.termCash);
    $("pvChkCheck").classList.toggle("checked", !!state.termCheck);
    $("pvChkCc").classList.toggle("checked", !!state.termCc);
    $("pvChkOther").classList.toggle("checked", !!state.termOther);
    $("pvOtherExplain").textContent =
      state.termOther && state.termOtherExplain ? " " + state.termOtherExplain : "";
    $("pvTechnician").textContent = state.technician;

    // Totals (Sidebar Summary + Sheet)
    $("sumSubtotal").textContent = formatMoney(calcs.subtotal);
    $("sumTax").textContent = formatMoney(calcs.tax);
    $("sumTotal").textContent = formatMoney(calcs.total);
    $("sumDeposit").textContent = formatMoney(calcs.deposit);
    $("sumDue").textContent = formatMoney(calcs.payThisAmount);

    $("pvDiagnosis").textContent = calcs.diagnosis > 0 ? formatMoney(calcs.diagnosis) : "";
    $("pvServiceCall").textContent = formatMoney(calcs.serviceCall);
    $("pvSubtotal").textContent = formatMoney(calcs.subtotal);
    $("pvTaxLabel").textContent =
      state.taxMode === "percent" && calcs.taxInput > 0 ? `TAX (${calcs.taxInput}%)` : "TAX";
    $("pvTax").textContent = calcs.tax > 0 ? formatMoney(calcs.tax) : "";
    $("pvTotal").textContent = formatMoney(calcs.total);
    $("pvDeposit").textContent = calcs.deposit > 0 ? formatMoney(calcs.deposit) : "";
    $("pvPayThisAmount").textContent = formatMoney(calcs.payThisAmount);

    // Signatures
    updateSigPreview("auth", state.authSigData, state.authSigTyped);
    updateSigPreview("comp", state.compSigData, state.compSigTyped);
  }

  function updateSigPreview(prefix, imgData, typed) {
    const imgEl = $(prefix === "auth" ? "pvAuthSigImg" : "pvCompSigImg");
    const typedEl = $(prefix === "auth" ? "pvAuthSigTyped" : "pvCompSigTyped");
    if (imgData) {
      imgEl.src = imgData;
      imgEl.hidden = false;
      typedEl.hidden = true;
    } else if (typed && typed.trim()) {
      imgEl.hidden = true;
      typedEl.textContent = typed.trim();
      typedEl.hidden = false;
    } else {
      imgEl.hidden = true;
      imgEl.removeAttribute("src");
      typedEl.hidden = true;
    }
  }

  function scheduleDraftSave() {
    const ind = $("saveStatus");
    ind.classList.add("saving");
    ind.innerHTML = '<span class="dot"></span> Saving...';
    clearTimeout(draftSaveTimer);
    draftSaveTimer = setTimeout(() => {
      state.updatedAt = new Date().toISOString();
      saveJson(STORAGE_KEYS.DRAFT, state);
      ind.classList.remove("saving");
      ind.innerHTML = '<span class="dot"></span> Draft saved';
    }, 320);
  }

  // ---------- SIGNATURE PADS ----------
  function initSignaturePad(canvasId, stateKey) {
    const canvas = $(canvasId);
    const ctx = canvas.getContext("2d");
    let drawing = false;
    let lastX = 0;
    let lastY = 0;

    function getPoint(e) {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY,
      };
    }

    canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const pt = getPoint(e);
      drawing = true;
      lastX = pt.x;
      lastY = pt.y;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.1, 0, Math.PI * 2);
      ctx.fillStyle = "#0b132b";
      ctx.fill();
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      e.preventDefault();
      const pt = getPoint(e);
      ctx.strokeStyle = "#0b132b";
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(lastX, lastY);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      lastX = pt.x;
      lastY = pt.y;
    });

    function finishStroke() {
      if (!drawing) return;
      drawing = false;
      state[stateKey] = canvas.toDataURL("image/png");
      renderPreview();
      scheduleDraftSave();
    }

    canvas.addEventListener("pointerup", finishStroke);
    canvas.addEventListener("pointercancel", finishStroke);
    canvas.addEventListener("pointerleave", finishStroke);
  }

  function restoreSignaturePad(canvasId, dataUrl) {
    const canvas = $(canvasId);
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!dataUrl) return;
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = dataUrl;
  }

  function clearSignature(canvasId, stateKey, typedId) {
    const canvas = $(canvasId);
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
    state[stateKey] = "";
    if (typedId) {
      state[typedId] = "";
      $(typedId).value = "";
    }
    renderPreview();
    scheduleDraftSave();
  }

  // ---------- HISTORY ----------
  function updateHistoryCount() {
    $("historyCount").textContent = String(history.length);
  }

  function saveCurrentToHistory() {
    const clone = JSON.parse(JSON.stringify(state));
    if (settings.stripPaymentOnSave) {
      clone.paymentInfo = "";
    }
    clone.updatedAt = new Date().toISOString();
    const calcs = computeTotals(clone);
    clone._cachedTotal = calcs.total;
    clone._cachedDue = calcs.payThisAmount;

    const existingIdx = history.findIndex((h) => h.id === clone.id);
    if (existingIdx >= 0) {
      history[existingIdx] = clone;
    } else {
      history.unshift(clone);
      // Bump nextInvoiceNo if current invoice matches it
      const match = String(clone.invoiceNo || "").match(/(\d+)$/);
      if (match) {
        const usedNum = parseInt(match[1], 10);
        if (usedNum >= (settings.nextInvoiceNo || 1001)) {
          settings.nextInvoiceNo = usedNum + 1;
          saveJson(STORAGE_KEYS.SETTINGS, settings);
          populateSettingsForm();
        }
      }
    }
    saveJson(STORAGE_KEYS.HISTORY, history);
    updateHistoryCount();
    toast(`Invoice #${clone.invoiceNo || "Draft"} saved to History`, "success");
  }

  function openHistoryModal() {
    $("historyModal").hidden = false;
    $("historySearch").value = "";
    renderHistoryList();
    setTimeout(() => $("historySearch").focus(), 40);
  }

  function closeHistoryModal() {
    $("historyModal").hidden = true;
  }

  function renderHistoryList() {
    const list = $("historyList");
    const q = $("historySearch").value.trim().toLowerCase();
    const filtered = history.filter((item) => {
      if (!q) return true;
      return [
        item.invoiceNo,
        item.customerName,
        item.cellPhone,
        item.dateOfService,
        item.address,
        item.technician,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });

    list.innerHTML = "";
    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "history-empty";
      empty.textContent =
        history.length === 0
          ? "No saved invoices yet. Click Save to keep a record of your invoices here."
          : "No invoices match your search.";
      list.appendChild(empty);
      return;
    }

    for (const item of filtered) {
      const calcs = computeTotals(item);
      const row = document.createElement("div");
      row.className = "history-item";

      const main = document.createElement("div");
      main.className = "hist-main";

      const top = document.createElement("div");
      top.className = "hist-top";
      top.innerHTML = `
        <span class="hist-invno">#${escapeHtml(item.invoiceNo || "—")}</span>
        <span class="hist-customer">${escapeHtml(item.customerName || "Unnamed Customer")}</span>
        <span class="status-pill ${escapeHtml(item.status || "Draft")}">${escapeHtml(item.status || "Draft")}</span>
      `;

      const meta = document.createElement("div");
      meta.className = "hist-meta";
      const bits = [];
      if (item.dateOfService) bits.push(formatDisplayDate(item.dateOfService));
      if (item.cellPhone) bits.push(item.cellPhone);
      if (item.technician) bits.push("Tech: " + item.technician);
      meta.textContent = bits.join("  •  ") || "No details";

      main.appendChild(top);
      main.appendChild(meta);

      const actions = document.createElement("div");
      actions.className = "hist-actions";

      const amt = document.createElement("span");
      amt.className = "hist-amount";
      amt.textContent = formatMoney(calcs.total);

      const btnLoad = document.createElement("button");
      btnLoad.className = "btn btn-primary btn-xs";
      btnLoad.textContent = "Open";
      btnLoad.addEventListener("click", () => {
        state = JSON.parse(JSON.stringify(item));
        saveJson(STORAGE_KEYS.DRAFT, state);
        populateFormFromState();
        closeHistoryModal();
        toast(`Loaded Invoice #${state.invoiceNo || "Draft"}`);
      });

      const btnDup = document.createElement("button");
      btnDup.className = "btn btn-outline btn-xs";
      btnDup.textContent = "Duplicate";
      btnDup.addEventListener("click", () => {
        const dup = JSON.parse(JSON.stringify(item));
        dup.id = "inv_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
        dup.invoiceNo = makeInvoiceNumber(settings.nextInvoiceNo || 1001);
        dup.dateOfService = todayIso();
        dup.status = "Draft";
        dup.authSigData = "";
        dup.authSigTyped = "";
        dup.compSigData = "";
        dup.compSigTyped = "";
        state = dup;
        saveJson(STORAGE_KEYS.DRAFT, state);
        populateFormFromState();
        closeHistoryModal();
        toast(`Duplicated as Invoice #${dup.invoiceNo}`);
      });

      const btnDel = document.createElement("button");
      btnDel.className = "btn btn-danger-ghost btn-xs";
      btnDel.textContent = "Delete";
      btnDel.addEventListener("click", () => {
        if (!confirm(`Delete saved Invoice #${item.invoiceNo || "Draft"}?`)) return;
        history = history.filter((h) => h.id !== item.id);
        saveJson(STORAGE_KEYS.HISTORY, history);
        updateHistoryCount();
        renderHistoryList();
        toast("Invoice deleted");
      });

      actions.append(amt, btnLoad, btnDup, btnDel);
      row.append(main, actions);
      list.appendChild(row);
    }
  }

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // ---------- ZOOM ----------
  function applyZoom(mode) {
    currentZoomMode = mode;
    document.querySelectorAll(".zoom-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.zoom === mode);
    });
    const wrap = $("previewZoomWrap");
    const scroller = $("previewScroll");
    let scale = 1;
    if (mode === "fit") {
      const availW = scroller.clientWidth - 44;
      const sheetW = 8.5 * 96; // 816px
      scale = Math.min(1, Math.max(0.42, availW / sheetW));
    } else {
      scale = parseFloat(mode) || 1;
    }
    wrap.style.transform = `scale(${scale})`;
    // Keep scroll area sized neatly around scaled sheet
    const sheetH = 11 * 96;
    wrap.style.marginBottom = `${Math.round(sheetH * (scale - 1))}px`;
  }

  // ---------- BACKUP ----------
  function exportBackup() {
    const payload = {
      app: "Capital HVAC Solutions Invoice Creator",
      exportedAt: new Date().toISOString(),
      settings,
      history,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Capital-HVAC-Backup-${todayIso()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Backup JSON downloaded", "success");
  }

  function importBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed.settings) {
          settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
          saveJson(STORAGE_KEYS.SETTINGS, settings);
          populateSettingsForm();
        }
        if (Array.isArray(parsed.history)) {
          const existingIds = new Set(history.map((h) => h.id));
          let added = 0;
          for (const item of parsed.history) {
            if (item && item.id && !existingIds.has(item.id)) {
              history.push(item);
              existingIds.add(item.id);
              added++;
            }
          }
          saveJson(STORAGE_KEYS.HISTORY, history);
          updateHistoryCount();
          renderPreview();
          toast(`Backup imported (${added} invoice${added === 1 ? "" : "s"} added)`, "success");
        } else {
          toast("Settings restored from backup", "success");
        }
      } catch {
        toast("Could not read backup file. Make sure it's a valid JSON backup.", "error");
      }
    };
    reader.readAsText(file);
  }

  // ---------- INIT ----------
  function init() {
    // Inject shared Capitol dome SVG
    if (window.CAPITOL_LOGO_SVG) {
      $("topbarLogo").innerHTML = window.CAPITOL_LOGO_SVG;
      $("pvLogo").innerHTML = window.CAPITOL_LOGO_SVG;
    }

    // Load draft or create fresh invoice
    const draft = loadJson(STORAGE_KEYS.DRAFT, null);
    state = draft ? { ...createBlankInvoice(false), ...draft } : createBlankInvoice(true);
    if (!state.dateOfService) state.dateOfService = todayIso();

    populateSettingsForm();
    populateFormFromState();
    updateHistoryCount();

    // Tab navigation
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Click on live preview to jump to matching editor tab
    document.querySelectorAll("[data-jump]").forEach((el) => {
      el.addEventListener("click", () => switchTab(el.dataset.jump));
    });

    // Form input listeners
    for (const key of TEXT_FIELDS) {
      const el = $(key);
      if (!el) continue;
      const evt = el.tagName === "SELECT" ? "change" : "input";
      el.addEventListener(evt, () => {
        state[key] = el.value;
        if (key === "taxMode") syncConditionalInputs();
        renderPreview();
        scheduleDraftSave();
      });
    }

    for (const key of BOOL_FIELDS) {
      const el = $(key);
      if (!el) continue;
      el.addEventListener("change", () => {
        state[key] = el.checked;
        syncConditionalInputs();
        renderPreview();
        scheduleDraftSave();
      });
    }

    // Signature pads
    initSignaturePad("authSigPad", "authSigData");
    initSignaturePad("compSigPad", "compSigData");
    $("btnClearAuthSig").addEventListener("click", () =>
      clearSignature("authSigPad", "authSigData", "authSigTyped")
    );
    $("btnClearCompSig").addEventListener("click", () =>
      clearSignature("compSigPad", "compSigData", "compSigTyped")
    );

    // Topbar actions
    $("btnNew").addEventListener("click", () => {
      const hasData = state.customerName || state.servicePerformed || numVal(state.diagnosisAmount) > 0;
      if (hasData && !confirm("Start a brand new blank invoice? (Tip: click Save first if you want to keep the current one in History.)")) {
        return;
      }
      state = createBlankInvoice(true);
      saveJson(STORAGE_KEYS.DRAFT, state);
      populateFormFromState();
      switchTab("job");
      toast(`Started Invoice #${state.invoiceNo}`);
    });

    $("btnSaveHistory").addEventListener("click", saveCurrentToHistory);
    $("btnHistory").addEventListener("click", openHistoryModal);
    $("btnCloseHistory").addEventListener("click", closeHistoryModal);
    $("historyModal").addEventListener("click", (e) => {
      if (e.target === $("historyModal")) closeHistoryModal();
    });
    $("historySearch").addEventListener("input", renderHistoryList);

    // Print
    $("btnPrint").addEventListener("click", () => {
      const prevTitle = document.title;
      document.title = `Capital-HVAC-Invoice-${state.invoiceNo || "Draft"}`;
      window.print();
      setTimeout(() => {
        document.title = prevTitle;
      }, 400);
    });

    // Save PDF
    $("btnExportPdf").addEventListener("click", async () => {
      const btn = $("btnExportPdf");
      btn.disabled = true;
      try {
        const calcs = computeTotals(state);
        const name = await window.InvoiceExporter.exportPdf(
          state,
          settings,
          calcs,
          formatDisplayDate(state.dateOfService)
        );
        toast(`Downloaded ${name}`, "success");
      } catch (err) {
        console.error(err);
        toast("PDF export failed. You can also use Print → Save as PDF.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    // Save JPG
    $("btnExportJpg").addEventListener("click", async () => {
      const btn = $("btnExportJpg");
      btn.disabled = true;
      try {
        const calcs = computeTotals(state);
        const name = await window.InvoiceExporter.exportJpg(
          state,
          settings,
          calcs,
          formatDisplayDate(state.dateOfService)
        );
        toast(`Downloaded ${name}`, "success");
      } catch (err) {
        console.error(err);
        toast("JPG export failed.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    // Settings
    $("btnSaveSettings").addEventListener("click", () => {
      readSettingsFromForm();
      saveJson(STORAGE_KEYS.SETTINGS, settings);
      renderPreview();
      toast("Company defaults saved", "success");
    });

    $("btnResetSettings").addEventListener("click", () => {
      if (!confirm("Reset company header and legal text back to original Capital HVAC Solutions defaults?")) return;
      settings = { ...DEFAULT_SETTINGS };
      saveJson(STORAGE_KEYS.SETTINGS, settings);
      populateSettingsForm();
      renderPreview();
      toast("Defaults restored");
    });

    // Live-update preview while editing company settings
    [
      "cfgCompanyName",
      "cfgServicesLine",
      "cfgContactLine",
      "cfgWebsite",
      "cfgEmail",
      "cfgFooterLeft",
      "cfgFooterRight",
      "cfgShowLogo",
      "cfgAuthText",
      "cfgLiabilityText",
      "cfgHourlyNotice",
    ].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener(el.type === "checkbox" ? "change" : "input", () => {
        readSettingsFromForm();
        renderPreview();
      });
    });

    // Backup export / import
    $("btnBackupExport").addEventListener("click", exportBackup);
    $("inputBackupImport").addEventListener("change", (e) => {
      importBackup(e.target.files[0]);
      e.target.value = "";
    });

    // Zoom controls
    document.querySelectorAll(".zoom-btn").forEach((btn) => {
      btn.addEventListener("click", () => applyZoom(btn.dataset.zoom));
    });
    window.addEventListener("resize", () => {
      if (currentZoomMode === "fit") applyZoom("fit");
    });
    requestAnimationFrame(() => applyZoom("fit"));

    // Keyboard shortcuts
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveCurrentToHistory();
      } else if (e.key === "Escape" && !$("historyModal").hidden) {
        closeHistoryModal();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
