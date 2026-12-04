const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snapflowAPI', {
  isElectron: true,
  // Window actions
  minimize: () => ipcRenderer.invoke('window-minimize'),
  maximize: () => ipcRenderer.invoke('window-maximize'),
  close: () => ipcRenderer.invoke('window-close'),
  quit: () => ipcRenderer.invoke('app-quit'),
  hideWindow: () => ipcRenderer.invoke('hide-window'),
  showWindow: () => ipcRenderer.invoke('show-window'),

  // Desktop Region Snip, Auto-Scroll & Panoramic Capture
  startDesktopSnip: (mode) => ipcRenderer.invoke('start-desktop-snip', mode),
  getSnipData: () => ipcRenderer.invoke('get-snip-data'),
  startCrossDrag: () => ipcRenderer.invoke('start-cross-drag'),
  finishCrossDrag: () => ipcRenderer.invoke('finish-cross-drag'),
  cancelCrossDrag: () => ipcRenderer.send('cancel-cross-drag'),
  onCrossDragUpdate: (callback) => {
    ipcRenderer.on('cross-drag-update', (event, payload) => callback(payload));
  },
  enterLiveScrollMode: (opts) => ipcRenderer.invoke('enter-live-scroll-mode', opts),
  setSnipperMouseIgnore: (ignore) => ipcRenderer.invoke('set-snipper-mouse-ignore', ignore),
  sendScrollStep: (opts) => ipcRenderer.invoke('send-scroll-step', opts),
  startContinuousScroll: (opts) => ipcRenderer.invoke('start-continuous-scroll', opts),
  stopContinuousScroll: () => ipcRenderer.invoke('stop-continuous-scroll'),
  onLiveScrollCommand: (callback) => {
    ipcRenderer.on('live-scroll-command', (event, cmd) => callback(cmd));
  },
  finishSnip: (dataUrl) => ipcRenderer.invoke('finish-snip', dataUrl),
  cancelSnip: () => ipcRenderer.invoke('cancel-snip'),
  onSnipCompleted: (callback) => {
    ipcRenderer.on('snip-completed', (event, dataUrl) => callback(dataUrl));
  },
  onSnipCancelled: (callback) => {
    ipcRenderer.on('snip-cancelled', () => callback());
  },
  onOpenCombiner: (callback) => {
    ipcRenderer.on('open-combiner', () => callback());
  },
  onTriggerStartRecording: (callback) => {
    ipcRenderer.on('trigger-start-recording', () => callback());
  },

  // Floating Video Recorder HUD (Invisible to Screen Recording via ContentProtection)
  showRecorderHud: () => ipcRenderer.invoke('show-recorder-hud'),
  hideRecorderHud: () => ipcRenderer.invoke('hide-recorder-hud'),
  updateRecorderHudState: (state) => ipcRenderer.send('update-recorder-hud-state', state),
  onRecorderHudState: (callback) => {
    ipcRenderer.on('recorder-hud-state', (event, state) => callback(state));
  },
  sendRecorderHudAction: (action) => ipcRenderer.send('recorder-hud-action', action),
  onRecorderHudAction: (callback) => {
    ipcRenderer.on('recorder-hud-action-forward', (event, action) => callback(action));
  },

  // SnapFlow OneClick Floating Edge Widget ("ติ่งลัดขอบจอ")
  getWidgetConfig: () => ipcRenderer.invoke('get-widget-config'),
  setWidgetEnabled: (enabled) => ipcRenderer.invoke('set-widget-enabled', enabled),
  setWidgetInteractive: (interactive) => ipcRenderer.send('set-widget-interactive', interactive),
  moveWidget: (pos) => ipcRenderer.send('move-widget', pos),
  widgetAction: (action) => ipcRenderer.invoke('widget-action', action),
  onWidgetStatusChanged: (callback) => {
    ipcRenderer.on('widget-status-changed', (event, enabled) => callback(enabled));
  },
  onWidgetEdgeChanged: (callback) => {
    ipcRenderer.on('widget-edge-changed', (event, cfg) => callback(cfg));
  },

  // Windows Autostart on Boot
  getAutoStartStatus: () => ipcRenderer.invoke('get-autostart-status'),
  setAutoStart: (enable) => ipcRenderer.invoke('set-autostart', enable),
  onAutoStartChanged: (callback) => {
    ipcRenderer.on('autostart-changed', (event, enable) => callback(enable));
  },

  // Configurable Shortcuts
  getShortcutsConfig: () => ipcRenderer.invoke('get-shortcuts-config'),
  setShortcutsConfig: (config) => ipcRenderer.invoke('set-shortcuts-config', config),
  resetShortcutsConfig: () => ipcRenderer.invoke('reset-shortcuts-config'),

  // Persistent Captures History Library
  getCapturesHistory: () => ipcRenderer.invoke('get-captures-history'),
  saveCaptureToHistory: (dataUrl) => ipcRenderer.invoke('save-capture-to-history', dataUrl),
  updateCaptureInHistory: (data) => ipcRenderer.invoke('update-capture-in-history', data),
  togglePinCaptureInHistory: (id) => ipcRenderer.invoke('toggle-pin-capture-history', id),
  deleteCaptureFromHistory: (id) => ipcRenderer.invoke('delete-capture-from-history', id),
  clearCapturesHistory: () => ipcRenderer.invoke('clear-captures-history'),
  onMcpHistoryUpdated: (callback) => {
    ipcRenderer.on('mcp-history-updated', (event, payload) => callback(payload));
  },

  // Screen Capture sources
  getSources: (types) => ipcRenderer.invoke('get-sources', types),

  // Clipboard
  copyImageToClipboard: (dataUrl) => ipcRenderer.invoke('copy-image-to-clipboard', dataUrl),
  copyTextToClipboard: (text) => ipcRenderer.invoke('copy-text-to-clipboard', text),

  // Built-in AI / MCP Setup
  getMcpSetupInfo: () => ipcRenderer.invoke('get-mcp-setup-info'),
  installMcpClient: (clientId) => ipcRenderer.invoke('install-mcp-client', clientId),

  // File save
  saveFileDialog: (options) => ipcRenderer.invoke('save-file-dialog', options),
  writeFile: (options) => ipcRenderer.invoke('write-file', options),

  // Pin Image to Screen (Always-On-Top Floating Window — Issue #5)
  pinImage: (payload) => ipcRenderer.invoke('pin-image', payload),
  resizePinWindow: (payload) => ipcRenderer.send('resize-pin-window', payload),
  closePinWindow: (pinId) => ipcRenderer.send('close-pin-window', pinId),
  onPinImageData: (callback) => {
    ipcRenderer.on('pin-image-data', (event, payload) => callback(payload));
  },

  // Language (TH / EN) & External Links (e.g. Report Issue)
  getLanguage: () => ipcRenderer.invoke('get-language'),
  setLanguage: (lang) => ipcRenderer.invoke('set-language', lang),
  openExternalUrl: (url) => ipcRenderer.invoke('open-external-url', url),
  onLanguageChanged: (callback) => {
    ipcRenderer.on('language-changed', (event, lang) => callback(lang));
  },

  // In-App GitHub Hot-Patch Auto-Updater & Version Rollback
  getUpdateSettings: () => ipcRenderer.invoke('get-update-settings'),
  saveUpdateSettings: (cfg) => ipcRenderer.invoke('save-update-settings', cfg),
  getVersionHistory: () => ipcRenderer.invoke('get-version-history'),
  checkForUpdate: () => ipcRenderer.invoke('check-for-update'),
  applyAppUpdate: (payload) => ipcRenderer.invoke('apply-app-update', payload),
  consumePostUpdateNotice: () => ipcRenderer.invoke('consume-post-update-notice')
});
