/**
 * ==========================================================
 * SNAPFLOW - APPLICATION CONTROLLER & UI COORDINATOR
 * ==========================================================
 */

class SnapFlowApp {
  constructor() {
    this.canvas = document.getElementById('main-canvas');
    this.viewport = document.getElementById('canvas-viewport');
    this.editor = new SnapFlowEditor(this.canvas, this.viewport);
    this.capture = new SnapFlowCapture(this);

    // Captures tray history & multi-select
    this.shelfItems = [];
    this.selectedShelfIds = new Set();
    this.lastClickedShelfIdx = null;
    this.activeShelfIndex = -1;
    this.activeShelfId = null;
    this._saveShelfTimeout = null;
    this.shortcutsConfig = null;

    // Image Combiner / Stitcher
    this.combiner = new SnapFlowCombiner(this);

    this.init();
  }

  init() {
    this.setupWindowControls();
    this.setupNavbarEvents();
    this.setupToolEvents();
    this.setupDropdownToolEvents();
    this.setupSecondaryOptionsEvents();
    this.setupClipboardAndDrop();
    this.setupShortcuts();
    this.setupShelfBatchEvents();
    this.setupHotkeySettingsEvents();
    this.setupModals();
    this.loadShortcutsConfig();
    this.applyDefaultTool();

    // Editor callbacks
    this.editor.onImageLoaded = () => {
      document.getElementById('empty-state').style.display = 'none';
      document.getElementById('canvas-container').style.display = 'inline-block';
    };

    this.editor.onStateChanged = () => {
      this.saveActiveShelfItemStateDebounced();
    };

    this.editor.onSelectionChanged = (ann) => {
      this.syncSelectionToToolbar(ann);
    };

    // Listen for Desktop Snip completion from IPC
    if (window.snapflowAPI && window.snapflowAPI.onSnipCompleted) {
      window.snapflowAPI.onSnipCompleted((dataUrl) => {
        this.onNewCapture(dataUrl);
        this.showToast('📸 แคปเจอร์พื้นที่หน้าจอสำเร็จ! (คัดลอกลงคลิปบอร์ดแล้ว)');
      });
    }

    if (window.snapflowAPI && window.snapflowAPI.onSnipCancelled) {
      window.snapflowAPI.onSnipCancelled(() => {
        this.showToast('ยกเลิกการจับภาพ');
      });
    }

    if (window.snapflowAPI && window.snapflowAPI.onOpenCombiner) {
      window.snapflowAPI.onOpenCombiner(() => {
        if (this.combiner) this.combiner.open();
      });
    }

    if (window.snapflowAPI && window.snapflowAPI.onTriggerStartRecording) {
      window.snapflowAPI.onTriggerStartRecording(() => {
        if (this.capture && (!this.capture.mediaRecorder || this.capture.mediaRecorder.state === 'inactive')) {
          this.capture.startRecording();
        }
      });
    }

    if (window.snapflowAPI && window.snapflowAPI.onMcpHistoryUpdated) {
      window.snapflowAPI.onMcpHistoryUpdated(async (payload) => {
        const prevActiveId = this.activeShelfId;
        await this.reloadCapturesHistorySilent(payload && payload.selectCaptureId ? payload.selectCaptureId : prevActiveId);
        if (payload && payload.toast) {
          this.showToast(payload.toast);
        }
      });
    }

    // Load persistent captures library
    this.loadCapturesHistory();
    this.setupHistoryLibraryModal();
    this.setupAutoStart();
    this.setupOneClickWidgetToggle();
    this.setupLanguageSwitcher();
    this.setupAppUpdater();
    this.setupMcpModal();
  }

  // 1. WINDOW CONTROLS (Electron titlebar & autostart)
  setupWindowControls() {
    const minBtn = document.getElementById('btn-win-min');
    const maxBtn = document.getElementById('btn-win-max');
    const closeBtn = document.getElementById('btn-win-close');

    if (window.snapflowAPI) {
      if (minBtn) minBtn.onclick = () => window.snapflowAPI.minimize();
      if (maxBtn) maxBtn.onclick = () => window.snapflowAPI.maximize();
      if (closeBtn) closeBtn.onclick = () => window.snapflowAPI.close();
    }

    const btnReportIssue = document.getElementById('btn-report-issue');
    if (btnReportIssue) {
      btnReportIssue.onclick = async () => {
        const issueUrl = 'https://github.com/wiraphong-work/SnapFlow/issues/new';
        if (window.snapflowAPI && window.snapflowAPI.openExternalUrl) {
          await window.snapflowAPI.openExternalUrl(issueUrl);
        } else {
          window.open(issueUrl, '_blank');
        }
      };
    }
  }

  async setupAutoStart() {
    const chkAutoStart = document.getElementById('chk-autostart');
    if (!chkAutoStart || !window.snapflowAPI || !window.snapflowAPI.getAutoStartStatus) return;

    try {
      const isAuto = await window.snapflowAPI.getAutoStartStatus();
      chkAutoStart.checked = !!isAuto;

      chkAutoStart.onchange = async () => {
        const enabled = await window.snapflowAPI.setAutoStart(chkAutoStart.checked);
        chkAutoStart.checked = !!enabled;
        this.showToast(enabled ? '🚀 ตั้งค่าเปิดพร้อม Windows อัตโนมัติแล้ว' : 'ปิดการเปิดพร้อม Windows แล้ว');
      };

      if (window.snapflowAPI.onAutoStartChanged) {
        window.snapflowAPI.onAutoStartChanged((enabled) => {
          chkAutoStart.checked = !!enabled;
        });
      }
    } catch (e) {
      console.warn('AutoStart setup error:', e);
    }
  }

  async setupOneClickWidgetToggle() {
    const chkWidget = document.getElementById('chk-oneclick-widget');
    if (!chkWidget || !window.snapflowAPI || !window.snapflowAPI.getWidgetConfig) return;

    try {
      const cfg = await window.snapflowAPI.getWidgetConfig();
      chkWidget.checked = cfg ? !!cfg.enabled : true;

      chkWidget.onchange = async () => {
        const updated = await window.snapflowAPI.setWidgetEnabled(chkWidget.checked);
        chkWidget.checked = updated ? !!updated.enabled : chkWidget.checked;
        const t = window.SnapFlowI18n ? window.SnapFlowI18n.t : null;
        this.showToast(chkWidget.checked
          ? (t ? t('dyn.quickBarOn') : '📌 เปิดแสดงแถบเมนูด่วนขอบจอ (Quick Bar) แล้ว')
          : (t ? t('dyn.quickBarOff') : 'ซ่อนแถบเมนูด่วนขอบจอแล้ว'));
      };

      if (window.snapflowAPI.onWidgetStatusChanged) {
        window.snapflowAPI.onWidgetStatusChanged((enabled) => {
          chkWidget.checked = !!enabled;
        });
      }
    } catch (e) {
      console.warn('OneClick widget setup error:', e);
    }
  }

  async setupLanguageSwitcher() {
    const i18n = window.SnapFlowI18n;
    if (!i18n) return;

    const btn = document.getElementById('btn-lang-toggle');
    let lang = i18n.getLang();

    if (window.snapflowAPI && window.snapflowAPI.getLanguage) {
      try {
        const saved = await window.snapflowAPI.getLanguage();
        if (saved === 'th' || saved === 'en') lang = saved;
      } catch (_) {}
    }
    i18n.apply(lang);

    const refreshDynamicViews = () => {
      this.renderShelf();
      this.refreshLibraryModalIfOpen();
    };

    if (btn) {
      btn.onclick = async () => {
        const next = i18n.getLang() === 'th' ? 'en' : 'th';
        i18n.setLang(next);
        if (window.snapflowAPI && window.snapflowAPI.setLanguage) {
          await window.snapflowAPI.setLanguage(next).catch(() => {});
        }
        refreshDynamicViews();
        this.showToast(i18n.t('dyn.langSwitched'));
      };
    }

    if (window.snapflowAPI && window.snapflowAPI.onLanguageChanged) {
      window.snapflowAPI.onLanguageChanged((newLang) => {
        if (newLang && newLang !== i18n.getLang()) {
          i18n.setLang(newLang);
          refreshDynamicViews();
        }
      });
    }
  }

  // 2. NAVBAR EVENTS
  setupNavbarEvents() {
    // Capture split button: Main action starts True Fullscreen Desktop Snip
    const captureMain = document.getElementById('btn-capture-main');
    const captureChevron = document.getElementById('btn-capture-chevron');
    const captureDropdown = document.getElementById('capture-dropdown-wrapper') || (captureMain ? captureMain.parentElement : null);

    if (captureMain) {
      captureMain.onclick = () => {
        this.capture.startDesktopSnip();
      };
    }

    const captureMenu = document.getElementById('menu-capture-options');
    const positionCaptureMenu = () => {
      if (!captureMenu || !captureMain) return;
      const rect = captureMain.getBoundingClientRect();
      captureMenu.style.left = Math.max(8, Math.round(rect.left)) + 'px';
      captureMenu.style.top = Math.round(rect.bottom + 6) + 'px';
    };

    if (captureChevron) {
      captureChevron.onclick = (e) => {
        e.stopPropagation();
        if (captureDropdown) {
          const willOpen = !captureDropdown.classList.contains('active');
          if (willOpen) positionCaptureMenu();
          captureDropdown.classList.toggle('active');
        }
      };
    }

    document.addEventListener('click', () => {
      if (captureDropdown) captureDropdown.classList.remove('active');
    });
    window.addEventListener('resize', () => {
      if (captureDropdown) captureDropdown.classList.remove('active');
    });

    // Dropdown options
    const optRegion = document.getElementById('opt-capture-region');
    if (optRegion) {
      optRegion.onclick = () => {
        if (captureDropdown) captureDropdown.classList.remove('active');
        this.capture.startDesktopSnip('all-in-one');
      };
    }

    const optPano = document.getElementById('opt-capture-panoramic');
    if (optPano) {
      optPano.onclick = () => {
        if (captureDropdown) captureDropdown.classList.remove('active');
        this.capture.startDesktopSnip('panoramic');
      };
    }

    const optScrollDown = document.getElementById('opt-capture-scroll-down');
    if (optScrollDown) {
      optScrollDown.onclick = () => {
        if (captureDropdown) captureDropdown.classList.remove('active');
        this.capture.startDesktopSnip('scroll-down');
      };
    }

    const optScrollRight = document.getElementById('opt-capture-scroll-right');
    if (optScrollRight) {
      optScrollRight.onclick = () => {
        if (captureDropdown) captureDropdown.classList.remove('active');
        this.capture.startDesktopSnip('scroll-right');
      };
    }

    const optWindow = document.getElementById('opt-capture-window');
    if (optWindow) {
      optWindow.onclick = () => {
        if (captureDropdown) captureDropdown.classList.remove('active');
        this.capture.openSourcePicker();
      };
    }

    const optFull = document.getElementById('opt-capture-fullscreen');
    if (optFull) {
      optFull.onclick = () => {
        if (captureDropdown) captureDropdown.classList.remove('active');
        this.capture.captureQuickFullscreen();
      };
    }

    // Quick empty state action cards
    const cardCap = document.getElementById('card-capture-now');
    const cardPaste = document.getElementById('card-paste-now');
    const cardRec = document.getElementById('card-record-now');
    const cardCombine = document.getElementById('card-combine-now');

    if (cardCap) cardCap.onclick = () => this.capture.startDesktopSnip();
    if (cardPaste) cardPaste.onclick = () => this.pasteFromClipboard();
    if (cardRec) cardRec.onclick = () => this.capture.startRecording();
    if (cardCombine) cardCombine.onclick = () => this.combiner.open();

    // Combine button in navbar
    const btnNavCombine = document.getElementById('btn-nav-combine');
    if (btnNavCombine) {
      btnNavCombine.onclick = () => this.combiner.open();
    }

    // Record button
    document.getElementById('btn-record-video').onclick = () => {
      this.capture.toggleRecording();
    };

    // Paste button
    document.getElementById('btn-paste-clipboard').onclick = () => {
      this.pasteFromClipboard();
    };

    // Open file
    const fileInput = document.getElementById('file-input');
    fileInput.onchange = (e) => {
      const file = e.target.files[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = (evt) => {
          this.onNewCapture(evt.target.result);
        };
        reader.readAsDataURL(file);
      }
      fileInput.value = '';
    };

    // Zoom Buttons
    document.getElementById('btn-zoom-in').onclick = () => this.editor.zoomIn();
    document.getElementById('btn-zoom-out').onclick = () => this.editor.zoomOut();
    document.getElementById('btn-zoom-fit').onclick = () => this.editor.fitToScreen();

    // Canvas Frame Controls (Auto-fit & Expand Margins)
    const btnFitCanvas = document.getElementById('btn-fit-canvas');
    if (btnFitCanvas) {
      btnFitCanvas.onclick = () => {
        if (!this.editor.bgImage) return;
        this.editor.fitCanvasToContent(40);
        this.showToast(`📐 ปรับขนาดกรอบผ้าใบให้พอดีกับภาพทั้งหมดแล้ว (${this.editor.canvas.width} × ${this.editor.canvas.height} px)`);
      };
    }

    const btnExpandCanvas = document.getElementById('btn-expand-canvas');
    if (btnExpandCanvas) {
      btnExpandCanvas.onclick = () => {
        if (!this.editor.bgImage) return;
        this.editor.addCanvasMargin(80);
        this.showToast(`➕ ขยายพื้นที่ขอบผ้าใบเพิ่มแล้ว (${this.editor.canvas.width} × ${this.editor.canvas.height} px)`);
      };
    }

    const btnEqualizeLayers = document.getElementById('btn-equalize-layers');
    if (btnEqualizeLayers) {
      btnEqualizeLayers.onclick = () => {
        if (!this.editor.bgImage) return;
        const res = this.editor.equalizeLayers('width');
        if (res) {
          this.showToast(`📐 ปรับขนาดรูปภาพที่ซ้อนให้เท่ากับภาพหลักเรียบร้อยแล้ว (${this.editor.canvas.width} px)`);
        } else {
          this.showToast('ไม่มีเลเยอร์รูปภาพซ้อนที่สามารถปรับขนาดได้');
        }
      };
    }

    // Undo / Redo
    document.getElementById('btn-undo').onclick = () => this.editor.undo();
    document.getElementById('btn-redo').onclick = () => this.editor.redo();

    // Pin Image Always-On-Top (Issue #5)
    const btnPinImage = document.getElementById('btn-pin-image');
    if (btnPinImage) {
      btnPinImage.onclick = () => this.pinCurrentImageToScreen();
    }

    // Copy to Clipboard (SnapFlow Core Feature)
    document.getElementById('btn-copy-clipboard').onclick = () => {
      this.copyImageToClipboard();
    };

    // Save File
    document.getElementById('btn-save-image').onclick = () => {
      this.saveImageToFile();
    };

    // Shelf Tray Actions (Combine, Save Current & Clear All)
    const btnOpenCombineModal = document.getElementById('btn-open-combine-modal');
    if (btnOpenCombineModal) {
      btnOpenCombineModal.onclick = () => this.combiner.open();
    }

    const btnClearTray = document.getElementById('btn-clear-tray');
    if (btnClearTray) {
      btnClearTray.onclick = () => this.clearAllCaptures();
    }
    const btnSaveCurrentTray = document.getElementById('btn-save-current-tray');
    if (btnSaveCurrentTray) {
      btnSaveCurrentTray.onclick = () => this.saveImageToFile();
    }
  }

  // 3. TOOL PALETTE EVENTS (Left toolbar)
  setupToolEvents() {
    const toolButtons = document.querySelectorAll('.tool-btn');
    const toolNames = {
      select: 'Select & Move',
      step: 'Step Counter (1, 2, 3...)',
      arrow: 'Arrow Pointer',
      callout: 'Callout Bubble',
      rect: 'Rectangle Box',
      ellipse: 'Circle / Ellipse',
      pen: 'Pen (Freehand)',
      highlighter: 'Highlighter',
      text: 'Text Label',
      blur: 'Blur / Pixelate Censor',
      crop: 'Crop Canvas',
      magnify: 'Magnify (แว่นขยายซูมเฉพาะจุด)',
      cutout: 'Cut Out (ตัดแบ่งต่อภาพ)'
    };

    toolButtons.forEach(btn => {
      btn.onclick = () => {
        toolButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        const tool = btn.dataset.tool;
        this.editor.activeTool = tool;

        // Update top options bar tag & dropdown
        const tag = document.getElementById('tag-current-tool');
        if (tag) tag.textContent = toolNames[tool] || tool;
        const select = document.getElementById('select-active-tool');
        if (select && select.value !== tool) {
          select.value = tool;
        }

        this.updateContextOptions(tool);
      };
    });
  }

  // Dropdown Tool Selection & Default Tool Setting
  setupDropdownToolEvents() {
    const select = document.getElementById('select-active-tool');
    const btnSetDefault = document.getElementById('btn-set-default-tool');

    if (select) {
      select.onchange = (e) => {
        this.triggerTool(e.target.value);
      };
    }

    if (btnSetDefault) {
      btnSetDefault.onclick = () => {
        const currentTool = this.editor.activeTool || 'step';
        const currentSize = this.editor.strokeWidth || 4;
        const currentColor = this.editor.color || '#FF334B';
        const currentFontSize = this.editor.fontSize || 26;

        localStorage.setItem('snapflow_default_tool', currentTool);
        localStorage.setItem('snapflow_default_size', currentSize);
        localStorage.setItem('snapflow_default_color', currentColor);
        localStorage.setItem('snapflow_default_fontsize', currentFontSize);
        localStorage.setItem(`snapflow_tool_size_${currentTool}`, currentSize);

        this.updateDefaultToolUI();

        const toolNames = {
          select: 'เลือก / ย้ายวัตถุ',
          step: 'แสตมป์ลำดับ 1, 2, 3',
          arrow: 'ลูกศรชี้ระบุจุด',
          callout: 'ป้ายข้อความชี้จุด (Callout)',
          rect: 'กรอบสี่เหลี่ยม',
          ellipse: 'วงกลม / วงรี',
          pen: 'ปากกาวาดเขียน',
          highlighter: 'ปากกาเน้นข้อความ',
          text: 'กล่องข้อความ',
          blur: 'เบลอเซ็นเซอร์ข้อมูล',
          crop: 'ครอบตัดรูปภาพ',
          magnify: 'ซูมขยายเฉพาะจุด',
          cutout: 'ตัดรอยต่อภาพ'
        };
        this.showToast(`⭐ บันทึก "${toolNames[currentTool] || currentTool}" (ขนาด ${currentSize}px) เป็นค่าเริ่มต้นแล้ว`);
      };
    }

    this.updateDefaultToolUI();
  }

  updateDefaultToolUI() {
    const defaultTool = localStorage.getItem('snapflow_default_tool') || 'step';
    const defaultSize = localStorage.getItem('snapflow_default_size') || '4';
    const badge = document.getElementById('badge-default-tool');
    if (badge) {
      const toolShortNames = {
        select: 'เลือกวัตถุ',
        step: 'Step',
        arrow: 'Arrow',
        callout: 'Callout',
        rect: 'Box',
        ellipse: 'Circle',
        pen: 'Pen',
        highlighter: 'Highlight',
        text: 'Text',
        blur: 'Blur',
        crop: 'Crop',
        magnify: 'Magnify',
        cutout: 'Cutout'
      };
      badge.textContent = `Default: ${toolShortNames[defaultTool] || defaultTool} (${defaultSize}px)`;
    }
  }

  applyDefaultTool() {
    const defaultTool = localStorage.getItem('snapflow_default_tool') || 'step';
    const defaultSize = parseInt(localStorage.getItem('snapflow_default_size'), 10) || 4;
    const defaultColor = localStorage.getItem('snapflow_default_color');
    // One-time migration from old oversized 26px factory default to sleek 18px default
    if (!localStorage.getItem('snapflow_fs_v123_migrated')) {
      const savedFs = localStorage.getItem('snapflow_default_fontsize');
      if (!savedFs || savedFs === '26') {
        localStorage.setItem('snapflow_default_fontsize', '18');
      }
      localStorage.setItem('snapflow_fs_v123_migrated', '1');
    }
    const defaultFontSize = parseInt(localStorage.getItem('snapflow_default_fontsize'), 10) || 18;

    if (defaultSize) {
      this.editor.strokeWidth = defaultSize;
      const strokeSlider = document.getElementById('slider-stroke-width');
      const strokeValLabel = document.getElementById('val-stroke-width');
      if (strokeSlider) strokeSlider.value = defaultSize;
      if (strokeValLabel) strokeValLabel.textContent = `${defaultSize}px`;
    }

    if (defaultFontSize) {
      this.setFontSize(defaultFontSize);
    }

    if (defaultColor) {
      this.editor.color = defaultColor;
      const customPicker = document.getElementById('input-custom-color');
      if (customPicker) customPicker.value = defaultColor;
      const swatches = document.querySelectorAll('.color-swatch');
      swatches.forEach(s => {
        if (s.dataset.color && s.dataset.color.toLowerCase() === defaultColor.toLowerCase()) {
          s.classList.add('active');
        } else {
          s.classList.remove('active');
        }
      });
    }

    this.triggerTool(defaultTool);
  }

  // Update contextual sub-toolbar based on active tool
  updateContextOptions(tool) {
    const strokeGroup = document.getElementById('group-stroke');
    const stepGroup = document.getElementById('group-step-options');
    const blurGroup = document.getElementById('group-blur-options');
    const textGroup = document.getElementById('group-text-options');
    const fillGroup = document.getElementById('group-fill-options');
    const magnifyGroup = document.getElementById('group-magnify-options');
    const cutoutGroup = document.getElementById('group-cutout-options');

    // Hide redundant stroke-width slider for Text (which already has dedicated Font Size control)
    const hideStroke = (tool === 'text' || tool === 'blur' || tool === 'crop' || tool === 'cutout');
    if (strokeGroup) {
      strokeGroup.style.display = hideStroke ? 'none' : 'flex';
      const prevSep = strokeGroup.previousElementSibling;
      if (prevSep && prevSep.classList.contains('opt-separator')) {
        prevSep.style.display = hideStroke ? 'none' : 'block';
      }
    }

    if (stepGroup) stepGroup.style.display = (tool === 'step') ? 'flex' : 'none';
    if (blurGroup) blurGroup.style.display = (tool === 'blur') ? 'flex' : 'none';
    if (textGroup) textGroup.style.display = (tool === 'text' || tool === 'callout') ? 'flex' : 'none';
    if (fillGroup) fillGroup.style.display = (tool === 'rect' || tool === 'ellipse') ? 'flex' : 'none';
    if (magnifyGroup) magnifyGroup.style.display = (tool === 'magnify') ? 'flex' : 'none';
    if (cutoutGroup) cutoutGroup.style.display = (tool === 'cutout') ? 'flex' : 'none';

    // Crosshair or default cursor
    if (tool === 'select') {
      this.canvas.style.cursor = 'default';
    } else {
      this.canvas.style.cursor = 'crosshair';
    }
  }

  // 4. SECONDARY OPTIONS (Colors, Stroke Width, Sliders, Reset)
  setupSecondaryOptionsEvents() {
    // Color presets
    const swatches = document.querySelectorAll('.color-swatch');
    const customPicker = document.getElementById('input-custom-color');

    swatches.forEach(swatch => {
      swatch.onclick = () => {
        swatches.forEach(s => s.classList.remove('active'));
        swatch.classList.add('active');
        const color = swatch.dataset.color;
        this.editor.color = color;
        customPicker.value = color;

        // If an item is selected, update its color immediately!
        if (this.editor.selectedAnnotation) {
          this.editor.selectedAnnotation.color = color;
          if (this.editor.selectedAnnotation.type === 'blur') {
            this.editor.selectedAnnotation.maskColor = color;
          }
          this.editor.saveState();
          this.editor.render();
        }
      };
    });

    customPicker.oninput = (e) => {
      const color = e.target.value;
      this.editor.color = color;
      swatches.forEach(s => s.classList.remove('active'));

      if (this.editor.selectedAnnotation) {
        this.editor.selectedAnnotation.color = color;
        if (this.editor.selectedAnnotation.type === 'blur') {
          this.editor.selectedAnnotation.maskColor = color;
        }
        this.editor.saveState();
        this.editor.render();
      }
    };

    // Stroke width slider
    const strokeSlider = document.getElementById('slider-stroke-width');
    const strokeValLabel = document.getElementById('val-stroke-width');
    strokeSlider.oninput = (e) => {
      const val = parseInt(e.target.value, 10);
      this.editor.strokeWidth = val;
      strokeValLabel.textContent = `${val}px`;
      localStorage.setItem(`snapflow_tool_size_${this.editor.activeTool}`, val);

      const defaultTool = localStorage.getItem('snapflow_default_tool') || 'step';
      if (this.editor.activeTool === defaultTool) {
        localStorage.setItem('snapflow_default_size', val);
        this.updateDefaultToolUI();
      }

      if (this.editor.selectedAnnotation) {
        this.editor.selectedAnnotation.strokeWidth = val;
        this.editor.saveState();
        this.editor.render();
      }
    };

    // Font size controls (Manual number input, steppers, and quick presets dropdown)
    const inputFontSize = document.getElementById('input-font-size');
    if (inputFontSize) {
      inputFontSize.oninput = (e) => {
        const val = parseInt(e.target.value, 10);
        if (!isNaN(val) && val >= 8 && val <= 250) {
          this.setFontSize(val);
        }
      };
      inputFontSize.onchange = (e) => {
        this.setFontSize(e.target.value);
      };
      inputFontSize.onkeydown = (e) => {
        if (e.key === 'Enter') {
          this.setFontSize(e.target.value);
          inputFontSize.blur();
        }
      };
    }

    const btnDec = document.getElementById('btn-font-size-dec');
    if (btnDec) {
      btnDec.onclick = () => {
        this.setFontSize((this.editor.fontSize || 26) - 2);
      };
    }

    const btnInc = document.getElementById('btn-font-size-inc');
    if (btnInc) {
      btnInc.onclick = () => {
        this.setFontSize((this.editor.fontSize || 26) + 2);
      };
    }

    const selectFontSize = document.getElementById('select-font-size');
    if (selectFontSize) {
      selectFontSize.onchange = (e) => {
        if (e.target.value) {
          this.setFontSize(e.target.value);
        }
      };
    }

    // Step reset button
    document.getElementById('btn-reset-step').onclick = () => {
      this.editor.stepNumber = 1;
      this.editor.updateStepUI();
      this.showToast('รีเซ็ตลำดับตัวเลขกลับเป็น #1 แล้ว');
    };

    // Blur type & strength (also live-updates selected Blur / Privacy Mask!)
    const blurTypeSelect = document.getElementById('select-blur-type');
    const blurSlider = document.getElementById('slider-blur-strength');

    if (blurTypeSelect) {
      blurTypeSelect.onchange = (e) => {
        this.editor.blurType = e.target.value;
        if (blurSlider) {
          blurSlider.disabled = (e.target.value === 'solid');
          blurSlider.style.opacity = (e.target.value === 'solid') ? '0.45' : '1';
        }
        if (this.editor.selectedAnnotation && this.editor.selectedAnnotation.type === 'blur') {
          this.editor.selectedAnnotation.blurType = e.target.value;
          this.editor.saveState();
          this.editor.render();
        }
      };
    }
    if (blurSlider) {
      blurSlider.oninput = (e) => {
        const val = parseInt(e.target.value, 10);
        this.editor.blurRadius = val;
        if (this.editor.selectedAnnotation && this.editor.selectedAnnotation.type === 'blur') {
          this.editor.selectedAnnotation.radius = val;
          this.editor.saveState();
          this.editor.render();
        }
      };
    }

    // Fill checkbox
    const fillChk = document.getElementById('chk-fill-shape');
    fillChk.onchange = (e) => {
      this.editor.isFilled = e.target.checked;
      if (this.editor.selectedAnnotation && this.editor.selectedAnnotation.isFilled !== undefined) {
        this.editor.selectedAnnotation.isFilled = this.editor.isFilled;
        this.editor.saveState();
        this.editor.render();
      }
    };

    // Magnify controls
    const magnifySlider = document.getElementById('slider-magnify-scale');
    const magnifyValLabel = document.getElementById('val-magnify-scale');
    const magnifyShapeSelect = document.getElementById('select-magnify-shape');
    if (magnifySlider) {
      magnifySlider.oninput = (e) => {
        const val = parseInt(e.target.value, 10) / 10;
        this.editor.magnifyScale = val;
        if (magnifyValLabel) magnifyValLabel.textContent = `${val.toFixed(1)}×`;
        if (this.editor.selectedAnnotation && this.editor.selectedAnnotation.scale !== undefined) {
          this.editor.selectedAnnotation.scale = val;
          this.editor.saveState();
          this.editor.render();
        }
      };
    }
    if (magnifyShapeSelect) {
      magnifyShapeSelect.onchange = (e) => {
        this.editor.magnifyShape = e.target.value;
        if (this.editor.selectedAnnotation && this.editor.selectedAnnotation.shape !== undefined) {
          this.editor.selectedAnnotation.shape = e.target.value;
          this.editor.saveState();
          this.editor.render();
        }
      };
    }

    // Cutout controls
    const cutoutStyleSelect = document.getElementById('select-cutout-style');
    if (cutoutStyleSelect) {
      cutoutStyleSelect.onchange = (e) => {
        this.editor.cutoutStyle = e.target.value;
      };
    }

    // Delete selected & clear all
    document.getElementById('btn-delete-selected').onclick = () => this.editor.deleteSelected();
    document.getElementById('btn-clear-canvas').onclick = () => this.editor.clearAllAnnotations();
  }

  // 5. CLIPBOARD PASTE & DRAG-AND-DROP (With smart stitching HUD)
  setupClipboardAndDrop() {
    window.addEventListener('paste', (e) => {
      const items = (e.clipboardData || e.originalEvent.clipboardData).items;
      for (const item of items) {
        if (item.type.indexOf('image') !== -1) {
          const blob = item.getAsFile();
          const reader = new FileReader();
          reader.onload = async (evt) => {
            if (!this.editor.bgImage) {
              this.onNewCapture(evt.target.result);
              this.showToast('วางรูปภาพจากคลิปบอร์ดแล้ว');
            } else {
              await this.editor.addImageLayer(evt.target.result);
              this.showToast('🖐️ วางเป็นเลเยอร์แล้ว! คลิกลากขยับไปมาหรือย่อขยายได้ตามใจ');
            }
          };
          reader.readAsDataURL(blob);
          e.preventDefault();
          break;
        }
      }
    });

    const viewport = document.getElementById('canvas-viewport');
    const hud = document.getElementById('canvas-drop-zones');

    let dragCounter = 0;

    const showHUD = () => {
      if (hud && this.editor.bgImage) {
        hud.style.display = 'flex';
      }
    };

    const hideHUD = () => {
      if (hud) {
        hud.style.display = 'none';
        hud.querySelectorAll('.drop-zone-cell').forEach(c => c.classList.remove('hovered'));
      }
    };

    this.hideCanvasDropZones = hideHUD;

    if (viewport) {
      viewport.addEventListener('dragenter', (e) => {
        e.preventDefault();
        dragCounter++;
        showHUD();
      });

      viewport.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';

        if (!this.editor.bgImage || !hud) return;

        const cells = hud.querySelectorAll('.drop-zone-cell');
        cells.forEach(cell => {
          const rect = cell.getBoundingClientRect();
          if (e.clientX >= rect.left && e.clientX <= rect.right &&
            e.clientY >= rect.top && e.clientY <= rect.bottom) {
            cell.classList.add('hovered');
          } else {
            cell.classList.remove('hovered');
          }
        });
      });

      viewport.addEventListener('dragleave', (e) => {
        dragCounter--;
        if (dragCounter <= 0) {
          dragCounter = 0;
          hideHUD();
        }
      });

      viewport.addEventListener('drop', async (e) => {
        e.preventDefault();
        dragCounter = 0;

        const hoveredCell = hud ? hud.querySelector('.drop-zone-cell.hovered') : null;
        const action = hoveredCell ? hoveredCell.dataset.action : 'freeform';
        hideHUD();

        let droppedDataUrl = null;

        if (this.draggedShelfItem) {
          droppedDataUrl = this.draggedShelfItem.dataUrl;
          this.draggedShelfItem = null;
        } else if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          const file = e.dataTransfer.files[0];
          if (file.type.startsWith('image/')) {
            droppedDataUrl = await new Promise((resolve) => {
              const reader = new FileReader();
              reader.onload = (ev) => resolve(ev.target.result);
              reader.readAsDataURL(file);
            });
          }
        } else {
          const text = e.dataTransfer.getData('text/plain');
          if (text && text.startsWith('data:image/')) {
            droppedDataUrl = text;
          }
        }

        if (!droppedDataUrl) return;

        // If no image is currently on canvas, open this image
        if (!this.editor.bgImage) {
          this.onNewCapture(droppedDataUrl);
          this.showToast('โหลดรูปภาพเรียบร้อยแล้ว');
          return;
        }

        // Perform drop action
        if (action === 'freeform') {
          const dropPos = this.editor.clientToCanvas(e.clientX, e.clientY);
          const layer = await this.editor.addImageLayer(droppedDataUrl);
          if (layer) {
            // Center the layer around drop coordinates
            layer.x = Math.max(20, Math.round(dropPos.x - (layer.width / 2)));
            layer.y = Math.max(20, Math.round(dropPos.y - (layer.height / 2)));
            this.editor.autoExpandCanvasIfNeeded(60);
            this.editor.render();
            this.showToast('🖐️ วางเป็นเลเยอร์ขนาด 100% เท่าต้นฉบับแล้ว! ลากจัดวางได้อิสระ');
          }
        } else if (action === 'bottom') {
          const layer = await this.editor.addStitchedLayer(droppedDataUrl, 'bottom', 24);
          if (layer) {
            this.showToast('⬇️ รวมภาพต่อด้านล่าง (เว้นระยะ 24px) เรียบร้อย! ขยับและจัดการได้ทุกภาพ');
          }
        } else if (action === 'right') {
          const layer = await this.editor.addStitchedLayer(droppedDataUrl, 'right', 24);
          if (layer) {
            this.showToast('➡️ รวมภาพต่อด้านขวา (เว้นระยะ 24px) เรียบร้อย! ขยับและจัดการได้ทุกภาพ');
          }
        } else if (action === 'combine') {
          const currentDataUrl = this.editor.exportToDataURL('image/png');
          this.combiner.open([currentDataUrl, droppedDataUrl]);
        }
      });
    }

    // Global dragover & drop fallback
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      if (e.target.closest('#canvas-viewport') || e.target.closest('#tray-list') || e.target.closest('#modal-combine-images')) {
        return;
      }
      e.preventDefault();
      if (e.dataTransfer.files.length > 0) {
        const file = e.dataTransfer.files[0];
        if (file.type.startsWith('image/')) {
          const reader = new FileReader();
          reader.onload = (evt) => {
            this.onNewCapture(evt.target.result);
            this.showToast('โหลดไฟล์รูปภาพแล้ว');
          };
          reader.readAsDataURL(file);
        }
      }
    });
  }

  async onImageMerged(combinedDataUrl, toastMessage = '✨ รวมภาพเรียบร้อยแล้ว!') {
    let record = null;
    if (window.snapflowAPI && window.snapflowAPI.saveCaptureToHistory) {
      try {
        record = await window.snapflowAPI.saveCaptureToHistory(combinedDataUrl);
      } catch (err) {
        console.warn('Error saving merged image:', err);
      }
    }
    if (!record) {
      record = {
        id: Date.now().toString(),
        dataUrl: combinedDataUrl,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
    }
    this.shelfItems.unshift(record);
    this.renderShelf();
    if (this.combiner) this.combiner.renderHistoryPicker();
    this.showToast(toastMessage);
  }

  async pasteFromClipboard() {
    try {
      const clipboardItems = await navigator.clipboard.read();
      for (const item of clipboardItems) {
        const imageType = item.types.find(type => type.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const reader = new FileReader();
          reader.onload = (evt) => {
            this.onNewCapture(evt.target.result);
            this.showToast('วางรูปภาพจากคลิปบอร์ดแล้ว');
          };
          reader.readAsDataURL(blob);
          return;
        }
      }
      this.showToast('ไม่พบข้อมูลรูปภาพในคลิปบอร์ด (ลองกด Ctrl+V)');
    } catch (err) {
      this.showToast('โปรดกด Ctrl+V เพื่อวางภาพ');
    }
  }

  // Helper: Match a KeyboardEvent against an Electron accelerator string
  matchesAccelerator(e, accelerator) {
    if (!accelerator) return false;
    const parts = accelerator.split('+').map(p => p.trim());

    const needCtrl = parts.some(p => ['commandorcontrol', 'control', 'ctrl', 'cmd', 'command'].includes(p.toLowerCase()));
    const needAlt = parts.some(p => p.toLowerCase() === 'alt');
    const needShift = parts.some(p => p.toLowerCase() === 'shift');

    const hasCtrl = !!(e.ctrlKey || e.metaKey);
    const hasAlt = !!e.altKey;
    const hasShift = !!e.shiftKey;

    if (needCtrl !== hasCtrl || needAlt !== hasAlt || needShift !== hasShift) {
      return false;
    }

    const keyPart = parts.find(p => !['commandorcontrol', 'control', 'ctrl', 'cmd', 'command', 'alt', 'shift', 'meta'].includes(p.toLowerCase()));
    if (!keyPart) return false;

    const kp = keyPart.toLowerCase();
    const ek = (e.key || '').toLowerCase();
    const ec = (e.code || '').toLowerCase();

    if (kp === 'space' && (ek === ' ' || ec === 'space')) return true;
    if (kp === 'printscreen' && (ek === 'printscreen' || ec === 'printscreen')) return true;
    if (ek === kp) return true;
    if (ec === `key${kp}` || ec === `digit${kp}`) return true;

    return false;
  }

  // 6. KEYBOARD SHORTCUTS
  setupShortcuts() {
    window.addEventListener('keydown', (e) => {
      if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
        return;
      }

      const captureKey = this.shortcutsConfig?.capture || this.shortcutsConfig?.captureScreen || 'CommandOrControl+Q';
      const combinerKey = this.shortcutsConfig?.openCombiner || 'CommandOrControl+Shift+M';

      // Screen Snip hotkey: check user-configured shortcut or PrintScreen fallback
      if (this.matchesAccelerator(e, captureKey) || (e.key === 'PrintScreen' && captureKey !== 'PrintScreen')) {
        e.preventDefault();
        this.capture.startDesktopSnip();
        return;
      }

      // Open Combiner hotkey
      if (this.matchesAccelerator(e, combinerKey)) {
        e.preventDefault();
        this.combiner.open();
        return;
      }

      const key = (e.key || '').toLowerCase();
      const code = e.code || '';

      // Check if any modal dialog is currently open
      const hasOpenModal = Array.from(document.querySelectorAll('.modal-backdrop')).some(
        m => m && m.style.display && m.style.display !== 'none'
      );

      // Tool switches (Single-key shortcuts: works on both English AND Thai keyboard layouts via e.code!)
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !hasOpenModal) {
        const toolShortcutMap = {
          KeyV: 'select',
          KeyS: 'step',
          KeyA: 'arrow',
          KeyC: 'callout',
          KeyR: 'rect',
          KeyO: 'ellipse',
          KeyP: 'pen',
          KeyH: 'highlighter',
          KeyT: 'text',
          KeyB: 'blur',
          KeyX: 'crop',
          KeyM: 'magnify',
          KeyK: 'cutout'
        };
        if (toolShortcutMap[code]) {
          e.preventDefault();
          this.triggerTool(toolShortcutMap[code]);
          return;
        }
      }

      // Close open modal on Escape
      if (e.key === 'Escape' && hasOpenModal) {
        const wnModal = document.getElementById('modal-whats-new');
        const mcpModal = document.getElementById('modal-mcp-setup');
        const libModal = document.getElementById('modal-history-library');
        const updModal = document.getElementById('modal-app-updater');
        const setModal = document.getElementById('modal-settings');
        const srcModal = document.getElementById('modal-source-picker');
        if (wnModal && wnModal.style.display !== 'none') {
          wnModal.style.display = 'none';
          if (this._markWhatsNewSeen) this._markWhatsNewSeen();
          return;
        }
        if (mcpModal && mcpModal.style.display !== 'none') { mcpModal.style.display = 'none'; return; }
        if (libModal && libModal.style.display !== 'none') { libModal.style.display = 'none'; return; }
        if (updModal && updModal.style.display !== 'none') { updModal.style.display = 'none'; return; }
        if (setModal && setModal.style.display !== 'none') { setModal.style.display = 'none'; return; }
        if (srcModal && srcModal.style.display !== 'none') { srcModal.style.display = 'none'; return; }
      }

      // Actions
      // Shelf Multi-Select: Ctrl+A to select all old captures in history
      if ((e.ctrlKey || e.metaKey) && (key === 'a' || code === 'KeyA')) {
        if (!hasOpenModal && (!this.editor || !this.editor.activeTextElement)) {
          if (this.shelfItems.length > 0) {
            e.preventDefault();
            this.selectAllShelfItems();
            return;
          }
        }
      }

      // Shelf Multi-Select: Delete / Backspace to remove selected captures
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.selectedShelfIds.size > 0 && !hasOpenModal) {
        if (!this.editor || !this.editor.activeTextElement) {
          e.preventDefault();
          this.deleteSelectedShelfItems();
          return;
        }
      }

      // Shelf Multi-Select: Escape to clear selection
      if (e.key === 'Escape' && this.selectedShelfIds.size > 0) {
        this.clearShelfSelection();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (key === 'c' || code === 'KeyC') && !hasOpenModal) {
        this.copyImageToClipboard();
        e.preventDefault();
      }
      if ((e.ctrlKey || e.metaKey) && (key === 'p' || code === 'KeyP') && !hasOpenModal) {
        this.pinCurrentImageToScreen();
        e.preventDefault();
      }
      if ((e.ctrlKey || e.metaKey) && (key === 'm' || code === 'KeyM') && !hasOpenModal) {
        this.combiner.open();
        e.preventDefault();
      }
      if ((e.ctrlKey || e.metaKey) && (key === 's' || code === 'KeyS') && !hasOpenModal) {
        this.saveImageToFile();
        e.preventDefault();
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+') && !hasOpenModal) {
        this.editor.zoomIn();
        e.preventDefault();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '-' && !hasOpenModal) {
        this.editor.zoomOut();
        e.preventDefault();
      }
    });
  }

  triggerTool(toolName) {
    const btn = document.querySelector(`.tool-btn[data-tool="${toolName}"]`);
    if (btn) btn.click();
  }

  // 7. MODALS & VIDEO PREVIEWS
  setupModals() {
    // Close source picker
    const closeSrc = document.getElementById('btn-close-source-modal');
    if (closeSrc) {
      closeSrc.onclick = () => {
        document.getElementById('modal-source-picker').style.display = 'none';
      };
    }

    // Video modal buttons
    const closeVid = document.getElementById('btn-close-video-modal');
    const discardVid = document.getElementById('btn-discard-video');
    const saveVid = document.getElementById('btn-save-video');

    const hideVideoModal = () => {
      const modal = document.getElementById('modal-video-preview');
      const player = document.getElementById('preview-video-player');
      player.pause();
      player.src = '';
      modal.style.display = 'none';
    };

    if (closeVid) closeVid.onclick = hideVideoModal;
    if (discardVid) discardVid.onclick = hideVideoModal;

    if (saveVid) {
      saveVid.onclick = async () => {
        if (!this.capture.recordedVideoBlob) return;
        const arrayBuf = await this.capture.recordedVideoBlob.arrayBuffer();
        const defaultName = `SnapFlow-Record-${new Date().toISOString().replace(/[:.]/g, '-')}.webm`;

        if (window.snapflowAPI && window.snapflowAPI.saveFileDialog) {
          const res = await window.snapflowAPI.saveFileDialog({
            defaultName,
            filters: [{ name: 'WebM Video', extensions: ['webm'] }]
          });
          if (!res.canceled && res.filePath) {
            await window.snapflowAPI.writeFile({
              filePath: res.filePath,
              bufferArray: new Uint8Array(arrayBuf)
            });
            this.showToast('บันทึกไฟล์วิดีโอเรียบร้อยแล้ว!');
            hideVideoModal();
          }
        } else {
          // Browser fallback download
          const a = document.createElement('a');
          a.href = URL.createObjectURL(this.capture.recordedVideoBlob);
          a.download = defaultName;
          a.click();
          this.showToast('เริ่มดาวน์โหลดไฟล์วิดีโอแล้ว!');
          hideVideoModal();
        }
      };
    }
  }

  // Font size coordinator (Manual number input, steppers, and quick presets dropdown)
  setFontSize(size) {
    const num = Math.max(8, Math.min(250, parseInt(size, 10) || 26));
    this.editor.fontSize = num;
    try {
      localStorage.setItem('snapflow_default_fontsize', num);
    } catch (_) { }

    const input = document.getElementById('input-font-size');
    if (input && document.activeElement !== input) {
      input.value = num;
    }

    const select = document.getElementById('select-font-size');
    if (select) {
      const opts = Array.from(select.options).map(o => o.value);
      select.value = opts.includes(String(num)) ? String(num) : '';
    }

    if (this.editor.selectedAnnotation && typeof this.editor.selectedAnnotation.fontSize !== 'undefined') {
      this.editor.selectedAnnotation.fontSize = num;
      this.editor.saveState();
      this.editor.render();
    }
  }

  // Synchronize properties toolbar when an annotation is selected or deselected
  syncSelectionToToolbar(ann) {
    const textGroup = document.getElementById('group-text-options');
    const inputFontSize = document.getElementById('input-font-size');
    const selectFontSize = document.getElementById('select-font-size');
    const sliderWidth = document.getElementById('slider-stroke-width');
    const fillChk = document.getElementById('chk-fill-shape');

    if (ann) {
      const strokeGroup = document.getElementById('group-stroke');
      if (strokeGroup) {
        const hideStroke = (ann.type === 'text' || ann.type === 'blur');
        strokeGroup.style.display = hideStroke ? 'none' : 'flex';
        const prevSep = strokeGroup.previousElementSibling;
        if (prevSep && prevSep.classList.contains('opt-separator')) {
          prevSep.style.display = hideStroke ? 'none' : 'block';
        }
      }
      if (ann.type === 'blur') {
        const blurGroup = document.getElementById('group-blur-options');
        const blurSel = document.getElementById('select-blur-type');
        const blurSld = document.getElementById('slider-blur-strength');
        if (blurGroup) blurGroup.style.display = 'flex';
        if (blurSel && ann.blurType) blurSel.value = ann.blurType;
        if (blurSld) {
          if (typeof ann.radius === 'number') blurSld.value = ann.radius;
          blurSld.disabled = (ann.blurType === 'solid');
          blurSld.style.opacity = (ann.blurType === 'solid') ? '0.45' : '1';
        }
      }
      if (ann.type === 'text' || ann.type === 'callout') {
        if (textGroup) textGroup.style.display = 'flex';
        if (typeof ann.fontSize === 'number') {
          if (inputFontSize && document.activeElement !== inputFontSize) {
            inputFontSize.value = ann.fontSize;
          }
          if (selectFontSize) {
            const opts = Array.from(selectFontSize.options).map(o => o.value);
            selectFontSize.value = opts.includes(String(ann.fontSize)) ? String(ann.fontSize) : '';
          }
        }
      }
      if (sliderWidth && typeof ann.strokeWidth === 'number') {
        sliderWidth.value = ann.strokeWidth;
        const valLbl = document.getElementById('val-stroke-width');
        if (valLbl) valLbl.textContent = `${ann.strokeWidth}px`;
      }
      if (fillChk && typeof ann.isFilled !== 'undefined') {
        fillChk.checked = !!ann.isFilled;
      }
    } else {
      this.updateContextOptions(this.editor.activeTool);
    }
  }

  // 8. PERSISTENT CAPTURES HISTORY & SHELF
  saveActiveShelfItemState() {
    if (!this.activeShelfId) return;
    const item = this.shelfItems.find(i => i.id === this.activeShelfId);
    if (!item || !this.editor || !this.editor.bgImage) return;

    // Snapshot annotations, step number, core bounds and canvas dimensions
    item.annotations = this.editor.annotations.map(a => Object.assign(Object.create(Object.getPrototypeOf(a)), a));
    item.stepNumber = this.editor.stepNumber;
    item.canvasWidth = this.editor.canvas.width;
    item.canvasHeight = this.editor.canvas.height;
    item.coreImage = this.editor.coreImage || null;
    item.coreBounds = this.editor.coreBounds ? { ...this.editor.coreBounds } : null;
    item.manualMargin = this.editor.manualMargin ? { ...this.editor.manualMargin } : { top: 0, right: 0, bottom: 0, left: 0 };
    if (this.editor.getBaseImageDataUrl) {
      const base = this.editor.getBaseImageDataUrl();
      if (base) item.baseDataUrl = base;
    }

    // Generate flattened preview
    const previewDataUrl = (this.editor.getThumbnailDataURL ? this.editor.getThumbnailDataURL() : this.editor.exportToDataURL('image/png', 0.85));
    if (previewDataUrl) {
      item.dataUrl = previewDataUrl;
      const shelfImg = document.querySelector(`.shelf-item[data-id="${item.id}"] img`);
      if (shelfImg) shelfImg.src = previewDataUrl;

      if (window.snapflowAPI && window.snapflowAPI.updateCaptureInHistory) {
        window.snapflowAPI.updateCaptureInHistory({
          id: item.id,
          dataUrl: previewDataUrl
        }).catch(err => console.warn('Update capture error:', err));
      }
    }
  }

  saveActiveShelfItemStateDebounced() {
    if (!this.activeShelfId) return;
    const item = this.shelfItems.find(i => i.id === this.activeShelfId);
    if (!item || !this.editor || !this.editor.bgImage) return;

    // Immediate in-memory sync of annotations array so switching images is always 100% current
    item.annotations = this.editor.annotations.map(a => Object.assign(Object.create(Object.getPrototypeOf(a)), a));
    item.stepNumber = this.editor.stepNumber;

    if (this._saveShelfTimeout) clearTimeout(this._saveShelfTimeout);
    this._saveShelfTimeout = setTimeout(() => {
      this.saveActiveShelfItemState();
    }, 250);
  }

  loadShelfItemIntoEditor(item) {
    if (!item) return;
    this.activeShelfId = item.id;

    // Update shelf item active CSS highlight
    const list = document.getElementById('tray-list');
    if (list) {
      list.querySelectorAll('.shelf-item').forEach(el => {
        if (el.dataset.id === item.id) {
          el.classList.add('active');
        } else {
          el.classList.remove('active');
        }
      });
    }

    const sourceToLoad = item.baseDataUrl || item.dataUrl;
    const annotationsToRestore = item.annotations || [];
    const stepToRestore = item.stepNumber || 1;
    const metaToRestore = (item.coreImage && item.coreBounds)
      ? { coreImage: item.coreImage, coreBounds: item.coreBounds, manualMargin: item.manualMargin }
      : null;

    this.editor.loadImage(sourceToLoad, annotationsToRestore, stepToRestore, metaToRestore);
  }

  sortShelfItems() {
    this.shelfItems.sort((a, b) => {
      const ap = a && a.pinned ? 1 : 0;
      const bp = b && b.pinned ? 1 : 0;
      if (ap !== bp) return bp - ap;
      if (ap === 1) {
        const aPinTs = typeof a.pinnedAt === 'number' ? a.pinnedAt : (typeof a.timestamp === 'number' ? a.timestamp : (parseInt(a.id, 10) || 0));
        const bPinTs = typeof b.pinnedAt === 'number' ? b.pinnedAt : (typeof b.timestamp === 'number' ? b.timestamp : (parseInt(b.id, 10) || 0));
        return bPinTs - aPinTs;
      }
      const aTs = typeof a.timestamp === 'number' ? a.timestamp : (parseInt(a.id, 10) || 0);
      const bTs = typeof b.timestamp === 'number' ? b.timestamp : (parseInt(b.id, 10) || 0);
      return bTs - aTs;
    });
  }

  async togglePinCaptureItem(id) {
    const item = this.shelfItems.find(i => i.id === id);
    if (!item) return;

    let newPinned = !item.pinned;
    let newPinnedAt = newPinned ? Date.now() : null;

    if (window.snapflowAPI && window.snapflowAPI.togglePinCaptureInHistory) {
      try {
        const res = await window.snapflowAPI.togglePinCaptureInHistory(id);
        if (res && res.success) {
          newPinned = !!res.pinned;
          newPinnedAt = res.pinnedAt || null;
        }
      } catch (err) {
        console.warn('Error toggling pin capture:', err);
      }
    }

    item.pinned = newPinned;
    item.pinnedAt = newPinnedAt;
    this.sortShelfItems();
    this.renderShelf();
    if (this.combiner) this.combiner.renderHistoryPicker();

    if (newPinned) {
      const list = document.getElementById('tray-list');
      if (list) list.scrollTo({ left: 0, behavior: 'smooth' });
    }

    const t = window.SnapFlowI18n ? window.SnapFlowI18n.t : null;
    this.showToast(newPinned
      ? (t ? t('dyn.pinnedToast') : '📌 ปักหมุดภาพให้อยู่อันแรกของ History แล้ว!')
      : (t ? t('dyn.unpinnedToast') : 'ยกเลิกปักหมุดภาพแล้ว'));
  }

  async loadCapturesHistory() {
    if (window.snapflowAPI && window.snapflowAPI.getCapturesHistory) {
      try {
        const items = await window.snapflowAPI.getCapturesHistory();
        this.shelfItems = (items || []).map(i => ({
          ...i,
          pinned: !!i.pinned,
          pinnedAt: i.pinned ? (typeof i.pinnedAt === 'number' ? i.pinnedAt : (i.timestamp || parseInt(i.id, 10) || 0)) : null,
          baseDataUrl: i.baseDataUrl || i.dataUrl,
          annotations: i.annotations || [],
          stepNumber: i.stepNumber || 1
        }));
        this.sortShelfItems();
        this.renderShelf();
        if (this.shelfItems.length > 0) {
          this.loadShelfItemIntoEditor(this.shelfItems[0]);
        }
      } catch (err) {
        console.error('Failed to load captures history:', err);
      }
    }
  }

  async reloadCapturesHistorySilent(targetId = null) {
    if (!window.snapflowAPI || !window.snapflowAPI.getCapturesHistory) return;
    try {
      const prevMap = new Map(this.shelfItems.map(i => [i.id, i]));
      const items = await window.snapflowAPI.getCapturesHistory();
      this.shelfItems = (items || []).map(i => {
        const old = prevMap.get(i.id);
        return {
          ...i,
          pinned: !!i.pinned,
          pinnedAt: i.pinned ? (typeof i.pinnedAt === 'number' ? i.pinnedAt : (i.timestamp || parseInt(i.id, 10) || 0)) : null,
          baseDataUrl: (old && old.dataUrl === i.dataUrl && old.baseDataUrl) ? old.baseDataUrl : i.dataUrl,
          annotations: (old && old.dataUrl === i.dataUrl && old.annotations) ? old.annotations : [],
          stepNumber: (old && old.dataUrl === i.dataUrl && old.stepNumber) ? old.stepNumber : 1
        };
      });
      this.sortShelfItems();
      this.renderShelf();
      if (this.combiner) this.combiner.renderHistoryPicker();
      if (targetId) {
        const found = this.shelfItems.find(i => String(i.id) === String(targetId));
        if (found) {
          this.loadShelfItemIntoEditor(found);
        }
      }
    } catch (err) {
      console.warn('Failed to reload captures history:', err);
    }
  }

  async onNewCapture(dataUrl) {
    // 1. Auto-save current active shelf item if any
    this.saveActiveShelfItemState();

    let record = null;
    if (window.snapflowAPI && window.snapflowAPI.saveCaptureToHistory) {
      try {
        record = await window.snapflowAPI.saveCaptureToHistory(dataUrl);
      } catch (err) {
        console.warn('Error saving to history disk:', err);
      }
    }

    if (!record) {
      record = {
        id: Date.now().toString(),
        dataUrl: dataUrl,
        timestamp: Date.now(),
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
    }

    record.pinned = !!record.pinned;
    record.pinnedAt = record.pinnedAt || null;
    record.baseDataUrl = dataUrl;
    record.annotations = [];
    record.stepNumber = 1;

    this.shelfItems.unshift(record);
    this.sortShelfItems();
    this.loadShelfItemIntoEditor(record);
    this.renderShelf();
    this.applyDefaultTool();
    if (this.combiner) this.combiner.renderHistoryPicker();
    this.showToast('📸 แคปเจอร์สำเร็จ! บันทึกลงประวัติเรียบร้อยแล้ว');
  }

  getItemIsoDate(item) {
    if (!item) return '';
    if (item.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(item.isoDate)) return item.isoDate;
    const ts = typeof item.timestamp === 'number' ? item.timestamp : (parseInt(item.id, 10) || Date.now());
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  renderShelf() {
    const list = document.getElementById('tray-list');
    const countBadge = document.getElementById('tray-count');
    const totalLibBadge = document.getElementById('library-total-badge');
    if (!list) return;

    // Prune stale selected IDs that no longer exist in shelf
    const currentIds = new Set(this.shelfItems.map(i => i.id));
    for (const id of this.selectedShelfIds) {
      if (!currentIds.has(id)) this.selectedShelfIds.delete(id);
    }
    this.updateShelfBatchUI();

    const MAX_SHELF_ITEMS = 30;
    const totalCount = this.shelfItems.length;
    const t = window.SnapFlowI18n ? window.SnapFlowI18n.t : null;
    if (totalLibBadge) totalLibBadge.textContent = totalCount;
    if (countBadge) {
      countBadge.textContent = totalCount > MAX_SHELF_ITEMS
        ? (t ? t('dyn.shelfRecent', { shown: MAX_SHELF_ITEMS, total: totalCount }) : `แสดง ${MAX_SHELF_ITEMS} ล่าสุด / ทั้งหมด ${totalCount} รูป`)
        : (t ? t('dyn.shelfTotal', { total: totalCount }) : `${totalCount} รูป`);
    }
    list.innerHTML = '';

    if (totalCount === 0) {
      const capKey = this.formatShortcutForDisplay(this.shortcutsConfig?.capture || this.shortcutsConfig?.captureScreen || 'Ctrl + Q');
      list.innerHTML = `<div class="shelf-empty-hint">ยังไม่มีภาพที่บันทึก กด <strong>${capKey}</strong> บนหน้าจอใดก็ได้เพื่อเริ่มลากคลุมจับภาพ</div>`;
      this.refreshLibraryModalIfOpen();
      return;
    }

    const visibleItems = this.shelfItems.slice(0, MAX_SHELF_ITEMS);
    const pinTitle = t ? t('dyn.pinToFirst') : 'ปักหมุดให้อยู่อันแรก';
    const unpinTitle = t ? t('dyn.unpinItem') : 'ยกเลิกปักหมุด';
    visibleItems.forEach((item, idx) => {
      const isSelected = this.selectedShelfIds.has(item.id);
      const isActive = this.activeShelfId ? (item.id === this.activeShelfId) : (idx === 0);
      const isPinned = !!item.pinned;
      const div = document.createElement('div');
      div.className = `shelf-item ${isActive ? 'active' : ''} ${isSelected ? 'selected-batch' : ''} ${isPinned ? 'is-pinned' : ''}`;
      div.dataset.id = item.id;
      div.draggable = true;
      div.title = `${isPinned ? '📌 ปักหมุด • ' : ''}ภาพเมื่อ ${item.time || ''} - คลิกเพื่อเปิด / กด Ctrl+คลิก หรือติ๊กถูกเพื่อเลือกหลายรูป`;
      div.innerHTML = `
        <div class="shelf-item-select-checkbox" title="เลือก/ยกเลิกรูปนี้ (หรือกด Ctrl+A เพื่อเลือกทั้งหมด)">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
        </div>
        ${isPinned ? `<button type="button" class="shelf-item-pin-badge" title="${unpinTitle}">📌</button>` : ''}
        <img src="${item.dataUrl}" alt="Capture">
        <span class="shelf-item-badge">${item.time || ''}</span>
        <div class="shelf-item-actions">
          <button class="shelf-item-btn btn-item-pin ${isPinned ? 'pinned' : ''}" title="${isPinned ? unpinTitle : pinTitle}">
            <span style="font-size:12px; line-height:1;">📌</span>
          </button>
          <button class="shelf-item-btn btn-item-combine" title="นำภาพนี้ไปรวมกับภาพอื่น (Combine)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="8" rx="2"/><rect x="3" y="13" width="18" height="8" rx="2"/></svg>
          </button>
          <button class="shelf-item-btn btn-item-save" title="บันทึกภาพนี้ลงเครื่อง">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
          </button>
          <button class="shelf-item-btn btn-item-delete" title="ลบภาพนี้ออกจากประวัติ">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      `;

      // Checkbox click: toggle batch multi-select
      const chk = div.querySelector('.shelf-item-select-checkbox');
      if (chk) {
        chk.onclick = (e) => {
          e.stopPropagation();
          this.toggleShelfItemSelection(item.id, idx);
        };
      }

      // Drag and drop for shelf items
      div.ondragstart = (e) => {
        this.draggedShelfItem = item;
        div.classList.add('is-dragging');
        e.dataTransfer.effectAllowed = 'copyMove';
        e.dataTransfer.setData('text/plain', item.dataUrl);
      };

      div.ondragend = () => {
        div.classList.remove('is-dragging');
        list.querySelectorAll('.shelf-item').forEach(el => el.classList.remove('drag-over-merge'));
        setTimeout(() => {
          this.draggedShelfItem = null;
        }, 300);
      };

      div.ondragover = (e) => {
        if ((this.draggedShelfItem && this.draggedShelfItem.id !== item.id) || (e.dataTransfer.types && e.dataTransfer.types.includes('Files'))) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          div.classList.add('drag-over-merge');
        }
      };

      div.ondragleave = () => {
        div.classList.remove('drag-over-merge');
      };

      div.ondrop = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        div.classList.remove('drag-over-merge');

        const sourceItem = this.draggedShelfItem;
        if (sourceItem && sourceItem.id !== item.id) {
          this.combiner.open([item.dataUrl, sourceItem.dataUrl]);
          this.showToast('🧩 เปิดเครื่องมือรวมภาพจาก 2 ภาพที่คุณลากมาวางแล้ว!');
          this.draggedShelfItem = null;
          return;
        }

        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          const file = e.dataTransfer.files[0];
          if (file.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onload = (ev) => {
              this.combiner.open([item.dataUrl, ev.target.result]);
              this.showToast('🧩 เปิดเครื่องมือรวมภาพกับไฟล์ที่คุณลากมาวางแล้ว!');
            };
            reader.readAsDataURL(file);
          }
        }
      };

      // Item click: handles Ctrl+Click (multi-select), Shift+Click (range select), or normal click to load
      div.onclick = (e) => {
        if (e.target.closest('.shelf-item-actions') || e.target.closest('.shelf-item-select-checkbox') || e.target.closest('.shelf-item-pin-badge')) return;

        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          this.toggleShelfItemSelection(item.id, idx);
          return;
        }

        if (e.shiftKey && this.lastClickedShelfIdx !== null) {
          e.preventDefault();
          const start = Math.min(this.lastClickedShelfIdx, idx);
          const end = Math.max(this.lastClickedShelfIdx, idx);
          for (let i = start; i <= end; i++) {
            if (this.shelfItems[i]) this.selectedShelfIds.add(this.shelfItems[i].id);
          }
          this.updateShelfBatchUI();
          return;
        }

        this.lastClickedShelfIdx = idx;

        if (this.activeShelfId === item.id) return;

        // Auto-save active item before switching
        this.saveActiveShelfItemState();

        this.loadShelfItemIntoEditor(item);
      };

      // Pin/Unpin button & badge on individual shelf item (keeps pinned item first in History!)
      const pinBtn = div.querySelector('.btn-item-pin');
      if (pinBtn) {
        pinBtn.onclick = async (e) => {
          e.stopPropagation();
          await this.togglePinCaptureItem(item.id);
        };
      }
      const pinBadge = div.querySelector('.shelf-item-pin-badge');
      if (pinBadge) {
        pinBadge.onclick = async (e) => {
          e.stopPropagation();
          await this.togglePinCaptureItem(item.id);
        };
      }

      // Combine button on individual item
      const combBtn = div.querySelector('.btn-item-combine');
      if (combBtn) {
        combBtn.onclick = (e) => {
          e.stopPropagation();
          this.combiner.open([item.dataUrl]);
        };
      }

      // Save button on individual item
      const saveBtn = div.querySelector('.btn-item-save');
      if (saveBtn) {
        saveBtn.onclick = (e) => {
          e.stopPropagation();
          this.saveSpecificImageToFile(item.dataUrl);
        };
      }

      // Delete button on individual item
      const delBtn = div.querySelector('.btn-item-delete');
      if (delBtn) {
        delBtn.onclick = async (e) => {
          e.stopPropagation();
          await this.deleteCaptureItem(item.id);
        };
      }

      list.appendChild(div);
    });

    if (totalCount > MAX_SHELF_ITEMS) {
      const moreCard = document.createElement('button');
      moreCard.type = 'button';
      moreCard.className = 'shelf-item';
      moreCard.style.cssText = 'display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px; background:#EFF6FF; border:1.5px dashed #3B82F6; color:#1D4ED8; cursor:pointer; font-weight:700; font-size:11.5px; padding:8px; text-align:center;';
      const moreTitle = t ? t('dyn.shelfMore') : 'ดูทั้งหมด';
      const moreSub = t ? t('dyn.shelfMoreSub', { more: totalCount - MAX_SHELF_ITEMS }) : `อีก ${totalCount - MAX_SHELF_ITEMS} รูป →`;
      moreCard.title = `${moreTitle} (${totalCount})`;
      moreCard.innerHTML = `<span style="font-size:18px;">📂</span><span>${moreTitle}</span><span style="font-size:10.5px; opacity:0.85;">${moreSub}</span>`;
      moreCard.onclick = () => this.openHistoryLibraryModal();
      list.appendChild(moreCard);
    }

    this.refreshLibraryModalIfOpen();
  }

  setupHistoryLibraryModal() {
    this.libFilterRange = 'all';
    const modal = document.getElementById('modal-history-library');
    const btnOpen = document.getElementById('btn-open-library-modal');
    const btnClose = document.getElementById('btn-close-library-modal');
    const dateFrom = document.getElementById('lib-date-from');
    const dateTo = document.getElementById('lib-date-to');
    const btnClear = document.getElementById('btn-lib-clear-filter');
    const pillBtns = document.querySelectorAll('.lib-pill-btn');

    const closeModal = () => {
      if (modal) modal.style.display = 'none';
    };

    if (btnOpen) {
      btnOpen.onclick = () => this.openHistoryLibraryModal();
    }
    if (btnClose) btnClose.onclick = closeModal;
    if (modal) {
      modal.onclick = (e) => {
        if (e.target === modal) closeModal();
      };
    }

    pillBtns.forEach(btn => {
      btn.onclick = () => {
        pillBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.libFilterRange = btn.dataset.range || 'all';
        if (dateFrom) dateFrom.value = '';
        if (dateTo) dateTo.value = '';
        this.renderLibraryModal();
      };
    });

    const onCustomDateChange = () => {
      if ((dateFrom && dateFrom.value) || (dateTo && dateTo.value)) {
        pillBtns.forEach(b => b.classList.remove('active'));
        this.libFilterRange = 'custom';
      } else {
        this.libFilterRange = 'all';
        pillBtns.forEach(b => b.classList.toggle('active', b.dataset.range === 'all'));
      }
      this.renderLibraryModal();
    };

    if (dateFrom) dateFrom.onchange = onCustomDateChange;
    if (dateTo) dateTo.onchange = onCustomDateChange;
    if (btnClear) {
      btnClear.onclick = () => {
        if (dateFrom) dateFrom.value = '';
        if (dateTo) dateTo.value = '';
        this.libFilterRange = 'all';
        pillBtns.forEach(b => b.classList.toggle('active', b.dataset.range === 'all'));
        this.renderLibraryModal();
      };
    }
  }

  openHistoryLibraryModal() {
    const modal = document.getElementById('modal-history-library');
    if (!modal) return;
    modal.style.display = 'flex';
    this.renderLibraryModal();
  }

  refreshLibraryModalIfOpen() {
    const modal = document.getElementById('modal-history-library');
    if (modal && modal.style.display && modal.style.display !== 'none') {
      this.renderLibraryModal();
    }
  }

  renderLibraryModal() {
    const grid = document.getElementById('library-grid');
    const countEl = document.getElementById('lib-filtered-count');
    const dateFrom = document.getElementById('lib-date-from');
    const dateTo = document.getElementById('lib-date-to');
    if (!grid) return;

    const toIso = (d) => {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    };

    const now = new Date();
    const todayIso = toIso(now);
    const yestDate = new Date(now);
    yestDate.setDate(now.getDate() - 1);
    const yesterdayIso = toIso(yestDate);
    const d7 = new Date(now);
    d7.setDate(now.getDate() - 6);
    const last7Iso = toIso(d7);
    const d30 = new Date(now);
    d30.setDate(now.getDate() - 29);
    const last30Iso = toIso(d30);

    const fromVal = dateFrom ? dateFrom.value : '';
    const toVal = dateTo ? dateTo.value : '';
    const range = this.libFilterRange || 'all';

    const filtered = this.shelfItems.filter(item => {
      if (range === 'pinned') return !!item.pinned;
      const iso = this.getItemIsoDate(item);
      if (range === 'today') return iso === todayIso;
      if (range === 'yesterday') return iso === yesterdayIso;
      if (range === '7d') return iso >= last7Iso && iso <= todayIso;
      if (range === '30d') return iso >= last30Iso && iso <= todayIso;
      if (range === 'custom') {
        if (fromVal && iso < fromVal) return false;
        if (toVal && iso > toVal) return false;
        return true;
      }
      return true;
    });

    const t = window.SnapFlowI18n ? window.SnapFlowI18n.t : null;
    if (countEl) {
      countEl.textContent = t
        ? t('dyn.libShowing', { shown: filtered.length, total: this.shelfItems.length })
        : `แสดง ${filtered.length} จากทั้งหมด ${this.shelfItems.length} รูป`;
    }

    grid.innerHTML = '';
    if (filtered.length === 0) {
      const emptyMsg = t
        ? t('dyn.libEmpty', { total: this.shelfItems.length })
        : `ไม่พบภาพในช่วงวันที่ที่เลือก (ทั้งหมดในคลังมี ${this.shelfItems.length} รูป)`;
      grid.innerHTML = `<div class="lib-empty-msg">${emptyMsg}</div>`;
      return;
    }

    const modal = document.getElementById('modal-history-library');
    const lblOpen = t ? t('dyn.libOpen') : '✏️ เปิด';
    const lblSave = t ? t('dyn.libSave') : '💾 บันทึก';

    const pinTitle = t ? t('dyn.pinToFirst') : 'ปักหมุดให้อยู่อันแรก';
    const unpinTitle = t ? t('dyn.unpinItem') : 'ยกเลิกปักหมุด';

    filtered.forEach(item => {
      const iso = this.getItemIsoDate(item);
      const isActive = item.id === this.activeShelfId;
      const isPinned = !!item.pinned;
      const card = document.createElement('div');
      card.className = `lib-card ${isActive ? 'active-item' : ''} ${isPinned ? 'is-pinned' : ''}`;
      card.innerHTML = `
        <div class="lib-card-thumb">
          ${isPinned ? `<span class="lib-card-pin-badge">📌 Pinned</span>` : ''}
          <img src="${item.dataUrl}" alt="Capture" loading="lazy">
        </div>
        <div class="lib-card-meta">
          <span>📅 ${iso || item.date || '-'}</span>
          <span>🕒 ${item.time || ''}</span>
        </div>
        <div class="lib-card-actions">
          <button class="lib-card-btn btn-lib-open">${lblOpen}</button>
          <button class="lib-card-btn btn-lib-pin ${isPinned ? 'pinned' : ''}" title="${isPinned ? unpinTitle : pinTitle}">📌</button>
          <button class="lib-card-btn btn-lib-save">${lblSave}</button>
          <button class="lib-card-btn danger btn-lib-del">🗑️</button>
        </div>
      `;

      const openInEditor = () => {
        if (this.activeShelfId !== item.id) {
          this.saveActiveShelfItemState();
          this.loadShelfItemIntoEditor(item);
        }
        if (modal) modal.style.display = 'none';
      };

      const thumb = card.querySelector('.lib-card-thumb');
      const btnOpenItem = card.querySelector('.btn-lib-open');
      const btnPinItem = card.querySelector('.btn-lib-pin');
      const btnSaveItem = card.querySelector('.btn-lib-save');
      const btnDelItem = card.querySelector('.btn-lib-del');

      if (thumb) thumb.onclick = openInEditor;
      if (btnOpenItem) btnOpenItem.onclick = openInEditor;
      if (btnPinItem) {
        btnPinItem.onclick = async (e) => {
          e.stopPropagation();
          await this.togglePinCaptureItem(item.id);
        };
      }
      if (btnSaveItem) {
        btnSaveItem.onclick = (e) => {
          e.stopPropagation();
          this.saveSpecificImageToFile(item.dataUrl);
        };
      }
      if (btnDelItem) {
        btnDelItem.onclick = async (e) => {
          e.stopPropagation();
          await this.deleteCaptureItem(item.id);
        };
      }

      grid.appendChild(card);
    });
  }

  toggleShelfItemSelection(id, idx) {
    if (this.selectedShelfIds.has(id)) {
      this.selectedShelfIds.delete(id);
    } else {
      this.selectedShelfIds.add(id);
      this.lastClickedShelfIdx = idx;
    }
    this.updateShelfBatchUI();
  }

  selectAllShelfItems() {
    if (this.shelfItems.length === 0) return;
    this.shelfItems.forEach(i => this.selectedShelfIds.add(i.id));
    this.updateShelfBatchUI();
    this.showToast(`เลือกทั้งหมด ${this.selectedShelfIds.size} รูปแล้ว (กด Delete หรือคลิกปุ่มลบได้เลย)`);
  }

  clearShelfSelection() {
    this.selectedShelfIds.clear();
    this.updateShelfBatchUI();
  }

  updateShelfBatchUI() {
    const list = document.getElementById('tray-list');
    if (list) {
      const items = list.querySelectorAll('.shelf-item');
      items.forEach(el => {
        const id = el.dataset.id;
        if (this.selectedShelfIds.has(id)) {
          el.classList.add('selected-batch');
        } else {
          el.classList.remove('selected-batch');
        }
      });
    }

    const batchBar = document.getElementById('shelf-batch-actions');
    const selectedCount = document.getElementById('shelf-selected-count');
    const delCount = document.getElementById('btn-del-count');

    if (this.selectedShelfIds.size > 0) {
      if (batchBar) batchBar.style.display = 'flex';
      if (selectedCount) selectedCount.textContent = `เลือก ${this.selectedShelfIds.size} รูป`;
      if (delCount) delCount.textContent = this.selectedShelfIds.size;
    } else {
      if (batchBar) batchBar.style.display = 'none';
    }
  }

  async deleteSelectedShelfItems() {
    if (this.selectedShelfIds.size === 0) return;
    const count = this.selectedShelfIds.size;
    if (!confirm(`คุณต้องการลบภาพที่เลือกไว้ ${count} ภาพออกจากประวัติใช่หรือไม่?`)) return;

    const idsToDelete = Array.from(this.selectedShelfIds);
    if (window.snapflowAPI && window.snapflowAPI.deleteCaptureFromHistory) {
      await window.snapflowAPI.deleteCaptureFromHistory(idsToDelete);
    }

    const activeWasDeleted = this.activeShelfId && this.selectedShelfIds.has(this.activeShelfId);
    this.shelfItems = this.shelfItems.filter(i => !this.selectedShelfIds.has(i.id));
    this.selectedShelfIds.clear();
    this.renderShelf();
    if (this.combiner) this.combiner.renderHistoryPicker();
    this.showToast(`🗑️ ลบภาพที่เลือก ${count} ภาพเรียบร้อยแล้ว`);

    if (this.shelfItems.length === 0) {
      this.activeShelfId = null;
      this.editor.bgImage = null;
      this.editor.annotations = [];
      this.editor.render();
      document.getElementById('empty-state').style.display = 'flex';
      document.getElementById('canvas-container').style.display = 'none';
    } else if (activeWasDeleted || !this.activeShelfId) {
      this.loadShelfItemIntoEditor(this.shelfItems[0]);
    }
  }

  setupShelfBatchEvents() {
    const btnSelectAll = document.getElementById('btn-select-all-tray');
    if (btnSelectAll) {
      btnSelectAll.onclick = () => {
        if (this.selectedShelfIds.size === this.shelfItems.length && this.shelfItems.length > 0) {
          this.clearShelfSelection();
        } else {
          this.selectAllShelfItems();
        }
      };
    }

    const btnDeleteSelected = document.getElementById('btn-delete-selected-tray');
    if (btnDeleteSelected) {
      btnDeleteSelected.onclick = () => this.deleteSelectedShelfItems();
    }

    const btnCombineSelected = document.getElementById('btn-combine-selected-tray');
    if (btnCombineSelected) {
      btnCombineSelected.onclick = () => {
        const selectedImages = this.shelfItems
          .filter(i => this.selectedShelfIds.has(i.id))
          .map(i => i.dataUrl);
        if (selectedImages.length > 0) {
          this.combiner.open(selectedImages);
        }
      };
    }

    const btnCancelSelect = document.getElementById('btn-cancel-select-tray');
    if (btnCancelSelect) {
      btnCancelSelect.onclick = () => this.clearShelfSelection();
    }
  }

  async deleteCaptureItem(id) {
    if (window.snapflowAPI && window.snapflowAPI.deleteCaptureFromHistory) {
      await window.snapflowAPI.deleteCaptureFromHistory(id);
    }
    const idx = this.shelfItems.findIndex(i => i.id === id);
    if (idx !== -1) {
      const wasActive = (this.activeShelfId === id);
      this.selectedShelfIds.delete(id);
      this.shelfItems.splice(idx, 1);
      this.renderShelf();
      if (this.combiner) this.combiner.renderHistoryPicker();
      this.showToast('🗑️ ลบภาพออกจากประวัติแล้ว');

      if (this.shelfItems.length === 0) {
        this.activeShelfId = null;
        this.editor.bgImage = null;
        this.editor.annotations = [];
        this.editor.render();
        document.getElementById('empty-state').style.display = 'flex';
        document.getElementById('canvas-container').style.display = 'none';
      } else if (wasActive) {
        const nextItem = this.shelfItems[Math.min(idx, this.shelfItems.length - 1)] || this.shelfItems[0];
        this.loadShelfItemIntoEditor(nextItem);
      }
    }
  }

  async clearAllCaptures() {
    if (this.shelfItems.length === 0) return;
    if (!confirm('คุณต้องการลบประวัติภาพที่เคยแคปทั้งหมดใช่หรือไม่?')) return;

    if (window.snapflowAPI && window.snapflowAPI.clearCapturesHistory) {
      await window.snapflowAPI.clearCapturesHistory();
    }
    this.shelfItems = [];
    this.activeShelfId = null;
    this.renderShelf();
    if (this.combiner) this.combiner.renderHistoryPicker();
    this.editor.bgImage = null;
    this.editor.annotations = [];
    this.editor.render();
    document.getElementById('empty-state').style.display = 'flex';
    document.getElementById('canvas-container').style.display = 'none';
    this.showToast('ล้างประวัติภาพทั้งหมดเรียบร้อยแล้ว');
  }

  async saveSpecificImageToFile(dataUrl) {
    const defaultName = `SnapFlow-Capture-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
    if (window.snapflowAPI && window.snapflowAPI.saveFileDialog) {
      const res = await window.snapflowAPI.saveFileDialog({
        defaultName,
        filters: [
          { name: 'PNG Image', extensions: ['png'] },
          { name: 'JPEG Image', extensions: ['jpg'] },
          { name: 'All Files', extensions: ['*'] }
        ]
      });
      if (!res.canceled && res.filePath) {
        await window.snapflowAPI.writeFile({ filePath: res.filePath, dataUrl });
        this.showToast('บันทึกรูปภาพเรียบร้อยแล้ว!');
      }
    } else {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = defaultName;
      a.click();
      this.showToast('ดาวน์โหลดรูปภาพแล้ว');
    }
  }

  // PIN IMAGE TO SCREEN (Always-On-Top Floating Window — Issue #5)
  async pinImageDataUrl(dataUrl, width = null, height = null) {
    if (!dataUrl || !window.snapflowAPI || !window.snapflowAPI.pinImage) return;
    let w = width;
    let h = height;
    if (!w || !h) {
      await new Promise((resolve) => {
        const im = new Image();
        im.onload = () => { w = im.naturalWidth; h = im.naturalHeight; resolve(); };
        im.onerror = () => resolve();
        im.src = dataUrl;
      });
    }
    const res = await window.snapflowAPI.pinImage({ dataUrl, width: w || 480, height: h || 320 });
    if (res && res.success) {
      const isEn = window.SnapFlowI18n && window.SnapFlowI18n.getLang() === 'en';
      this.showToast(isEn ? '📌 Image pinned on top! (Scroll to zoom • Esc to close)' : '📌 ปักหมุดภาพลอยบนหน้าจอแล้ว! (ลากข้ามจอได้ • Scroll ซูม • Esc ปิด)');
    }
  }

  async pinCurrentImageToScreen() {
    if (!this.editor || !this.editor.bgImage) {
      this.showToast('ยังไม่มีภาพใน Canvas ให้ปักหมุด');
      return;
    }
    const dataUrl = this.editor.exportToDataURL('image/png');
    await this.pinImageDataUrl(dataUrl, this.editor.canvas.width, this.editor.canvas.height);
  }

  // 9. COPY IMAGE TO CLIPBOARD (Instant SnapFlow Workflow)
  async copyImageToClipboard() {
    if (!this.editor.bgImage) {
      this.showToast('ยังไม่มีภาพใน Canvas ให้คัดลอก');
      return;
    }

    const dataUrl = this.editor.exportToDataURL('image/png');

    if (window.snapflowAPI && window.snapflowAPI.copyImageToClipboard) {
      const res = await window.snapflowAPI.copyImageToClipboard(dataUrl);
      if (res && res.success) {
        this.showToast('📋 คัดลอกรูปลง Clipboard แล้ว! (พร้อมกด Ctrl+V ในแอปอื่น)');
      } else {
        this.showToast('เกิดข้อผิดพลาดในการคัดลอก: ' + (res ? res.error : 'unknown'));
      }
    } else {
      // Browser Clipboard API fallback
      try {
        const blob = await (await fetch(dataUrl)).blob();
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': blob })
        ]);
        this.showToast('📋 คัดลอกรูปลง Clipboard แล้ว!');
      } catch (err) {
        this.showToast('คัดลอกไม่สำเร็จ: ' + err.message);
      }
    }
  }

  // 10. SAVE IMAGE TO FILE
  async saveImageToFile() {
    if (!this.editor.bgImage) {
      this.showToast('ยังไม่มีภาพใน Canvas ให้บันทึก');
      return;
    }

    const dataUrl = this.editor.exportToDataURL('image/png');
    const defaultName = `SnapFlow-Capture-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;

    if (window.snapflowAPI && window.snapflowAPI.saveFileDialog) {
      const res = await window.snapflowAPI.saveFileDialog({
        defaultName,
        filters: [
          { name: 'PNG Image', extensions: ['png'] },
          { name: 'JPEG Image', extensions: ['jpg', 'jpeg'] },
          { name: 'WebP Image', extensions: ['webp'] }
        ]
      });

      if (!res.canceled && res.filePath) {
        await window.snapflowAPI.writeFile({
          filePath: res.filePath,
          dataUrl: dataUrl
        });
        this.showToast('บันทึกรูปภาพสำเร็จ: ' + res.filePath.split(/[\\/]/).pop());
      }
    } else {
      // Browser fallback download
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = defaultName;
      a.click();
      this.showToast('ดาวน์โหลดรูปภาพแล้ว');
    }
  }

  // 11. HOTKEY SHORTCUTS SETTINGS & CONFIGURATION
  async loadShortcutsConfig() {
    if (window.snapflowAPI && window.snapflowAPI.getShortcutsConfig) {
      try {
        this.shortcutsConfig = await window.snapflowAPI.getShortcutsConfig();
        this.updateShortcutsTitlebarBadge();
      } catch (err) {
        console.warn('Error loading shortcuts config:', err);
      }
    }
  }

  updateShortcutsTitlebarBadge() {
    if (!this.shortcutsConfig) return;
    const badgeCap = document.getElementById('badge-capture-key');
    const badgeTog = document.getElementById('badge-toggle-key');
    const hintCap = document.getElementById('hint-capture-key');
    const cap = this.shortcutsConfig.capture || this.shortcutsConfig.captureScreen;
    if (badgeCap && cap) {
      badgeCap.textContent = this.formatShortcutForDisplay(cap);
    }
    if (badgeTog && this.shortcutsConfig.toggleWindow) {
      badgeTog.textContent = this.formatShortcutForDisplay(this.shortcutsConfig.toggleWindow);
    }
    if (hintCap && cap) {
      hintCap.textContent = this.formatShortcutForDisplay(cap);
    }
  }

  formatShortcutForDisplay(accelerator) {
    if (!accelerator) return '';
    return accelerator
      .replace(/CommandOrControl|Control/g, 'Ctrl')
      .replace(/\+/g, ' + ');
  }

  setupHotkeySettingsEvents() {
    const modal = document.getElementById('modal-settings');
    const btnOpen = document.getElementById('btn-open-settings');
    const btnNavbar = document.getElementById('btn-navbar-settings');
    const badgeApp = document.getElementById('app-hotkey-badge');
    const btnClose = document.getElementById('btn-close-settings-modal');
    const btnCancel = document.getElementById('btn-cancel-settings');
    const btnSave = document.getElementById('btn-save-settings');
    const btnReset = document.getElementById('btn-reset-shortcuts');

    const inputCapture = document.getElementById('input-hotkey-capture');
    const inputToggle = document.getElementById('input-hotkey-toggle');
    const inputCombiner = document.getElementById('input-hotkey-combiner');

    const openSettings = async () => {
      await this.loadShortcutsConfig();
      const cfg = this.shortcutsConfig || {
        capture: 'CommandOrControl+Q',
        toggleWindow: 'CommandOrControl+Shift+S',
        openCombiner: 'CommandOrControl+Shift+M'
      };

      const cap = cfg.capture || cfg.captureScreen || 'CommandOrControl+Q';
      if (inputCapture) inputCapture.value = this.formatShortcutForDisplay(cap);
      if (inputToggle) inputToggle.value = this.formatShortcutForDisplay(cfg.toggleWindow);
      if (inputCombiner) inputCombiner.value = this.formatShortcutForDisplay(cfg.openCombiner);

      if (modal) modal.style.display = 'flex';
    };

    const closeSettings = () => {
      if (modal) modal.style.display = 'none';
      [inputCapture, inputToggle, inputCombiner].forEach(inp => inp && inp.classList.remove('recording'));
    };

    if (btnOpen) btnOpen.onclick = openSettings;
    if (btnNavbar) btnNavbar.onclick = openSettings;
    if (badgeApp) badgeApp.onclick = openSettings;
    if (btnClose) btnClose.onclick = closeSettings;
    if (btnCancel) btnCancel.onclick = closeSettings;

    if (modal) {
      modal.onclick = (e) => {
        if (e.target === modal) closeSettings();
      };
    }

    // Key recording for each input
    const setupKeyRecorder = (inputEl) => {
      if (!inputEl) return;

      inputEl.onclick = () => {
        inputEl.classList.add('recording');
        inputEl.placeholder = 'กดคีย์ลัดที่ต้องการบนคีย์บอร์ด...';
      };

      inputEl.onkeydown = (e) => {
        e.preventDefault();
        e.stopPropagation();

        // Ignore bare modifier keys
        if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) {
          return;
        }

        let parts = [];
        if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
        if (e.altKey) parts.push('Alt');
        if (e.shiftKey) parts.push('Shift');

        let keyName = e.key;
        // Prefer physical key code so recording hotkeys works seamlessly on Thai keyboard layout!
        if (e.code && /^Key[A-Z]$/.test(e.code)) {
          keyName = e.code.slice(3);
        } else if (e.code && /^Digit[0-9]$/.test(e.code)) {
          keyName = e.code.slice(5);
        } else if (e.code === 'Space' || keyName === ' ') {
          keyName = 'Space';
        } else if (e.code === 'PrintScreen') {
          keyName = 'PrintScreen';
        } else if (keyName.length === 1) {
          keyName = keyName.toUpperCase();
        } else if (keyName.startsWith('Arrow')) {
          keyName = keyName.replace('Arrow', '');
        }

        parts.push(keyName);
        inputEl.value = parts.join(' + ');
        inputEl.classList.remove('recording');
      };

      inputEl.onblur = () => {
        inputEl.classList.remove('recording');
      };
    };

    setupKeyRecorder(inputCapture);
    setupKeyRecorder(inputToggle);
    setupKeyRecorder(inputCombiner);

    // Clear buttons
    const bindClear = (btnId, inputEl) => {
      const b = document.getElementById(btnId);
      if (b && inputEl) {
        b.onclick = () => {
          inputEl.value = '';
          inputEl.focus();
        };
      }
    };
    bindClear('btn-clear-hotkey-capture', inputCapture);
    bindClear('btn-clear-hotkey-toggle', inputToggle);
    bindClear('btn-clear-hotkey-combiner', inputCombiner);

    // Presets
    document.querySelectorAll('.btn-pill-preset').forEach(btn => {
      btn.onclick = () => {
        const target = btn.dataset.target;
        const key = btn.dataset.key;
        if (target === 'capture' && inputCapture) inputCapture.value = this.formatShortcutForDisplay(key);
        if (target === 'toggle' && inputToggle) inputToggle.value = this.formatShortcutForDisplay(key);
        if (target === 'combiner' && inputCombiner) inputCombiner.value = this.formatShortcutForDisplay(key);
      };
    });

    // Save button
    if (btnSave) {
      btnSave.onclick = async () => {
        const toAccelerator = (val, fallback) => {
          if (!val || !val.trim()) return fallback;
          return val
            .trim()
            .split(/\s*\+\s*/)
            .map(p => {
              const low = p.toLowerCase();
              if (low === 'ctrl' || low === 'control' || low === 'cmd' || low === 'command') return 'CommandOrControl';
              if (low === 'alt') return 'Alt';
              if (low === 'shift') return 'Shift';
              return p;
            })
            .join('+');
        };

        const captureVal = toAccelerator(inputCapture?.value, 'CommandOrControl+Q');
        const toggleVal = toAccelerator(inputToggle?.value, 'CommandOrControl+Shift+S');
        const combinerVal = toAccelerator(inputCombiner?.value, 'CommandOrControl+Shift+M');

        const newConfig = {
          capture: captureVal,
          captureScreen: captureVal,
          toggleWindow: toggleVal,
          openCombiner: combinerVal
        };

        if (window.snapflowAPI && window.snapflowAPI.setShortcutsConfig) {
          const res = await window.snapflowAPI.setShortcutsConfig(newConfig);
          if (res && res.success) {
            this.shortcutsConfig = res.config;
            this.updateShortcutsTitlebarBadge();
            const disp = this.formatShortcutForDisplay(captureVal);
            this.showToast(`✅ บันทึกคีย์ลัดแคปภาพ [${disp}] เรียบร้อยแล้ว!`);
            closeSettings();
          } else {
            this.showToast('⚠️ ไม่สามารถลงทะเบียนคีย์ลัดบางตัวได้ (อาจซ้ำกับระบบ)');
          }
        }
      };
    }

    // Reset button
    if (btnReset) {
      btnReset.onclick = async () => {
        if (!confirm('คุณต้องการรีเซ็ตคีย์ลัดทั้งหมดกลับเป็นค่าเริ่มต้นใช่หรือไม่?')) return;
        if (window.snapflowAPI && window.snapflowAPI.resetShortcutsConfig) {
          const res = await window.snapflowAPI.resetShortcutsConfig();
          if (res && res.config) {
            this.shortcutsConfig = res.config;
            const cap = res.config.capture || res.config.captureScreen;
            if (inputCapture) inputCapture.value = this.formatShortcutForDisplay(cap);
            if (inputToggle) inputToggle.value = this.formatShortcutForDisplay(res.config.toggleWindow);
            if (inputCombiner) inputCombiner.value = this.formatShortcutForDisplay(res.config.openCombiner);
            this.updateShortcutsTitlebarBadge();
            this.showToast('🔄 คืนค่าคีย์ลัดเป็นค่าเริ่มต้นแล้ว (Ctrl + Q)');
          }
        }
      };
    }
  }

  // 12. IN-APP GITHUB HOT-PATCH AUTO-UPDATER & VERSION ROLLBACK
  async setupAppUpdater() {
    const btnOpen = document.getElementById('btn-open-updater');
    const modal = document.getElementById('modal-app-updater');
    const btnClose = document.getElementById('btn-close-updater-modal');
    const badgeVer = document.getElementById('badge-app-version');
    const lblCurVer = document.getElementById('lbl-current-version');
    const inputRepo = document.getElementById('input-update-repo');
    const btnSaveRepo = document.getElementById('btn-save-update-repo');
    const chkAuto = document.getElementById('chk-auto-apply-update');
    const btnCheckNow = document.getElementById('btn-check-update-now');
    const statusBox = document.getElementById('updater-status-box');
    const btnApply = document.getElementById('btn-apply-update-now');
    const versionListEl = document.getElementById('updater-version-list');
    const btnShowWhatsNew = document.getElementById('btn-show-whats-new');
    const wnModal = document.getElementById('modal-whats-new');
    const wnClose = document.getElementById('btn-close-whats-new');
    const wnOk = document.getElementById('btn-whats-new-ok');
    const wnVersions = document.getElementById('btn-whats-new-versions');
    const wnVerPill = document.getElementById('whats-new-ver-pill');
    const wnDate = document.getElementById('whats-new-date');
    const wnTitle = document.getElementById('whats-new-title');
    const wnSub = document.getElementById('whats-new-sub');
    const wnList = document.getElementById('whats-new-list');

    if (!window.snapflowAPI || !window.snapflowAPI.getUpdateSettings) return;

    let pendingUpdatePayload = null;
    let currentVersionStr = '1.2.5';
    let localReleaseInfo = { currentVersion: '1.2.5', releaseDate: '', changelog: [] };

    const markWhatsNewSeen = () => {
      try {
        if (currentVersionStr) {
          localStorage.setItem('snapflow_last_seen_version', currentVersionStr);
        }
      } catch (_) {}
    };
    this._markWhatsNewSeen = markWhatsNewSeen;

    const closeWhatsNew = () => {
      if (wnModal) wnModal.style.display = 'none';
      markWhatsNewSeen();
    };

    const openWhatsNewModal = (info = null, postUpdateMeta = null) => {
      if (!wnModal) return;
      const i18n = window.SnapFlowI18n;
      const t = (k, vars, fb) => (i18n && i18n.t ? i18n.t(k, vars) : fb);
      const data = info || localReleaseInfo;
      const ver = (postUpdateMeta && postUpdateMeta.toVersion) || data.currentVersion || currentVersionStr || '1.2.5';
      const fromVer = (postUpdateMeta && postUpdateMeta.fromVersion) || '';
      const isRollback = !!(postUpdateMeta && postUpdateMeta.action === 'rollback');
      const relDate = data.releaseDate || '';
      const notes = Array.isArray(data.changelog) ? data.changelog.filter(Boolean) : [];

      if (wnVerPill) {
        if (postUpdateMeta && fromVer && fromVer !== ver) {
          wnVerPill.textContent = isRollback
            ? `⏪ v${fromVer} → v${ver}`
            : `✅ v${fromVer} → v${ver}`;
        } else if (postUpdateMeta) {
          wnVerPill.textContent = `✅ SnapFlow v${ver}`;
        } else {
          wnVerPill.textContent = `✨ SnapFlow v${ver}`;
        }
      }
      if (wnDate) wnDate.textContent = relDate ? `📅 ${relDate}` : '';
      if (wnTitle) {
        wnTitle.textContent = postUpdateMeta
          ? (isRollback
            ? t('whatsNew.titleRollback', null, 'สลับเวอร์ชันเรียบร้อยแล้ว! ✅')
            : t('whatsNew.titleDone', null, 'อัปเดตเวอร์ชันเสร็จเรียบร้อย! 🎉'))
          : t('whatsNew.title', null, 'อัปเดตเวอร์ชันใหม่เรียบร้อย! 🎉');
      }
      if (wnSub) {
        if (postUpdateMeta && fromVer && fromVer !== ver) {
          wnSub.textContent = isRollback
            ? t('whatsNew.subRollback', { from: fromVer, to: ver }, `สลับเวอร์ชันจาก v${fromVer} ไปยัง v${ver} เรียบร้อยแล้ว`)
            : t('whatsNew.subDone', { from: fromVer, to: ver }, `อัปเดตจาก v${fromVer} เป็น v${ver} สำเร็จแล้ว พร้อมใช้งานทันที`);
        } else {
          wnSub.textContent = t('whatsNew.sub', null, 'นี่คือฟีเจอร์และการปรับปรุงใหม่ที่พร้อมให้คุณใช้งานในเวอร์ชันนี้');
        }
      }

      if (wnList) {
        const icons = ['✨', '🎯', '🛡️', '⚡', '🎉', '🚀'];
        if (notes.length === 0) {
          wnList.innerHTML = `
            <div class="whats-new-item">
              <div class="whats-new-item-icon">✨</div>
              <div class="whats-new-item-text">ปรับปรุงประสิทธิภาพและความเสถียรโดยรวมของ SnapFlow v${escapeHtml(ver)}</div>
            </div>`;
        } else {
          wnList.innerHTML = notes.map((note, idx) => `
            <div class="whats-new-item">
              <div class="whats-new-item-icon">${icons[idx % icons.length]}</div>
              <div class="whats-new-item-text">${escapeHtml(note)}</div>
            </div>`).join('');
        }
      }

      wnModal.style.display = 'flex';
    };

    if (wnClose) wnClose.onclick = closeWhatsNew;
    if (wnOk) wnOk.onclick = closeWhatsNew;
    if (wnModal) {
      wnModal.onclick = (e) => {
        if (e.target === wnModal) closeWhatsNew();
      };
    }
    if (wnVersions) {
      wnVersions.onclick = async () => {
        closeWhatsNew();
        if (modal) {
          await refreshSettingsUI();
          modal.style.display = 'flex';
          runCheck(false);
        }
      };
    }
    if (btnShowWhatsNew) {
      btnShowWhatsNew.onclick = () => {
        if (modal) modal.style.display = 'none';
        openWhatsNewModal();
      };
    }

    const cmpVer = (a, b) => {
      const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
      const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
      for (let i = 0; i < 3; i++) {
        if ((pa[i] || 0) > (pb[i] || 0)) return 1;
        if ((pa[i] || 0) < (pb[i] || 0)) return -1;
      }
      return 0;
    };

    const escapeHtml = (s) => String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const renderVersionHistory = (versions, curVer) => {
      if (!versionListEl) return;
      const list = Array.isArray(versions) ? versions : [];
      if (list.length === 0) {
        versionListEl.innerHTML = '<div style="padding: 14px; text-align: center; font-size: 12px; color: #64748B;">ยังไม่มีประวัติเวอร์ชันอื่น</div>';
        return;
      }

      versionListEl.innerHTML = '';
      list.forEach(v => {
        const isCurrent = !!v.isCurrent || cmpVer(v.version, curVer) === 0;
        const isNewer = cmpVer(v.version, curVer) > 0;
        const canSwitch = !isCurrent && (v.downloadUrl || v.hasLocalBackup);
        const firstNote = Array.isArray(v.changelog)
          ? (v.changelog[0] || '')
          : (typeof v.changelog === 'string' ? v.changelog : '');

        const row = document.createElement('div');
        row.className = `ver-row ${isCurrent ? 'is-current' : ''}`;
        row.innerHTML = `
          <div class="ver-row-info">
            <div class="ver-row-title">
              <span>v${escapeHtml(v.version)}</span>
              ${isCurrent ? '<span class="ver-badge-cur">กำลังใช้อยู่</span>' : ''}
              ${v.hasLocalBackup ? '<span class="ver-badge-local">สำรองในเครื่อง</span>' : ''}
              ${v.releaseDate ? `<span style="font-size:11px; font-weight:500; color:#64748B;">${escapeHtml(v.releaseDate)}</span>` : ''}
            </div>
            ${firstNote ? `<div class="ver-row-note" title="${escapeHtml(firstNote)}">${escapeHtml(firstNote)}</div>` : ''}
          </div>
          <div class="ver-row-action"></div>
        `;

        const actionSlot = row.querySelector('.ver-row-action');
        if (canSwitch && actionSlot) {
          const btn = document.createElement('button');
          btn.className = isNewer ? 'btn btn-success' : 'btn btn-secondary';
          btn.style.cssText = 'padding: 5px 10px; font-size: 11.5px; font-weight: 700; white-space: nowrap;';
          btn.textContent = isNewer ? `🚀 อัปเดต v${v.version}` : `⏪ ย้อนกลับ v${v.version}`;
          btn.onclick = async () => {
            const actionText = isNewer ? `อัปเดตเป็น v${v.version}` : `ย้อนกลับไปใช้เวอร์ชัน v${v.version}`;
            if (!confirm(`ต้องการ${actionText} ใช่หรือไม่?\n(ระบบจะสำรอง v${curVer} ไว้ในเครื่องและรีสตาร์ทโปรแกรมให้อัตโนมัติ)`)) {
              return;
            }
            btn.disabled = true;
            btn.textContent = '⏳ กำลังสลับเวอร์ชัน...';
            const res = await window.snapflowAPI.applyAppUpdate({
              version: v.version,
              downloadUrl: v.downloadUrl || '',
              sha256: v.sha256 || '',
              useLocalBackup: !!v.hasLocalBackup && !isNewer
            });
            if (res && !res.success) {
              btn.disabled = false;
              btn.textContent = isNewer ? `🚀 อัปเดต v${v.version}` : `⏪ ย้อนกลับ v${v.version}`;
              this.showToast('⚠️ สลับเวอร์ชันไม่สำเร็จ: ' + (res.error || ''));
            }
          };
          actionSlot.appendChild(btn);
        }

        versionListEl.appendChild(row);
      });
    };

    const refreshSettingsUI = async () => {
      try {
        const s = await window.snapflowAPI.getUpdateSettings();
        if (s) {
          currentVersionStr = s.currentVersion || currentVersionStr;
          if (badgeVer) badgeVer.textContent = `v${currentVersionStr}`;
          if (lblCurVer) lblCurVer.textContent = `v${currentVersionStr}`;
          if (inputRepo) inputRepo.value = s.repo || '';
          if (chkAuto) chkAuto.checked = !!s.autoUpdate;
        }
        if (window.snapflowAPI.getVersionHistory) {
          const hist = await window.snapflowAPI.getVersionHistory();
          if (hist) {
            localReleaseInfo = {
              currentVersion: hist.currentVersion || currentVersionStr,
              releaseDate: hist.releaseDate || '',
              changelog: Array.isArray(hist.changelog) ? hist.changelog : []
            };
            if (Array.isArray(hist.versions)) {
              renderVersionHistory(hist.versions, localReleaseInfo.currentVersion);
            }
          }
        }
      } catch (_) {}
    };

    const runCheck = async (isSilentStartup = false) => {
      if (!isSilentStartup && statusBox) {
        statusBox.style.background = '#EFF6FF';
        statusBox.style.borderColor = '#BFDBFE';
        statusBox.style.color = '#1E3A8A';
        statusBox.innerHTML = '⏳ กำลังตรวจสอบเวอร์ชันล่าสุดจาก GitHub...';
      }
      if (btnApply) btnApply.style.display = 'none';

      const res = await window.snapflowAPI.checkForUpdate();
      if (!res) return;

      if (res.currentVersion) {
        currentVersionStr = res.currentVersion;
      }
      if (badgeVer && res.currentVersion) {
        badgeVer.textContent = `v${res.currentVersion}`;
      }
      if (lblCurVer && res.currentVersion) {
        lblCurVer.textContent = `v${res.currentVersion}`;
      }
      if (Array.isArray(res.versions)) {
        renderVersionHistory(res.versions, currentVersionStr);
      }

      if (!res.configured) {
        if (!isSilentStartup && statusBox) {
          statusBox.innerHTML = 'ℹ️ ยังไม่ได้ระบุลิงก์ GitHub Repository — กรอกชื่อ Repo ด้านล่าง (เช่น <code>wiraphong-work/SnapFlow</code>) แล้วกดบันทึกได้เลยครับ';
        }
        return;
      }

      if (res.error) {
        if (!isSilentStartup && statusBox) {
          statusBox.style.background = '#FEF2F2';
          statusBox.style.borderColor = '#FECACA';
          statusBox.style.color = '#991B1B';
          statusBox.textContent = '⚠️ ' + res.error;
        }
        return;
      }

      if (res.hasUpdate) {
        pendingUpdatePayload = {
          version: res.latestVersion,
          downloadUrl: res.downloadUrl,
          sha256: res.sha256 || ''
        };
        if (btnOpen) {
          btnOpen.style.borderColor = '#10B981';
          btnOpen.style.background = 'rgba(16, 185, 129, 0.25)';
          if (badgeVer) badgeVer.textContent = `✨ มีอัปเดต v${res.latestVersion}!`;
        }

        const notesHtml = (res.changelog && res.changelog.length > 0)
          ? '<ul style="margin: 6px 0 0 18px;">' + res.changelog.map(c => `<li>${escapeHtml(c)}</li>`).join('') + '</ul>'
          : '';

        if (statusBox) {
          statusBox.style.background = '#F0FDF4';
          statusBox.style.borderColor = '#86EFAC';
          statusBox.style.color = '#14532D';
          statusBox.innerHTML = `🎉 <strong>พบเวอร์ชันใหม่ v${escapeHtml(res.latestVersion)}!</strong> (ของเดิม v${escapeHtml(res.currentVersion)}) ${notesHtml}`;
        }
        if (btnApply) {
          btnApply.style.display = 'inline-flex';
          btnApply.textContent = `🚀 อัปเดตเป็น v${res.latestVersion} ทันที (ไม่ต้องลงใหม่)`;
        }

        if (isSilentStartup) {
          if (res.autoUpdate && pendingUpdatePayload.downloadUrl) {
            this.showToast(`⚡ พบเวอร์ชันใหม่ v${res.latestVersion}! กำลัง Auto-Update อัตโนมัติ...`);
            await window.snapflowAPI.applyAppUpdate(pendingUpdatePayload);
          } else {
            this.showToast(`✨ พบเวอร์ชันใหม่ v${res.latestVersion}! พร้อมอัปเดตแล้ว`);
            // Pop open the updater modal automatically so the user is notified clearly on launch
            // (unless the post-update What's New popup is currently displayed)
            if (modal && (!wnModal || wnModal.style.display !== 'flex')) {
              modal.style.display = 'flex';
            }
          }
        }
      } else if (!isSilentStartup && statusBox) {
        statusBox.style.background = '#F0FDF4';
        statusBox.style.borderColor = '#BBF7D0';
        statusBox.style.color = '#166534';
        statusBox.innerHTML = `✅ โปรแกรมของคุณเป็นเวอร์ชันล่าสุดแล้ว (<strong>v${escapeHtml(res.currentVersion)}</strong>)`;
      }
    };

    await refreshSettingsUI();

    // Auto-show Editor + Celebration Popup immediately after an update/rollback (or first launch of a new version)!
    try {
      const postUpdateNotice = window.snapflowAPI.consumePostUpdateNotice
        ? await window.snapflowAPI.consumePostUpdateNotice()
        : null;
      const lastSeenVer = localStorage.getItem('snapflow_last_seen_version') || '';
      if (postUpdateNotice) {
        const ver = postUpdateNotice.toVersion || currentVersionStr;
        const i18n = window.SnapFlowI18n;
        const isRollback = postUpdateNotice.action === 'rollback';
        const toastMsg = (i18n && i18n.t)
          ? i18n.t(isRollback ? 'whatsNew.toastRollback' : 'whatsNew.toastDone', { ver })
          : (isRollback ? `✅ สลับเป็น SnapFlow v${ver} เรียบร้อยแล้ว!` : `✅ อัปเดต SnapFlow v${ver} เสร็จเรียบร้อยแล้ว!`);
        setTimeout(() => {
          this.showToast(toastMsg);
          openWhatsNewModal(localReleaseInfo, postUpdateNotice);
        }, 350);
      } else if (currentVersionStr && lastSeenVer !== currentVersionStr) {
        setTimeout(() => {
          openWhatsNewModal(localReleaseInfo, null);
        }, 650);
      }
    } catch (_) {}

    if (btnOpen && modal) {
      btnOpen.onclick = async () => {
        await refreshSettingsUI();
        modal.style.display = 'flex';
        runCheck(false);
      };
    }
    if (btnClose && modal) {
      btnClose.onclick = () => { modal.style.display = 'none'; };
    }
    if (modal) {
      modal.onclick = (e) => {
        if (e.target === modal) modal.style.display = 'none';
      };
    }
    if (btnSaveRepo) {
      btnSaveRepo.onclick = async () => {
        const saved = await window.snapflowAPI.saveUpdateSettings({
          repo: inputRepo ? inputRepo.value : '',
          autoUpdate: chkAuto ? chkAuto.checked : false
        });
        if (inputRepo && saved) inputRepo.value = saved.repo || '';
        this.showToast('✅ บันทึกการตั้งค่า GitHub Auto-Update แล้ว');
        runCheck(false);
      };
    }
    if (chkAuto) {
      chkAuto.onchange = async () => {
        await window.snapflowAPI.saveUpdateSettings({
          repo: inputRepo ? inputRepo.value : '',
          autoUpdate: chkAuto.checked
        });
      };
    }
    if (btnCheckNow) {
      btnCheckNow.onclick = () => runCheck(false);
    }
    if (btnApply) {
      btnApply.onclick = async () => {
        if (!pendingUpdatePayload || !pendingUpdatePayload.downloadUrl) return;
        btnApply.disabled = true;
        btnApply.textContent = '⏳ กำลังสำรองเวอร์ชันเดิมและติดตั้งอัปเดต (ประมาณ 3 วินาที)...';
        const res = await window.snapflowAPI.applyAppUpdate(pendingUpdatePayload);
        if (res && !res.success) {
          btnApply.disabled = false;
          btnApply.textContent = '🚀 ลองอัปเดตอีกครั้ง';
          this.showToast('⚠️ อัปเดตไม่สำเร็จ: ' + (res.error || ''));
        }
      };
    }

    // Automatic background check 3s after startup (alerts immediately if new version is available!)
    setTimeout(() => runCheck(true).catch(() => {}), 3000);
  }

  // 13. BUILT-IN AI / MCP 1-CLICK SETUP MODAL
  setupMcpModal() {
    const btnOpen = document.getElementById('btn-open-mcp');
    const modal = document.getElementById('modal-mcp-setup');
    const btnClose = document.getElementById('btn-close-mcp-modal');
    const statusBanner = document.getElementById('mcp-bridge-status');
    const clientList = document.getElementById('mcp-client-list');
    const snippetEl = document.getElementById('mcp-config-snippet');
    const btnCopy = document.getElementById('btn-copy-mcp-config');

    if (!btnOpen || !modal || !window.snapflowAPI || !window.snapflowAPI.getMcpSetupInfo) return;

    let lastSnippet = '';

    const escapeHtml = (s) => String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const refreshMcpUI = async () => {
      try {
        const info = await window.snapflowAPI.getMcpSetupInfo();
        if (!info) return;
        lastSnippet = info.configSnippet || '';
        if (snippetEl) snippetEl.textContent = lastSnippet;

        const isEn = window.SnapFlowI18n && window.SnapFlowI18n.getLang() === 'en';
        if (statusBanner) {
          if (info.bridgeActive && info.serverExists) {
            statusBanner.classList.remove('offline');
            statusBanner.textContent = isEn
              ? `🟢 Built-in MCP Ready (127.0.0.1:${info.bridgePort}) • Zero Node.js required`
              : `🟢 MCP ในตัวพร้อมใช้งาน (127.0.0.1:${info.bridgePort}) • ไม่ต้องลง Node.js เพิ่ม`;
          } else if (!info.serverExists) {
            statusBanner.classList.add('offline');
            statusBanner.innerHTML = isEn
              ? '⚠️ Built-in MCP files missing (after upgrading from ≤v1.2.6) — click <strong>🔄 Updates</strong> to re-apply latest version.'
              : '⚠️ ไม่พบไฟล์ MCP ในโฟลเดอร์แอป (เกิดจากการอัปเดตข้ามมาจาก ≤v1.2.6) — กดปุ่ม <strong>🔄 อัปเดต</strong> เพื่อติดตั้งเวอร์ชันล่าสุดซ้ำ 1 ครั้งเพื่อซ่อมไฟล์ให้ครบครับ';
          } else {
            statusBanner.classList.add('offline');
            statusBanner.textContent = isEn
              ? '⚠️ Built-in MCP bridge is initializing...'
              : '⚠️ กำลังเริ่มต้นระบบ MCP Bridge...';
          }
        }

        if (clientList && Array.isArray(info.clients)) {
          clientList.innerHTML = '';
          info.clients.forEach((c) => {
            const row = document.createElement('div');
            row.className = `mcp-client-row ${c.installed ? 'installed' : ''}`;
            const badge = c.installed
              ? `<span class="ver-badge-cur">${isEn ? 'Connected' : 'เชื่อมต่อแล้ว'}</span>`
              : `<span class="ver-badge-local">${isEn ? 'Not connected' : 'ยังไม่เชื่อมต่อ'}</span>`;
            const btnLabel = c.installed
              ? (isEn ? '🔄 Sync Path' : '🔄 อัปเดตพาธ')
              : (isEn ? '⚡ 1-Click Setup' : '⚡ เชื่อมต่อ 1 คลิก');

            row.innerHTML = `
              <div class="mcp-client-info">
                <div class="mcp-client-name">${escapeHtml(c.name)} ${badge}</div>
                <div class="mcp-client-path" title="${escapeHtml(c.configPath)}">${escapeHtml(c.configPath)}</div>
              </div>
              <button class="btn ${c.installed ? 'btn-secondary' : 'btn-primary'} btn-mcp-install" style="padding: 6px 11px; font-size: 11.5px; white-space: nowrap;">${btnLabel}</button>
            `;
            const btn = row.querySelector('.btn-mcp-install');
            if (btn) {
              btn.onclick = async () => {
                btn.disabled = true;
                const res = await window.snapflowAPI.installMcpClient(c.id);
                btn.disabled = false;
                if (res && res.success) {
                  this.showToast(isEn
                    ? `✅ Connected SnapFlow MCP to ${c.name}! Restart ${c.name} to activate.`
                    : `✅ เชื่อมต่อ SnapFlow MCP กับ ${c.name} เรียบร้อย! (รีเฟรช/เปิด ${c.name} ใหม่เพื่อเริ่มใช้งาน)`);
                  await refreshMcpUI();
                } else {
                  this.showToast('⚠️ ' + (res?.error || 'Setup failed'));
                }
              };
            }
            clientList.appendChild(row);
          });
        }
      } catch (err) {
        console.warn('refreshMcpUI error:', err);
      }
    };

    btnOpen.onclick = async () => {
      modal.style.display = 'flex';
      await refreshMcpUI();
    };
    if (btnClose) btnClose.onclick = () => { modal.style.display = 'none'; };
    modal.onclick = (e) => { if (e.target === modal) modal.style.display = 'none'; };

    if (btnCopy) {
      btnCopy.onclick = async () => {
        if (!lastSnippet) return;
        if (window.snapflowAPI.copyTextToClipboard) {
          await window.snapflowAPI.copyTextToClipboard(lastSnippet);
        } else if (navigator.clipboard) {
          await navigator.clipboard.writeText(lastSnippet);
        }
        const isEn = window.SnapFlowI18n && window.SnapFlowI18n.getLang() === 'en';
        this.showToast(isEn ? '📋 Copied MCP JSON config to clipboard!' : '📋 คัดลอก Config JSON ลงคลิปบอร์ดแล้ว!');
      };
    }
  }

  // Toast Notification
  showToast(message) {
    const toast = document.getElementById('toast');
    const msg = document.getElementById('toast-message');
    if (!toast || !msg) return;

    msg.textContent = message;
    toast.classList.add('show');

    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = setTimeout(() => {
      toast.classList.remove('show');
    }, 2800);
  }
}

// Bootstrap application on DOM ready
window.addEventListener('DOMContentLoaded', () => {
  window.app = new SnapFlowApp();
});
