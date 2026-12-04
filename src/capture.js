/**
 * ==========================================================
 * SNAPFLOW - SCREEN CAPTURE & VIDEO RECORDING ENGINE
 * ==========================================================
 */

class SnapFlowCapture {
  constructor(appInstance) {
    this.app = appInstance;
    this.editor = appInstance.editor;

    // Recorder state
    this.mediaRecorder = null;
    this.recordedChunks = [];
    this.recordTimerInterval = null;
    this.recordSeconds = 0;
    this.activeStream = null;
    this.rawVideoStream = null;
    this.rawAudioStream = null;
    this.isPaused = false;

    // Region Snip state
    this.fullScreenSnipDataUrl = null;
    this.isSnipping = false;
    this.snipStartX = 0;
    this.snipStartY = 0;

    this.setupSnipOverlayEvents();
    this.setupHudButtons();

    if (window.snapflowAPI && window.snapflowAPI.onRecorderHudAction) {
      window.snapflowAPI.onRecorderHudAction((action) => {
        if (action === 'stop') {
          this.stopRecording();
        } else if (action === 'toggle-pause') {
          this.togglePause();
        }
      });
    }
  }

  // 1. OPEN SOURCE PICKER MODAL (Screens & Windows)
  async openSourcePicker() {
    const modal = document.getElementById('modal-source-picker');
    const grid = document.getElementById('sources-grid');
    if (!modal || !grid) return;

    grid.innerHTML = '<div style="color: #94A3B8; padding: 20px;">กำลังค้นหาหน้าจอและหน้าต่างโปรแกรม...</div>';
    modal.style.display = 'flex';

    try {
      let sources = [];
      if (window.snapflowAPI && window.snapflowAPI.getSources) {
        sources = await window.snapflowAPI.getSources(['screen', 'window']);
      } else {
        // Fallback for browser testing if not in Electron
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        this.captureStreamFrame(stream);
        modal.style.display = 'none';
        return;
      }

      this.currentSources = sources;
      this.renderSourcesList('screens');

      // Setup tab switcher
      const tabs = modal.querySelectorAll('.tab-btn');
      tabs.forEach(tab => {
        tab.onclick = () => {
          tabs.forEach(t => t.classList.remove('active'));
          tab.classList.add('active');
          this.renderSourcesList(tab.dataset.tab);
        };
      });
    } catch (err) {
      console.error('Failed to get sources:', err);
      grid.innerHTML = '';
      const errDiv = document.createElement('div');
      errDiv.style.cssText = 'color: #FF4757; padding: 20px;';
      errDiv.textContent = 'เกิดข้อผิดพลาด: ' + (err && err.message ? err.message : String(err));
      grid.appendChild(errDiv);
    }
  }

  renderSourcesList(type) {
    const grid = document.getElementById('sources-grid');
    if (!grid || !this.currentSources) return;

    grid.innerHTML = '';
    const filtered = this.currentSources.filter(s => {
      if (type === 'screens') return s.id.startsWith('screen');
      return !s.id.startsWith('screen');
    });

    if (filtered.length === 0) {
      grid.innerHTML = '<div style="color: #94A3B8; padding: 20px; grid-column: 1 / -1; text-align: center;">ไม่พบหน้าต่างที่เปิดอยู่ในหมวดนี้</div>';
      return;
    }

    filtered.forEach(source => {
      const card = document.createElement('div');
      card.className = 'source-card';

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'source-thumb';
      const thumbImg = document.createElement('img');
      if (typeof source.thumbnail === 'string' && source.thumbnail.startsWith('data:image/')) {
        thumbImg.src = source.thumbnail;
      }
      thumbImg.alt = source.name || 'Screen';
      thumbWrap.appendChild(thumbImg);

      const infoWrap = document.createElement('div');
      infoWrap.className = 'source-info';
      if (typeof source.appIcon === 'string' && source.appIcon.startsWith('data:image/')) {
        const iconImg = document.createElement('img');
        iconImg.className = 'source-icon';
        iconImg.src = source.appIcon;
        infoWrap.appendChild(iconImg);
      }
      const nameSpan = document.createElement('span');
      nameSpan.className = 'source-name';
      nameSpan.title = source.name || '';
      nameSpan.textContent = source.name || '';
      infoWrap.appendChild(nameSpan);

      card.appendChild(thumbWrap);
      card.appendChild(infoWrap);

      card.onclick = () => {
        document.getElementById('modal-source-picker').style.display = 'none';
        this.captureSourceById(source.id);
      };
      grid.appendChild(card);
    });
  }

  // 2. CAPTURE ENTIRE SCREEN IMMEDIATELY
  async captureQuickFullscreen() {
    try {
      if (window.snapflowAPI && window.snapflowAPI.getSources) {
        const sources = await window.snapflowAPI.getSources(['screen']);
        if (sources.length > 0) {
          await this.captureSourceById(sources[0].id);
        }
      } else {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        this.captureStreamFrame(stream);
      }
    } catch (err) {
      console.error('Quick capture error:', err);
      this.app.showToast('เกิดข้อผิดพลาดในการจับภาพ: ' + err.message);
    }
  }

  // 3. CAPTURE SOURCE BY ELECTRON SOURCE ID
  async captureSourceById(sourceId) {
    try {
      // Hide SnapFlow window so it doesn't appear in the screenshot
      if (window.snapflowAPI && window.snapflowAPI.hideWindow) {
        await window.snapflowAPI.hideWindow();
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          mandatory: {
            chromeMediaSource: 'desktop',
            chromeMediaSourceId: sourceId,
            maxWidth: 3840,
            maxHeight: 2160
          }
        }
      });

      const dataUrl = await this.captureStreamFrame(stream);

      // Restore SnapFlow window
      if (window.snapflowAPI && window.snapflowAPI.showWindow) {
        window.snapflowAPI.showWindow();
      }

      if (dataUrl) {
        this.app.onNewCapture(dataUrl);
      }
    } catch (err) {
      if (window.snapflowAPI && window.snapflowAPI.showWindow) {
        window.snapflowAPI.showWindow();
      }
      console.error('Capture source error:', err);
      this.app.showToast('ไม่สามารถจับภาพได้: ' + err.message);
    }
  }

  // Helper: Grab single high-res frame from MediaStream
  captureStreamFrame(stream) {
    return new Promise((resolve) => {
      const video = document.createElement('video');
      video.autoplay = true;
      video.srcObject = stream;

      video.onloadedmetadata = () => {
        // Wait a tick for video buffer to fill
        setTimeout(() => {
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

          // Stop all media tracks
          stream.getTracks().forEach(track => track.stop());

          const dataUrl = canvas.toDataURL('image/png');
          resolve(dataUrl);
        }, 150);
      };
    });
  }

  // 4. INTERACTIVE DESKTOP REGION SNIP, AUTO-SCROLL & PANORAMIC
  async startDesktopSnip(mode = 'all-in-one') {
    try {
      if (window.snapflowAPI && window.snapflowAPI.startDesktopSnip) {
        const res = await window.snapflowAPI.startDesktopSnip(mode);
        if (res && res.error) {
          this.app.showToast('เกิดข้อผิดพลาด: ' + res.error);
        }
      } else {
        // Fallback for browser mode without Electron
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const frame = await this.captureStreamFrame(stream);
        if (frame) this.app.onNewCapture(frame);
      }
    } catch (err) {
      console.error('Desktop snip launch error:', err);
      this.app.showToast('เกิดข้อผิดพลาดในการเปิด Snip: ' + err.message);
    }
  }

  // Alias for backward compatibility
  startRegionSnip() {
    return this.startDesktopSnip();
  }

  setupSnipOverlayEvents() {
    const overlay = document.getElementById('snip-overlay');
    const selBox = document.getElementById('snip-selection');
    const dimsLabel = document.getElementById('snip-dims');
    const chH = document.getElementById('crosshair-h');
    const chV = document.getElementById('crosshair-v');
    if (!overlay) return;

    overlay.addEventListener('mousemove', (e) => {
      chH.style.top = e.clientY + 'px';
      chV.style.left = e.clientX + 'px';

      if (!this.isSnipping) return;

      const currentX = e.clientX;
      const currentY = e.clientY;

      const x = Math.min(this.snipStartX, currentX);
      const y = Math.min(this.snipStartY, currentY);
      const w = Math.abs(currentX - this.snipStartX);
      const h = Math.abs(currentY - this.snipStartY);

      selBox.style.left = x + 'px';
      selBox.style.top = y + 'px';
      selBox.style.width = w + 'px';
      selBox.style.height = h + 'px';
      dimsLabel.textContent = `${w} × ${h} px`;
    });

    overlay.addEventListener('mousedown', (e) => {
      this.isSnipping = true;
      this.snipStartX = e.clientX;
      this.snipStartY = e.clientY;
      selBox.style.width = '0px';
      selBox.style.height = '0px';
      selBox.style.display = 'block';
    });

    overlay.addEventListener('mouseup', (e) => {
      if (!this.isSnipping) return;
      this.isSnipping = false;
      overlay.style.display = 'none';

      const currentX = e.clientX;
      const currentY = e.clientY;
      const clientW = overlay.clientWidth;
      const clientH = overlay.clientHeight;

      const selX = Math.min(this.snipStartX, currentX);
      const selY = Math.min(this.snipStartY, currentY);
      const selW = Math.abs(currentX - this.snipStartX);
      const selH = Math.abs(currentY - this.snipStartY);

      if (selW > 20 && selH > 20 && this.fullScreenSnipDataUrl) {
        this.cropFromFullScreenshot(selX, selY, selW, selH, clientW, clientH);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && overlay.style.display === 'block') {
        overlay.style.display = 'none';
        this.isSnipping = false;
      }
    });
  }

  cropFromFullScreenshot(selX, selY, selW, selH, screenW, screenH) {
    const img = new Image();
    img.onload = () => {
      const scaleX = img.naturalWidth / screenW;
      const scaleY = img.naturalHeight / screenH;

      const realX = Math.round(selX * scaleX);
      const realY = Math.round(selY * scaleY);
      const realW = Math.round(selW * scaleX);
      const realH = Math.round(selH * scaleY);

      const canvas = document.createElement('canvas');
      canvas.width = realW;
      canvas.height = realH;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, realX, realY, realW, realH, 0, 0, realW, realH);

      const croppedDataUrl = canvas.toDataURL('image/png');
      this.app.onNewCapture(croppedDataUrl);
    };
    img.src = this.fullScreenSnipDataUrl;
  }

  // 5. SCREEN RECORDING (Video + Audio)
  async toggleRecording() {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.stopRecording();
    } else {
      await this.startRecording();
    }
  }

  async startRecording() {
    try {
      // Hide Editor & show Floating Desktop Recorder Bar (excluded from video capture!)
      const hasFloatingHud = !!(window.snapflowAPI && window.snapflowAPI.showRecorderHud);
      if (hasFloatingHud) {
        await window.snapflowAPI.showRecorderHud();
      }

      let videoStream;
      if (window.snapflowAPI && window.snapflowAPI.getSources) {
        const sources = await window.snapflowAPI.getSources(['screen']);
        if (!sources || sources.length === 0) {
          if (window.snapflowAPI.hideRecorderHud) await window.snapflowAPI.hideRecorderHud();
          this.app.showToast('ไม่พบหน้าจอสำหรับบันทึก');
          return;
        }

        videoStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: sources[0].id,
              maxWidth: 3840,
              maxHeight: 2160,
              maxFrameRate: 30
            }
          }
        });
      } else {
        videoStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      }

      this.rawVideoStream = videoStream;

      // Optional microphone audio (try gracefully, don't fail if no mic or denied)
      let audioStream = null;
      try {
        audioStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true
          },
          video: false
        });
        this.rawAudioStream = audioStream;
      } catch (audioErr) {
        console.warn('Microphone audio not available or denied:', audioErr);
      }

      // Combine video + optional audio tracks
      const tracks = [...videoStream.getVideoTracks()];
      if (audioStream) {
        tracks.push(...audioStream.getAudioTracks());
      }
      const stream = new MediaStream(tracks);
      this.activeStream = stream;
      this.recordedChunks = [];

      // Auto stop if user terminates stream from outside
      if (videoStream.getVideoTracks()[0]) {
        videoStream.getVideoTracks()[0].onended = () => {
          if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
            this.stopRecording();
          }
        };
      }

      // Select supported mimeType
      let mimeType = 'video/webm';
      if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')) {
        mimeType = 'video/webm;codecs=vp9,opus';
      } else if (MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')) {
        mimeType = 'video/webm;codecs=vp8,opus';
      } else if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9')) {
        mimeType = 'video/webm;codecs=vp9';
      }

      this.mediaRecorder = new MediaRecorder(stream, { mimeType });

      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          this.recordedChunks.push(e.data);
        }
      };

      this.mediaRecorder.onstop = () => {
        this.onRecordingStopped();
      };

      this.mediaRecorder.start(1000); // 1-second chunks

      // UI state
      const recordBtn = document.getElementById('btn-record-video');
      const recordBtnText = document.getElementById('record-btn-text');
      const hud = document.getElementById('recorder-hud');
      const hudStatus = document.getElementById('hud-status');
      const hudDot = document.querySelector('.hud-dot');
      const pauseBtn = document.getElementById('btn-hud-pause');

      if (recordBtn) recordBtn.classList.add('recording');
      if (recordBtnText) recordBtnText.textContent = 'Stop Recording';
      // Only show in-window HUD if Electron floating desktop HUD is unavailable
      if (hud) hud.style.display = (window.snapflowAPI && window.snapflowAPI.showRecorderHud) ? 'none' : 'flex';
      if (hudStatus) hudStatus.textContent = 'REC';
      if (hudDot) hudDot.style.animation = '';
      if (pauseBtn) {
        pauseBtn.title = 'พักชั่วคราว (Pause)';
        pauseBtn.innerHTML = '<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
      }

      this.startTimer();
      if (window.snapflowAPI && window.snapflowAPI.updateRecorderHudState) {
        window.snapflowAPI.updateRecorderHudState({ timerText: '00:00', paused: false });
      }
      this.app.showToast('เริ่มบันทึกวิดีโอหน้าจอแล้ว...');
    } catch (err) {
      console.error('Failed to start recording:', err);
      if (window.snapflowAPI && window.snapflowAPI.hideRecorderHud) {
        await window.snapflowAPI.hideRecorderHud();
      }
      this.app.showToast('ไม่สามารถบันทึกวิดีโอได้: ' + err.message);
      this.stopRecording();
    }
  }

  stopRecording() {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch (e) {
        console.warn('Error stopping mediaRecorder:', e);
      }
    }

    if (this.rawVideoStream) {
      this.rawVideoStream.getTracks().forEach(t => t.stop());
      this.rawVideoStream = null;
    }
    if (this.rawAudioStream) {
      this.rawAudioStream.getTracks().forEach(t => t.stop());
      this.rawAudioStream = null;
    }
    if (this.activeStream) {
      this.activeStream.getTracks().forEach(t => t.stop());
      this.activeStream = null;
    }

    this.stopTimer();
    this.isPaused = false;

    const recordBtn = document.getElementById('btn-record-video');
    const recordBtnText = document.getElementById('record-btn-text');
    const hud = document.getElementById('recorder-hud');

    if (recordBtn) recordBtn.classList.remove('recording');
    if (recordBtnText) recordBtnText.textContent = 'Record Video';
    if (hud) hud.style.display = 'none';
  }

  togglePause() {
    if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') return;

    const hudStatus = document.getElementById('hud-status');
    const hudDot = document.querySelector('.hud-dot');
    const pauseBtn = document.getElementById('btn-hud-pause');

    if (this.mediaRecorder.state === 'recording') {
      this.mediaRecorder.pause();
      this.isPaused = true;
      if (hudStatus) hudStatus.textContent = 'PAUSED';
      if (hudDot) hudDot.style.animation = 'none';
      if (pauseBtn) {
        pauseBtn.title = 'บันทึกต่อ (Resume)';
        pauseBtn.innerHTML = '<svg class="icon-sm" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>';
      }
      this.app.showToast('พักการบันทึกวิดีโอชั่วคราว');
    } else if (this.mediaRecorder.state === 'paused') {
      this.mediaRecorder.resume();
      this.isPaused = false;
      if (hudStatus) hudStatus.textContent = 'REC';
      if (hudDot) hudDot.style.animation = '';
      if (pauseBtn) {
        pauseBtn.title = 'พักชั่วคราว (Pause)';
        pauseBtn.innerHTML = '<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
      }
      this.app.showToast('บันทึกวิดีโอต่อแล้ว');
    }

    if (window.snapflowAPI && window.snapflowAPI.updateRecorderHudState) {
      const mins = Math.floor(this.recordSeconds / 60).toString().padStart(2, '0');
      const secs = (this.recordSeconds % 60).toString().padStart(2, '0');
      window.snapflowAPI.updateRecorderHudState({
        timerText: `${mins}:${secs}`,
        paused: this.isPaused
      });
    }
  }

  startTimer() {
    this.recordSeconds = 0;
    this.isPaused = false;
    const timerElem = document.getElementById('hud-timer');
    if (timerElem) timerElem.textContent = '00:00';

    if (this.recordTimerInterval) clearInterval(this.recordTimerInterval);
    this.recordTimerInterval = setInterval(() => {
      if (!this.isPaused) {
        this.recordSeconds++;
        const mins = Math.floor(this.recordSeconds / 60).toString().padStart(2, '0');
        const secs = (this.recordSeconds % 60).toString().padStart(2, '0');
        const txt = `${mins}:${secs}`;
        if (timerElem) timerElem.textContent = txt;
        if (window.snapflowAPI && window.snapflowAPI.updateRecorderHudState) {
          window.snapflowAPI.updateRecorderHudState({ timerText: txt, paused: false });
        }
      }
    }, 1000);
  }

  stopTimer() {
    if (this.recordTimerInterval) {
      clearInterval(this.recordTimerInterval);
      this.recordTimerInterval = null;
    }
  }

  async onRecordingStopped() {
    if (window.snapflowAPI && window.snapflowAPI.hideRecorderHud) {
      await window.snapflowAPI.hideRecorderHud();
    }
    if (!this.recordedChunks || this.recordedChunks.length === 0) {
      this.app.showToast('ไม่มีข้อมูลวิดีโอที่บันทึก');
      return;
    }
    const blob = new Blob(this.recordedChunks, { type: 'video/webm' });
    const videoUrl = URL.createObjectURL(blob);
    this.recordedVideoBlob = blob;

    const modal = document.getElementById('modal-video-preview');
    const player = document.getElementById('preview-video-player');
    if (modal && player) {
      player.src = videoUrl;
      modal.style.display = 'flex';
      player.play().catch(() => { });
    }
  }

  setupHudButtons() {
    const btnStop = document.getElementById('btn-hud-stop');
    const btnPause = document.getElementById('btn-hud-pause');
    if (btnStop) {
      btnStop.onclick = () => this.stopRecording();
    }
    if (btnPause) {
      btnPause.onclick = () => this.togglePause();
    }
    this.setupDraggableHud();
  }

  setupDraggableHud() {
    const hud = document.getElementById('recorder-hud');
    if (!hud) return;

    let isDragging = false;
    let startX = 0, startY = 0;
    let initialLeft = 0, initialTop = 0;

    hud.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      const rect = hud.getBoundingClientRect();
      initialLeft = rect.left;
      initialTop = rect.top;
      hud.style.transform = 'none';
      hud.style.left = initialLeft + 'px';
      hud.style.top = initialTop + 'px';
      hud.style.cursor = 'grabbing';
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      hud.style.left = `${initialLeft + dx}px`;
      hud.style.top = `${initialTop + dy}px`;
    });

    window.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        hud.style.cursor = 'grab';
      }
    });
  }
}
