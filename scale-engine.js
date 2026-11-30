/**
 * Petrography Physical Scale Engine
 * Pure mathematical engine ensuring physical scale (µm / px) remains exact
 * across image loading, zoom, pan, 90° rotation, rectangular/circular cropping, and export.
 */
(function (global) {
  const STANDARD_STEPS_UM = [
    1, 2, 5, 10, 20, 25, 50, 100, 150, 200, 250, 500, 1000, 1500, 2000, 5000, 10000,
  ];

  function parseScaleTextToUm(text) {
    if (!text) return null;
    const m = String(text).trim().match(/^([\d.]+)\s*(mm|µm|um|μm)?$/i);
    if (!m) return null;
    const val = parseFloat(m[1]);
    if (!isFinite(val) || val <= 0) return null;
    const unit = (m[2] || "um").toLowerCase();
    return unit === "mm" ? val * 1000 : val;
  }

  function formatUmToScaleText(um) {
    if (!isFinite(um) || um <= 0) return "200 µm";
    if (um >= 1000) {
      return `${Number((um / 1000).toFixed(3))} mm`;
    }
    return `${Number(um.toFixed(2))} µm`;
  }

  /**
   * Calibrates origUmPerPx (µm per 1 original image pixel) from two points in original image pixel coordinates.
   */
  function calibrateFromTwoOrigPoints(p1, p2, realUm) {
    const distOrigPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (!isFinite(distOrigPx) || distOrigPx <= 0 || !isFinite(realUm) || realUm <= 0) {
      return null;
    }
    return {
      distOrigPx,
      origUmPerPx: realUm / distOrigPx,
    };
  }

  /**
   * Calibrates origUmPerPx from a known pixel span (e.g. full image width or circular FOV diameter).
   */
  function calibrateFromOrigSpan(spanOrigPx, realUm) {
    if (!isFinite(spanOrigPx) || spanOrigPx <= 0 || !isFinite(realUm) || realUm <= 0) {
      return null;
    }
    return realUm / spanOrigPx;
  }

  /**
   * Calibrates origUmPerPx from current panel display scale bar.
   * Since 1 original px = imgScale panel px, barWidthPanelPx = (barWidthPanelPx / imgScale) original px.
   */
  function calibrateFromPanelBar(targetUm, barWidthPanelPx, imgScale) {
    if (
      !isFinite(targetUm) || targetUm <= 0 ||
      !isFinite(barWidthPanelPx) || barWidthPanelPx <= 0 ||
      !isFinite(imgScale) || imgScale <= 0
    ) {
      return null;
    }
    const barWidthOrigPx = barWidthPanelPx / imgScale;
    return targetUm / barWidthOrigPx;
  }

  /**
   * Computes exact panel-space scale bar parameters given origUmPerPx and imgScale.
   * Never silently clamps barWidth to a wrong physical length.
   */
  function computePanelScale(origUmPerPx, imgScale, opts = {}) {
    const {
      autoStep = true,
      preferredUm = 200,
      idealBarPx = 160,
      maxBarPx = 420,
      minBarPx = 40,
    } = opts;

    if (!isFinite(origUmPerPx) || origUmPerPx <= 0 || !isFinite(imgScale) || imgScale <= 0) {
      return null;
    }

    const panelUmPerPx = origUmPerPx / imgScale;

    if (autoStep) {
      let bestStep = STANDARD_STEPS_UM[0];
      let bestScore = Infinity;
      for (const step of STANDARD_STEPS_UM) {
        const w = step / panelUmPerPx;
        if (w < minBarPx || w > maxBarPx) continue;
        // Prefer bars close to idealBarPx using log-distance so 0.5x and 2x are balanced
        const score = Math.abs(Math.log(w / idealBarPx));
        if (score < bestScore) {
          bestScore = score;
          bestStep = step;
        }
      }
      // Fallback if extreme zoom puts all steps outside [minBarPx, maxBarPx]
      if (bestScore === Infinity) {
        for (const step of STANDARD_STEPS_UM) {
          const w = step / panelUmPerPx;
          const score = Math.abs(Math.log(Math.max(1e-6, w) / idealBarPx));
          if (score < bestScore) {
            bestScore = score;
            bestStep = step;
          }
        }
      }
      const exactBarWidth = bestStep / panelUmPerPx;
      return {
        panelUmPerPx,
        targetUm: bestStep,
        scaleText: formatUmToScaleText(bestStep),
        scaleBarWidth: Math.round(exactBarWidth * 100) / 100,
        outOfBounds: exactBarWidth < 20 || exactBarWidth > 680,
      };
    }

    const targetUm = isFinite(preferredUm) && preferredUm > 0 ? preferredUm : 200;
    const exactBarWidth = targetUm / panelUmPerPx;
    return {
      panelUmPerPx,
      targetUm,
      scaleText: formatUmToScaleText(targetUm),
      scaleBarWidth: Math.round(exactBarWidth * 100) / 100,
      outOfBounds: exactBarWidth < 20 || exactBarWidth > 680,
    };
  }

  /**
   * Computes the fit scale for an image of size (imgW, imgH) inside a panel of size (panelW, panelH).
   */
  function computeFitScale(imgW, imgH, panelW, panelH, fitMode = "cover") {
    const sx = panelW / imgW;
    const sy = panelH / imgH;
    return fitMode === "cover" ? Math.max(sx, sy) : Math.min(sx, sy);
  }

  /**
   * Previews the exact magnification and scale bar change resulting from cropping a region (cropW, cropH).
   */
  function previewCropScale({
    origUmPerPx,
    currentImgScale,
    cropW,
    cropH,
    panelW,
    panelH,
    preserveScale,
    cropMode,
    autoStep,
    preferredUm,
  }) {
    const nextImgScale = preserveScale
      ? currentImgScale
      : computeFitScale(cropW, cropH, panelW, panelH, cropMode === "circle" ? "contain" : "cover");
    const zoomRatio = currentImgScale > 0 ? nextImgScale / currentImgScale : 1;
    const scaleResult = computePanelScale(origUmPerPx, nextImgScale, {
      autoStep,
      preferredUm,
    });
    return {
      nextImgScale,
      zoomRatio,
      scaleResult,
    };
  }

  const api = {
    STANDARD_STEPS_UM,
    parseScaleTextToUm,
    formatUmToScaleText,
    calibrateFromTwoOrigPoints,
    calibrateFromOrigSpan,
    calibrateFromPanelBar,
    computePanelScale,
    computeFitScale,
    previewCropScale,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    global.ScaleEngine = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
