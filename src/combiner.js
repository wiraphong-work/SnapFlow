/**
 * ==========================================================
 * SNAPFLOW - IMAGE COMBINER & STITCHING ENGINE
 * ==========================================================
 * Allows merging/stitching multiple captures into a single image
 * with Vertical, Horizontal, or 2-Column Grid layouts.
 */

class SnapFlowCombiner {
  constructor(appInstance) {
    this.app = appInstance;
    this.images = []; // Array of { id, name, dataUrl, img, width, height }

    // Settings
    this.layout = 'vertical'; // 'vertical' | 'horizontal' | 'grid'
    this.gap = 24;
    this.padding = 16;
    this.bgColor = '#FFFFFF';
    this.equalize = true;

    this.lastCombinedDataUrl = null;
    this.lastCombinedDims = { width: 0, height: 0 };
    this.debounceTimer = null;

    this.initDOM();
  }

  initDOM() {
    this.modal = document.getElementById('modal-combine-images');
    this.listContainer = document.getElementById('combine-images-list');
    this.historyPickerContainer = document.getElementById('combine-history-picker');
    this.previewCanvas = document.getElementById('combine-preview-canvas');
    this.previewBadge = document.getElementById('combine-preview-dims');
    this.fileInput = document.getElementById('combine-file-input');

    this.setupEvents();
  }

  setupEvents() {
    if (!this.modal) return;

    // Close modal
    const closeBtn = document.getElementById('btn-close-combine-modal');
    const cancelBtn = document.getElementById('btn-cancel-combine');
    if (closeBtn) closeBtn.onclick = () => this.close();
    if (cancelBtn) cancelBtn.onclick = () => this.close();

    // Layout buttons
    const layoutBtns = this.modal.querySelectorAll('.combine-layout-btn');
    layoutBtns.forEach(btn => {
      btn.onclick = () => {
        layoutBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.layout = btn.dataset.layout;
        this.scheduleRender();
      };
    });

    // Gap slider & presets
    const gapSlider = document.getElementById('slider-combine-gap');
    const gapValLabel = document.getElementById('val-combine-gap');
    if (gapSlider) {
      gapSlider.oninput = (e) => {
        this.gap = parseInt(e.target.value, 10);
        if (gapValLabel) gapValLabel.textContent = `${this.gap}px`;
        this.scheduleRender();
      };
    }

    const gapPresets = this.modal.querySelectorAll('.combine-gap-preset');
    gapPresets.forEach(btn => {
      btn.onclick = () => {
        const val = parseInt(btn.dataset.gap, 10);
        this.gap = val;
        if (gapSlider) gapSlider.value = val;
        if (gapValLabel) gapValLabel.textContent = `${val}px`;
        this.scheduleRender();
      };
    });

    // Padding presets
    const padPresets = this.modal.querySelectorAll('.combine-pad-preset');
    padPresets.forEach(btn => {
      btn.onclick = () => {
        padPresets.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.padding = parseInt(btn.dataset.pad, 10);
        this.scheduleRender();
      };
    });

    // Equalize toggle
    const chkEqualize = document.getElementById('chk-combine-equalize');
    if (chkEqualize) {
      chkEqualize.onchange = (e) => {
        this.equalize = e.target.checked;
        this.scheduleRender();
      };
    }

    // Background color buttons
    const bgBtns = this.modal.querySelectorAll('.combine-bg-btn');
    bgBtns.forEach(btn => {
      btn.onclick = () => {
        bgBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.bgColor = btn.dataset.bg;
        this.scheduleRender();
      };
    });

    // Custom background color picker
    const customBg = document.getElementById('input-combine-custom-bg');
    if (customBg) {
      customBg.oninput = (e) => {
        bgBtns.forEach(b => b.classList.remove('active'));
        this.bgColor = e.target.value;
        this.scheduleRender();
      };
    }

    // Add files button & file input
    const addFileBtn = document.getElementById('btn-add-combine-files');
    if (addFileBtn && this.fileInput) {
      addFileBtn.onclick = () => this.fileInput.click();
      this.fileInput.onchange = (e) => {
        const files = Array.from(e.target.files);
        if (files.length > 0) {
          this.loadFiles(files);
        }
        this.fileInput.value = '';
      };
    }

    // Clear all button in modal
    const clearBtn = document.getElementById('btn-clear-combine-images');
    if (clearBtn) {
      clearBtn.onclick = () => {
        this.images = [];
        this.renderList();
        this.renderHistoryPicker();
        this.scheduleRender();
      };
    }

    // Export Actions
    const btnToEditor = document.getElementById('btn-combine-to-editor');
    const btnToClipboard = document.getElementById('btn-combine-to-clipboard');
    const btnSaveFile = document.getElementById('btn-combine-save-file');

    if (btnToEditor) {
      btnToEditor.onclick = () => this.exportToEditor();
    }
    if (btnToClipboard) {
      btnToClipboard.onclick = () => this.exportToClipboard();
    }
    if (btnSaveFile) {
      btnSaveFile.onclick = () => this.exportToFile();
    }

    // Drag-and-drop image files directly into combiner preview or list
    const dropTargets = [
      this.listContainer,
      document.querySelector('.combine-preview-area'),
      document.querySelector('.combine-preview-scroll')
    ].filter(Boolean);

    dropTargets.forEach(target => {
      target.addEventListener('dragover', (e) => {
        if (e.dataTransfer.types && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      });
      target.addEventListener('drop', (e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          this.loadFiles(Array.from(e.dataTransfer.files));
        }
      });
    });

    // Live Drag & Move on Preview Canvas for Freeform Mode
    let isDraggingPreview = false;
    let draggedItem = null;
    let dragOffsetX = 0;
    let dragOffsetY = 0;

    if (this.previewCanvas) {
      this.previewCanvas.addEventListener('mousedown', (e) => {
        if (this.layout !== 'freeform' || this.images.length === 0 || e.button !== 0) return;
        const rect = this.previewCanvas.getBoundingClientRect();
        const scaleX = this.previewCanvas.width / rect.width;
        const scaleY = this.previewCanvas.height / rect.height;
        const clickX = (e.clientX - rect.left) * scaleX;
        const clickY = (e.clientY - rect.top) * scaleY;

        for (let i = this.images.length - 1; i >= 0; i--) {
          const item = this.images[i];
          const x = item.freeX || 0;
          const y = item.freeY || 0;
          const w = item.freeW || item.width;
          const h = item.freeH || item.height;

          if (clickX >= x && clickX <= x + w && clickY >= y && clickY <= y + h) {
            isDraggingPreview = true;
            draggedItem = item;
            dragOffsetX = clickX - x;
            dragOffsetY = clickY - y;
            this.previewCanvas.style.cursor = 'grabbing';
            const [moved] = this.images.splice(i, 1);
            this.images.push(moved);
            this.renderList();
            this.renderPreview();
            break;
          }
        }
      });

      window.addEventListener('mousemove', (e) => {
        if (!isDraggingPreview || !draggedItem) {
          if (this.layout === 'freeform' && this.previewCanvas) {
            const rect = this.previewCanvas.getBoundingClientRect();
            if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
              const scaleX = this.previewCanvas.width / rect.width;
              const scaleY = this.previewCanvas.height / rect.height;
              const hoverX = (e.clientX - rect.left) * scaleX;
              const hoverY = (e.clientY - rect.top) * scaleY;
              const isOver = this.images.some(item => {
                const x = item.freeX || 0;
                const y = item.freeY || 0;
                const w = item.freeW || item.width;
                const h = item.freeH || item.height;
                return hoverX >= x && hoverX <= x + w && hoverY >= y && hoverY <= y + h;
              });
              this.previewCanvas.style.cursor = isOver ? 'grab' : 'default';
            }
          }
          return;
        }

        const rect = this.previewCanvas.getBoundingClientRect();
        const scaleX = this.previewCanvas.width / rect.width;
        const scaleY = this.previewCanvas.height / rect.height;
        const mouseX = (e.clientX - rect.left) * scaleX;
        const mouseY = (e.clientY - rect.top) * scaleY;

        draggedItem.freeX = Math.round(mouseX - dragOffsetX);
        draggedItem.freeY = Math.round(mouseY - dragOffsetY);

        this.renderPreview();
      });

      window.addEventListener('mouseup', () => {
        if (isDraggingPreview) {
          isDraggingPreview = false;
          draggedItem = null;
          if (this.previewCanvas) this.previewCanvas.style.cursor = 'default';
          if (this.layout === 'freeform') {
            this.normalizeFreeformCoordinates();
            this.renderPreview();
          }
        }
      });
    }
  }

  // Normalize freeform coordinates if any image was dragged into negative space
  normalizeFreeformCoordinates(padding = 24) {
    if (this.images.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    for (const item of this.images) {
      if (item.freeX !== undefined && item.freeX < minX) minX = item.freeX;
      if (item.freeY !== undefined && item.freeY < minY) minY = item.freeY;
    }
    if (minX < padding || minY < padding) {
      const shiftX = minX < padding ? padding - minX : 0;
      const shiftY = minY < padding ? padding - minY : 0;
      for (const item of this.images) {
        if (item.freeX !== undefined) item.freeX += shiftX;
        if (item.freeY !== undefined) item.freeY += shiftY;
      }
    }
  }

  // Open modal with optional initial images
  async open(initialDataUrls = []) {
    if (!this.modal) return;
    this.modal.style.display = 'flex';

    if (initialDataUrls.length > 0) {
      this.images = [];
      for (let i = 0; i < initialDataUrls.length; i++) {
        await this.addImageFromDataUrl(initialDataUrls[i], `ภาพที่ ${i + 1}`);
      }
    } else if (this.images.length === 0) {
      // Default: If editor has image, add it, plus 1 or 2 recent history images
      if (this.app.editor && this.app.editor.bgImage) {
        const currentDataUrl = this.app.editor.exportToDataURL('image/png');
        await this.addImageFromDataUrl(currentDataUrl, 'ภาพปัจจุบัน');
      }

      if (this.app.shelfItems && this.app.shelfItems.length > 0) {
        const remaining = this.app.shelfItems.filter(item => {
          return !this.images.some(img => img.dataUrl === item.dataUrl);
        });
        if (remaining.length > 0) {
          await this.addImageFromDataUrl(remaining[0].dataUrl, `ประวัติ (${remaining[0].time || 'ล่าสุด'})`);
        }
      }
    }

    this.renderList();
    this.renderHistoryPicker();
    this.scheduleRender();
  }

  close() {
    if (this.modal) {
      this.modal.style.display = 'none';
    }
  }

  async loadFiles(fileList) {
    for (const file of fileList) {
      if (!file.type.startsWith('image/')) continue;
      await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = async (e) => {
          await this.addImageFromDataUrl(e.target.result, file.name);
          resolve();
        };
        reader.readAsDataURL(file);
      });
    }
    this.renderList();
    this.renderHistoryPicker();
    this.scheduleRender();
  }

  addImageFromDataUrl(dataUrl, name = 'Capture') {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const item = {
          id: 'comb_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
          name: name,
          dataUrl: dataUrl,
          img: img,
          width: img.naturalWidth,
          height: img.naturalHeight
        };
        this.images.push(item);
        resolve(item);
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  removeImage(index) {
    if (index >= 0 && index < this.images.length) {
      this.images.splice(index, 1);
      this.renderList();
      this.renderHistoryPicker();
      this.scheduleRender();
    }
  }

  moveImage(index, direction) {
    const newIdx = index + direction;
    if (newIdx < 0 || newIdx >= this.images.length) return;
    const temp = this.images[index];
    this.images[index] = this.images[newIdx];
    this.images[newIdx] = temp;
    this.renderList();
    this.scheduleRender();
  }

  renderList() {
    if (!this.listContainer) return;
    this.listContainer.innerHTML = '';

    const countLabel = document.getElementById('combine-selected-count');
    if (countLabel) {
      countLabel.textContent = `${this.images.length} ภาพ`;
    }

    if (this.images.length === 0) {
      this.listContainer.innerHTML = `
        <div class="combine-empty-list">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="28" height="28" style="opacity: 0.4;">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
            <circle cx="8.5" cy="8.5" r="1.5"/>
            <polyline points="21 15 16 10 5 21"/>
          </svg>
          <span>ยังไม่มีรูปภาพที่เลือก<br>เพิ่มรูปจากคอมพิวเตอร์ หรือคลิกเลือกจากประวัติด้านล่าง</span>
        </div>
      `;
      return;
    }

    this.images.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = 'combine-item-card';
      card.draggable = true;
      card.dataset.index = idx;
      card.title = 'ลากเพื่อสลับลำดับภาพ หรือกดปุ่มขึ้น-ลง';
      card.innerHTML = `
        <span class="combine-order-badge">${idx + 1}</span>
        <img class="combine-item-thumb" src="${item.dataUrl}" alt="${item.name}">
        <div class="combine-item-info">
          <span class="combine-item-name" title="${item.name}">${item.name}</span>
          <span class="combine-item-dims">${item.width} × ${item.height} px</span>
        </div>
        <div class="combine-item-actions">
          <button class="combine-item-btn btn-move-up" title="เลื่อนขึ้น" ${idx === 0 ? 'disabled' : ''}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="18 15 12 9 6 15"/></svg>
          </button>
          <button class="combine-item-btn btn-move-down" title="เลื่อนลง" ${idx === this.images.length - 1 ? 'disabled' : ''}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
          </button>
          <button class="combine-item-btn btn-remove" title="ลบภาพนี้">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      `;

      // Drag to reorder
      card.ondragstart = (e) => {
        this.draggedCardIndex = idx;
        card.classList.add('is-dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(idx));
      };

      card.ondragend = () => {
        card.classList.remove('is-dragging');
        this.draggedCardIndex = null;
        this.listContainer.querySelectorAll('.combine-item-card').forEach(c => c.classList.remove('drag-over-item'));
      };

      card.ondragover = (e) => {
        if (this.draggedCardIndex !== null && this.draggedCardIndex !== idx) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          card.classList.add('drag-over-item');
        }
      };

      card.ondragleave = () => {
        card.classList.remove('drag-over-item');
      };

      card.ondrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        card.classList.remove('drag-over-item');
        if (this.draggedCardIndex !== null && this.draggedCardIndex !== idx) {
          const moved = this.images.splice(this.draggedCardIndex, 1)[0];
          this.images.splice(idx, 0, moved);
          this.draggedCardIndex = null;
          this.renderList();
          this.scheduleRender();
        }
      };

      card.querySelector('.btn-move-up').onclick = () => this.moveImage(idx, -1);
      card.querySelector('.btn-move-down').onclick = () => this.moveImage(idx, 1);
      card.querySelector('.btn-remove').onclick = () => this.removeImage(idx);

      this.listContainer.appendChild(card);
    });
  }

  // Render clickable thumbnails from captures history library
  renderHistoryPicker() {
    if (!this.historyPickerContainer) return;
    this.historyPickerContainer.innerHTML = '';

    const shelf = this.app.shelfItems || [];
    if (shelf.length === 0) {
      this.historyPickerContainer.innerHTML = '<span class="picker-hint">ไม่มีภาพในประวัติ</span>';
      return;
    }

    shelf.forEach((item) => {
      const isSelected = this.images.some(img => img.dataUrl === item.dataUrl);
      const thumb = document.createElement('div');
      thumb.className = `history-picker-thumb ${isSelected ? 'selected' : ''}`;
      thumb.title = `ภาพเวลา ${item.time || ''} - คลิกเพื่อ${isSelected ? 'ยกเลิก' : 'เพิ่ม'}`;
      thumb.innerHTML = `
        <img src="${item.dataUrl}">
        <span class="picker-check">${isSelected ? '✓' : '+'}</span>
      `;

      thumb.onclick = async () => {
        if (isSelected) {
          const idx = this.images.findIndex(img => img.dataUrl === item.dataUrl);
          if (idx !== -1) this.removeImage(idx);
        } else {
          await this.addImageFromDataUrl(item.dataUrl, `แคปเจอร์ ${item.time || ''}`);
          this.renderList();
          this.renderHistoryPicker();
          this.scheduleRender();
        }
      };

      this.historyPickerContainer.appendChild(thumb);
    });
  }

  scheduleRender() {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.renderPreview();
    }, 60);
  }

  // Generate the stitched image
  renderPreview() {
    if (!this.previewCanvas) return;
    const ctx = this.previewCanvas.getContext('2d');

    if (this.images.length === 0) {
      this.previewCanvas.width = 400;
      this.previewCanvas.height = 300;
      ctx.clearRect(0, 0, 400, 300);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(0, 0, 400, 300);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('โปรดเพิ่มภาพอย่างน้อย 1 ภาพเพื่อดูผลลัพธ์', 200, 150);
      if (this.previewBadge) this.previewBadge.textContent = '0 × 0 px';
      this.lastCombinedDataUrl = null;
      return;
    }

    const validImages = this.images.filter(i => i.img && i.img.naturalWidth > 0);
    const gap = this.gap;
    const padding = this.padding;
    const equalize = this.equalize;

    let canvasW = 0;
    let canvasH = 0;
    let placements = []; // { img, x, y, w, h }

    // 1. VERTICAL LAYOUT (บน-ล่าง)
    if (this.layout === 'vertical') {
      let targetW = Math.max(...validImages.map(i => i.width));
      let currentY = padding;

      for (const item of validImages) {
        let w = item.width;
        let h = item.height;

        if (equalize && targetW > 0) {
          const scale = targetW / w;
          w = targetW;
          h = Math.round(h * scale);
        }

        placements.push({
          img: item.img,
          dataUrl: item.dataUrl,
          x: padding,
          y: currentY,
          w: w,
          h: h
        });

        currentY += h + gap;
      }

      canvasW = targetW + (padding * 2);
      canvasH = currentY - gap + padding;
    }

    // 2. HORIZONTAL LAYOUT (ซ้าย-ขวา)
    else if (this.layout === 'horizontal') {
      let targetH = Math.max(...validImages.map(i => i.height));
      let currentX = padding;

      for (const item of validImages) {
        let w = item.width;
        let h = item.height;

        if (equalize && targetH > 0) {
          const scale = targetH / h;
          h = targetH;
          w = Math.round(w * scale);
        }

        placements.push({
          img: item.img,
          dataUrl: item.dataUrl,
          x: currentX,
          y: padding,
          w: w,
          h: h
        });

        currentX += w + gap;
      }

      canvasW = currentX - gap + padding;
      canvasH = targetH + (padding * 2);
    }

    // 3. GRID 2-COLUMN LAYOUT (ตาราง)
    else if (this.layout === 'grid') {
      const cols = 2;
      const targetCellW = Math.max(...validImages.map(i => i.width));
      let currentY = padding;

      for (let i = 0; i < validImages.length; i += cols) {
        const row = validImages.slice(i, i + cols);
        let maxRowH = 0;
        const rowPlacements = [];

        for (let colIdx = 0; colIdx < row.length; colIdx++) {
          const item = row[colIdx];
          let w = targetCellW;
          let h = Math.round(item.height * (targetCellW / item.width));

          maxRowH = Math.max(maxRowH, h);
          rowPlacements.push({
            img: item.img,
            dataUrl: item.dataUrl,
            x: padding + colIdx * (targetCellW + gap),
            y: currentY,
            w: w,
            h: h
          });
        }

        placements.push(...rowPlacements);
        currentY += maxRowH + gap;
      }

      const activeCols = Math.min(validImages.length, cols);
      canvasW = (targetCellW * activeCols) + (gap * (activeCols - 1)) + (padding * 2);
      canvasH = currentY - gap + padding;
    }

    // 4. BEFORE & AFTER TEMPLATE
    else if (this.layout === 'before-after') {
      const headerH = 46;
      let targetH = Math.max(...validImages.map(i => i.height));
      let currentX = padding;

      for (let idx = 0; idx < validImages.length; idx++) {
        const item = validImages[idx];
        let w = item.width;
        let h = item.height;

        if (equalize && targetH > 0) {
          const scale = targetH / h;
          h = targetH;
          w = Math.round(w * scale);
        }

        const tagText = idx === 0 ? 'BEFORE (ก่อน)' : (idx === 1 ? 'AFTER (หลัง)' : `STEP ${idx + 1}`);
        const tagBg = idx === 0 ? '#EF4444' : (idx === 1 ? '#10B981' : '#0066FF');

        placements.push({
          img: item.img,
          dataUrl: item.dataUrl,
          x: currentX,
          y: padding + headerH,
          w: w,
          h: h,
          badge: {
            text: tagText,
            bg: tagBg,
            x: currentX + 10,
            y: padding + 10,
            w: 124,
            h: 26
          }
        });

        currentX += w + gap;
      }

      canvasW = currentX - gap + padding;
      canvasH = targetH + headerH + (padding * 2);
    }

    // 5. FREEFORM / DRAG & PLACE LAYOUT (จัดวางอิสระ ลากขยับรูปได้ตามใจ)
    else if (this.layout === 'freeform') {
      const targetW = Math.max(...validImages.map(i => i.width));
      const equalize = this.equalize;

      let curX = padding;
      let curY = padding;
      let minLeft = Infinity;
      let minTop = Infinity;
      let maxRight = 0;
      let maxBottom = 0;

      for (let idx = 0; idx < validImages.length; idx++) {
        const item = validImages[idx];
        let w = item.freeW || item.width;
        let h = item.freeH || item.height;

        if (equalize && targetW > 0 && !item.hasCustomSize) {
          const scale = targetW / item.width;
          w = targetW;
          h = Math.round(item.height * scale);
          item.freeW = w;
          item.freeH = h;
        }

        if (item.freeX === undefined || item.freeX === null) {
          item.freeX = curX;
          item.freeY = curY;
          item.freeW = w;
          item.freeH = h;
          curX += Math.min(w + gap, 340);
          curY += 36;
        }

        minLeft = Math.min(minLeft, item.freeX);
        minTop = Math.min(minTop, item.freeY);
        maxRight = Math.max(maxRight, item.freeX + w);
        maxBottom = Math.max(maxBottom, item.freeY + h);

        placements.push({
          img: item.img,
          dataUrl: item.dataUrl,
          x: item.freeX,
          y: item.freeY,
          w: w,
          h: h,
          item: item
        });
      }

      // If any image was dragged into negative coordinates, dynamically shift placements
      const shiftX = minLeft < padding ? Math.ceil(padding - minLeft) : 0;
      const shiftY = minTop < padding ? Math.ceil(padding - minTop) : 0;
      if (shiftX > 0 || shiftY > 0) {
        for (const p of placements) {
          p.x += shiftX;
          p.y += shiftY;
        }
        maxRight += shiftX;
        maxBottom += shiftY;
      }

      canvasW = Math.max(680, maxRight + padding + 30);
      canvasH = Math.max(500, maxBottom + padding + 30);
    }

    // Render onto off-screen / preview canvas
    this.previewCanvas.width = Math.max(1, canvasW);
    this.previewCanvas.height = Math.max(1, canvasH);

    // Background fill
    ctx.clearRect(0, 0, canvasW, canvasH);
    if (this.bgColor && this.bgColor !== 'transparent') {
      ctx.fillStyle = this.bgColor;
      ctx.fillRect(0, 0, canvasW, canvasH);
    }

    // Draw images
    for (const p of placements) {
      if (this.layout === 'before-after') {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.15)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 4;
        ctx.drawImage(p.img, p.x, p.y, p.w, p.h);
        ctx.restore();
      } else if (this.layout === 'freeform') {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 4;
        ctx.drawImage(p.img, p.x, p.y, p.w, p.h);
        ctx.restore();

        // Sleek cyan dashed boundary indicating it can be moved
        ctx.save();
        ctx.strokeStyle = '#0066FF';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(p.x, p.y, p.w, p.h);
        ctx.restore();
      } else {
        ctx.drawImage(p.img, p.x, p.y, p.w, p.h);
      }

      // Draw Before/After badge
      if (p.badge) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.2)';
        ctx.shadowBlur = 6;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = p.badge.bg;
        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(p.badge.x, p.badge.y, p.badge.w, p.badge.h, 13);
        } else {
          ctx.rect(p.badge.x, p.badge.y, p.badge.w, p.badge.h);
        }
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '800 11.5px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.badge.text, p.badge.x + p.badge.w / 2, p.badge.y + p.badge.h / 2 + 0.5);
        ctx.restore();
      }
    }

    // If before-after and at least 2 images, draw VS center divider between them
    if (this.layout === 'before-after' && placements.length >= 2) {
      const p1 = placements[0];
      const p2 = placements[1];
      const dividerX = p1.x + p1.w + (gap / 2);
      const centerY = (p1.y + p1.h / 2);

      ctx.save();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(dividerX, padding);
      ctx.lineTo(dividerX, canvasH - padding);
      ctx.stroke();

      // VS badge in center
      ctx.setLineDash([]);
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(dividerX, centerY, 16, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#00E5FF';
      ctx.font = '800 11px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VS', dividerX, centerY);
      ctx.restore();
    }

    this.lastCombinedDims = { width: canvasW, height: canvasH };
    this.lastCombinedDataUrl = this.previewCanvas.toDataURL('image/png');
    this.lastPlacements = placements;

    if (this.previewBadge) {
      this.previewBadge.textContent = `${canvasW} × ${canvasH} px (${validImages.length} ภาพ)`;
    }
  }

  // Export 1: Send combined image to main editor (Each image is an independent movable/resizable layer)
  async exportToEditor() {
    if (this.images.length === 0) {
      this.app.showToast('ไม่มีภาพที่รวมกัน');
      return;
    }

    if (this.layout === 'freeform') {
      this.normalizeFreeformCoordinates(40);
    }

    const canvasW = this.lastCombinedDims.width || 800;
    const canvasH = this.lastCombinedDims.height || 600;

    // 1. Auto-save previous active image if any and initialize a clean backdrop canvas in editor
    if (this.app.saveActiveShelfItemState) {
      this.app.saveActiveShelfItemState();
    }
    this.app.activeShelfId = null;

    if (this.app.editor) {
      this.app.editor.initBackdrop(canvasW, canvasH, this.bgColor);
    }

    // 2. Add each image as an independent movable/resizable layer
    const placements = (this.lastPlacements && this.lastPlacements.length > 0)
      ? this.lastPlacements
      : this.images.map((item, i) => ({ dataUrl: item.dataUrl, x: 20 + i * 40, y: 20 + i * 40, w: item.width, h: item.height }));

    for (const p of placements) {
      if (p.dataUrl) {
        await this.app.editor.addImageLayer(p.dataUrl, p.x, p.y, p.w, p.h);
      }
    }

    if (this.app.editor) {
      this.app.editor.fitCanvasToContent(40);
      this.app.editor.deselectAll();
      this.app.editor.render();
    }

    this.close();
    this.app.showToast('✨ รวมภาพเปิดใน Editor เรียบร้อย! ทุกภาพแยกเป็นเลเยอร์อิสระ สามารถคลิกลากย้ายและย่อขยายได้ทุกรูป');
  }

  // Export 2: Copy combined image to clipboard
  async exportToClipboard() {
    if (!this.lastCombinedDataUrl) {
      this.app.showToast('ไม่มีภาพที่รวมกัน');
      return;
    }
    if (window.snapflowAPI && window.snapflowAPI.copyImageToClipboard) {
      const res = await window.snapflowAPI.copyImageToClipboard(this.lastCombinedDataUrl);
      if (res && res.success) {
        this.app.showToast('📋 คัดลอกภาพที่รวมแล้วลง Clipboard เรียบร้อย!');
      } else {
        this.app.showToast('คัดลอกไม่สำเร็จ: ' + (res ? res.error : ''));
      }
    } else {
      try {
        const blob = await (await fetch(this.lastCombinedDataUrl)).blob();
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': blob })
        ]);
        this.app.showToast('📋 คัดลอกภาพที่รวมแล้วลง Clipboard เรียบร้อย!');
      } catch (err) {
        this.app.showToast('คัดลอกไม่สำเร็จ: ' + err.message);
      }
    }
  }

  // Export 3: Save combined image to disk
  async exportToFile() {
    if (!this.lastCombinedDataUrl) {
      this.app.showToast('ไม่มีภาพที่รวมกัน');
      return;
    }
    const defaultName = `SnapFlow-Combined-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
    if (window.snapflowAPI && window.snapflowAPI.saveFileDialog) {
      const res = await window.snapflowAPI.saveFileDialog({
        defaultName,
        filters: [{ name: 'PNG Image', extensions: ['png'] }]
      });
      if (!res.canceled && res.filePath) {
        await window.snapflowAPI.writeFile({
          filePath: res.filePath,
          dataUrl: this.lastCombinedDataUrl
        });
        this.app.showToast('💾 บันทึกภาพที่รวมกันเรียบร้อยแล้ว!');
      }
    } else {
      const a = document.createElement('a');
      a.href = this.lastCombinedDataUrl;
      a.download = defaultName;
      a.click();
      this.app.showToast('💾 ดาวน์โหลดภาพเรียบร้อยแล้ว');
    }
  }
}
