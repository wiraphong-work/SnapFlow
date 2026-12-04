/**
 * ==========================================================
 * SNAPFLOW - SCROLLING & PANORAMIC STITCHING ENGINE
 * Pixel-accurate 1D/2D translation estimation, sticky header/footer
 * suppression, scrollbar masking, and live panoramic compositing.
 * ==========================================================
 */

class SnapFlowStitcher {
  /**
   * @param {number} width - Frame width in physical pixels
   * @param {number} height - Frame height in physical pixels
   * @param {'vertical'|'horizontal'|'panoramic'} mode
   */
  constructor(width, height, mode = 'vertical') {
    this.width = Math.round(width);
    this.height = Math.round(height);
    this.mode = mode;
    this.maxDimension = 28000;
    this.lastStepDx = 0;
    this.lastStepDy = 0;

    // Work canvas for extracting ImageData without reallocating
    this.workCanvas = document.createElement('canvas');
    this.workCanvas.width = this.width;
    this.workCanvas.height = this.height;
    this.workCtx = this.workCanvas.getContext('2d', { willReadFrequently: true });

    // Sticky margin detection state (headers, navbars, taskbars, sidebars)
    this.topFixed = 0;
    this.bottomFixed = 0;
    this.leftFixed = 0;
    this.rightFixed = 0;
    this.marginsLocked = false;

    // Frame tracking
    this.frameCount = 0;
    this.prevFeatures = null;
    this.firstCanvas = null;
    this.lastCanvas = null;

    // 1D Slice accumulators (for ultra-crisp vertical & horizontal auto-scroll)
    this.slices = []; // Array of { canvas, offset, length }
    this.totalStitchedWidth = this.width;
    this.totalStitchedHeight = this.height;

    // 2D Panoramic accumulator canvas
    this.panoCanvas = null;
    this.panoCtx = null;
    this.camX = 0;
    this.camY = 0;
    this.originX = 0;
    this.originY = 0;
  }

  /**
   * Clone a sub-rectangle of a source canvas/image into a new Canvas
   */
  cloneRect(source, sx, sy, sw, sh) {
    sw = Math.max(1, Math.round(sw));
    sh = Math.max(1, Math.round(sh));
    const c = document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    const ctx = c.getContext('2d');
    ctx.drawImage(source, Math.round(sx), Math.round(sy), sw, sh, 0, 0, sw, sh);
    return c;
  }

  /**
   * Extract grayscale + edge gradient energy arrays from a frame
   */
  extractFeatures(frameSource) {
    const W = this.width;
    const H = this.height;
    this.workCtx.clearRect(0, 0, W, H);
    this.workCtx.drawImage(frameSource, 0, 0, W, H);
    const rgba = this.workCtx.getImageData(0, 0, W, H).data;

    const gray = new Uint8Array(W * H);
    const edge = new Uint8Array(W * H);
    const rowEdge = new Float32Array(H);
    const colEdge = new Float32Array(W);

    // 1. Luminance pass
    for (let i = 0, p = 0; i < W * H; i++, p += 4) {
      // Fast integer luma: (R*77 + G*150 + B*29) >> 8
      gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    }

    // 2. Gradient energy pass (ignoring outer 2px border)
    const sbRight = Math.min(24, Math.floor(W * 0.06));
    const sbBottom = Math.min(24, Math.floor(H * 0.06));

    for (let y = 1; y < H - 1; y++) {
      const rowOff = y * W;
      let rSum = 0;
      for (let x = 1; x < W - 1; x++) {
        const idx = rowOff + x;
        const gx = Math.abs(gray[idx + 1] - gray[idx - 1]);
        const gy = Math.abs(gray[idx + W] - gray[idx - W]);
        const e = Math.min(255, gx + gy);
        edge[idx] = e;
        if (x < W - sbRight) rSum += e;
        if (y < H - sbBottom) colEdge[x] += e;
      }
      rowEdge[y] = rSum / Math.max(1, W - sbRight - 1);
    }

    for (let x = 0; x < W; x++) {
      colEdge[x] = colEdge[x] / Math.max(1, H - sbBottom - 1);
    }

    return { gray, edge, rowEdge, colEdge };
  }

  /**
   * Initialize with Frame 0
   */
  initFirstFrame(frameSource) {
    const cloned = this.cloneRect(frameSource, 0, 0, this.width, this.height);
    this.firstCanvas = cloned;
    this.lastCanvas = cloned;
    this.prevFeatures = this.extractFeatures(cloned);
    this.frameCount = 1;

    // Unified real-time Panoramic canvas accumulator for all modes ('vertical', 'horizontal', 'panoramic')
    this.panoCanvas = this.cloneRect(cloned, 0, 0, this.width, this.height);
    this.panoCtx = this.panoCanvas.getContext('2d');
    this.camX = 0;
    this.camY = 0;
    this.originX = 0;
    this.originY = 0;
    this.slices = [];
    this.totalStitchedWidth = this.width;
    this.totalStitchedHeight = this.height;

    return {
      accepted: true,
      moved: true,
      width: this.totalStitchedWidth,
      height: this.totalStitchedHeight
    };
  }

  /**
   * Add a subsequent frame in current mode (unified real-time continuous stitching)
   */
  addFrame(frameSource, isFinalFlush = false) {
    if (this.frameCount === 0) {
      return this.initFirstFrame(frameSource);
    }
    return this.addPanoramicFrame(frameSource, isFinalFlush);
  }

  /**
   * Detect vertical sticky margins (top navbar / browser chrome & bottom taskbar / sticky footer)
   */
  detectVerticalMargins(prevF, currF) {
    const W = this.width;
    const H = this.height;
    const xStart = Math.min(12, Math.floor(W * 0.03));
    const xEnd = Math.max(xStart + 16, W - Math.min(26, Math.floor(W * 0.06)));

    const rowDiff = new Float32Array(H);
    let activeChangedRows = 0;

    for (let y = 0; y < H; y++) {
      const off = y * W;
      let sum = 0;
      let cnt = 0;
      for (let x = xStart; x < xEnd; x += 3) {
        sum += Math.abs(prevF.gray[off + x] - currF.gray[off + x]);
        cnt++;
      }
      const d = sum / Math.max(1, cnt);
      rowDiff[y] = d;
      if (d > 3.2) activeChangedRows++;
    }

    if (activeChangedRows < Math.max(4, Math.floor(H * 0.015))) {
      return { hasMotion: false, topFixed: this.topFixed, bottomFixed: this.bottomFixed };
    }

    // Scan top sticky header
    const maxTop = Math.floor(H * 0.42);
    let top = 0;
    let glitchAllowance = 3;
    for (let y = 0; y < maxTop; y++) {
      if (rowDiff[y] < 3.0) {
        top = y + 1;
      } else if (glitchAllowance > 0 && y + 3 < maxTop && rowDiff[y + 3] < 2.8) {
        glitchAllowance--;
        top = y + 1;
      } else {
        break;
      }
    }

    // Scan bottom sticky footer / taskbar
    const maxBottom = Math.floor(H * 0.35);
    let bottom = 0;
    glitchAllowance = 3;
    for (let y = H - 1; y >= H - maxBottom; y--) {
      if (rowDiff[y] < 3.0) {
        bottom = H - y;
      } else if (glitchAllowance > 0 && y - 3 >= H - maxBottom && rowDiff[y - 3] < 2.8) {
        glitchAllowance--;
        bottom = H - y;
      } else {
        break;
      }
    }

    // Add 2px anti-bleed pad when a sticky bar is detected
    if (top > 6) top = Math.min(maxTop, top + 2);
    if (bottom > 6) bottom = Math.min(maxBottom, bottom + 2);

    if (!this.marginsLocked) {
      this.topFixed = Math.max(this.topFixed, top);
      this.bottomFixed = Math.max(this.bottomFixed, bottom);
      if (this.topFixed + this.bottomFixed > H * 0.65) {
        this.topFixed = Math.min(this.topFixed, Math.floor(H * 0.3));
        this.bottomFixed = Math.min(this.bottomFixed, Math.floor(H * 0.25));
      }
      this.marginsLocked = true;
    } else {
      // Allow slight upward expansion if a sticky header just docked on scroll
      if (top > this.topFixed && top < Math.floor(H * 0.38)) {
        this.topFixed = top;
      }
    }

    return { hasMotion: true, topFixed: this.topFixed, bottomFixed: this.bottomFixed };
  }

  /**
   * Estimate vertical scroll shift dy > 0 (content moved UP on screen by dy pixels)
   * Meaning currF[y] == prevF[y + dy]
   */
  findVerticalShift(prevF, currF, yStart, yEnd, allowNegative = false) {
    const W = this.width;
    const activeH = yEnd - yStart;
    if (activeH < 40) return { dy: 0, score: 999 };

    const xStart = Math.min(14, Math.floor(W * 0.03));
    const xEnd = Math.max(xStart + 20, W - Math.min(28, Math.floor(W * 0.06)));

    const minDy = allowNegative ? -Math.floor(activeH * 0.80) : 4;
    const maxDy = Math.floor(activeH * 0.85);

    const evalShift = (dy, stepX, maxRows) => {
      if (Math.abs(dy) < 4) return 999;
      // Valid y in currF: y ∈ [yStart, yEnd) AND y + dy ∈ [yStart, yEnd)
      const cY0 = Math.max(yStart + 2, yStart + 2 - dy);
      const cY1 = Math.min(yEnd - 2, yEnd - 2 - dy);
      const overlapH = cY1 - cY0;
      if (overlapH < Math.max(28, activeH * 0.11)) return 999;

      const strideY = Math.max(1, Math.floor(overlapH / maxRows));
      let totalErr = 0;
      let totalWeight = 0;

      for (let cy = cY0; cy < cY1; cy += strideY) {
        const py = cy + dy;
        const cOff = cy * W;
        const pOff = py * W;
        const rowWeight = 1.0 + Math.min(18.0, (currF.rowEdge[cy] + prevF.rowEdge[py]) * 0.5);

        let rowSad = 0;
        let samples = 0;
        for (let x = xStart; x < xEnd; x += stepX) {
          const gDiff = Math.abs(currF.gray[cOff + x] - prevF.gray[pOff + x]);
          const eDiff = Math.abs(currF.edge[cOff + x] - prevF.edge[pOff + x]);
          rowSad += gDiff + eDiff * 0.65;
          samples++;
        }
        totalErr += (rowSad / Math.max(1, samples)) * rowWeight;
        totalWeight += rowWeight;
      }

      return totalWeight > 0 ? totalErr / totalWeight : 999;
    };

    // Stage 1: Coarse scan (step 3px)
    const candidates = [];
    for (let dy = minDy; dy <= maxDy; dy += 3) {
      if (Math.abs(dy) < 4) continue;
      const s = evalShift(dy, 6, 36);
      candidates.push({ dy, s });
    }
    candidates.sort((a, b) => a.s - b.s);

    // Stage 2: Fine 1px scan around top 4 candidates
    let bestDy = 0;
    let bestScore = 999;
    const tested = new Set();
    const topK = candidates.slice(0, 4);

    for (const c of topK) {
      for (let dy = c.dy - 3; dy <= c.dy + 3; dy++) {
        if (dy < minDy || dy > maxDy || Math.abs(dy) < 4 || tested.has(dy)) continue;
        tested.add(dy);
        const s = evalShift(dy, 2, 72);
        if (s < bestScore) {
          bestScore = s;
          bestDy = dy;
        }
      }
    }

    return { dy: bestDy, score: bestScore };
  }

  /**
   * Process one frame in Vertical Auto-Scroll mode
   */
  addVerticalFrame(frameSource) {
    if (this.totalStitchedHeight >= this.maxDimension) {
      return { accepted: false, moved: false, reachedLimit: true, width: this.totalStitchedWidth, height: this.totalStitchedHeight };
    }

    const currCanvas = this.cloneRect(frameSource, 0, 0, this.width, this.height);
    const currF = this.extractFeatures(currCanvas);
    const margins = this.detectVerticalMargins(this.prevFeatures, currF);

    if (!margins.hasMotion) {
      return { accepted: false, moved: false, reason: 'no_motion', width: this.totalStitchedWidth, height: this.totalStitchedHeight };
    }

    // Initialize first slice lazily once first scroll reveals exact bottomFixed!
    if (this.slices.length === 0) {
      const firstH = this.height - this.bottomFixed;
      this.slices.push({
        canvas: this.cloneRect(this.firstCanvas, 0, 0, this.width, firstH),
        seamGuard: null
      });
      this.totalStitchedHeight = firstH + this.bottomFixed;
    }

    const yStart = this.topFixed;
    const yEnd = this.height - this.bottomFixed;
    const { dy, score } = this.findVerticalShift(this.prevFeatures, currF, yStart, yEnd, false);

    if (dy < 6 || score > 18.5) {
      return {
        accepted: false,
        moved: false,
        reason: score > 18.5 ? 'low_confidence' : 'tiny_shift',
        score,
        width: this.totalStitchedWidth,
        height: this.totalStitchedHeight
      };
    }

    // Newly revealed strip above bottomFixed has height = dy
    const sliceY = Math.max(0, yEnd - dy);
    const sliceH = yEnd - sliceY;
    const blendOverlap = Math.min(4, Math.max(0, sliceY - yStart));

    this.slices.push({
      canvas: this.cloneRect(currCanvas, 0, sliceY, this.width, sliceH),
      blendStrip: blendOverlap > 0 ? this.cloneRect(currCanvas, 0, sliceY - blendOverlap, this.width, blendOverlap) : null
    });

    this.prevFeatures = currF;
    this.lastCanvas = currCanvas;
    this.frameCount++;

    const bodySum = this.slices.reduce((acc, s) => acc + s.canvas.height, 0);
    this.totalStitchedHeight = bodySum + this.bottomFixed;

    return {
      accepted: true,
      moved: true,
      dy,
      score,
      width: this.totalStitchedWidth,
      height: this.totalStitchedHeight,
      reachedLimit: this.totalStitchedHeight >= this.maxDimension
    };
  }

  /**
   * Detect horizontal sticky margins (left sidebar / frozen columns & right panel)
   */
  detectHorizontalMargins(prevF, currF) {
    const W = this.width;
    const H = this.height;
    const yStart = Math.min(12, Math.floor(H * 0.03));
    const yEnd = Math.max(yStart + 16, H - Math.min(26, Math.floor(H * 0.06)));

    const colDiff = new Float32Array(W);
    let activeChangedCols = 0;

    for (let x = 0; x < W; x++) {
      let sum = 0;
      let cnt = 0;
      for (let y = yStart; y < yEnd; y += 3) {
        const idx = y * W + x;
        sum += Math.abs(prevF.gray[idx] - currF.gray[idx]);
        cnt++;
      }
      const d = sum / Math.max(1, cnt);
      colDiff[x] = d;
      if (d > 3.2) activeChangedCols++;
    }

    if (activeChangedCols < Math.max(4, Math.floor(W * 0.015))) {
      return { hasMotion: false, leftFixed: this.leftFixed, rightFixed: this.rightFixed };
    }

    const maxLeft = Math.floor(W * 0.42);
    let left = 0;
    let glitchAllowance = 3;
    for (let x = 0; x < maxLeft; x++) {
      if (colDiff[x] < 3.0) {
        left = x + 1;
      } else if (glitchAllowance > 0 && x + 3 < maxLeft && colDiff[x + 3] < 2.8) {
        glitchAllowance--;
        left = x + 1;
      } else {
        break;
      }
    }

    const maxRight = Math.floor(W * 0.35);
    let right = 0;
    glitchAllowance = 3;
    for (let x = W - 1; x >= W - maxRight; x--) {
      if (colDiff[x] < 3.0) {
        right = W - x;
      } else if (glitchAllowance > 0 && x - 3 >= W - maxRight && colDiff[x - 3] < 2.8) {
        glitchAllowance--;
        right = W - x;
      } else {
        break;
      }
    }

    if (left > 6) left = Math.min(maxLeft, left + 2);
    if (right > 6) right = Math.min(maxRight, right + 2);

    if (!this.marginsLocked) {
      this.leftFixed = Math.max(this.leftFixed, left);
      this.rightFixed = Math.max(this.rightFixed, right);
      if (this.leftFixed + this.rightFixed > W * 0.65) {
        this.leftFixed = Math.min(this.leftFixed, Math.floor(W * 0.3));
        this.rightFixed = Math.min(this.rightFixed, Math.floor(W * 0.25));
      }
      this.marginsLocked = true;
    }

    return { hasMotion: true, leftFixed: this.leftFixed, rightFixed: this.rightFixed };
  }

  /**
   * Estimate horizontal scroll shift dx > 0 (content moved LEFT on screen by dx pixels)
   */
  findHorizontalShift(prevF, currF, xStart, xEnd, allowNegative = false) {
    const W = this.width;
    const H = this.height;
    const activeW = xEnd - xStart;
    if (activeW < 40) return { dx: 0, score: 999 };

    // Also skip static top/bottom toolbars when matching horizontal motion!
    const yStart = Math.max(this.topFixed, Math.min(14, Math.floor(H * 0.03)));
    const yEnd = Math.max(yStart + 20, H - Math.max(this.bottomFixed, Math.min(28, Math.floor(H * 0.06))));

    const minDx = allowNegative ? -Math.floor(activeW * 0.80) : 4;
    const maxDx = Math.floor(activeW * 0.85);

    const evalShift = (dx, stepY, maxCols) => {
      if (Math.abs(dx) < 4) return 999;
      const cX0 = Math.max(xStart + 2, xStart + 2 - dx);
      const cX1 = Math.min(xEnd - 2, xEnd - 2 - dx);
      const overlapW = cX1 - cX0;
      if (overlapW < Math.max(28, activeW * 0.11)) return 999;

      const strideX = Math.max(1, Math.floor(overlapW / maxCols));
      let totalErr = 0;
      let totalWeight = 0;

      for (let cx = cX0; cx < cX1; cx += strideX) {
        const px = cx + dx;
        const colWeight = 1.0 + Math.min(18.0, (currF.colEdge[cx] + prevF.colEdge[px]) * 0.5);

        let colSad = 0;
        let samples = 0;
        for (let y = yStart; y < yEnd; y += stepY) {
          const cIdx = y * W + cx;
          const pIdx = y * W + px;
          const gDiff = Math.abs(currF.gray[cIdx] - prevF.gray[pIdx]);
          const eDiff = Math.abs(currF.edge[cIdx] - prevF.edge[pIdx]);
          colSad += gDiff + eDiff * 0.65;
          samples++;
        }
        totalErr += (colSad / Math.max(1, samples)) * colWeight;
        totalWeight += colWeight;
      }

      return totalWeight > 0 ? totalErr / totalWeight : 999;
    };

    const candidates = [];
    for (let dx = minDx; dx <= maxDx; dx += 3) {
      if (Math.abs(dx) < 4) continue;
      const s = evalShift(dx, 6, 36);
      candidates.push({ dx, s });
    }
    candidates.sort((a, b) => a.s - b.s);

    let bestDx = 0;
    let bestScore = 999;
    const tested = new Set();
    for (const c of candidates.slice(0, 4)) {
      for (let dx = c.dx - 3; dx <= c.dx + 3; dx++) {
        if (dx < minDx || dx > maxDx || Math.abs(dx) < 4 || tested.has(dx)) continue;
        tested.add(dx);
        const s = evalShift(dx, 2, 72);
        if (s < bestScore) {
          bestScore = s;
          bestDx = dx;
        }
      }
    }

    return { dx: bestDx, score: bestScore };
  }

  /**
   * Process one frame in Horizontal Auto-Scroll mode
   */
  addHorizontalFrame(frameSource) {
    if (this.totalStitchedWidth >= this.maxDimension) {
      return { accepted: false, moved: false, reachedLimit: true, width: this.totalStitchedWidth, height: this.totalStitchedHeight };
    }

    const currCanvas = this.cloneRect(frameSource, 0, 0, this.width, this.height);
    const currF = this.extractFeatures(currCanvas);
    const margins = this.detectHorizontalMargins(this.prevFeatures, currF);

    if (!margins.hasMotion) {
      return { accepted: false, moved: false, reason: 'no_motion', width: this.totalStitchedWidth, height: this.totalStitchedHeight };
    }

    if (this.slices.length === 0) {
      const firstW = this.width - this.rightFixed;
      this.slices.push({
        canvas: this.cloneRect(this.firstCanvas, 0, 0, firstW, this.height),
        blendStrip: null
      });
      this.totalStitchedWidth = firstW + this.rightFixed;
    }

    const xStart = this.leftFixed;
    const xEnd = this.width - this.rightFixed;
    const { dx, score } = this.findHorizontalShift(this.prevFeatures, currF, xStart, xEnd, false);

    if (dx < 6 || score > 18.5) {
      return {
        accepted: false,
        moved: false,
        reason: score > 18.5 ? 'low_confidence' : 'tiny_shift',
        score,
        width: this.totalStitchedWidth,
        height: this.totalStitchedHeight
      };
    }

    const sliceX = Math.max(0, xEnd - dx);
    const sliceW = xEnd - sliceX;
    const blendOverlap = Math.min(4, Math.max(0, sliceX - xStart));

    this.slices.push({
      canvas: this.cloneRect(currCanvas, sliceX, 0, sliceW, this.height),
      blendStrip: blendOverlap > 0 ? this.cloneRect(currCanvas, sliceX - blendOverlap, 0, blendOverlap, this.height) : null
    });

    this.prevFeatures = currF;
    this.lastCanvas = currCanvas;
    this.frameCount++;

    const bodySum = this.slices.reduce((acc, s) => acc + s.canvas.width, 0);
    this.totalStitchedWidth = bodySum + this.rightFixed;

    return {
      accepted: true,
      moved: true,
      dx,
      score,
      width: this.totalStitchedWidth,
      height: this.totalStitchedHeight,
      reachedLimit: this.totalStitchedWidth >= this.maxDimension
    };
  }

  /**
   * 2D Translation estimator for Panoramic mode (supports Down, Up, Right, Left, and 2D Panning)
   */
  find2DShift(prevF, currF) {
    const W = this.width;
    const H = this.height;

    // Detect any sticky headers/sidebars on interior
    const vM = this.detectVerticalMargins(prevF, currF);
    const hM = this.detectHorizontalMargins(prevF, currF);
    if (!vM.hasMotion && !hM.hasMotion) {
      return { dx: 0, dy: 0, score: 0, hasMotion: false };
    }

    const x0 = Math.max(this.leftFixed, 12);
    const x1 = Math.max(x0 + 40, W - Math.max(this.rightFixed, 24));
    const y0 = Math.max(this.topFixed, 12);
    const y1 = Math.max(y0 + 40, H - Math.max(this.bottomFixed, 24));

    const eval2D = (dx, dy, step) => {
      const cxStart = Math.max(x0, x0 - dx);
      const cxEnd = Math.min(x1, x1 - dx);
      const cyStart = Math.max(y0, y0 - dy);
      const cyEnd = Math.min(y1, y1 - dy);

      const ow = cxEnd - cxStart;
      const oh = cyEnd - cyStart;
      if (ow < (x1 - x0) * 0.22 || oh < (y1 - y0) * 0.22) return 999;

      let err = 0;
      let weight = 0;
      for (let cy = cyStart; cy < cyEnd; cy += step) {
        const py = cy + dy;
        const cRow = cy * W;
        const pRow = py * W;
        for (let cx = cxStart; cx < cxEnd; cx += step) {
          const px = cx + dx;
          const e = currF.edge[cRow + cx] + prevF.edge[pRow + px];
          const w = 1 + (e >> 4);
          const gd = Math.abs(currF.gray[cRow + cx] - prevF.gray[pRow + px]);
          err += gd * w;
          weight += w;
        }
      }
      return weight > 0 ? err / weight : 999;
    };

    // 1. Check fast 1D axes first (covers 95% of wheel/scrollbar scrolls)
    const vRes = this.findVerticalShift(prevF, currF, y0, y1, true);
    const hRes = this.findHorizontalShift(prevF, currF, x0, x1, true);

    let seedDx = 0;
    let seedDy = 0;
    let bestCoarse = 999;

    if (vRes.score < 9.0 && vRes.score <= hRes.score) {
      const s = eval2D(0, vRes.dy, 6);
      if (s < bestCoarse) {
        bestCoarse = s;
        seedDx = 0;
        seedDy = vRes.dy;
      }
    }
    if (hRes.score < 9.0) {
      const s = eval2D(hRes.dx, 0, 6);
      if (s < bestCoarse) {
        bestCoarse = s;
        seedDx = hRes.dx;
        seedDy = 0;
      }
    }

    // 2. If pure 1D axis isn't super crisp (< 4.5), run coarse 2D grid search for diagonal panning
    if (bestCoarse > 4.5) {
      const maxX = Math.floor((x1 - x0) * 0.55);
      const maxY = Math.floor((y1 - y0) * 0.55);
      const gridStep = Math.max(8, Math.round(Math.min(W, H) / 48));

      for (let dy = -maxY; dy <= maxY; dy += gridStep) {
        for (let dx = -maxX; dx <= maxX; dx += gridStep) {
          if (Math.abs(dx) < 4 && Math.abs(dy) < 4) continue;
          const s = eval2D(dx, dy, 12);
          if (s < bestCoarse) {
            bestCoarse = s;
            seedDx = dx;
            seedDy = dy;
          }
        }
      }

      // Medium refinement (+/- gridStep at step 3)
      let medBest = bestCoarse;
      let medDx = seedDx;
      let medDy = seedDy;
      for (let dy = seedDy - gridStep; dy <= seedDy + gridStep; dy += 3) {
        for (let dx = seedDx - gridStep; dx <= seedDx + gridStep; dx += 3) {
          const s = eval2D(dx, dy, 6);
          if (s < medBest) {
            medBest = s;
            medDx = dx;
            medDy = dy;
          }
        }
      }
      seedDx = medDx;
      seedDy = medDy;
    }

    // 3. Exact 1px 2D refinement (+/- 4px)
    let finalDx = seedDx;
    let finalDy = seedDy;
    let finalScore = 999;

    for (let dy = seedDy - 4; dy <= seedDy + 4; dy++) {
      for (let dx = seedDx - 4; dx <= seedDx + 4; dx++) {
        if (Math.abs(dx) < 3 && Math.abs(dy) < 3) continue;
        const s = eval2D(dx, dy, 4);
        if (s < finalScore) {
          finalScore = s;
          finalDx = dx;
          finalDy = dy;
        }
      }
    }

    return { dx: finalDx, dy: finalDy, score: finalScore, hasMotion: true };
  }

  /**
   * Process one frame in continuous Panoramic / Auto-Scroll mode
   * (Axis-locked for 'vertical' and 'horizontal', full 2D for 'panoramic')
   */
  addPanoramicFrame(frameSource, isFinalFlush = false) {
    const currCanvas = this.cloneRect(frameSource, 0, 0, this.width, this.height);
    const currF = this.extractFeatures(currCanvas);

    let dx = 0;
    let dy = 0;
    let score = 0;
    let hasMotion = false;

    if (this.mode === 'vertical') {
      const vM = this.detectVerticalMargins(this.prevFeatures, currF);
      hasMotion = vM.hasMotion;
      if (hasMotion) {
        const y0 = Math.max(this.topFixed, 8);
        const y1 = Math.max(y0 + 40, this.height - Math.max(this.bottomFixed, 8));
        const vRes = this.findVerticalShift(this.prevFeatures, currF, y0, y1, false);
        dx = 0;
        dy = vRes.dy;
        score = vRes.score;
      }
    } else if (this.mode === 'horizontal') {
      const hM = this.detectHorizontalMargins(this.prevFeatures, currF);
      hasMotion = hM.hasMotion;
      if (hasMotion) {
        const x0 = Math.max(this.leftFixed, 8);
        const x1 = Math.max(x0 + 40, this.width - Math.max(this.rightFixed, 8));
        const hRes = this.findHorizontalShift(this.prevFeatures, currF, x0, x1, false);
        dx = hRes.dx;
        dy = 0;
        score = hRes.score;
      }
    } else {
      const res2D = this.find2DShift(this.prevFeatures, currF);
      dx = res2D.dx;
      dy = res2D.dy;
      score = res2D.score;
      hasMotion = res2D.hasMotion;
    }

    if (!hasMotion) {
      return {
        accepted: false,
        moved: false,
        status: 'idle',
        width: this.totalStitchedWidth,
        height: this.totalStitchedHeight
      };
    }

    const dist = Math.hypot(dx, dy);
    const minAcceptDist = isFinalFlush ? 4 : 16;

    if (score > 19.5) {
      return {
        accepted: false,
        moved: false,
        status: 'too_fast',
        score,
        width: this.totalStitchedWidth,
        height: this.totalStitchedHeight
      };
    }

    if (dist < minAcceptDist) {
      return {
        accepted: false,
        moved: false,
        status: 'waiting_more_scroll',
        dx,
        dy,
        score,
        width: this.totalStitchedWidth,
        height: this.totalStitchedHeight
      };
    }

    // Update camera world coordinates
    const nextCamX = this.camX + dx;
    const nextCamY = this.camY + dy;

    // Calculate required canvas expansion
    const worldLeft = Math.min(-this.originX, nextCamX);
    const worldTop = Math.min(-this.originY, nextCamY);
    const worldRight = Math.max(this.panoCanvas.width - this.originX, nextCamX + this.width);
    const worldBottom = Math.max(this.panoCanvas.height - this.originY, nextCamY + this.height);

    const newW = Math.round(worldRight - worldLeft);
    const newH = Math.round(worldBottom - worldTop);

    if (newW > this.maxDimension || newH > this.maxDimension) {
      return {
        accepted: false,
        moved: false,
        reachedLimit: true,
        status: 'limit_reached',
        width: this.totalStitchedWidth,
        height: this.totalStitchedHeight
      };
    }

    if (newW !== this.panoCanvas.width || newH !== this.panoCanvas.height) {
      const growLeft = Math.round(-this.originX - worldLeft);
      const growTop = Math.round(-this.originY - worldTop);
      const expanded = document.createElement('canvas');
      expanded.width = newW;
      expanded.height = newH;
      const eCtx = expanded.getContext('2d');
      eCtx.drawImage(this.panoCanvas, growLeft, growTop);
      this.panoCanvas = expanded;
      this.panoCtx = eCtx;
      this.originX += growLeft;
      this.originY += growTop;
    }

    // Composite clean active interior across full non-sticky span (no missing right/bottom strips!)
    const cutLeft = dx !== 0 ? Math.max(this.leftFixed, 0) : 0;
    const cutTop = dy !== 0 ? Math.max(this.topFixed, 0) : 0;
    const cutRight = dx !== 0 ? Math.max(this.rightFixed, 0) : 0;
    const cutBottom = dy !== 0 ? Math.max(this.bottomFixed, 0) : 0;

    const srcX = cutLeft;
    const srcY = cutTop;
    const srcW = Math.max(16, this.width - cutLeft - cutRight);
    const srcH = Math.max(16, this.height - cutTop - cutBottom);

    // Subtle 4px vertical/horizontal feather blend at top/left seam to eliminate sub-pixel shimmer
    if (dy > 0 && srcY >= 4) {
      this.panoCtx.save();
      this.panoCtx.globalAlpha = 0.5;
      this.panoCtx.drawImage(
        currCanvas,
        srcX,
        srcY - 4,
        srcW,
        4,
        Math.round(this.originX + nextCamX + srcX),
        Math.round(this.originY + nextCamY + srcY - 4),
        srcW,
        4
      );
      this.panoCtx.restore();
    }

    this.panoCtx.drawImage(
      currCanvas,
      srcX,
      srcY,
      srcW,
      srcH,
      Math.round(this.originX + nextCamX + srcX),
      Math.round(this.originY + nextCamY + srcY),
      srcW,
      srcH
    );

    // Place sticky bottom/top/right outer boundaries ONLY at the true outer edges of panoCanvas
    if (dy < 0 && cutTop > 0 && Math.round(this.originY + nextCamY) <= 2) {
      this.panoCtx.drawImage(
        currCanvas,
        0,
        0,
        this.width - cutRight,
        cutTop,
        Math.round(this.originX + nextCamX),
        0,
        this.width - cutRight,
        cutTop
      );
    }
    if (dy > 0 && cutBottom > 0 && Math.round(this.originY + nextCamY + this.height) >= this.panoCanvas.height - 2) {
      this.panoCtx.drawImage(
        currCanvas,
        srcX,
        this.height - cutBottom,
        srcW,
        cutBottom,
        Math.round(this.originX + nextCamX + srcX),
        Math.round(this.originY + nextCamY + this.height - cutBottom),
        srcW,
        cutBottom
      );
    }
    if (dx > 0 && cutRight > 0 && Math.round(this.originX + nextCamX + this.width) >= this.panoCanvas.width - 2) {
      this.panoCtx.drawImage(
        currCanvas,
        this.width - cutRight,
        srcY,
        cutRight,
        srcH,
        Math.round(this.originX + nextCamX + this.width - cutRight),
        Math.round(this.originY + nextCamY + srcY),
        cutRight,
        srcH
      );
    }

    this.camX = nextCamX;
    this.camY = nextCamY;
    this.lastStepDx = dx;
    this.lastStepDy = dy;
    this.prevFeatures = currF;
    this.lastCanvas = currCanvas;
    this.frameCount++;
    this.totalStitchedWidth = this.panoCanvas.width;
    this.totalStitchedHeight = this.panoCanvas.height;

    return {
      accepted: true,
      moved: true,
      status: 'stitching',
      dx,
      dy,
      score,
      width: this.totalStitchedWidth,
      height: this.totalStitchedHeight
    };
  }

  /**
   * Keep reference keyframe fresh if scrolling across a tall textureless solid-color spacer
   * so prevFeatures never gets stranded behind the active viewport.
   */
  advanceAcrossBlankSection(frameSource) {
    if (!this.panoCanvas) return null;
    const stepX = this.mode === 'horizontal' ? (this.lastStepDx > 0 ? this.lastStepDx : 36) : 0;
    const stepY = this.mode === 'vertical' ? (this.lastStepDy > 0 ? this.lastStepDy : 36) : 0;
    if (stepX === 0 && stepY === 0) {
      const currCanvas = this.cloneRect(frameSource, 0, 0, this.width, this.height);
      this.prevFeatures = this.extractFeatures(currCanvas);
      this.lastCanvas = currCanvas;
      return null;
    }

    const currCanvas = this.cloneRect(frameSource, 0, 0, this.width, this.height);
    const nextCamX = this.camX + stepX;
    const nextCamY = this.camY + stepY;

    const worldLeft = Math.min(-this.originX, nextCamX);
    const worldTop = Math.min(-this.originY, nextCamY);
    const worldRight = Math.max(this.panoCanvas.width - this.originX, nextCamX + this.width);
    const worldBottom = Math.max(this.panoCanvas.height - this.originY, nextCamY + this.height);
    const newW = Math.round(worldRight - worldLeft);
    const newH = Math.round(worldBottom - worldTop);

    if (newW <= this.maxDimension && newH <= this.maxDimension) {
      if (newW !== this.panoCanvas.width || newH !== this.panoCanvas.height) {
        const growLeft = Math.round(-this.originX - worldLeft);
        const growTop = Math.round(-this.originY - worldTop);
        const expanded = document.createElement('canvas');
        expanded.width = newW;
        expanded.height = newH;
        const eCtx = expanded.getContext('2d');
        eCtx.drawImage(this.panoCanvas, growLeft, growTop);
        this.panoCanvas = expanded;
        this.panoCtx = eCtx;
        this.originX += growLeft;
        this.originY += growTop;
      }

      const cutLeft = stepX !== 0 ? Math.max(this.leftFixed, 0) : 0;
      const cutTop = stepY !== 0 ? Math.max(this.topFixed, 0) : 0;
      const srcW = Math.max(16, this.width - cutLeft);
      const srcH = Math.max(16, this.height - cutTop);

      this.panoCtx.drawImage(
        currCanvas,
        cutLeft,
        cutTop,
        srcW,
        srcH,
        Math.round(this.originX + nextCamX + cutLeft),
        Math.round(this.originY + nextCamY + cutTop),
        srcW,
        srcH
      );

      this.camX = nextCamX;
      this.camY = nextCamY;
      this.totalStitchedWidth = this.panoCanvas.width;
      this.totalStitchedHeight = this.panoCanvas.height;
    }

    this.prevFeatures = this.extractFeatures(currCanvas);
    this.lastCanvas = currCanvas;
    this.frameCount++;
    return {
      width: this.totalStitchedWidth,
      height: this.totalStitchedHeight
    };
  }

  /**
   * Render a fast scaled preview onto a preview <canvas> element (for live HUD)
   */
  renderPreview(targetCanvas) {
    if (!targetCanvas) return;
    const pCtx = targetCanvas.getContext('2d');
    const tw = targetCanvas.width;
    const th = targetCanvas.height;
    pCtx.clearRect(0, 0, tw, th);

    const srcCanvas = this.buildCompositeCanvas();
    if (!srcCanvas) return;

    const scale = Math.min(tw / srcCanvas.width, th / srcCanvas.height);
    const dw = Math.max(2, Math.round(srcCanvas.width * scale));
    const dh = Math.max(2, Math.round(srcCanvas.height * scale));
    const dx = Math.round((tw - dw) / 2);
    const dy = Math.round((th - dh) / 2);

    pCtx.fillStyle = '#F1F5F9';
    pCtx.fillRect(0, 0, tw, th);
    pCtx.drawImage(srcCanvas, dx, dy, dw, dh);

    // Highlight current active viewport frame in preview
    pCtx.strokeStyle = '#F59E0B';
    pCtx.lineWidth = 1.8;
    if (this.panoCanvas) {
      const vx = dx + ((this.originX + this.camX) / srcCanvas.width) * dw;
      const vy = dy + ((this.originY + this.camY) / srcCanvas.height) * dh;
      const vw = (this.width / srcCanvas.width) * dw;
      const vh = (this.height / srcCanvas.height) * dh;
      pCtx.strokeRect(vx, vy, vw, vh);
    }
  }

  /**
   * Assemble final crisp full-resolution Canvas
   */
  buildCompositeCanvas() {
    if (this.frameCount === 0 || !this.firstCanvas) return null;
    if (this.panoCanvas) return this.panoCanvas;
    return this.firstCanvas;
  }

  /**
   * Finalize and export PNG data URL
   */
  finalize(finalFrameSource = null) {
    if (finalFrameSource && this.panoCanvas) {
      this.addPanoramicFrame(finalFrameSource, true);
    }
    const out = this.buildCompositeCanvas();
    if (!out) return null;
    return out.toDataURL('image/png');
  }
}

if (typeof window !== 'undefined') {
  window.SnapFlowStitcher = SnapFlowStitcher;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = SnapFlowStitcher;
}
