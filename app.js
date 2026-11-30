(() => {
  const BASE_WIDTH = 1800;
  const BASE_HEIGHT = 2050;
  const PANEL_W = 870;
  const PANEL_H = 655;

  const PANEL_LAYOUT = [
    { id: "A", x: 20,  y: 20,   defaultMode: "PPL, 10×" },
    { id: "B", x: 910, y: 20,   defaultMode: "XPL, 10×" },
    { id: "C", x: 20,  y: 695,  defaultMode: "PPL, 20×" },
    { id: "D", x: 910, y: 695,  defaultMode: "XPL, 20×" },
    { id: "E", x: 20,  y: 1370, defaultMode: "PPL, 10×" },
    { id: "F", x: 910, y: 1370, defaultMode: "XPL, 10×" },
  ];

  // Application State
  const state = {
    activePanelId: "A",
    activeTool: "select", // select | pan | text | arrow | circle
    viewZoom: 0.42,
    selectedAnnotationId: null,
    showOuterBorder: true,
    showCaption: false,
    captionText: "شکل ۱. تصاویر میکروسکوپی...",
    captionFontSize: 34,
    captionDir: "rtl",
    panels: {},
    annotations: [], // { id, panelId, type: 'text'|'arrow'|'circle', ... }
  };

  for (const p of PANEL_LAYOUT) {
    state.panels[p.id] = {
      id: p.id,
      x: p.x,
      y: p.y,
      w: PANEL_W,
      h: PANEL_H,
      letter: p.id,
      modeText: p.defaultMode,
      scaleText: "200 µm",
      scaleBarWidth: 160,
      image: null,      // HTMLImageElement
      imageSrc: null,   // Data URL for saving/export
      originalImageSrc: null, // Uncropped original Data URL
      scaleLocked: false,
      origUmPerPx: null,
      baseCoverScale: 1,
      imgScale: 1,
      imgOffsetX: 0,
      imgOffsetY: 0,
    };
  }

  // DOM Elements
  const canvas = document.getElementById("mainCanvas");
  const ctx = canvas.getContext("2d");
  const viewportArea = document.getElementById("viewportArea");
  const canvasScroll = document.getElementById("canvasScroll");
  const viewZoomLabel = document.getElementById("viewZoomLabel");
  const toolHint = document.getElementById("toolHint");

  const activePanelBadge = document.getElementById("activePanelBadge");
  const panelNameInline = document.getElementById("panelNameInline");
  const panelTabs = document.querySelectorAll(".panel-tab");

  const singlePhotoInput = document.getElementById("singlePhotoInput");
  const batchUploadInput = document.getElementById("batchUploadInput");
  const openCropBtn = document.getElementById("openCropBtn");
  const removePhotoBtn = document.getElementById("removePhotoBtn");
  const photoZoomSlider = document.getElementById("photoZoomSlider");
  const photoZoomVal = document.getElementById("photoZoomVal");
  const fitCoverBtn = document.getElementById("fitCoverBtn");
  const fitContainBtn = document.getElementById("fitContainBtn");

  const panelLetterInput = document.getElementById("panelLetterInput");
  const panelModeInput = document.getElementById("panelModeInput");
  const panelScaleInput = document.getElementById("panelScaleInput");
  const scaleBarWidthInput = document.getElementById("scaleBarWidthInput");
  const applyScaleAllBtn = document.getElementById("applyScaleAllBtn");
  const scaleLockBadge = document.getElementById("scaleLockBadge");
  const scaleReadoutBox = document.getElementById("scaleReadoutBox");
  const scaleReadoutText = document.getElementById("scaleReadoutText");
  const lockCurrentScaleBtn = document.getElementById("lockCurrentScaleBtn");
  const calibrate2PtBtn = document.getElementById("calibrate2PtBtn");
  const autoTrackScaleToggle = document.getElementById("autoTrackScaleToggle");
  const autoStepScaleToggle = document.getElementById("autoStepScaleToggle");
  const unlockScaleBtn = document.getElementById("unlockScaleBtn");

  // Annotation Inspector
  const annotationInspector = document.getElementById("annotationInspector");
  const deleteAnnotationBtn = document.getElementById("deleteAnnotationBtn");
  const annTextGroup = document.getElementById("annTextGroup");
  const annTextInput = document.getElementById("annTextInput");
  const annFontSizeInput = document.getElementById("annFontSizeInput");
  const annBoldBtn = document.getElementById("annBoldBtn");
  const annItalicBtn = document.getElementById("annItalicBtn");
  const annStrokeGroup = document.getElementById("annStrokeGroup");
  const annStrokeWidthInput = document.getElementById("annStrokeWidthInput");
  const annRadiusWrap = document.getElementById("annRadiusWrap");
  const annRadiusInput = document.getElementById("annRadiusInput");
  const annColorInput = document.getElementById("annColorInput");
  const annHaloToggle = document.getElementById("annHaloToggle");

  // Caption & Global
  const showOuterBorderToggle = document.getElementById("showOuterBorderToggle");
  const showCaptionToggle = document.getElementById("showCaptionToggle");
  const captionFields = document.getElementById("captionFields");
  const captionTextInput = document.getElementById("captionTextInput");
  const captionFontSizeInput = document.getElementById("captionFontSizeInput");
  const captionDirSelect = document.getElementById("captionDirSelect");

  // Export & Project
  const exportScaleSelect = document.getElementById("exportScaleSelect");
  const exportPngBtn = document.getElementById("exportPngBtn");
  const saveProjectBtn = document.getElementById("saveProjectBtn");
  const loadProjectInput = document.getElementById("loadProjectInput");

  // Interaction State
  let dragState = null;

  function updatePanelBaselineFromCurrent(p) {
    if (!p || !p.image) return;
    const um = ScaleEngine.parseScaleTextToUm(p.scaleText);
    if (!um) return;
    p.origUmPerPx = ScaleEngine.calibrateFromPanelBar(um, p.scaleBarWidth, p.imgScale);
  }

  function recalcScaleBarForPanel(p, forceAutoStep = null) {
    if (!p || !p.image || !p.origUmPerPx) return;
    if (!p.scaleLocked && !autoTrackScaleToggle.checked) return;

    const useAutoStep = forceAutoStep !== null ? forceAutoStep : autoStepScaleToggle.checked;
    const preferredUm = ScaleEngine.parseScaleTextToUm(p.scaleText) || 200;
    const res = ScaleEngine.computePanelScale(p.origUmPerPx, p.imgScale, {
      autoStep: useAutoStep,
      preferredUm,
    });
    if (!res) return;
    p.scaleText = res.scaleText;
    p.scaleBarWidth = res.scaleBarWidth;
  }

  function uid() {
    return "ann_" + Math.random().toString(36).slice(2, 10);
  }

  function getActivePanel() {
    return state.panels[state.activePanelId];
  }

  function getSelectedAnnotation() {
    return state.annotations.find((a) => a.id === state.selectedAnnotationId) || null;
  }

  // Compute caption height dynamically
  function getCaptionMetrics(targetCtx, text, fontSize, maxWidth) {
    if (!state.showCaption || !text.trim()) {
      return { lines: [], height: 0 };
    }
    targetCtx.save();
    targetCtx.font = `${fontSize}px "Vazirmatn", "Segoe UI", Tahoma, Arial, sans-serif`;
    const paragraphs = text.split("\n");
    const lines = [];
    for (const para of paragraphs) {
      const words = para.split(/\s+/);
      let current = "";
      for (const word of words) {
        const test = current ? current + " " + word : word;
        if (targetCtx.measureText(test).width > maxWidth && current) {
          lines.push(current);
          current = word;
        } else {
          current = test;
        }
      }
      if (current) lines.push(current);
    }
    targetCtx.restore();
    const lineHeight = fontSize * 1.55;
    const height = Math.max(100, lines.length * lineHeight + 56);
    return { lines, height, lineHeight };
  }

  function getTotalDimensions() {
    const cap = getCaptionMetrics(ctx, state.captionText, state.captionFontSize, BASE_WIDTH - 90);
    return {
      width: BASE_WIDTH,
      height: BASE_HEIGHT + cap.height,
      caption: cap,
    };
  }

  // Render entire figure to any 2D context (preview or high-res export)
  function renderFigure(targetCtx, scaleFactor = 1, isExport = false) {
    const dims = getTotalDimensions();
    targetCtx.save();
    targetCtx.scale(scaleFactor, scaleFactor);

    // White background
    targetCtx.fillStyle = "#ffffff";
    targetCtx.fillRect(0, 0, dims.width, dims.height);

    // Render each panel
    for (const layout of PANEL_LAYOUT) {
      const p = state.panels[layout.id];
      const isActive = !isExport && state.activePanelId === p.id;

      // Clip to panel box
      targetCtx.save();
      targetCtx.beginPath();
      targetCtx.rect(p.x, p.y, p.w, p.h);
      targetCtx.clip();

      // Background placeholder (white when image is loaded so circular crops look clean)
      targetCtx.fillStyle = p.image ? "#ffffff" : "#e2e8f0";
      targetCtx.fillRect(p.x, p.y, p.w, p.h);

      if (p.image) {
        const drawW = p.image.width * p.imgScale;
        const drawH = p.image.height * p.imgScale;
        const drawX = p.x + p.w / 2 - drawW / 2 + p.imgOffsetX;
        const drawY = p.y + p.h / 2 - drawH / 2 + p.imgOffsetY;
        targetCtx.drawImage(p.image, drawX, drawY, drawW, drawH);
      } else if (!isExport) {
        // Empty placeholder prompt
        targetCtx.fillStyle = "#64748b";
        targetCtx.font = 'bold 28px "Vazirmatn", Tahoma, Arial, sans-serif';
        targetCtx.textAlign = "center";
        targetCtx.textBaseline = "middle";
        targetCtx.fillText(`پنل ${p.letter} — عکس را اینجا بکشید یا انتخاب کنید`, p.x + p.w / 2, p.y + p.h / 2);
      }

      // Draw annotations belonging to this panel (clipped inside panel)
      const panelAnns = state.annotations.filter((a) => a.panelId === p.id);
      for (const ann of panelAnns) {
        drawAnnotation(targetCtx, ann, !isExport && ann.id === state.selectedAnnotationId);
      }

      // Top-left Panel Letter Badge (matching Petrography_Figma.svg + sample)
      targetCtx.direction = "ltr";
      if (p.letter.trim()) {
        targetCtx.font = "bold 44px Arial, sans-serif";
        const textW = targetCtx.measureText(p.letter).width;
        const boxW = Math.max(60, textW + 24);
        const boxH = 60;
        const bx = p.x + 14;
        const by = p.y + 14;

        targetCtx.fillStyle = "#ffffff";
        targetCtx.fillRect(bx, by, boxW, boxH);
        targetCtx.strokeStyle = "#222222";
        targetCtx.lineWidth = 1.5;
        targetCtx.strokeRect(bx, by, boxW, boxH);

        targetCtx.fillStyle = "#000000";
        targetCtx.textAlign = "center";
        targetCtx.textBaseline = "middle";
        targetCtx.fillText(p.letter, bx + boxW / 2, by + boxH / 2 + 2);
      }

      // Bottom-left Mode Badge (e.g., PPL, 10×)
      if (p.modeText.trim()) {
        targetCtx.font = "bold 28px Arial, sans-serif";
        const textW = targetCtx.measureText(p.modeText).width;
        const boxW = Math.max(105, textW + 32);
        const boxH = 48;
        const bx = p.x + 14;
        const by = p.y + p.h - 14 - boxH;

        targetCtx.fillStyle = "#ffffff";
        targetCtx.fillRect(bx, by, boxW, boxH);
        targetCtx.strokeStyle = "#222222";
        targetCtx.lineWidth = 1.5;
        targetCtx.strokeRect(bx, by, boxW, boxH);

        targetCtx.fillStyle = "#000000";
        targetCtx.textAlign = "center";
        targetCtx.textBaseline = "middle";
        targetCtx.fillText(p.modeText, bx + boxW / 2, by + boxH / 2 + 1);
      }

      // Bottom-right Scale Bar (e.g., 200 µm + bar with ticks)
      if (p.scaleText.trim()) {
        const barW = p.scaleBarWidth;
        const boxW = Math.max(210, barW + 50);
        const boxH = 75;
        const bx = p.x + p.w - 15 - boxW;
        const by = p.y + p.h - 15 - boxH;

        targetCtx.fillStyle = "#ffffff";
        targetCtx.fillRect(bx, by, boxW, boxH);
        targetCtx.strokeStyle = "#222222";
        targetCtx.lineWidth = 1.5;
        targetCtx.strokeRect(bx, by, boxW, boxH);

        targetCtx.fillStyle = "#000000";
        targetCtx.font = "bold 28px Arial, sans-serif";
        targetCtx.textAlign = "center";
        targetCtx.textBaseline = "middle";
        targetCtx.fillText(p.scaleText, bx + boxW / 2, by + 27);

        // Scale bar line + end ticks
        const lineX1 = bx + (boxW - barW) / 2;
        const lineX2 = lineX1 + barW;
        const lineY = by + 56;
        targetCtx.strokeStyle = "#000000";
        targetCtx.lineWidth = 6;
        targetCtx.beginPath();
        targetCtx.moveTo(lineX1, lineY);
        targetCtx.lineTo(lineX2, lineY);
        targetCtx.stroke();

        // End ticks
        targetCtx.lineWidth = 4;
        targetCtx.beginPath();
        targetCtx.moveTo(lineX1, lineY - 7);
        targetCtx.lineTo(lineX1, lineY + 7);
        targetCtx.moveTo(lineX2, lineY - 7);
        targetCtx.lineTo(lineX2, lineY + 7);
        targetCtx.stroke();
      }

      targetCtx.restore(); // end panel clip

      // Panel border
      targetCtx.strokeStyle = isActive ? "#0284c7" : "#222222";
      targetCtx.lineWidth = isActive ? 5 : 2.5;
      targetCtx.strokeRect(p.x, p.y, p.w, p.h);
    }

    // Optional Caption Box
    if (state.showCaption && dims.caption.lines.length > 0) {
      const capY = BASE_HEIGHT;
      const capLines = dims.caption.lines;
      const lineH = dims.caption.lineHeight;
      targetCtx.save();
      targetCtx.fillStyle = "#111111";
      targetCtx.font = `${state.captionFontSize}px "Vazirmatn", "Segoe UI", Tahoma, Arial, sans-serif`;
      targetCtx.direction = state.captionDir;
      targetCtx.textAlign = state.captionDir === "rtl" ? "right" : "left";
      targetCtx.textBaseline = "top";
      const textX = state.captionDir === "rtl" ? BASE_WIDTH - 40 : 40;
      let curY = capY + 20;
      for (const line of capLines) {
        targetCtx.fillText(line, textX, curY);
        curY += lineH;
      }
      targetCtx.restore();
    }

    // Optional outer border (like sample figure)
    if (state.showOuterBorder) {
      targetCtx.strokeStyle = "#111111";
      targetCtx.lineWidth = 3;
      targetCtx.strokeRect(4, 4, dims.width - 8, dims.height - 8);
    }

    targetCtx.restore();
  }

  function drawAnnotation(targetCtx, ann, isSelected) {
    targetCtx.save();
    if (ann.type === "text") {
      const style = `${ann.italic ? "italic " : ""}${ann.bold ? "bold " : ""}${ann.fontSize}px "Times New Roman", Georgia, serif`;
      targetCtx.font = style;
      targetCtx.textAlign = "center";
      targetCtx.textBaseline = "middle";
      targetCtx.lineJoin = "round";
      targetCtx.miterLimit = 2;

      if (ann.halo) {
        targetCtx.strokeStyle = "#ffffff";
        targetCtx.lineWidth = Math.max(5, Math.round(ann.fontSize * 0.2));
        targetCtx.strokeText(ann.text, ann.x, ann.y);
      }
      targetCtx.fillStyle = ann.color;
      targetCtx.fillText(ann.text, ann.x, ann.y);

      if (isSelected) {
        const w = targetCtx.measureText(ann.text).width + 18;
        const h = ann.fontSize + 14;
        targetCtx.strokeStyle = "#38bdf8";
        targetCtx.lineWidth = 2.5;
        targetCtx.setLineDash([6, 4]);
        targetCtx.strokeRect(ann.x - w / 2, ann.y - h / 2, w, h);
      }
    } else if (ann.type === "arrow") {
      const drawArrowShape = (strokeColor, width, headExtra = 0) => {
        const dx = ann.x2 - ann.x1;
        const dy = ann.y2 - ann.y1;
        const angle = Math.atan2(dy, dx);
        const headLen = Math.max(16, ann.strokeWidth * 4.2) + headExtra;

        // Line shortened slightly so tip is sharp
        const endX = ann.x2 - Math.cos(angle) * (headLen * 0.65);
        const endY = ann.y2 - Math.sin(angle) * (headLen * 0.65);

        targetCtx.strokeStyle = strokeColor;
        targetCtx.fillStyle = strokeColor;
        targetCtx.lineWidth = width;
        targetCtx.lineCap = "round";

        targetCtx.beginPath();
        targetCtx.moveTo(ann.x1, ann.y1);
        targetCtx.lineTo(endX, endY);
        targetCtx.stroke();

        // Arrowhead
        targetCtx.beginPath();
        targetCtx.moveTo(ann.x2, ann.y2);
        targetCtx.lineTo(
          ann.x2 - headLen * Math.cos(angle - Math.PI / 7),
          ann.y2 - headLen * Math.sin(angle - Math.PI / 7)
        );
        targetCtx.lineTo(
          ann.x2 - headLen * Math.cos(angle + Math.PI / 7),
          ann.y2 - headLen * Math.sin(angle + Math.PI / 7)
        );
        targetCtx.closePath();
        targetCtx.fill();
      };

      if (ann.halo) {
        drawArrowShape("#ffffff", ann.strokeWidth + 5, 4);
      }
      drawArrowShape(ann.color, ann.strokeWidth, 0);

      if (isSelected) {
        drawHandle(targetCtx, ann.x1, ann.y1);
        drawHandle(targetCtx, ann.x2, ann.y2);
      }
    } else if (ann.type === "circle") {
      if (ann.halo) {
        targetCtx.strokeStyle = "#ffffff";
        targetCtx.lineWidth = ann.strokeWidth + 4;
        targetCtx.beginPath();
        targetCtx.arc(ann.x, ann.y, ann.r, 0, Math.PI * 2);
        targetCtx.stroke();
      }
      targetCtx.strokeStyle = ann.color;
      targetCtx.lineWidth = ann.strokeWidth;
      targetCtx.beginPath();
      targetCtx.arc(ann.x, ann.y, ann.r, 0, Math.PI * 2);
      targetCtx.stroke();

      if (isSelected) {
        targetCtx.strokeStyle = "#38bdf8";
        targetCtx.lineWidth = 2;
        targetCtx.setLineDash([5, 4]);
        targetCtx.strokeRect(ann.x - ann.r - 6, ann.y - ann.r - 6, ann.r * 2 + 12, ann.r * 2 + 12);
        targetCtx.setLineDash([]);
        drawHandle(targetCtx, ann.x + ann.r, ann.y);
      }
    }
    targetCtx.restore();
  }

  function drawHandle(targetCtx, x, y) {
    targetCtx.save();
    targetCtx.fillStyle = "#38bdf8";
    targetCtx.strokeStyle = "#ffffff";
    targetCtx.lineWidth = 2.5;
    targetCtx.beginPath();
    targetCtx.arc(x, y, 8, 0, Math.PI * 2);
    targetCtx.fill();
    targetCtx.stroke();
    targetCtx.restore();
  }

  function redraw() {
    const dims = getTotalDimensions();
    const displayW = Math.round(dims.width * state.viewZoom);
    const displayH = Math.round(dims.height * state.viewZoom);
    if (canvas.width !== displayW || canvas.height !== displayH) {
      canvas.width = displayW;
      canvas.height = displayH;
    }
    renderFigure(ctx, state.viewZoom, false);
  }

  // Coordinate conversion: MouseEvent -> Figure coordinates (1800 x 2050+)
  function getFigureCoords(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / state.viewZoom,
      y: (e.clientY - rect.top) / state.viewZoom,
    };
  }

  function findPanelAt(x, y) {
    for (const layout of PANEL_LAYOUT) {
      const p = state.panels[layout.id];
      if (x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h) {
        return p;
      }
    }
    return null;
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
    if (l2 === 0) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
  }

  function hitTestAnnotation(x, y) {
    // Check handles of selected annotation first
    const sel = getSelectedAnnotation();
    if (sel) {
      if (sel.type === "arrow") {
        if (Math.hypot(x - sel.x1, y - sel.y1) <= 16) return { ann: sel, handle: "p1" };
        if (Math.hypot(x - sel.x2, y - sel.y2) <= 16) return { ann: sel, handle: "p2" };
      } else if (sel.type === "circle") {
        if (Math.hypot(x - (sel.x + sel.r), y - sel.y) <= 16) return { ann: sel, handle: "radius" };
      }
    }

    // Reverse order (topmost first)
    for (let i = state.annotations.length - 1; i >= 0; i--) {
      const ann = state.annotations[i];
      if (ann.type === "text") {
        ctx.save();
        ctx.font = `${ann.italic ? "italic " : ""}${ann.bold ? "bold " : ""}${ann.fontSize}px "Times New Roman", Georgia, serif`;
        const w = Math.max(40, ctx.measureText(ann.text).width + 20);
        const h = ann.fontSize + 18;
        ctx.restore();
        if (x >= ann.x - w / 2 && x <= ann.x + w / 2 && y >= ann.y - h / 2 && y <= ann.y + h / 2) {
          return { ann, handle: "move" };
        }
      } else if (ann.type === "arrow") {
        if (distToSegment(x, y, ann.x1, ann.y1, ann.x2, ann.y2) <= 16) {
          return { ann, handle: "move" };
        }
      } else if (ann.type === "circle") {
        const d = Math.hypot(x - ann.x, y - ann.y);
        if (Math.abs(d - ann.r) <= 16 || d <= ann.r) {
          return { ann, handle: "move" };
        }
      }
    }
    return null;
  }

  // Sync UI with State
  function syncInspector() {
    const p = getActivePanel();
    activePanelBadge.textContent = `پنل ${p.id}`;
    panelNameInline.textContent = p.id;

    panelTabs.forEach((btn) => {
      const pid = btn.dataset.panel;
      const lp = state.panels[pid];
      btn.classList.toggle("active", pid === state.activePanelId);
      btn.classList.toggle("has-photo", Boolean(lp.image));
      const metaEl = document.getElementById(`layerMeta${pid}`);
      if (metaEl) {
        const lockIcon = lp.scaleLocked ? "🔒 " : "";
        metaEl.textContent = `${lockIcon}${lp.modeText || "—"} • ${lp.scaleText || "—"}`;
      }
    });

    panelLetterInput.value = p.letter;
    panelModeInput.value = p.modeText;
    panelScaleInput.value = p.scaleText;
    scaleBarWidthInput.value = Math.min(200, Math.max(80, Math.round(p.scaleBarWidth)));
    scaleBarWidthInput.disabled = p.scaleLocked;
    openCropBtn.disabled = !p.image;
    removePhotoBtn.disabled = !p.image;

    if (p.image && p.origUmPerPx) {
      const panelUmPerPx = p.origUmPerPx / p.imgScale;
      scaleReadoutBox.classList.remove("hidden");
      scaleReadoutText.textContent = `1 px = ${panelUmPerPx.toFixed(3)} µm • خط مقیاس = ${Math.round(p.scaleBarWidth)} px`;
      if (p.scaleLocked) {
        scaleLockBadge.textContent = "🔒 کالیبره‌شده";
        scaleLockBadge.className = "badge badge-locked";
        unlockScaleBtn.classList.remove("hidden");
      } else {
        scaleLockBadge.textContent = autoTrackScaleToggle.checked ? "نسبی (خودکار)" : "آزاد";
        scaleLockBadge.className = autoTrackScaleToggle.checked ? "badge badge-warn" : "badge badge-muted";
        unlockScaleBtn.classList.add("hidden");
      }
    } else {
      scaleReadoutBox.classList.add("hidden");
      scaleLockBadge.textContent = "آزاد";
      scaleLockBadge.className = "badge badge-muted";
      unlockScaleBtn.classList.add("hidden");
    }

    const relZoom = p.baseCoverScale ? p.imgScale / p.baseCoverScale : p.imgScale;
    const zoomPct = Math.round(relZoom * 100);
    photoZoomSlider.value = Math.min(600, Math.max(25, zoomPct));
    photoZoomVal.textContent = `${relZoom.toFixed(2)}×`;

    const sel = getSelectedAnnotation();
    if (sel) {
      annotationInspector.classList.remove("hidden");
      annColorInput.value = sel.color;
      annHaloToggle.checked = sel.halo;

      if (sel.type === "text") {
        annTextGroup.classList.remove("hidden");
        annStrokeGroup.classList.add("hidden");
        annTextInput.value = sel.text;
        annFontSizeInput.value = sel.fontSize;
        annBoldBtn.classList.toggle("active", sel.bold);
        annItalicBtn.classList.toggle("active", sel.italic);
      } else {
        annTextGroup.classList.add("hidden");
        annStrokeGroup.classList.remove("hidden");
        annStrokeWidthInput.value = sel.strokeWidth;
        if (sel.type === "circle") {
          annRadiusWrap.classList.remove("hidden");
          annRadiusInput.value = Math.round(sel.r);
        } else {
          annRadiusWrap.classList.add("hidden");
        }
      }
    } else {
      annotationInspector.classList.add("hidden");
    }
  }

  function setActivePanel(panelId) {
    state.activePanelId = panelId;
    syncInspector();
    redraw();
  }

  function setTool(tool) {
    state.activeTool = tool;
    document.querySelectorAll(".tool-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tool === tool);
    });

    const hints = {
      select: "ابزار انتخاب: روی متن، فلش یا دایره کلیک کنید تا جابجا یا ویرایش شود. کلید Delete برای حذف.",
      pan: "ابزار جابجایی عکس: داخل هر پنل کلیک و درگ کنید تا عکس جابجا شود؛ اسکرول ماوس عکس را زوم می‌کند.",
      text: "ابزار متن: روی هر جای عکس کلیک کنید تا لیبل (مثل Qm, Fk, Pl) اضافه شود.",
      arrow: "ابزار فلش: روی عکس کلیک کرده و بکشید تا فلش رسم شود.",
      circle: "ابزار دایره: روی عکس کلیک کرده و بکشید تا دایره کوچک رسم شود.",
    };
    toolHint.textContent = "💡 " + (hints[tool] || "");
    canvas.style.cursor = tool === "pan" ? "grab" : tool === "select" ? "default" : "crosshair";
  }

  // Image Loading
  function loadImageFileToPanel(file, panelId, fitMode = "cover") {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const p = state.panels[panelId];
        p.image = img;
        p.imageSrc = ev.target.result;
        p.originalImageSrc = ev.target.result;
        p.baseCoverScale = ScaleEngine.computeFitScale(img.width, img.height, p.w, p.h, "cover");
        applyImageFit(p, fitMode);
        if (p.scaleLocked && p.origUmPerPx) {
          recalcScaleBarForPanel(p);
        } else {
          updatePanelBaselineFromCurrent(p);
        }
        syncInspector();
        redraw();
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  function applyImageFit(p, mode = "cover") {
    if (!p.image) return;
    p.imgScale = ScaleEngine.computeFitScale(p.image.width, p.image.height, p.w, p.h, mode);
    p.imgOffsetX = 0;
    p.imgOffsetY = 0;
  }

  // Canvas Mouse Events
  canvas.addEventListener("mousedown", (e) => {
    const pt = getFigureCoords(e);
    const panel = findPanelAt(pt.x, pt.y);

    if (panel) {
      state.activePanelId = panel.id;
    }

    if (state.activeTool === "pan") {
      if (!panel || !panel.image) {
        syncInspector();
        redraw();
        return;
      }
      dragState = {
        mode: "pan",
        panel,
        startX: pt.x,
        startY: pt.y,
        origOffsetX: panel.imgOffsetX,
        origOffsetY: panel.imgOffsetY,
      };
      canvas.style.cursor = "grabbing";
      syncInspector();
      redraw();
      return;
    }

    if (state.activeTool === "text") {
      if (!panel) return;
      const newAnn = {
        id: uid(),
        panelId: panel.id,
        type: "text",
        x: pt.x,
        y: pt.y,
        text: "Qm",
        fontSize: 38,
        bold: true,
        italic: true,
        color: "#000000",
        halo: true,
      };
      state.annotations.push(newAnn);
      state.selectedAnnotationId = newAnn.id;
      setTool("select");
      syncInspector();
      redraw();
      annTextInput.focus();
      annTextInput.select();
      return;
    }

    if (state.activeTool === "arrow") {
      if (!panel) return;
      const newAnn = {
        id: uid(),
        panelId: panel.id,
        type: "arrow",
        x1: pt.x,
        y1: pt.y,
        x2: pt.x + 2,
        y2: pt.y + 2,
        strokeWidth: 4,
        color: "#000000",
        halo: true,
      };
      state.annotations.push(newAnn);
      state.selectedAnnotationId = newAnn.id;
      dragState = { mode: "drawArrow", ann: newAnn };
      syncInspector();
      redraw();
      return;
    }

    if (state.activeTool === "circle") {
      if (!panel) return;
      const newAnn = {
        id: uid(),
        panelId: panel.id,
        type: "circle",
        x: pt.x,
        y: pt.y,
        r: 28,
        strokeWidth: 4,
        color: "#000000",
        halo: true,
      };
      state.annotations.push(newAnn);
      state.selectedAnnotationId = newAnn.id;
      dragState = { mode: "drawCircle", ann: newAnn };
      syncInspector();
      redraw();
      return;
    }

    // Select tool
    const hit = hitTestAnnotation(pt.x, pt.y);
    if (hit) {
      state.selectedAnnotationId = hit.ann.id;
      state.activePanelId = hit.ann.panelId;
      dragState = {
        mode: "editAnn",
        ann: hit.ann,
        handle: hit.handle,
        startX: pt.x,
        startY: pt.y,
        orig: { ...hit.ann },
      };
    } else {
      state.selectedAnnotationId = null;
      // Allow quick-pan if clicking empty photo area? Let's keep select clean, or drag photo if Shift held
      if (e.shiftKey && panel && panel.image) {
        dragState = {
          mode: "pan",
          panel,
          startX: pt.x,
          startY: pt.y,
          origOffsetX: panel.imgOffsetX,
          origOffsetY: panel.imgOffsetY,
        };
      }
    }
    syncInspector();
    redraw();
  });

  window.addEventListener("mousemove", (e) => {
    if (!dragState) return;
    const pt = getFigureCoords(e);

    if (dragState.mode === "pan") {
      dragState.panel.imgOffsetX = dragState.origOffsetX + (pt.x - dragState.startX);
      dragState.panel.imgOffsetY = dragState.origOffsetY + (pt.y - dragState.startY);
      redraw();
    } else if (dragState.mode === "drawArrow") {
      dragState.ann.x2 = pt.x;
      dragState.ann.y2 = pt.y;
      redraw();
    } else if (dragState.mode === "drawCircle") {
      dragState.ann.r = Math.max(10, Math.hypot(pt.x - dragState.ann.x, pt.y - dragState.ann.y));
      syncInspector();
      redraw();
    } else if (dragState.mode === "editAnn") {
      const dx = pt.x - dragState.startX;
      const dy = pt.y - dragState.startY;
      const a = dragState.ann;
      const o = dragState.orig;

      if (dragState.handle === "move") {
        if (a.type === "arrow") {
          a.x1 = o.x1 + dx;
          a.y1 = o.y1 + dy;
          a.x2 = o.x2 + dx;
          a.y2 = o.y2 + dy;
        } else {
          a.x = o.x + dx;
          a.y = o.y + dy;
        }
      } else if (dragState.handle === "p1") {
        a.x1 = pt.x;
        a.y1 = pt.y;
      } else if (dragState.handle === "p2") {
        a.x2 = pt.x;
        a.y2 = pt.y;
      } else if (dragState.handle === "radius") {
        a.r = Math.max(8, Math.hypot(pt.x - a.x, pt.y - a.y));
        annRadiusInput.value = Math.round(a.r);
      }
      redraw();
    }
  });

  window.addEventListener("mouseup", () => {
    if (!dragState) return;
    if (dragState.mode === "drawArrow") {
      const len = Math.hypot(dragState.ann.x2 - dragState.ann.x1, dragState.ann.y2 - dragState.ann.y1);
      if (len < 12) {
        dragState.ann.x2 = dragState.ann.x1 + 70;
        dragState.ann.y2 = dragState.ann.y1 + 70;
      }
      setTool("select");
      redraw();
    } else if (dragState.mode === "drawCircle") {
      setTool("select");
      redraw();
    } else if (dragState.mode === "pan") {
      canvas.style.cursor = state.activeTool === "pan" ? "grab" : "default";
    }
    dragState = null;
  });

  // Wheel zoom on panel photo when in pan mode or holding Ctrl/Alt
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (state.activeTool === "pan" || e.altKey) {
        e.preventDefault();
        const pt = getFigureCoords(e);
        const panel = findPanelAt(pt.x, pt.y) || getActivePanel();
        if (!panel || !panel.image) return;
        const factor = e.deltaY < 0 ? 1.08 : 0.92;
        const base = panel.baseCoverScale || 1;
        panel.imgScale = Math.min(base * 6, Math.max(base * 0.25, panel.imgScale * factor));
        recalcScaleBarForPanel(panel);
        syncInspector();
        redraw();
      }
    },
    { passive: false }
  );

  // Drag & Drop image files onto viewport
  viewportArea.addEventListener("dragover", (e) => {
    e.preventDefault();
    viewportArea.classList.add("drag-over");
  });
  viewportArea.addEventListener("dragleave", () => {
    viewportArea.classList.remove("drag-over");
  });
  viewportArea.addEventListener("drop", (e) => {
    e.preventDefault();
    viewportArea.classList.remove("drag-over");
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return;

    if (files.length === 1) {
      const pt = getFigureCoords(e);
      const panel = findPanelAt(pt.x, pt.y) || getActivePanel();
      loadImageFileToPanel(files[0], panel.id);
      setActivePanel(panel.id);
    } else {
      const order = ["A", "B", "C", "D", "E", "F"];
      files.slice(0, 6).forEach((file, idx) => {
        loadImageFileToPanel(file, order[idx]);
      });
    }
  });

  // Keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    const tag = document.activeElement.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if (e.key === "Delete" || e.key === "Backspace") {
      if (state.selectedAnnotationId) {
        state.annotations = state.annotations.filter((a) => a.id !== state.selectedAnnotationId);
        state.selectedAnnotationId = null;
        syncInspector();
        redraw();
      }
    } else if (e.key.toLowerCase() === "v") setTool("select");
    else if (e.key.toLowerCase() === "h") setTool("pan");
    else if (e.key.toLowerCase() === "t") setTool("text");
    else if (e.key.toLowerCase() === "a") setTool("arrow");
    else if (e.key.toLowerCase() === "c") setTool("circle");
  });

  // UI Event Bindings
  document.querySelectorAll(".tool-btn").forEach((btn) => {
    btn.addEventListener("click", () => setTool(btn.dataset.tool));
  });

  panelTabs.forEach((btn) => {
    btn.addEventListener("click", () => setActivePanel(btn.dataset.panel));
  });

  singlePhotoInput.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (file) loadImageFileToPanel(file, state.activePanelId);
    e.target.value = "";
  });

  batchUploadInput.addEventListener("change", (e) => {
    const files = Array.from(e.target.files).filter((f) => f.type.startsWith("image/"));
    const order = ["A", "B", "C", "D", "E", "F"];
    files.slice(0, 6).forEach((file, idx) => {
      loadImageFileToPanel(file, order[idx]);
    });
    e.target.value = "";
  });

  removePhotoBtn.addEventListener("click", () => {
    const p = getActivePanel();
    p.image = null;
    p.imageSrc = null;
    p.originalImageSrc = null;
    p.scaleLocked = false;
    p.origUmPerPx = null;
    p.baseCoverScale = 1;
    syncInspector();
    redraw();
  });

  photoZoomSlider.addEventListener("input", () => {
    const p = getActivePanel();
    const relZoom = Number(photoZoomSlider.value) / 100;
    p.imgScale = (p.baseCoverScale || 1) * relZoom;
    recalcScaleBarForPanel(p);
    syncInspector();
    redraw();
  });

  fitCoverBtn.addEventListener("click", () => {
    const p = getActivePanel();
    applyImageFit(p, "cover");
    recalcScaleBarForPanel(p);
    syncInspector();
    redraw();
  });

  fitContainBtn.addEventListener("click", () => {
    const p = getActivePanel();
    applyImageFit(p, "contain");
    recalcScaleBarForPanel(p);
    syncInspector();
    redraw();
  });

  panelLetterInput.addEventListener("input", () => {
    getActivePanel().letter = panelLetterInput.value;
    redraw();
  });

  panelModeInput.addEventListener("input", () => {
    getActivePanel().modeText = panelModeInput.value;
    syncInspector();
    redraw();
  });

  document.querySelectorAll("#modePresets .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      getActivePanel().modeText = chip.dataset.mode;
      panelModeInput.value = chip.dataset.mode;
      syncInspector();
      redraw();
    });
  });

  panelScaleInput.addEventListener("input", () => {
    const p = getActivePanel();
    p.scaleText = panelScaleInput.value;
    const um = ScaleEngine.parseScaleTextToUm(p.scaleText);
    if (um) {
      if (p.scaleLocked && p.origUmPerPx) {
        // Locked physical calibration: keep origUmPerPx constant and update bar pixel width!
        autoStepScaleToggle.checked = false;
        recalcScaleBarForPanel(p, false);
      } else {
        updatePanelBaselineFromCurrent(p);
      }
    }
    syncInspector();
    redraw();
  });

  scaleBarWidthInput.addEventListener("input", () => {
    const p = getActivePanel();
    if (p.scaleLocked) return;
    p.scaleBarWidth = Number(scaleBarWidthInput.value);
    updatePanelBaselineFromCurrent(p);
    syncInspector();
    redraw();
  });

  document.querySelectorAll("#scalePresets .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const p = getActivePanel();
      p.scaleText = chip.dataset.scale;
      panelScaleInput.value = chip.dataset.scale;
      if (p.scaleLocked && p.origUmPerPx) {
        autoStepScaleToggle.checked = false;
        recalcScaleBarForPanel(p, false);
      } else {
        updatePanelBaselineFromCurrent(p);
      }
      syncInspector();
      redraw();
    });
  });

  applyScaleAllBtn.addEventListener("click", () => {
    const cur = getActivePanel();
    for (const id of Object.keys(state.panels)) {
      const tp = state.panels[id];
      if (cur.scaleLocked && cur.origUmPerPx) {
        tp.scaleLocked = true;
        tp.origUmPerPx = cur.origUmPerPx;
        if (tp.image) {
          recalcScaleBarForPanel(tp);
        } else {
          tp.scaleText = cur.scaleText;
          tp.scaleBarWidth = cur.scaleBarWidth;
        }
      } else {
        tp.scaleText = cur.scaleText;
        tp.scaleBarWidth = cur.scaleBarWidth;
        if (tp.image) updatePanelBaselineFromCurrent(tp);
      }
    }
    syncInspector();
    redraw();
  });

  lockCurrentScaleBtn.addEventListener("click", () => {
    const p = getActivePanel();
    if (!p.image) {
      alert("ابتدا یک عکس به این پنل اضافه کنید.");
      return;
    }
    const um = ScaleEngine.parseScaleTextToUm(p.scaleText);
    if (!um) {
      alert("لطفاً ابتدا مقدار مقیاس معتبری مثل 200 µm وارد کنید.");
      return;
    }
    p.origUmPerPx = ScaleEngine.calibrateFromPanelBar(um, p.scaleBarWidth, p.imgScale);
    p.scaleLocked = true;
    syncInspector();
    redraw();
  });

  calibrate2PtBtn.addEventListener("click", () => {
    openCalModal();
  });

  unlockScaleBtn.addEventListener("click", () => {
    const p = getActivePanel();
    p.scaleLocked = false;
    updatePanelBaselineFromCurrent(p);
    syncInspector();
    redraw();
  });

  autoTrackScaleToggle.addEventListener("change", () => {
    for (const id of Object.keys(state.panels)) {
      recalcScaleBarForPanel(state.panels[id]);
    }
    syncInspector();
    redraw();
  });

  autoStepScaleToggle.addEventListener("change", () => {
    for (const id of Object.keys(state.panels)) {
      recalcScaleBarForPanel(state.panels[id]);
    }
    syncInspector();
    redraw();
  });

  // Annotation Inspector Controls
  deleteAnnotationBtn.addEventListener("click", () => {
    if (!state.selectedAnnotationId) return;
    state.annotations = state.annotations.filter((a) => a.id !== state.selectedAnnotationId);
    state.selectedAnnotationId = null;
    syncInspector();
    redraw();
  });

  annTextInput.addEventListener("input", () => {
    const sel = getSelectedAnnotation();
    if (sel && sel.type === "text") {
      sel.text = annTextInput.value;
      redraw();
    }
  });

  document.querySelectorAll("#mineralPresets .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const sel = getSelectedAnnotation();
      if (sel && sel.type === "text") {
        sel.text = chip.dataset.txt;
        annTextInput.value = chip.dataset.txt;
        redraw();
      }
    });
  });

  annFontSizeInput.addEventListener("input", () => {
    const sel = getSelectedAnnotation();
    if (sel && sel.type === "text") {
      sel.fontSize = Math.max(10, Number(annFontSizeInput.value) || 38);
      redraw();
    }
  });

  annBoldBtn.addEventListener("click", () => {
    const sel = getSelectedAnnotation();
    if (sel && sel.type === "text") {
      sel.bold = !sel.bold;
      annBoldBtn.classList.toggle("active", sel.bold);
      redraw();
    }
  });

  annItalicBtn.addEventListener("click", () => {
    const sel = getSelectedAnnotation();
    if (sel && sel.type === "text") {
      sel.italic = !sel.italic;
      annItalicBtn.classList.toggle("active", sel.italic);
      redraw();
    }
  });

  annStrokeWidthInput.addEventListener("input", () => {
    const sel = getSelectedAnnotation();
    if (sel && sel.type !== "text") {
      sel.strokeWidth = Math.max(1, Number(annStrokeWidthInput.value) || 4);
      redraw();
    }
  });

  annRadiusInput.addEventListener("input", () => {
    const sel = getSelectedAnnotation();
    if (sel && sel.type === "circle") {
      sel.r = Math.max(8, Number(annRadiusInput.value) || 28);
      redraw();
    }
  });

  annColorInput.addEventListener("input", () => {
    const sel = getSelectedAnnotation();
    if (sel) {
      sel.color = annColorInput.value;
      redraw();
    }
  });

  document.querySelectorAll(".color-dot").forEach((dot) => {
    dot.addEventListener("click", () => {
      const sel = getSelectedAnnotation();
      if (sel) {
        sel.color = dot.dataset.color;
        annColorInput.value = dot.dataset.color;
        redraw();
      }
    });
  });

  annHaloToggle.addEventListener("change", () => {
    const sel = getSelectedAnnotation();
    if (sel) {
      sel.halo = annHaloToggle.checked;
      redraw();
    }
  });

  // Caption & Global
  showOuterBorderToggle.addEventListener("change", () => {
    state.showOuterBorder = showOuterBorderToggle.checked;
    redraw();
  });

  showCaptionToggle.addEventListener("change", () => {
    state.showCaption = showCaptionToggle.checked;
    captionFields.classList.toggle("hidden", !state.showCaption);
    redraw();
  });

  captionTextInput.addEventListener("input", () => {
    state.captionText = captionTextInput.value;
    redraw();
  });

  captionFontSizeInput.addEventListener("input", () => {
    state.captionFontSize = Math.max(16, Number(captionFontSizeInput.value) || 34);
    redraw();
  });

  captionDirSelect.addEventListener("change", () => {
    state.captionDir = captionDirSelect.value;
    redraw();
  });

  // Viewport Zoom
  function setViewZoom(z) {
    state.viewZoom = Math.min(1.2, Math.max(0.2, z));
    viewZoomLabel.textContent = `${Math.round(state.viewZoom * 100)}%`;
    redraw();
  }

  function fitViewport() {
    const availH = canvasScroll.clientHeight - 56;
    const availW = canvasScroll.clientWidth - 56;
    const dims = getTotalDimensions();
    const z = Math.min(availW / dims.width, availH / dims.height);
    setViewZoom(Math.max(0.22, Math.min(0.85, z)));
  }

  document.getElementById("viewZoomIn").addEventListener("click", () => setViewZoom(state.viewZoom + 0.06));
  document.getElementById("viewZoomOut").addEventListener("click", () => setViewZoom(state.viewZoom - 0.06));
  document.getElementById("viewZoomFit").addEventListener("click", fitViewport);

  // Export PNG
  exportPngBtn.addEventListener("click", () => {
    const scale = Number(exportScaleSelect.value) || 2;
    const dims = getTotalDimensions();
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = dims.width * scale;
    exportCanvas.height = dims.height * scale;
    const exportCtx = exportCanvas.getContext("2d");

    renderFigure(exportCtx, scale, true);

    exportCanvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `petrography-figure-${scale}x.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, "image/png");
  });

  // Save & Load Project JSON
  saveProjectBtn.addEventListener("click", () => {
    const payload = {
      version: 1,
      showOuterBorder: state.showOuterBorder,
      showCaption: state.showCaption,
      captionText: state.captionText,
      captionFontSize: state.captionFontSize,
      captionDir: state.captionDir,
      annotations: state.annotations,
      panels: Object.fromEntries(
        Object.entries(state.panels).map(([k, p]) => [
          k,
          {
            letter: p.letter,
            modeText: p.modeText,
            scaleText: p.scaleText,
            scaleBarWidth: p.scaleBarWidth,
            imageSrc: p.imageSrc,
            originalImageSrc: p.originalImageSrc,
            scaleLocked: p.scaleLocked,
            origUmPerPx: p.origUmPerPx,
            imgScale: p.imgScale,
            imgOffsetX: p.imgOffsetX,
            imgOffsetY: p.imgOffsetY,
          },
        ])
      ),
    };
    const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "petrography-project.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });

  loadProjectInput.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        state.showOuterBorder = data.showOuterBorder ?? true;
        state.showCaption = data.showCaption ?? false;
        state.captionText = data.captionText ?? "";
        state.captionFontSize = data.captionFontSize ?? 34;
        state.captionDir = data.captionDir ?? "rtl";
        state.annotations = Array.isArray(data.annotations) ? data.annotations : [];
        state.selectedAnnotationId = null;

        showOuterBorderToggle.checked = state.showOuterBorder;
        showCaptionToggle.checked = state.showCaption;
        captionFields.classList.toggle("hidden", !state.showCaption);
        captionTextInput.value = state.captionText;
        captionFontSizeInput.value = state.captionFontSize;
        captionDirSelect.value = state.captionDir;

        for (const [id, saved] of Object.entries(data.panels || {})) {
          const p = state.panels[id];
          if (!p) continue;
          p.letter = saved.letter ?? id;
          p.modeText = saved.modeText ?? "";
          p.scaleText = saved.scaleText ?? "200 µm";
          p.scaleBarWidth = saved.scaleBarWidth ?? 160;
          p.imgScale = saved.imgScale ?? 1;
          p.imgOffsetX = saved.imgOffsetX ?? 0;
          p.imgOffsetY = saved.imgOffsetY ?? 0;
          p.imageSrc = saved.imageSrc ?? null;
          p.originalImageSrc = saved.originalImageSrc ?? saved.imageSrc ?? null;
          p.scaleLocked = saved.scaleLocked ?? false;
          p.origUmPerPx = saved.origUmPerPx ?? null;
          p.image = null;
          if (p.imageSrc) {
            const img = new Image();
            img.onload = () => {
              p.image = img;
              p.baseCoverScale = ScaleEngine.computeFitScale(img.width, img.height, p.w, p.h, "cover");
              if (!p.origUmPerPx) updatePanelBaselineFromCurrent(p);
              syncInspector();
              redraw();
            };
            img.src = p.imageSrc;
          }
        }
        syncInspector();
        redraw();
      } catch (err) {
        alert("فایل پروژه معتبر نیست.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  // ==========================================
  // Complete 3-Mode Image Cropper Studio
  // ==========================================
  const cropModal = document.getElementById("cropModal");
  const cropPanelLabel = document.getElementById("cropPanelLabel");
  const cropDimInfo = document.getElementById("cropDimInfo");
  const cropCanvas = document.getElementById("cropCanvas");
  const cropCtx = cropCanvas.getContext("2d");
  const cropStageWrap = document.getElementById("cropStageWrap");
  const closeCropBtn = document.getElementById("closeCropBtn");
  const cancelCropBtn = document.getElementById("cancelCropBtn");
  const applyCropBtn = document.getElementById("applyCropBtn");
  const cropResetOriginalBtn = document.getElementById("cropResetOriginalBtn");
  const cropRotateLeftBtn = document.getElementById("cropRotateLeftBtn");
  const cropRotateRightBtn = document.getElementById("cropRotateRightBtn");
  const cropSelectAllBtn = document.getElementById("cropSelectAllBtn");
  const cropPreserveScaleToggle = document.getElementById("cropPreserveScaleToggle");
  const cropScalePreview = document.getElementById("cropScalePreview");
  const cropModeBtns = document.querySelectorAll(".crop-mode-btn");

  const PANEL_ASPECT = PANEL_W / PANEL_H; // 870 / 655

  const cropState = {
    panelId: null,
    mode: "panel", // "panel" | "free" | "circle"
    rotation: 0,
    sourceImg: null,
    workingCanvas: document.createElement("canvas"),
    displayScale: 1,
    rect: { x: 0, y: 0, w: 100, h: 100 },
    drag: null,
  };

  function buildWorkingCanvas() {
    const img = cropState.sourceImg;
    if (!img) return;
    const rot = ((cropState.rotation % 360) + 360) % 360;
    const swap = rot === 90 || rot === 270;
    const wc = cropState.workingCanvas;
    wc.width = swap ? img.height : img.width;
    wc.height = swap ? img.width : img.height;
    const wctx = wc.getContext("2d");
    wctx.save();
    wctx.translate(wc.width / 2, wc.height / 2);
    wctx.rotate((rot * Math.PI) / 180);
    wctx.drawImage(img, -img.width / 2, -img.height / 2);
    wctx.restore();
  }

  function initCropRectForMode() {
    const W = cropState.workingCanvas.width;
    const H = cropState.workingCanvas.height;
    if (cropState.mode === "panel") {
      let w = W * 0.85;
      let h = w / PANEL_ASPECT;
      if (h > H * 0.85) {
        h = H * 0.85;
        w = h * PANEL_ASPECT;
      }
      cropState.rect = { x: (W - w) / 2, y: (H - h) / 2, w, h };
    } else if (cropState.mode === "circle") {
      const size = Math.min(W, H) * 0.8;
      cropState.rect = { x: (W - size) / 2, y: (H - size) / 2, w: size, h: size };
    } else {
      cropState.rect = { x: W * 0.1, y: H * 0.1, w: W * 0.8, h: H * 0.8 };
    }
  }

  function renderCropCanvas() {
    const wc = cropState.workingCanvas;
    if (!wc.width || !wc.height) return;
    const maxW = Math.max(320, cropStageWrap.clientWidth - 32);
    const maxH = Math.max(260, cropStageWrap.clientHeight - 32);
    const scale = Math.min(maxW / wc.width, maxH / wc.height, 1);
    cropState.displayScale = scale;

    const dw = Math.round(wc.width * scale);
    const dh = Math.round(wc.height * scale);
    cropCanvas.width = dw;
    cropCanvas.height = dh;

    // Draw base image
    cropCtx.clearRect(0, 0, dw, dh);
    cropCtx.drawImage(wc, 0, 0, dw, dh);

    const r = cropState.rect;
    const rx = r.x * scale;
    const ry = r.y * scale;
    const rw = r.w * scale;
    const rh = r.h * scale;

    // Dark overlay outside selection
    cropCtx.save();
    cropCtx.fillStyle = "rgba(2, 6, 23, 0.68)";
    cropCtx.beginPath();
    cropCtx.rect(0, 0, dw, dh);
    if (cropState.mode === "circle") {
      cropCtx.arc(rx + rw / 2, ry + rh / 2, rw / 2, 0, Math.PI * 2, true);
    } else {
      cropCtx.rect(rx, ry, rw, rh);
    }
    cropCtx.fill("evenodd");
    cropCtx.restore();

    // Selection border & guides
    cropCtx.save();
    cropCtx.strokeStyle = "#38bdf8";
    cropCtx.lineWidth = 2;

    if (cropState.mode === "circle") {
      cropCtx.beginPath();
      cropCtx.arc(rx + rw / 2, ry + rh / 2, rw / 2, 0, Math.PI * 2);
      cropCtx.stroke();

      // Subtle bounding box dashed
      cropCtx.setLineDash([4, 4]);
      cropCtx.strokeStyle = "rgba(255,255,255,0.45)";
      cropCtx.lineWidth = 1;
      cropCtx.strokeRect(rx, ry, rw, rh);
    } else {
      cropCtx.strokeRect(rx, ry, rw, rh);
      // Rule of thirds
      cropCtx.strokeStyle = "rgba(255,255,255,0.35)";
      cropCtx.lineWidth = 1;
      cropCtx.beginPath();
      cropCtx.moveTo(rx + rw / 3, ry);
      cropCtx.lineTo(rx + rw / 3, ry + rh);
      cropCtx.moveTo(rx + (2 * rw) / 3, ry);
      cropCtx.lineTo(rx + (2 * rw) / 3, ry + rh);
      cropCtx.moveTo(rx, ry + rh / 3);
      cropCtx.lineTo(rx + rw, ry + rh / 3);
      cropCtx.moveTo(rx, ry + (2 * rh) / 3);
      cropCtx.lineTo(rx + rw, ry + (2 * rh) / 3);
      cropCtx.stroke();
    }
    cropCtx.restore();

    // Draw 8 resize handles
    const handles = getCropHandles(rx, ry, rw, rh);
    cropCtx.save();
    cropCtx.fillStyle = "#ffffff";
    cropCtx.strokeStyle = "#0284c7";
    cropCtx.lineWidth = 2;
    for (const h of handles) {
      cropCtx.beginPath();
      cropCtx.arc(h.x, h.y, 6, 0, Math.PI * 2);
      cropCtx.fill();
      cropCtx.stroke();
    }
    cropCtx.restore();

    cropDimInfo.textContent = `ابعاد انتخاب: ${Math.round(r.w)} × ${Math.round(r.h)} پیکسل`;
    updateCropScalePreview();
  }

  function updateCropScalePreview() {
    const p = state.panels[cropState.panelId];
    if (!p || !cropScalePreview) return;
    const r = cropState.rect;
    const cropW = Math.max(1, Math.round(r.w));
    const cropH = Math.max(1, Math.round(r.h));

    if (!p.origUmPerPx) {
      cropScalePreview.innerHTML = `<span>📏 پس از اعمال، مقیاس با بزرگنمایی جدید همگام می‌شود.</span>`;
      return;
    }

    const preview = ScaleEngine.previewCropScale({
      origUmPerPx: p.origUmPerPx,
      currentImgScale: p.imgScale,
      cropW,
      cropH,
      panelW: p.w,
      panelH: p.h,
      preserveScale: cropPreserveScaleToggle.checked,
      cropMode: cropState.mode,
      autoStep: autoStepScaleToggle.checked,
      preferredUm: ScaleEngine.parseScaleTextToUm(p.scaleText) || 200,
    });

    if (cropPreserveScaleToggle.checked) {
      cropScalePreview.innerHTML = `<span>📏 حفظ مقیاس ۱:۱ — بزرگنمایی ثابت (1.00×) • خط مقیاس: <b>${p.scaleText}</b> (${Math.round(p.scaleBarWidth)} px)</span>`;
    } else if (preview.scaleResult) {
      cropScalePreview.innerHTML = `<span>📏 بزرگنمایی نسبت به الان: <b>${preview.zoomRatio.toFixed(2)}×</b> • مقیاس جدید پنل: <b>${preview.scaleResult.scaleText}</b> (طول خط: ${Math.round(preview.scaleResult.scaleBarWidth)} px)</span>`;
    }
  }

  cropPreserveScaleToggle.addEventListener("change", updateCropScalePreview);

  function getCropHandles(rx, ry, rw, rh) {
    return [
      { id: "nw", x: rx, y: ry },
      { id: "n", x: rx + rw / 2, y: ry },
      { id: "ne", x: rx + rw, y: ry },
      { id: "e", x: rx + rw, y: ry + rh / 2 },
      { id: "se", x: rx + rw, y: ry + rh },
      { id: "s", x: rx + rw / 2, y: ry + rh },
      { id: "sw", x: rx, y: ry + rh },
      { id: "w", x: rx, y: ry + rh / 2 },
    ];
  }

  function openCropModal() {
    const p = getActivePanel();
    if (!p || !p.image) return;
    cropState.panelId = p.id;
    cropState.rotation = 0;
    cropPanelLabel.textContent = p.id;

    const src = p.originalImageSrc || p.imageSrc;
    const img = new Image();
    img.onload = () => {
      cropState.sourceImg = img;
      buildWorkingCanvas();
      initCropRectForMode();
      cropModal.classList.remove("hidden");
      requestAnimationFrame(renderCropCanvas);
    };
    img.src = src;
  }

  function closeCropModal() {
    cropModal.classList.add("hidden");
    cropState.drag = null;
  }

  function setCropMode(mode) {
    cropState.mode = mode;
    cropModeBtns.forEach((b) => b.classList.toggle("active", b.dataset.cropMode === mode));
    initCropRectForMode();
    renderCropCanvas();
  }

  function getCropMousePos(e) {
    const rect = cropCanvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / cropState.displayScale,
      y: (e.clientY - rect.top) / cropState.displayScale,
      dx: e.clientX - rect.left,
      dy: e.clientY - rect.top,
    };
  }

  cropCanvas.addEventListener("mousedown", (e) => {
    const pos = getCropMousePos(e);
    const s = cropState.displayScale;
    const r = cropState.rect;
    const handles = getCropHandles(r.x * s, r.y * s, r.w * s, r.h * s);

    for (const h of handles) {
      if (Math.hypot(pos.dx - h.x, pos.dy - h.y) <= 13) {
        cropState.drag = { type: "resize", handle: h.id, startX: pos.x, startY: pos.y, orig: { ...r } };
        return;
      }
    }

    const inside =
      cropState.mode === "circle"
        ? Math.hypot(pos.x - (r.x + r.w / 2), pos.y - (r.y + r.h / 2)) <= r.w / 2
        : pos.x >= r.x && pos.x <= r.x + r.w && pos.y >= r.y && pos.y <= r.y + r.h;

    if (inside) {
      cropState.drag = { type: "move", startX: pos.x, startY: pos.y, orig: { ...r } };
    } else {
      cropState.drag = { type: "draw", startX: pos.x, startY: pos.y };
    }
  });

  window.addEventListener("mousemove", (e) => {
    if (!cropState.drag || cropModal.classList.contains("hidden")) return;
    const pos = getCropMousePos(e);
    const W = cropState.workingCanvas.width;
    const H = cropState.workingCanvas.height;
    const d = cropState.drag;
    const minSize = 24;

    if (d.type === "move") {
      let nx = d.orig.x + (pos.x - d.startX);
      let ny = d.orig.y + (pos.y - d.startY);
      nx = Math.max(0, Math.min(W - d.orig.w, nx));
      ny = Math.max(0, Math.min(H - d.orig.h, ny));
      cropState.rect.x = nx;
      cropState.rect.y = ny;
    } else if (d.type === "draw") {
      const cx = Math.max(0, Math.min(W, pos.x));
      const cy = Math.max(0, Math.min(H, pos.y));
      let x = Math.min(d.startX, cx);
      let y = Math.min(d.startY, cy);
      let w = Math.max(minSize, Math.abs(cx - d.startX));
      let h = Math.max(minSize, Math.abs(cy - d.startY));

      if (cropState.mode === "circle") {
        const size = Math.min(Math.max(w, h), W - x, H - y);
        w = size;
        h = size;
      } else if (cropState.mode === "panel") {
        h = w / PANEL_ASPECT;
        if (y + h > H) {
          h = H - y;
          w = h * PANEL_ASPECT;
        }
        if (x + w > W) {
          w = W - x;
          h = w / PANEL_ASPECT;
        }
      }
      cropState.rect = { x, y, w, h };
    } else if (d.type === "resize") {
      const o = d.orig;
      let left = o.x;
      let top = o.y;
      let right = o.x + o.w;
      let bottom = o.y + o.h;

      const px = Math.max(0, Math.min(W, pos.x));
      const py = Math.max(0, Math.min(H, pos.y));

      if (d.handle.includes("w")) left = Math.min(px, right - minSize);
      if (d.handle.includes("e")) right = Math.max(px, left + minSize);
      if (d.handle.includes("n")) top = Math.min(py, bottom - minSize);
      if (d.handle.includes("s")) bottom = Math.max(py, top + minSize);

      let w = right - left;
      let h = bottom - top;

      if (cropState.mode === "circle" || cropState.mode === "panel") {
        const aspect = cropState.mode === "circle" ? 1 : PANEL_ASPECT;
        if (d.handle === "n" || d.handle === "s") {
          w = h * aspect;
          left = o.x + (o.w - w) / 2;
        } else {
          h = w / aspect;
          if (d.handle.includes("n")) top = bottom - h;
        }
        // Clamp inside canvas
        if (left < 0) { left = 0; w = Math.min(w, W); h = w / aspect; }
        if (top < 0) { top = 0; h = Math.min(h, H); w = h * aspect; }
        if (left + w > W) { w = W - left; h = w / aspect; }
        if (top + h > H) { h = H - top; w = h * aspect; }
      }

      cropState.rect = { x: left, y: top, w: Math.max(minSize, w), h: Math.max(minSize, h) };
    }

    renderCropCanvas();
  });

  window.addEventListener("mouseup", () => {
    if (cropState.drag) {
      cropState.drag = null;
    }
  });

  openCropBtn.addEventListener("click", openCropModal);
  closeCropBtn.addEventListener("click", closeCropModal);
  cancelCropBtn.addEventListener("click", closeCropModal);

  cropModeBtns.forEach((btn) => {
    btn.addEventListener("click", () => setCropMode(btn.dataset.cropMode));
  });

  cropRotateLeftBtn.addEventListener("click", () => {
    cropState.rotation -= 90;
    buildWorkingCanvas();
    initCropRectForMode();
    renderCropCanvas();
  });

  cropRotateRightBtn.addEventListener("click", () => {
    cropState.rotation += 90;
    buildWorkingCanvas();
    initCropRectForMode();
    renderCropCanvas();
  });

  cropSelectAllBtn.addEventListener("click", () => {
    const W = cropState.workingCanvas.width;
    const H = cropState.workingCanvas.height;
    if (cropState.mode === "panel") {
      let w = W;
      let h = w / PANEL_ASPECT;
      if (h > H) {
        h = H;
        w = h * PANEL_ASPECT;
      }
      cropState.rect = { x: (W - w) / 2, y: (H - h) / 2, w, h };
    } else if (cropState.mode === "circle") {
      const s = Math.min(W, H);
      cropState.rect = { x: (W - s) / 2, y: (H - s) / 2, w: s, h: s };
    } else {
      cropState.rect = { x: 0, y: 0, w: W, h: H };
    }
    renderCropCanvas();
  });

  cropResetOriginalBtn.addEventListener("click", () => {
    const p = state.panels[cropState.panelId];
    if (!p || !p.originalImageSrc) return;
    const img = new Image();
    img.onload = () => {
      p.image = img;
      p.imageSrc = p.originalImageSrc;
      p.baseCoverScale = ScaleEngine.computeFitScale(img.width, img.height, p.w, p.h, "cover");
      applyImageFit(p, "cover");
      recalcScaleBarForPanel(p);
      syncInspector();
      redraw();

      cropState.sourceImg = img;
      cropState.rotation = 0;
      buildWorkingCanvas();
      initCropRectForMode();
      renderCropCanvas();
    };
    img.src = p.originalImageSrc;
  });

  applyCropBtn.addEventListener("click", () => {
    const p = state.panels[cropState.panelId];
    if (!p) return;
    const r = cropState.rect;
    const sx = Math.max(0, Math.round(r.x));
    const sy = Math.max(0, Math.round(r.y));
    const outW = Math.max(1, Math.min(cropState.workingCanvas.width - sx, Math.round(r.w)));
    const outH = Math.max(1, Math.min(cropState.workingCanvas.height - sy, Math.round(r.h)));

    const outCanvas = document.createElement("canvas");
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext("2d");

    if (cropState.mode === "circle") {
      outCtx.beginPath();
      outCtx.arc(outW / 2, outH / 2, Math.min(outW, outH) / 2, 0, Math.PI * 2);
      outCtx.closePath();
      outCtx.clip();
    }

    // Strict 1:1 original pixel extraction (zero resampling distortion of origUmPerPx)
    outCtx.drawImage(cropState.workingCanvas, sx, sy, outW, outH, 0, 0, outW, outH);

    const croppedDataUrl = outCanvas.toDataURL("image/png");
    const newImg = new Image();
    newImg.onload = () => {
      p.image = newImg;
      p.imageSrc = croppedDataUrl;
      p.baseCoverScale = ScaleEngine.computeFitScale(newImg.width, newImg.height, p.w, p.h, "cover");
      if (cropPreserveScaleToggle.checked) {
        // Keep exact physical magnification (imgScale) so scale bar remains untouched
        p.imgOffsetX = 0;
        p.imgOffsetY = 0;
      } else {
        applyImageFit(p, cropState.mode === "circle" ? "contain" : "cover");
        recalcScaleBarForPanel(p);
      }
      syncInspector();
      redraw();
      closeCropModal();
    };
    newImg.src = croppedDataUrl;
  });

  // ==========================================
  // Dedicated Physical Scale Calibration Modal
  // ==========================================
  const calModal = document.getElementById("calModal");
  const calPanelLabel = document.getElementById("calPanelLabel");
  const calInfoSub = document.getElementById("calInfoSub");
  const calCanvas = document.getElementById("calCanvas");
  const calCtx = calCanvas.getContext("2d");
  const calStageWrap = document.getElementById("calStageWrap");
  const calRealDistInput = document.getElementById("calRealDistInput");
  const calResultPreview = document.getElementById("calResultPreview");
  const closeCalBtn = document.getElementById("closeCalBtn");
  const cancelCalBtn = document.getElementById("cancelCalBtn");
  const applyCalBtn = document.getElementById("applyCalBtn");
  const calResetPtsBtn = document.getElementById("calResetPtsBtn");
  const calModeBtns = document.querySelectorAll(".cal-mode-btn");

  const calModalState = {
    panelId: null,
    mode: "2pt", // "2pt" | "fov"
    img: null,
    displayScale: 1,
    points: [], // in original image pixels
    computedUmPerPx: null,
  };

  function openCalModal() {
    const p = getActivePanel();
    if (!p || !p.image) {
      alert("ابتدا یک عکس به این پنل اضافه کنید.");
      return;
    }
    calModalState.panelId = p.id;
    calModalState.points = [];
    calModalState.computedUmPerPx = null;
    calPanelLabel.textContent = p.id;
    applyCalBtn.disabled = true;

    const src = p.originalImageSrc || p.imageSrc;
    const img = new Image();
    img.onload = () => {
      calModalState.img = img;
      calModal.classList.remove("hidden");
      requestAnimationFrame(renderCalCanvas);
    };
    img.src = src;
  }

  function closeCalModal() {
    calModal.classList.add("hidden");
  }

  function updateCalCalculation() {
    const img = calModalState.img;
    const realUm = parseFloat(calRealDistInput.value);
    if (!img || !isFinite(realUm) || realUm <= 0) {
      calModalState.computedUmPerPx = null;
      applyCalBtn.disabled = true;
      calResultPreview.innerHTML = `<span>لطفاً طول واقعی معتبری بر حسب میکرومتر وارد کنید.</span>`;
      return;
    }

    if (calModalState.mode === "fov") {
      const umPerPx = ScaleEngine.calibrateFromOrigSpan(img.width, realUm);
      calModalState.computedUmPerPx = umPerPx;
      applyCalBtn.disabled = !umPerPx;
      calResultPreview.innerHTML = `<span>⭕ عرض کل عکس: <b>${img.width} px</b> = <b>${realUm} µm</b> • دقت: <b>${umPerPx.toFixed(4)} µm/px</b></span>`;
      return;
    }

    if (calModalState.points.length < 2) {
      calModalState.computedUmPerPx = null;
      applyCalBtn.disabled = true;
      calResultPreview.innerHTML =
        calModalState.points.length === 0
          ? `<span>نقطه اول را روی عکس کلیک کنید.</span>`
          : `<span>نقطه اول ثبت شد — اکنون نقطه دوم را کلیک کنید.</span>`;
      return;
    }

    const res = ScaleEngine.calibrateFromTwoOrigPoints(
      calModalState.points[0],
      calModalState.points[1],
      realUm
    );
    if (!res || res.distOrigPx < 3) {
      calModalState.computedUmPerPx = null;
      applyCalBtn.disabled = true;
      calResultPreview.innerHTML = `<span>فاصله دو نقطه خیلی کم است؛ دوباره انتخاب کنید.</span>`;
      return;
    }

    calModalState.computedUmPerPx = res.origUmPerPx;
    applyCalBtn.disabled = false;
    calResultPreview.innerHTML = `<span>📏 فاصله روی عکس اصلی: <b>${res.distOrigPx.toFixed(1)} px</b> = <b>${realUm} µm</b> • دقت: <b>${res.origUmPerPx.toFixed(4)} µm/px</b></span>`;
  }

  function renderCalCanvas() {
    const img = calModalState.img;
    if (!img) return;
    const maxW = Math.max(320, calStageWrap.clientWidth - 32);
    const maxH = Math.max(260, calStageWrap.clientHeight - 32);
    const scale = Math.min(maxW / img.width, maxH / img.height, 1);
    calModalState.displayScale = scale;

    const dw = Math.round(img.width * scale);
    const dh = Math.round(img.height * scale);
    calCanvas.width = dw;
    calCanvas.height = dh;

    calCtx.clearRect(0, 0, dw, dh);
    calCtx.drawImage(img, 0, 0, dw, dh);

    if (calModalState.mode === "fov") {
      calCtx.save();
      const y = dh / 2;
      calCtx.strokeStyle = "#22c55e";
      calCtx.lineWidth = 3;
      calCtx.beginPath();
      calCtx.moveTo(4, y);
      calCtx.lineTo(dw - 4, y);
      calCtx.moveTo(4, y - 14);
      calCtx.lineTo(4, y + 14);
      calCtx.moveTo(dw - 4, y - 14);
      calCtx.lineTo(dw - 4, y + 14);
      calCtx.stroke();
      calCtx.restore();
    } else if (calModalState.points.length > 0) {
      calCtx.save();
      const pts = calModalState.points.map((pt) => ({ x: pt.x * scale, y: pt.y * scale }));
      if (pts.length === 2) {
        calCtx.strokeStyle = "#ffffff";
        calCtx.lineWidth = 5;
        calCtx.beginPath();
        calCtx.moveTo(pts[0].x, pts[0].y);
        calCtx.lineTo(pts[1].x, pts[1].y);
        calCtx.stroke();

        calCtx.strokeStyle = "#22c55e";
        calCtx.lineWidth = 3;
        calCtx.beginPath();
        calCtx.moveTo(pts[0].x, pts[0].y);
        calCtx.lineTo(pts[1].x, pts[1].y);
        calCtx.stroke();
      }
      for (const pt of pts) {
        calCtx.fillStyle = "#22c55e";
        calCtx.strokeStyle = "#ffffff";
        calCtx.lineWidth = 2.5;
        calCtx.beginPath();
        calCtx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
        calCtx.fill();
        calCtx.stroke();
      }
      calCtx.restore();
    }
    updateCalCalculation();
  }

  calCanvas.addEventListener("mousedown", (e) => {
    if (calModalState.mode !== "2pt" || !calModalState.img) return;
    const rect = calCanvas.getBoundingClientRect();
    const ox = (e.clientX - rect.left) / calModalState.displayScale;
    const oy = (e.clientY - rect.top) / calModalState.displayScale;
    if (calModalState.points.length >= 2) {
      calModalState.points = [{ x: ox, y: oy }];
    } else {
      calModalState.points.push({ x: ox, y: oy });
    }
    renderCalCanvas();
  });

  calModeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      calModalState.mode = btn.dataset.calMode;
      calModeBtns.forEach((b) => b.classList.toggle("active", b === btn));
      calInfoSub.textContent =
        calModalState.mode === "2pt"
          ? "روی دو نقطه با فاصله معلوم روی عکس کلیک کنید"
          : "عرض کل تصویر (یا قطر دهانه دایره‌ای هم‌عرض کادر) را وارد کنید";
      renderCalCanvas();
    });
  });

  calRealDistInput.addEventListener("input", updateCalCalculation);
  document.querySelectorAll(".cal-preset").forEach((chip) => {
    chip.addEventListener("click", () => {
      calRealDistInput.value = chip.dataset.um;
      updateCalCalculation();
    });
  });

  calResetPtsBtn.addEventListener("click", () => {
    calModalState.points = [];
    renderCalCanvas();
  });

  closeCalBtn.addEventListener("click", closeCalModal);
  cancelCalBtn.addEventListener("click", closeCalModal);

  applyCalBtn.addEventListener("click", () => {
    const p = state.panels[calModalState.panelId];
    if (!p || !calModalState.computedUmPerPx) return;
    p.origUmPerPx = calModalState.computedUmPerPx;
    p.scaleLocked = true;
    recalcScaleBarForPanel(p);
    syncInspector();
    redraw();
    closeCalModal();
  });

  // Initialize
  syncInspector();
  fitViewport();
  window.addEventListener("resize", fitViewport);
})();
