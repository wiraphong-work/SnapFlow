const {
  app,
  BrowserWindow,
  ipcMain,
  desktopCapturer,
  clipboard,
  ClipboardItem,
  nativeImage,
  dialog,
  screen,
  shell,
  globalShortcut,
  Tray,
  Menu
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');

// Security: track file paths explicitly approved by user via Save Dialog
const approvedSavePaths = new Set();

// Security: enforce navigation & popup restrictions on every BrowserWindow
function hardenWebContents(wc) {
  if (!wc) return;
  try {
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (event, navUrl) => {
      if (typeof navUrl !== 'string' || !navUrl.startsWith('file://')) {
        event.preventDefault();
        debugLog('Blocked unauthorized navigation attempt:', navUrl);
      }
    });
  } catch (e) {
    debugLog('hardenWebContents warning:', e);
  }
}

const appDataBase = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const snapflowUserDataDir = path.join(appDataBase, 'SnapFlow');
const legacyUserDataDir = path.join(appDataBase, 'SnagitStudio');

function migrateLegacyUserDataIfNeeded() {
  try {
    const markerPath = path.join(snapflowUserDataDir, '.migrated_from_legacy');
    if (fs.existsSync(markerPath)) return { migrated: false, reason: 'already-done' };
    if (!fs.existsSync(legacyUserDataDir)) return { migrated: false, reason: 'no-legacy-dir' };

    fs.mkdirSync(snapflowUserDataDir, { recursive: true });
    const itemsToMigrate = [
      'captures',
      'version_backups',
      'app_prefs.json',
      'widget_config.json',
      'shortcuts_config.json',
      'update_config.json',
      'post_update_notice.json',
      'memory_index.sqlite',
      'memory_index.sqlite-wal',
      'memory_index.sqlite-shm',
      'Local Storage'
    ];
    const copied = [];
    for (const item of itemsToMigrate) {
      const srcPath = path.join(legacyUserDataDir, item);
      const dstPath = path.join(snapflowUserDataDir, item);
      if (fs.existsSync(srcPath) && !fs.existsSync(dstPath)) {
        fs.cpSync(srcPath, dstPath, { recursive: true, force: false, errorOnExist: false });
        copied.push(item);
      }
    }
    fs.writeFileSync(markerPath, JSON.stringify({ migratedAt: new Date().toISOString(), copied }, null, 2), 'utf8');
    return { migrated: true, copied };
  } catch (err) {
    return { migrated: false, error: err && err.message ? err.message : String(err) };
  }
}

const legacyMigrationResult = migrateLegacyUserDataIfNeeded();
app.setName('SnapFlow');
app.setPath('userData', snapflowUserDataDir);

const debugLogPath = path.join(snapflowUserDataDir, 'debug.log');
function debugLog(...args) {
  try {
    const dir = path.dirname(debugLogPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const line = `[${new Date().toISOString()}] ${args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')}\n`;
    fs.appendFileSync(debugLogPath, line);
  } catch (e) { }
  console.log(...args);
}

debugLog('SnapFlow initializing... argv:', process.argv, 'userData:', snapflowUserDataDir, 'migration:', legacyMigrationResult);

// Robust cross-version image clipboard writer (Electron 45+ W3C ClipboardItem & legacy fallback)
async function writeImageToClipboard(dataUrl) {
  try {
    if (!dataUrl) return { success: false, error: 'No data URL provided' };
    const base64Data = dataUrl.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');

    const ItemClass = (typeof ClipboardItem !== 'undefined') ? ClipboardItem : (require('electron').ClipboardItem || globalThis.ClipboardItem);

    if (ItemClass && clipboard && typeof clipboard.write === 'function') {
      const blob = new Blob([buffer], { type: 'image/png' });
      const item = new ItemClass({
        'image/png': blob,
        'text/html': `<img src="${dataUrl}">`
      });
      await clipboard.write([item]);
      return { success: true };
    }

    if (clipboard && typeof clipboard.writeImage === 'function') {
      const img = nativeImage.createFromDataURL(dataUrl);
      clipboard.writeImage(img);
      return { success: true };
    }

    return { success: false, error: 'Clipboard API not available' };
  } catch (error) {
    console.error('Failed to copy image to clipboard:', error);
    return { success: false, error: error.message };
  }
}

// Keep Node event loop active during startup until window is ready
const keepAliveTimer = setInterval(() => { }, 10000);

process.on('exit', (code) => {
  debugLog('process exit event, code:', code);
});
app.on('quit', (event, exitCode) => {
  debugLog('app quit event, exitCode:', exitCode);
});
process.on('uncaughtException', (err) => {
  debugLog('CRITICAL UncaughtException:', err.stack || err);
});
process.on('unhandledRejection', (reason) => {
  debugLog('CRITICAL UnhandledRejection:', reason);
});

let mainWindow = null;
const snipperWindows = new Map(); // displayId -> BrowserWindow
const snipDataBySenderId = new Map(); // webContents.id -> per-display snipData
let snipSessionDisplays = []; // Active displays snapshot for seamless cross-monitor stitching
let crossDragState = { active: false, startX: 0, startY: 0, curX: 0, curY: 0, timer: null };
let activeLiveSnipWin = null;
let isClosingSnippers = false;
let widgetWindow = null;
let recorderHudWindow = null;
let tray = null;
let isQuitting = false;
let isLiveScrollActive = false;
let wasMainVisibleBeforeSnip = false;

function stopCrossDragTimer() {
  if (crossDragState.timer) {
    clearInterval(crossDragState.timer);
    crossDragState.timer = null;
  }
  crossDragState.active = false;
}

function broadcastCrossDrag(payload) {
  for (const win of snipperWindows.values()) {
    if (win && !win.isDestroyed()) {
      try { win.webContents.send('cross-drag-update', payload); } catch (_) { }
    }
  }
}

function hasActiveSnipper() {
  for (const win of snipperWindows.values()) {
    if (win && !win.isDestroyed()) return true;
  }
  return false;
}

function closeAllSnipperWindows(exceptWin = null) {
  stopCrossDragTimer();
  isClosingSnippers = true;
  try {
    for (const [dispId, win] of Array.from(snipperWindows.entries())) {
      if (exceptWin && win === exceptWin) continue;
      if (win && !win.isDestroyed()) {
        try { snipDataBySenderId.delete(win.webContents.id); } catch (_) { }
        try { win.destroy(); } catch (_) { }
      }
      snipperWindows.delete(dispId);
    }
    if (!exceptWin) {
      snipDataBySenderId.clear();
      snipSessionDisplays = [];
      activeLiveSnipWin = null;
    }
  } finally {
    isClosingSnippers = false;
  }
}
const isHiddenLaunch = process.argv.includes('--hidden');
const isPostUpdateArg = process.argv.includes('--post-update');
let pendingPostUpdateNotice = null;
let shouldForceForegroundOnLoad = false;

function getPostUpdateNoticeFilePath() {
  return path.join(app.getPath('userData'), 'post_update_notice.json');
}

function writePostUpdateNoticeMarker(info) {
  try {
    const noticePath = getPostUpdateNoticeFilePath();
    fs.mkdirSync(path.dirname(noticePath), { recursive: true });
    fs.writeFileSync(noticePath, JSON.stringify({
      fromVersion: String(info.fromVersion || '').replace(/^v/i, ''),
      toVersion: String(info.toVersion || '').replace(/^v/i, ''),
      action: info.action === 'rollback' ? 'rollback' : 'update',
      timestamp: Date.now()
    }, null, 2), 'utf8');
  } catch (err) {
    debugLog('writePostUpdateNoticeMarker warning:', err);
  }
}

function detectPostUpdateLaunch() {
  let detected = null;
  let currentVersion = '';
  try {
    currentVersion = String(readLocalVersionInfo().version || app.getVersion() || '1.0.0').replace(/^v/i, '');
  } catch (_) {
    currentVersion = String(app.getVersion() || '1.0.0').replace(/^v/i, '');
  }

  // 1. Explicit marker written by v1.2.11+ right before relaunching
  const noticePath = getPostUpdateNoticeFilePath();
  try {
    if (fs.existsSync(noticePath)) {
      const raw = fs.readFileSync(noticePath, 'utf8').replace(/^\uFEFF/, '');
      try { fs.unlinkSync(noticePath); } catch (_) { }
      const parsed = JSON.parse(raw);
      if (parsed && (!parsed.timestamp || (Date.now() - Number(parsed.timestamp) < 5 * 60 * 1000))) {
        detected = {
          fromVersion: String(parsed.fromVersion || '').replace(/^v/i, ''),
          toVersion: currentVersion,
          action: parsed.action === 'rollback' ? 'rollback' : 'update',
          timestamp: Number(parsed.timestamp) || Date.now()
        };
      }
    }
  } catch (err) {
    debugLog('detectPostUpdateLaunch marker read warning:', err);
  }

  const prefs = readAppPrefs();
  const prevLaunchedVer = String(prefs.lastLaunchedVersion || '').replace(/^v/i, '');

  // 2. CLI flag fallback (--post-update)
  if (!detected && isPostUpdateArg) {
    detected = {
      fromVersion: prevLaunchedVer,
      toVersion: currentVersion,
      action: (prevLaunchedVer && compareSemver(currentVersion, prevLaunchedVer) < 0) ? 'rollback' : 'update',
      timestamp: Date.now()
    };
  }

  // 3. Version change compared to lastLaunchedVersion (handles upgrades from any prior version!)
  if (!detected && prevLaunchedVer && prevLaunchedVer !== currentVersion) {
    detected = {
      fromVersion: prevLaunchedVer,
      toVersion: currentVersion,
      action: compareSemver(currentVersion, prevLaunchedVer) < 0 ? 'rollback' : 'update',
      timestamp: Date.now()
    };
  }

  // 4. Retroactive first-upgrade detection (upgrading from <= v1.2.10 which backed up right before relaunch)
  if (!detected && !prevLaunchedVer) {
    try {
      const backupsDir = path.join(app.getPath('userData'), 'version_backups');
      if (fs.existsSync(backupsDir)) {
        const entries = fs.readdirSync(backupsDir, { withFileTypes: true });
        let newestBackup = null;
        const now = Date.now();
        for (const ent of entries) {
          if (!ent.isDirectory()) continue;
          const ver = ent.name.replace(/^v/i, '');
          if (!ver || ver === currentVersion) continue;
          const mainFile = path.join(backupsDir, ent.name, 'main.js');
          if (!fs.existsSync(mainFile)) continue;
          const st = fs.statSync(mainFile);
          if (now - st.mtimeMs < 180000) {
            if (!newestBackup || st.mtimeMs > newestBackup.mtimeMs) {
              newestBackup = { ver, mtimeMs: st.mtimeMs };
            }
          }
        }
        if (newestBackup) {
          detected = {
            fromVersion: newestBackup.ver,
            toVersion: currentVersion,
            action: compareSemver(currentVersion, newestBackup.ver) < 0 ? 'rollback' : 'update',
            timestamp: Date.now()
          };
        }
      }
    } catch (err) {
      debugLog('detectPostUpdateLaunch backup scan warning:', err);
    }
  }

  writeAppPrefs({ lastLaunchedVersion: currentVersion });
  pendingPostUpdateNotice = detected;
  shouldForceForegroundOnLoad = !!detected;
  if (detected) {
    debugLog('Post-update launch detected! Forcing Editor foreground + Popup:', detected);
  }
  return detected;
}

function relaunchAfterUpdate(info) {
  writePostUpdateNoticeMarker(info || {});
  isQuitting = true;
  stopWinScrollHelper();
  try { app.releaseSingleInstanceLock(); } catch (_) { }
  const cleanArgs = process.argv.slice(1).filter((a) => a !== '--hidden' && a !== '--post-update');
  cleanArgs.push('--post-update');
  debugLog('Relaunching SnapFlow after update with args:', cleanArgs);
  app.relaunch({ args: cleanArgs });
  app.exit(0);
}

// SnapFlow OneClick Floating Edge Widget Configuration ("แถบเมนูด่วน Quick Bar")
const widgetConfigFile = path.join(app.getPath('userData'), 'widget_config.json');
const DEFAULT_WIDGET_CONFIG = {
  enabled: true,
  edge: 'top', // 'top' | 'right' | 'left'
  offsetRatio: 0.68,
  displayId: null
};

function readWidgetConfig() {
  try {
    if (fs.existsSync(widgetConfigFile)) {
      const raw = fs.readFileSync(widgetConfigFile, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      return {
        enabled: parsed.enabled !== undefined ? !!parsed.enabled : true,
        edge: ['top', 'right', 'left'].includes(parsed.edge) ? parsed.edge : 'top',
        offsetRatio: typeof parsed.offsetRatio === 'number' ? Math.max(0.0, Math.min(1.0, parsed.offsetRatio)) : 0.68,
        displayId: parsed.displayId !== undefined ? parsed.displayId : null
      };
    }
  } catch (err) {
    debugLog('Error reading widget config:', err);
  }
  return { ...DEFAULT_WIDGET_CONFIG };
}

function writeWidgetConfig(cfg) {
  try {
    const clean = {
      enabled: cfg.enabled !== undefined ? !!cfg.enabled : true,
      edge: ['top', 'right', 'left'].includes(cfg.edge) ? cfg.edge : 'top',
      offsetRatio: typeof cfg.offsetRatio === 'number' ? Math.max(0.0, Math.min(1.0, cfg.offsetRatio)) : 0.68,
      displayId: cfg.displayId !== undefined ? cfg.displayId : null
    };
    fs.writeFileSync(widgetConfigFile, JSON.stringify(clean, null, 2), 'utf8');
    return clean;
  } catch (err) {
    debugLog('Error writing widget config:', err);
    return cfg;
  }
}

// Persistent Windows Native MouseWheel / Scroll Simulator (C# P/Invoke via single warm PowerShell worker)
let scrollHelperProc = null;
let scrollHelperReady = false;
let scrollHelperQueue = [];

function ensureWinScrollHelper() {
  if (process.platform !== 'win32') return Promise.resolve(false);
  if (scrollHelperProc && scrollHelperReady) return Promise.resolve(true);

  return new Promise((resolve) => {
    if (scrollHelperProc) {
      const check = setInterval(() => {
        if (scrollHelperReady) {
          clearInterval(check);
          resolve(true);
        }
      }, 30);
      setTimeout(() => {
        clearInterval(check);
        resolve(scrollHelperReady);
      }, 2500);
      return;
    }

    const psScript = `
$code = @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Threading;
using System.Runtime.InteropServices;
public class WinScroll {
  public delegate bool EnumWinProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT Point);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWinProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hWndParent, EnumWinProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsHungAppWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  private static string EscJson(string s) {
    if (string.IsNullOrEmpty(s)) return "";
    return s.Replace("\\\\", "\\\\\\\\").Replace("\\\"", "\\\\\\\"").Replace("\\r", " ").Replace("\\n", " ").Replace("\\t", " ");
  }

  public static string ListVisibleRegions(int excludePid) {
    var sb = new StringBuilder("[");
    bool firstWin = true;
    int winCount = 0;
    EnumWindows((hWnd, lParam) => {
      if (winCount >= 20) return false;
      if (!IsWindowVisible(hWnd) || IsIconic(hWnd) || IsHungAppWindow(hWnd)) return true;
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      if (pid == (uint)excludePid) return true;

      int cloaked = 0;
      try { DwmGetWindowAttribute(hWnd, 14, out cloaked, Marshal.SizeOf(typeof(int))); } catch {}
      if (cloaked != 0) return true;

      var clsSb = new StringBuilder(128);
      GetClassName(hWnd, clsSb, 128);
      string cls = clsSb.ToString();
      if (cls == "Progman" || cls == "WorkerW" || cls == "Windows.UI.Core.CoreWindow" || cls == "Shell_SecondaryTrayWnd") return true;

      RECT rc;
      int dwmRes = -1;
      try { dwmRes = DwmGetWindowAttribute(hWnd, 9, out rc, Marshal.SizeOf(typeof(RECT))); } catch { rc = new RECT(); }
      if (dwmRes != 0) {
        if (!GetWindowRect(hWnd, out rc)) return true;
      }
      int w = rc.Right - rc.Left;
      int h = rc.Bottom - rc.Top;
      if (w < 60 || h < 36) return true;

      var titleSb = new StringBuilder(160);
      GetWindowText(hWnd, titleSb, 160);
      string title = titleSb.ToString().Trim();
      if (cls == "Shell_TrayWnd") title = "Windows Taskbar";
      if (string.IsNullOrEmpty(title) && cls != "Shell_TrayWnd") return true;

      if (!firstWin) sb.Append(",");
      firstWin = false;
      winCount++;
      sb.Append("{\\\"t\\\":\\\"").Append(EscJson(title)).Append("\\\",\\\"x\\\":").Append(rc.Left)
        .Append(",\\\"y\\\":").Append(rc.Top).Append(",\\\"w\\\":").Append(w).Append(",\\\"h\\\":").Append(h)
        .Append(",\\\"c\\\":[");

      // Collect visible sub-panes/panels inside the top 8 windows (fast < 5ms)
      bool firstChild = true;
      int childCount = 0;
      if (winCount <= 8 && cls != "Shell_TrayWnd") {
        EnumChildWindows(hWnd, (ch, lp) => {
          if (childCount >= 20) return false;
          if (!IsWindowVisible(ch)) return true;
          RECT crc;
          if (!GetWindowRect(ch, out crc)) return true;
          int cl = Math.Max(rc.Left, crc.Left);
          int ct = Math.Max(rc.Top, crc.Top);
          int cr = Math.Min(rc.Right, crc.Right);
          int cb = Math.Min(rc.Bottom, crc.Bottom);
          int cw = cr - cl;
          int chh = cb - ct;
          if (cw < 80 || chh < 36) return true;
          // Skip child rects identical to the parent window itself
          if (Math.Abs(cw - w) < 12 && Math.Abs(chh - h) < 12) return true;
          if (!firstChild) sb.Append(",");
          firstChild = false;
          childCount++;
          sb.Append("{\\\"x\\\":").Append(cl).Append(",\\\"y\\\":").Append(ct)
            .Append(",\\\"w\\\":").Append(cw).Append(",\\\"h\\\":").Append(chh).Append("}");
          return true;
        }, IntPtr.Zero);
      }
      sb.Append("]}");
      return true;
    }, IntPtr.Zero);
    sb.Append("]");
    return sb.ToString();
  }

  public const uint MOUSEEVENTF_WHEEL = 0x0800;
  public const uint MOUSEEVENTF_HWHEEL = 0x01000;
  public const uint KEYEVENTF_KEYUP = 0x0002;
  public const byte VK_SHIFT = 0x10;
  public const byte VK_NEXT = 0x22;
  public const byte VK_RIGHT = 0x27;
  public const byte VK_DOWN = 0x28;

  private static Timer autoTimer = null;
  private static int activeMode = 0; // 0=off, 1=V_wheel, 2=V_key, 3=H_wheel, 4=H_shiftwheel, 5=H_key
  private static int tickDelta = -40;

  public static void FocusAt(int x, int y) {
    SetCursorPos(x, y);
    POINT pt = new POINT { X = x, Y = y };
    IntPtr hWnd = WindowFromPoint(pt);
    if (hWnd != IntPtr.Zero) SetForegroundWindow(hWnd);
  }

  private static void OnSmoothTick(object state) {
    int m = activeMode;
    if (m == 0) return;
    try {
      if (m == 1) {
        mouse_event(MOUSEEVENTF_WHEEL, 0, 0, tickDelta, UIntPtr.Zero);
      } else if (m == 2) {
        keybd_event(VK_DOWN, 0, 0, UIntPtr.Zero);
        keybd_event(VK_DOWN, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
      } else if (m == 3) {
        mouse_event(MOUSEEVENTF_HWHEEL, 0, 0, Math.Abs(tickDelta), UIntPtr.Zero);
      } else if (m == 4) {
        keybd_event(VK_SHIFT, 0, 0, UIntPtr.Zero);
        mouse_event(MOUSEEVENTF_WHEEL, 0, 0, -Math.Abs(tickDelta), UIntPtr.Zero);
        keybd_event(VK_SHIFT, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
      } else if (m == 5) {
        keybd_event(VK_RIGHT, 0, 0, UIntPtr.Zero);
        keybd_event(VK_RIGHT, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
      }
    } catch {}
  }

  public static void StartContinuous(int mode, int x, int y, int delta, int intervalMs, bool refocus) {
    StopContinuous();
    if (refocus) {
      FocusAt(x, y);
    }
    tickDelta = delta;
    activeMode = mode;
    autoTimer = new Timer(OnSmoothTick, null, 35, intervalMs);
  }

  public static void StopContinuous() {
    activeMode = 0;
    if (autoTimer != null) {
      autoTimer.Dispose();
      autoTimer = null;
    }
  }

  public static void ScrollV(int x, int y, int delta) {
    SetCursorPos(x, y);
    mouse_event(MOUSEEVENTF_WHEEL, 0, 0, delta, UIntPtr.Zero);
  }

  public static void ScrollH(int x, int y, int delta) {
    SetCursorPos(x, y);
    mouse_event(MOUSEEVENTF_HWHEEL, 0, 0, delta, UIntPtr.Zero);
  }

  public static void ShiftWheel(int x, int y, int delta) {
    SetCursorPos(x, y);
    keybd_event(VK_SHIFT, 0, 0, UIntPtr.Zero);
    mouse_event(MOUSEEVENTF_WHEEL, 0, 0, delta, UIntPtr.Zero);
    keybd_event(VK_SHIFT, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
  }

  public static void TapKey(byte vk, int count) {
    for (int i = 0; i < count; i++) {
      keybd_event(vk, 0, 0, UIntPtr.Zero);
      keybd_event(vk, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
    }
  }
}
"@
Add-Type -TypeDefinition $code -ErrorAction SilentlyContinue
[WinScroll]::SetProcessDPIAware() | Out-Null
Write-Output "READY"
[Console]::Out.Flush()
while (($line = [Console]::In.ReadLine()) -ne $null) {
  $parts = $line.Split(' ')
  $cmd = $parts[0]
  try {
    if ($cmd -eq 'FOCUS') {
      [WinScroll]::FocusAt([int]$parts[1], [int]$parts[2])
    } elseif ($cmd -eq 'START_AUTO') {
      [WinScroll]::StartContinuous([int]$parts[1], [int]$parts[2], [int]$parts[3], [int]$parts[4], [int]$parts[5], ([int]$parts[6] -eq 1))
    } elseif ($cmd -eq 'STOP_AUTO') {
      [WinScroll]::StopContinuous()
    } elseif ($cmd -eq 'SCROLL_V') {
      [WinScroll]::ScrollV([int]$parts[1], [int]$parts[2], [int]$parts[3])
    } elseif ($cmd -eq 'SCROLL_H') {
      [WinScroll]::ScrollH([int]$parts[1], [int]$parts[2], [int]$parts[3])
    } elseif ($cmd -eq 'SHIFT_WHEEL') {
      [WinScroll]::ShiftWheel([int]$parts[1], [int]$parts[2], [int]$parts[3])
    } elseif ($cmd -eq 'KEY_RIGHT') {
      [WinScroll]::TapKey([WinScroll]::VK_RIGHT, [int]$parts[1])
    } elseif ($cmd -eq 'KEY_DOWN') {
      [WinScroll]::TapKey([WinScroll]::VK_DOWN, [int]$parts[1])
    } elseif ($cmd -eq 'WINDOWS') {
      [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
      $json = [WinScroll]::ListVisibleRegions([int]$parts[1])
      Write-Output ("DATA " + $json)
    } elseif ($cmd -eq 'QUIT') {
      [WinScroll]::StopContinuous()
      break
    }
  } catch {}
  Write-Output "OK"
  [Console]::Out.Flush()
}
`;

    try {
      scrollHelperProc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore']
      });

      let buf = '';
      let pendingData = null;
      scrollHelperProc.stdout.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        const lines = buf.split(/\r?\n/);
        buf = lines.pop();
        for (const l of lines) {
          const trimmed = l.trim();
          if (trimmed === 'READY') {
            scrollHelperReady = true;
            resolve(true);
          } else if (trimmed.startsWith('DATA ')) {
            pendingData = trimmed.slice(5);
          } else if (trimmed === 'OK') {
            const dataOut = pendingData;
            pendingData = null;
            const cb = scrollHelperQueue.shift();
            if (cb) cb(dataOut !== null ? { ok: true, data: dataOut } : true);
          }
        }
      });

      scrollHelperProc.on('exit', () => {
        scrollHelperProc = null;
        scrollHelperReady = false;
        while (scrollHelperQueue.length > 0) {
          const cb = scrollHelperQueue.shift();
          if (cb) cb(false);
        }
      });

      setTimeout(() => resolve(scrollHelperReady), 2500);
    } catch (err) {
      debugLog('Failed to spawn WinScroll helper:', err);
      resolve(false);
    }
  });
}

async function execWinScrollCommand(cmdLine, timeoutMs = 600) {
  const ok = await ensureWinScrollHelper();
  if (!ok || !scrollHelperProc || !scrollHelperProc.stdin.writable) return false;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    scrollHelperQueue.push((res) => {
      clearTimeout(timer);
      resolve(res);
    });
    try {
      scrollHelperProc.stdin.write(cmdLine + '\n');
    } catch (e) {
      clearTimeout(timer);
      resolve(false);
    }
  });
}

function stopWinScrollHelper() {
  if (scrollHelperProc) {
    try {
      scrollHelperProc.stdin.write('QUIT\n');
      scrollHelperProc.kill();
    } catch (_) { }
    scrollHelperProc = null;
    scrollHelperReady = false;
  }
}

// Persistent captures library directory in AppData
const capturesDir = path.join(app.getPath('userData'), 'captures');
const metadataFile = path.join(capturesDir, 'metadata.json');

function ensureCapturesDir() {
  if (!fs.existsSync(capturesDir)) {
    fs.mkdirSync(capturesDir, { recursive: true });
  }
  if (!fs.existsSync(metadataFile)) {
    fs.writeFileSync(metadataFile, '[]', 'utf8');
  }
}

function readCapturesMetadata() {
  try {
    ensureCapturesDir();
    const data = fs.readFileSync(metadataFile, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(data);
  } catch (err) {
    debugLog('Error reading metadata:', err);
    return [];
  }
}

function writeCapturesMetadata(list) {
  try {
    ensureCapturesDir();
    fs.writeFileSync(metadataFile, JSON.stringify(list, null, 2), 'utf8');
  } catch (err) {
    debugLog('Error writing metadata:', err);
  }
}

// Configurable Hotkeys Storage
const shortcutsConfigFile = path.join(app.getPath('userData'), 'shortcuts_config.json');
const DEFAULT_SHORTCUTS = {
  capture: 'CommandOrControl+Q',
  captureScreen: 'CommandOrControl+Q',
  toggleWindow: 'CommandOrControl+Shift+S',
  openCombiner: 'CommandOrControl+Shift+M'
};

function readShortcutsConfig() {
  try {
    if (fs.existsSync(shortcutsConfigFile)) {
      const data = fs.readFileSync(shortcutsConfigFile, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(data);
      const cap = parsed.capture || parsed.captureScreen || DEFAULT_SHORTCUTS.capture;
      const tog = parsed.toggleWindow || DEFAULT_SHORTCUTS.toggleWindow;
      const comb = parsed.openCombiner || DEFAULT_SHORTCUTS.openCombiner;
      return {
        capture: cap,
        captureScreen: cap,
        toggleWindow: tog,
        openCombiner: comb
      };
    }
  } catch (err) {
    debugLog('Error reading shortcuts config:', err);
  }
  return { ...DEFAULT_SHORTCUTS };
}

function writeShortcutsConfig(cfg) {
  try {
    const cap = cfg.capture || cfg.captureScreen || DEFAULT_SHORTCUTS.capture;
    const clean = {
      capture: cap,
      captureScreen: cap,
      toggleWindow: cfg.toggleWindow || DEFAULT_SHORTCUTS.toggleWindow,
      openCombiner: cfg.openCombiner || DEFAULT_SHORTCUTS.openCombiner
    };
    fs.writeFileSync(shortcutsConfigFile, JSON.stringify(clean, null, 2), 'utf8');
  } catch (err) {
    debugLog('Error writing shortcuts config:', err);
  }
}

// Single instance lock to prevent duplicate apps
const gotTheLock = app.requestSingleInstanceLock();
debugLog('requestSingleInstanceLock result:', gotTheLock, 'process.argv:', process.argv);
if (!gotTheLock) {
  debugLog('Did not get single instance lock, quitting this duplicate instance');
  app.quit();
  process.exit(0);
} else {
  app.on('second-instance', (event, argv) => {
    debugLog('second-instance event received with argv:', argv);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.setAlwaysOnTop(true);
      mainWindow.focus();
      mainWindow.setAlwaysOnTop(false);
    } else {
      createWindow(false);
    }
  });
}

function createWindow(initiallyHidden = false) {
  debugLog('createWindow called, initiallyHidden:', initiallyHidden);
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1000,
    minHeight: 650,
    title: 'SnapFlow - Screen Capture & Annotator',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    backgroundColor: '#FFFFFF',
    frame: false, // Sleek frameless design
    titleBarStyle: 'hidden',
    show: !initiallyHidden,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  hardenWebContents(mainWindow.webContents);
  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));

function showMainWindowMaximized(forceForeground = false) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isMaximized()) mainWindow.maximize();
  if (forceForeground) {
    try { mainWindow.setAlwaysOnTop(true); } catch (_) { }
  }
  mainWindow.show();
  mainWindow.focus();
  try { mainWindow.moveTop(); } catch (_) { }
  if (forceForeground) {
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        try { mainWindow.setAlwaysOnTop(false); } catch (_) { }
      }
    }, 400);
  }
}

  mainWindow.once('ready-to-show', () => {
    debugLog('mainWindow ready-to-show event fired');
    if (!initiallyHidden) {
      showMainWindowMaximized(shouldForceForegroundOnLoad);
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    debugLog('mainWindow finished loading HTML');
    if (!initiallyHidden) {
      const forceFg = shouldForceForegroundOnLoad;
      shouldForceForegroundOnLoad = false;
      showMainWindowMaximized(forceFg);
    }
  });

  mainWindow.webContents.on('did-fail-load', (e, code, desc) => {
    debugLog('mainWindow did-fail-load:', code, desc);
  });

  mainWindow.webContents.on('render-process-gone', (event, details) => {
    debugLog('mainWindow render-process-gone:', details);
  });

  mainWindow.on('close', (event) => {
    debugLog('mainWindow close event, isQuitting:', isQuitting);
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    debugLog('mainWindow closed');
    mainWindow = null;
  });
}

function formatAcceleratorForMenu(accelerator) {
  if (!accelerator) return '';
  return accelerator
    .replace(/CommandOrControl|Control/g, 'Ctrl')
    .replace(/\+/g, '+');
}

// Create / Manage SnapFlow Floating Quick Bar (Multi-Monitor & Full-Edge Sliding)
const WIDGET_WIN_W = 380;
const WIDGET_WIN_H = 540;

function getWidgetDisplay(cfg) {
  const all = screen.getAllDisplays();
  if (cfg && cfg.displayId !== null && cfg.displayId !== undefined) {
    const found = all.find((d) => String(d.id) === String(cfg.displayId));
    if (found) return found;
  }
  return screen.getPrimaryDisplay();
}

function computeWidgetWindowBounds(cfg) {
  const disp = getWidgetDisplay(cfg);
  const b = disp.bounds;
  const work = disp.workArea;
  const ratio = typeof cfg.offsetRatio === 'number' ? Math.max(0.0, Math.min(1.0, cfg.offsetRatio)) : 0.68;
  const TAB_H = 144;
  const TAB_W = 152;

  if (cfg.edge === 'right' || cfg.edge === 'left') {
    const x = cfg.edge === 'right' ? (b.x + b.width - WIDGET_WIN_W) : b.x;
    const anchorBottom = ratio > 0.55;
    // Allow the visible 144px tab to travel ALL the way from top edge (ratio=0) to bottom edge (ratio=1)!
    const tabTop = work.y + Math.round(Math.max(0, work.height - TAB_H) * ratio);
    let y;
    if (anchorBottom) {
      // Tab sits at bottom of the 540px window -> drawer opens upward cleanly!
      y = Math.round(tabTop + TAB_H - WIDGET_WIN_H);
      y = Math.max(work.y, Math.min(work.y + work.height - WIDGET_WIN_H, y));
    } else {
      // Tab sits at top of the 540px window -> drawer opens downward cleanly!
      y = Math.max(work.y, Math.min(work.y + work.height - WIDGET_WIN_H, tabTop));
    }
    return { x, y, width: WIDGET_WIN_W, height: WIDGET_WIN_H, anchorBottom };
  }

  // Default: 'top' — allow the visible 152px tab to travel ALL the way from far-left to far-right!
  const halfOverflow = Math.round((WIDGET_WIN_W - TAB_W) / 2);
  const minX = b.x - halfOverflow;
  const maxX = b.x + b.width - WIDGET_WIN_W + halfOverflow;
  const x = Math.round(minX + Math.max(0, maxX - minX) * ratio);
  const y = b.y;
  return { x, y, width: WIDGET_WIN_W, height: WIDGET_WIN_H, anchorBottom: false };
}

function createWidgetWindow() {
  const cfg = readWidgetConfig();
  if (!cfg.enabled) {
    if (widgetWindow) {
      widgetWindow.destroy();
      widgetWindow = null;
    }
    return;
  }

  if (widgetWindow && !widgetWindow.isDestroyed()) {
    const wb = computeWidgetWindowBounds(cfg);
    widgetWindow.setBounds(wb);
    widgetWindow.showInactive();
    return;
  }

  const wb = computeWidgetWindowBounds(cfg);
  widgetWindow = new BrowserWindow({
    x: wb.x,
    y: wb.y,
    width: wb.width,
    height: wb.height,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    hasShadow: false,
    focusable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  hardenWebContents(widgetWindow.webContents);

  try {
    widgetWindow.setContentProtection(true);
    widgetWindow.setAlwaysOnTop(true, 'pop-up-menu');
    widgetWindow.setIgnoreMouseEvents(true, { forward: true });
  } catch (e) {
    debugLog('Widget window setup warning:', e);
  }

  widgetWindow.loadFile(path.join(__dirname, 'src', 'widget.html'));

  widgetWindow.once('ready-to-show', () => {
    if (widgetWindow && !widgetWindow.isDestroyed() && readWidgetConfig().enabled && !hasActiveSnipper()) {
      const c = readWidgetConfig();
      const boundsWithAnchor = computeWidgetWindowBounds(c);
      widgetWindow.setBounds({ x: boundsWithAnchor.x, y: boundsWithAnchor.y, width: boundsWithAnchor.width, height: boundsWithAnchor.height });
      widgetWindow.showInactive();
      widgetWindow.webContents.send('widget-edge-changed', { ...c, anchorBottom: !!boundsWithAnchor.anchorBottom });
    }
  });

  widgetWindow.on('closed', () => {
    widgetWindow = null;
  });
}

function setWidgetEnabledState(enabled) {
  const cfg = readWidgetConfig();
  cfg.enabled = !!enabled;
  writeWidgetConfig(cfg);

  if (cfg.enabled) {
    createWidgetWindow();
  } else if (widgetWindow && !widgetWindow.isDestroyed()) {
    widgetWindow.destroy();
    widgetWindow = null;
  }

  updateTrayMenu();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('widget-status-changed', cfg.enabled);
  }
  return cfg;
}

// System Tray (Bilingual TH / EN)
function updateTrayMenu() {
  if (!tray) return;
  const isAutoStart = app.getLoginItemSettings().openAtLogin;
  const widgetCfg = readWidgetConfig();
  const config = readShortcutsConfig();
  const lang = readAppLanguage();
  const isEn = lang === 'en';
  const cap = formatAcceleratorForMenu(config.capture || config.captureScreen || 'CommandOrControl+Q');
  const tog = formatAcceleratorForMenu(config.toggleWindow || 'CommandOrControl+Shift+S');
  const comb = formatAcceleratorForMenu(config.openCombiner || 'CommandOrControl+Shift+M');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: isEn ? `📷 All-in-One Capture (${cap})` : `📷 แคปหน้าจอ All-in-One (${cap})`,
      click: () => startDesktopSnipFlow('all-in-one')
    },
    {
      label: isEn ? '↔️ Panoramic Scroll & Merge' : '↔️ แคปเลื่อนเมาส์ & Merge อัตโนมัติ (Panoramic)',
      click: () => startDesktopSnipFlow('panoramic')
    },
    {
      label: isEn ? '⬇️ Auto-Scroll Down' : '⬇️ แคปเลื่อนลงอัตโนมัติ (Scroll Down)',
      click: () => startDesktopSnipFlow('scroll-down')
    },
    {
      label: isEn ? '➡️ Auto-Scroll Right' : '➡️ แคปเลื่อนขวาอัตโนมัติ (Scroll Right)',
      click: () => startDesktopSnipFlow('scroll-right')
    },
    { type: 'separator' },
    {
      label: isEn ? `🖼️ Open SnapFlow Editor (${tog})` : `🖼️ เปิด SnapFlow Editor (${tog})`,
      click: () => {
        toggleMainWindow();
      }
    },
    {
      label: isEn ? `🧩 Combine Images (${comb})` : `🧩 รวมภาพหลายรูป (${comb})`,
      click: () => {
        if (!mainWindow) {
          createWindow();
        } else {
          mainWindow.show();
          mainWindow.focus();
        }
        if (mainWindow && mainWindow.webContents) {
          mainWindow.webContents.send('open-combiner');
        }
      }
    },
    { type: 'separator' },
    {
      label: isEn ? '📌 Show Floating Quick Bar' : '📌 แสดงแถบเมนูด่วนขอบจอ (Quick Bar)',
      type: 'checkbox',
      checked: widgetCfg.enabled,
      click: (item) => {
        setWidgetEnabledState(item.checked);
      }
    },
    {
      label: isEn ? '🚀 Start Automatically with Windows' : '🚀 รันอัตโนมัติเมื่อเปิดเครื่อง (Start with Windows)',
      type: 'checkbox',
      checked: isAutoStart,
      click: (item) => {
        app.setLoginItemSettings({
          openAtLogin: item.checked,
          openAsHidden: true,
          path: process.execPath,
          args: ['--hidden']
        });
        updateTrayMenu();
        if (mainWindow) {
          mainWindow.webContents.send('autostart-changed', item.checked);
        }
      }
    },
    { type: 'separator' },
    {
      label: isEn ? '❌ Quit SnapFlow' : '❌ ออกจากโปรแกรม (Quit)',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(contextMenu);
  tray.setToolTip(isEn ? `SnapFlow (${cap}: Capture | ${tog}: Open Editor)` : `SnapFlow (${cap}: แคปภาพ | ${tog}: เปิดโปรแกรม)`);
}

// System Tray
function createTray() {
  try {
    const iconPath = path.join(__dirname, 'assets', 'icon.png');
    const trayIcon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
    tray = new Tray(trayIcon);
    tray.setToolTip('SnapFlow (Ctrl+Q: แคปภาพ | Ctrl+Shift+S: เปิดโปรแกรม)');

    updateTrayMenu();

    tray.on('double-click', () => {
      if (mainWindow) {
        if (!mainWindow.isVisible()) mainWindow.show();
        mainWindow.focus();
      } else {
        createWindow();
      }
    });
  } catch (err) {
    console.error('Tray creation error:', err);
  }
}

// Global Shortcuts (Ctrl+Q to snip, Ctrl+Shift+S / Ctrl+Alt+S to open/toggle editor)
function toggleMainWindow() {
  if (!mainWindow) {
    createWindow();
  } else {
    if (mainWindow.isVisible()) {
      if (mainWindow.isFocused()) {
        mainWindow.hide();
      } else {
        if (mainWindow.isMinimized()) mainWindow.restore();
        if (!mainWindow.isMaximized()) mainWindow.maximize();
        mainWindow.show();
        mainWindow.focus();
      }
    } else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isMaximized()) mainWindow.maximize();
      mainWindow.show();
      mainWindow.focus();
    }
  }
}

function registerGlobalShortcuts() {
  const result = { capture: false, toggle: false, combiner: false };
  try {
    globalShortcut.unregisterAll();
    const config = readShortcutsConfig();
    const captureKey = config.capture || config.captureScreen || DEFAULT_SHORTCUTS.capture;
    const toggleKey = config.toggleWindow || DEFAULT_SHORTCUTS.toggleWindow;
    const combinerKey = config.openCombiner || DEFAULT_SHORTCUTS.openCombiner;

    // 1. Capture screen shortcut
    if (captureKey) {
      try {
        result.capture = globalShortcut.register(captureKey, () => {
          startDesktopSnipFlow();
        });
        if (!result.capture) {
          console.warn('globalShortcut.register failed for capture shortcut:', captureKey);
        } else {
          debugLog('Registered global capture shortcut:', captureKey);
        }
      } catch (e) {
        console.warn('Could not register captureScreen shortcut:', captureKey, e);
      }
    }

    // Always register PrintScreen as a convenient fallback
    if (captureKey !== 'PrintScreen') {
      try {
        globalShortcut.register('PrintScreen', () => {
          startDesktopSnipFlow();
        });
      } catch (e) { }
    }

    // 2. Open / Toggle SnapFlow editor window
    if (toggleKey) {
      try {
        result.toggle = globalShortcut.register(toggleKey, () => {
          toggleMainWindow();
        });
        if (!result.toggle) {
          console.warn('globalShortcut.register failed for toggleWindow shortcut:', toggleKey);
        } else {
          debugLog('Registered global toggleWindow shortcut:', toggleKey);
        }
      } catch (e) {
        console.warn('Could not register toggleWindow shortcut:', toggleKey, e);
      }
    }

    // 3. Open Combiner window shortcut
    if (combinerKey) {
      try {
        result.combiner = globalShortcut.register(combinerKey, () => {
          if (!mainWindow) {
            createWindow();
          } else {
            mainWindow.show();
            mainWindow.focus();
            mainWindow.webContents.send('open-combiner');
          }
        });
        if (!result.combiner) {
          console.warn('globalShortcut.register failed for openCombiner shortcut:', combinerKey);
        } else {
          debugLog('Registered global openCombiner shortcut:', combinerKey);
        }
      } catch (e) {
        console.warn('Could not register openCombiner shortcut:', combinerKey, e);
      }
    }
  } catch (err) {
    console.error('Failed to register global shortcuts:', err);
  }
  return result;
}

// True Fullscreen Desktop Snip, Auto-Scroll & Panoramic Capture Flow
function restoreOverlayStateAfterSnip() {
  if (scrollHelperProc && scrollHelperReady) {
    execWinScrollCommand('STOP_AUTO').catch(() => {});
  }
  if (isLiveScrollActive) {
    isLiveScrollActive = false;
    registerGlobalShortcuts();
  }
  if (readWidgetConfig().enabled) {
    if (widgetWindow && !widgetWindow.isDestroyed()) {
      try {
        widgetWindow.setIgnoreMouseEvents(true, { forward: true });
        widgetWindow.showInactive();
      } catch (_) { }
    } else {
      createWidgetWindow();
    }
  }
}

// Helper: Detect the active display under the mouse cursor & capture its exact desktop source
async function captureDisplayUnderCursor() {
  const cursorPt = screen.getCursorScreenPoint();
  const targetDisplay = screen.getDisplayNearestPoint(cursorPt) || screen.getPrimaryDisplay();
  const allDisplays = screen.getAllDisplays();
  const scale = targetDisplay.scaleFactor || 1;
  const { width, height } = targetDisplay.bounds;

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: Math.round(width * scale),
      height: Math.round(height * scale)
    }
  });

  if (!sources || sources.length === 0) {
    return { targetDisplay, scale, source: null };
  }

  // 1. Exact display_id match (works across all Windows multi-monitor setups)
  let matched = sources.find((s) => String(s.display_id) === String(targetDisplay.id));
  // 2. Fallback: match by display index in getAllDisplays()
  if (!matched) {
    const dispIdx = allDisplays.findIndex((d) => d.id === targetDisplay.id);
    if (dispIdx >= 0 && sources[dispIdx]) {
      matched = sources[dispIdx];
    }
  }
  // 3. Final fallback
  if (!matched) matched = sources[0];

  debugLog('Active display capture:', {
    cursorPt,
    displayId: targetDisplay.id,
    bounds: targetDisplay.bounds,
    scale,
    matchedSourceId: matched ? matched.id : null,
    matchedDisplayId: matched ? matched.display_id : null,
    totalSources: sources.length
  });

  return { targetDisplay, scale, source: matched };
}

async function captureQuickFullscreenDirect() {
  try {
    if (widgetWindow && !widgetWindow.isDestroyed() && widgetWindow.isVisible()) {
      widgetWindow.hide();
    }
    if (mainWindow && mainWindow.isVisible()) {
      mainWindow.hide();
    }
    await new Promise((r) => setTimeout(r, 220));

    const { source } = await captureDisplayUnderCursor();

    restoreOverlayStateAfterSnip();

    if (source && !source.thumbnail.isEmpty()) {
      const dataUrl = source.thumbnail.toDataURL();
      await writeImageToClipboard(dataUrl);
      if (!mainWindow) {
        createWindow(false);
      } else {
        if (mainWindow.isMinimized()) mainWindow.restore();
        if (!mainWindow.isMaximized()) mainWindow.maximize();
        mainWindow.show();
        mainWindow.focus();
      }
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('snip-completed', dataUrl);
        }
      }, 150);
    }
  } catch (err) {
    restoreOverlayStateAfterSnip();
    debugLog('Quick fullscreen direct error:', err);
  }
}

// Helper: Capture ALL connected displays for seamless cross-monitor drag capture!
async function captureAllDisplaysSnapshot() {
  const cursorPt = screen.getCursorScreenPoint();
  const activeDisplay = screen.getDisplayNearestPoint(cursorPt) || screen.getPrimaryDisplay();
  const allDisplays = screen.getAllDisplays();

  const minX = Math.min(...allDisplays.map((d) => d.bounds.x));
  const minY = Math.min(...allDisplays.map((d) => d.bounds.y));
  const maxX = Math.max(...allDisplays.map((d) => d.bounds.x + d.bounds.width));
  const maxY = Math.max(...allDisplays.map((d) => d.bounds.y + d.bounds.height));
  const virtualBounds = {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY
  };

  const maxNatW = Math.max(...allDisplays.map((d) => Math.round(d.bounds.width * (d.scaleFactor || 1))));
  const maxNatH = Math.max(...allDisplays.map((d) => Math.round(d.bounds.height * (d.scaleFactor || 1))));

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: maxNatW, height: maxNatH }
  });

  if (!sources || sources.length === 0) {
    return { virtualBounds, activeDisplay, displays: [] };
  }

  const displays = allDisplays.map((disp, idx) => {
    let matched = sources.find((s) => String(s.display_id) === String(disp.id));
    if (!matched && sources[idx]) matched = sources[idx];
    if (!matched) matched = sources[0];
    return {
      id: disp.id,
      sourceId: matched ? matched.id : '',
      image: (matched && !matched.thumbnail.isEmpty()) ? matched.thumbnail.toDataURL() : '',
      bounds: disp.bounds,
      scale: disp.scaleFactor || 1,
      isActive: disp.id === activeDisplay.id
    };
  }).filter((d) => !!d.image);

  debugLog('Virtual multi-monitor capture:', {
    cursorPt,
    virtualBounds,
    activeDisplayId: activeDisplay.id,
    displayCount: displays.length
  });

  return { virtualBounds, activeDisplay, displays };
}

async function getAutoDetectWindowRegions(virtualBounds) {
  try {
    // Never stall Ctrl+Q waiting for cold C# compile: warm up in background and skip if not ready yet!
    if (!scrollHelperReady) {
      ensureWinScrollHelper().catch(() => {});
      return [];
    }
    const res = await execWinScrollCommand(`WINDOWS ${process.pid}`, 180);
    if (!res || typeof res !== 'object' || !res.data) return [];
    const rawList = JSON.parse(res.data);
    if (!Array.isArray(rawList)) return [];

    const toDip = (rect) => {
      try {
        if (typeof screen.screenToDipRect === 'function') {
          return screen.screenToDipRect(null, {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.max(1, Math.round(rect.w)),
            height: Math.max(1, Math.round(rect.h))
          });
        }
      } catch (_) { }
      return { x: rect.x, y: rect.y, width: rect.w, height: rect.h };
    };

    const clampToVirtual = (r) => {
      const left = Math.max(virtualBounds.x, r.x);
      const top = Math.max(virtualBounds.y, r.y);
      const right = Math.min(virtualBounds.x + virtualBounds.width, r.x + r.width);
      const bottom = Math.min(virtualBounds.y + virtualBounds.height, r.y + r.height);
      const width = right - left;
      const height = bottom - top;
      if (width < 40 || height < 24) return null;
      return { x: left, y: top, width, height };
    };

    const out = [];
    for (const item of rawList) {
      const dipWin = clampToVirtual(toDip(item));
      if (!dipWin) continue;
      const children = [];
      if (Array.isArray(item.c)) {
        for (const ch of item.c) {
          const dipCh = clampToVirtual(toDip(ch));
          if (dipCh) children.push(dipCh);
        }
      }
      out.push({
        title: String(item.t || ''),
        x: dipWin.x,
        y: dipWin.y,
        width: dipWin.width,
        height: dipWin.height,
        children
      });
    }
    return out;
  } catch (err) {
    debugLog('getAutoDetectWindowRegions warning:', err);
    return [];
  }
}

function filterRegionsForDisplay(regions, dispBounds) {
  if (!Array.isArray(regions) || !dispBounds) return [];
  const clamp = (r) => {
    const left = Math.max(dispBounds.x, r.x);
    const top = Math.max(dispBounds.y, r.y);
    const right = Math.min(dispBounds.x + dispBounds.width, r.x + r.width);
    const bottom = Math.min(dispBounds.y + dispBounds.height, r.y + r.height);
    const width = right - left;
    const height = bottom - top;
    if (width < 40 || height < 24) return null;
    return { x: left, y: top, width, height };
  };
  const out = [];
  for (const win of regions) {
    const wClamped = clamp(win);
    if (!wClamped) continue;
    const children = [];
    if (Array.isArray(win.children)) {
      for (const ch of win.children) {
        const cClamped = clamp(ch);
        if (cClamped) children.push(cClamped);
      }
    }
    out.push({ title: win.title || '', ...wClamped, children });
  }
  return out;
}

async function startDesktopSnipFlow(initialMode = 'all-in-one') {
  try {
    const t0 = Date.now();
    wasMainVisibleBeforeSnip = !!(mainWindow && mainWindow.isVisible());
    let hidSomething = false;
    if (widgetWindow && !widgetWindow.isDestroyed() && widgetWindow.isVisible()) {
      widgetWindow.hide();
      hidSomething = true;
    }
    if (mainWindow && mainWindow.isVisible()) {
      mainWindow.hide();
      hidSomething = true;
    }
    // Fast settle delay: 130ms if Editor was visible, only 30ms if already hidden!
    if (hidSomething) {
      await new Promise((r) => setTimeout(r, wasMainVisibleBeforeSnip ? 130 : 30));
    }

    // Capture ALL monitors AND enumerate visible window/panel regions in parallel!
    const allD = screen.getAllDisplays();
    const minX = Math.min(...allD.map((d) => d.bounds.x));
    const minY = Math.min(...allD.map((d) => d.bounds.y));
    const maxX = Math.max(...allD.map((d) => d.bounds.x + d.bounds.width));
    const maxY = Math.max(...allD.map((d) => d.bounds.y + d.bounds.height));
    const vBoundsPre = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };

    const [{ displays }, autoRegions] = await Promise.all([
      captureAllDisplaysSnapshot(),
      getAutoDetectWindowRegions(vBoundsPre)
    ]);

    if (!displays || displays.length === 0) {
      console.warn('desktopCapturer returned no sources or empty thumbnail');
      restoreOverlayStateAfterSnip();
      if (mainWindow && wasMainVisibleBeforeSnip) {
        mainWindow.show();
        mainWindow.focus();
      }
      return;
    }

    closeAllSnipperWindows();
    snipSessionDisplays = displays;

    // Create 1 dedicated BrowserWindow per monitor so Windows Per-Monitor DPI v2 gives
    // EVERY monitor its exact native DPI (100% / 125% / 150% / 200%) with 1:1 sharpness!
    for (const disp of displays) {
      const dispRegions = filterRegionsForDisplay(autoRegions, disp.bounds);

      const win = new BrowserWindow({
        x: disp.bounds.x,
        y: disp.bounds.y,
        width: disp.bounds.width,
        height: disp.bounds.height,
        frame: false,
        thickFrame: false,
        transparent: true,
        alwaysOnTop: true,
        fullscreen: false,
        skipTaskbar: true,
        resizable: true,
        maximizable: false,
        minimizable: false,
        movable: false,
        hasShadow: false,
        enableLargerThanScreen: true,
        show: false,
        webPreferences: {
          preload: path.join(__dirname, 'preload.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true
        }
      });

      hardenWebContents(win.webContents);

      snipDataBySenderId.set(win.webContents.id, {
        image: disp.image,
        sourceId: disp.sourceId,
        bounds: disp.bounds,
        activeBounds: disp.bounds,
        scale: disp.scale || 1,
        displays: [disp],
        regions: dispRegions,
        isActiveDisplay: !!disp.isActive,
        initialMode: initialMode || 'all-in-one'
      });

      snipperWindows.set(disp.id, win);

      const enforceDisplayBounds = () => {
        if (!win || win.isDestroyed()) return;
        try {
          win.setBounds(disp.bounds);
          win.setAlwaysOnTop(true, 'screen-saver');
        } catch (_) { }
      };

      enforceDisplayBounds();
      win.loadFile(path.join(__dirname, 'src', 'snipper.html'));

      win.once('ready-to-show', () => {
        if (!win || win.isDestroyed()) return;
        enforceDisplayBounds();
        if (disp.isActive) {
          win.show();
          win.focus();
        } else {
          win.showInactive();
        }
        // Re-apply bounds right after show() to guarantee Windows mixed-DPI DWM alignment
        setTimeout(enforceDisplayBounds, 40);
      });

      win.on('closed', () => {
        snipperWindows.delete(disp.id);
        try { snipDataBySenderId.delete(win.webContents.id); } catch (_) { }
        if (activeLiveSnipWin === win) activeLiveSnipWin = null;
        if (!isClosingSnippers && !hasActiveSnipper()) {
          restoreOverlayStateAfterSnip();
        }
      });
    }

    debugLog('Per-display snippers opened in', (Date.now() - t0) + 'ms', 'count:', displays.length);
  } catch (err) {
    console.error('Error starting desktop snip flow:', err);
    closeAllSnipperWindows();
    restoreOverlayStateAfterSnip();
    if (mainWindow && wasMainVisibleBeforeSnip) mainWindow.show();
  }
}

debugLog('Synchronous code reached before app.whenReady. app.isReady():', app.isReady());

const appPrefsFile = path.join(app.getPath('userData'), 'app_prefs.json');
function readAppPrefs() {
  try {
    if (fs.existsSync(appPrefsFile)) {
      return JSON.parse(fs.readFileSync(appPrefsFile, 'utf8').replace(/^\uFEFF/, ''));
    }
  } catch (e) {}
  return {};
}
function writeAppPrefs(patch) {
  try {
    const next = { ...readAppPrefs(), ...patch };
    fs.writeFileSync(appPrefsFile, JSON.stringify(next, null, 2), 'utf8');
    return next;
  } catch (e) {
    return patch;
  }
}
function readAppLanguage() {
  const lang = readAppPrefs().language;
  return lang === 'en' ? 'en' : 'th';
}

function ensureDefaultAutoStartOnce() {
  try {
    const prefs = readAppPrefs();
    if (!prefs.autoStartInitialized) {
      const exeLower = (process.execPath || '').toLowerCase();
      if (!exeLower.endsWith('\\electron.exe')) {
        app.setLoginItemSettings({
          openAtLogin: true,
          openAsHidden: true,
          path: process.execPath,
          args: ['--hidden']
        });
        debugLog('Auto-start on Windows boot enabled automatically on first run.');
      }
      writeAppPrefs({ autoStartInitialized: true });
    }
  } catch (err) {
    debugLog('ensureDefaultAutoStartOnce warning:', err);
  }
}

ipcMain.handle('get-language', () => {
  return readAppLanguage();
});

ipcMain.handle('open-external-url', async (event, url) => {
  try {
    if (typeof url !== 'string') return { success: false, error: 'Invalid URL' };
    const parsed = new URL(url.trim());
    const settings = readUpdateSettings();
    const allowedRepo = (settings.repo || 'wiraphong-work/SnapFlow').toLowerCase();
    const pathLower = parsed.pathname.toLowerCase();
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'github.com' &&
      (pathLower.startsWith(`/${allowedRepo}`) || pathLower.startsWith('/wiraphong-work/snapflow'))
    ) {
      await shell.openExternal(parsed.toString());
      return { success: true };
    }
    debugLog('Blocked open-external-url outside allowed repo:', url);
    return { success: false, error: 'URL not in allowed domain' };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('set-language', (event, lang) => {
  const clean = lang === 'en' ? 'en' : 'th';
  writeAppPrefs({ language: clean });
  updateTrayMenu();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('language-changed', clean);
  }
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    widgetWindow.webContents.send('language-changed', clean);
  }
  return clean;
});

async function onAppReady() {
  debugLog('onAppReady entered, isHiddenLaunch:', isHiddenLaunch);
  clearInterval(keepAliveTimer);
  try {
    ensureCapturesDir();
    ensureDefaultAutoStartOnce();
    // Ensure current version has a local rollback snapshot in background & pre-warm Win32 helper
    setTimeout(() => {
      backupCurrentAppVersion().catch(() => {});
      ensureWinScrollHelper().catch(() => {});
    }, 1500);
    createTray();
    registerGlobalShortcuts();
    const postUpdate = detectPostUpdateLaunch();
    const startHidden = isHiddenLaunch && !postUpdate;
    createWindow(startHidden);
    createWidgetWindow();
    startMcpBridgeServer();

    // Auto-reposition Quick Bar safely whenever Monitor 2 is connected/disconnected/changed live!
    const syncWidgetOnDisplayChange = () => {
      try {
        if (widgetWindow && !widgetWindow.isDestroyed() && readWidgetConfig().enabled) {
          const c = readWidgetConfig();
          const wb = computeWidgetWindowBounds(c);
          widgetWindow.setBounds({ x: wb.x, y: wb.y, width: wb.width, height: wb.height });
          widgetWindow.webContents.send('widget-edge-changed', { ...c, anchorBottom: !!wb.anchorBottom });
        }
      } catch (_) { }
    };
    screen.on('display-added', syncWidgetOnDisplayChange);
    screen.on('display-removed', syncWidgetOnDisplayChange);
    screen.on('display-metrics-changed', syncWidgetOnDisplayChange);
  } catch (err) {
    debugLog('Error during onAppReady initialization:', err.stack || err);
  }

  app.on('activate', () => {
    debugLog('app activate event');
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
}

if (app.isReady()) {
  debugLog('app was already ready!');
  onAppReady();
} else {
  debugLog('waiting for app.whenReady()...');
  app.whenReady().then(() => {
    debugLog('app.whenReady() resolved!');
    onAppReady();
  }).catch(err => {
    debugLog('app.whenReady rejected:', err);
  });
}

// IPC: Windows Autostart Management
ipcMain.handle('get-autostart-status', () => {
  return app.getLoginItemSettings().openAtLogin;
});

ipcMain.handle('set-autostart', (event, enable) => {
  app.setLoginItemSettings({
    openAtLogin: enable,
    openAsHidden: true,
    path: process.execPath,
    args: ['--hidden']
  });
  updateTrayMenu();
  return app.getLoginItemSettings().openAtLogin;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopWinScrollHelper();
  stopMcpBridgeServer();
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});

// IPC: Window controls
ipcMain.handle('window-minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.handle('window-maximize', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

ipcMain.handle('window-close', () => {
  if (mainWindow) mainWindow.hide();
});

ipcMain.handle('app-quit', () => {
  isQuitting = true;
  app.quit();
});

ipcMain.handle('hide-window', async () => {
  if (mainWindow) {
    mainWindow.hide();
    await new Promise((r) => setTimeout(r, 200));
  }
});

ipcMain.handle('show-window', () => {
  if (!mainWindow) {
    createWindow();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
});

// IPC: Desktop Snip, Auto-Scroll & Panoramic Flow
ipcMain.handle('start-desktop-snip', async (event, mode = 'all-in-one') => {
  await startDesktopSnipFlow(mode);
  return { success: true };
});

ipcMain.handle('get-snip-data', (event) => {
  return snipDataBySenderId.get(event.sender.id) || null;
});

ipcMain.handle('start-cross-drag', () => {
  stopCrossDragTimer();
  const pt = screen.getCursorScreenPoint();
  crossDragState.active = true;
  crossDragState.startX = pt.x;
  crossDragState.startY = pt.y;
  crossDragState.curX = pt.x;
  crossDragState.curY = pt.y;

  const emitState = () => {
    if (!crossDragState.active) return;
    const cur = screen.getCursorScreenPoint();
    if (cur.x === crossDragState.curX && cur.y === crossDragState.curY && crossDragState._emittedOnce) {
      return;
    }
    crossDragState.curX = cur.x;
    crossDragState.curY = cur.y;
    crossDragState._emittedOnce = true;

    const moved = Math.hypot(cur.x - crossDragState.startX, cur.y - crossDragState.startY) > 7;
    const globalRect = {
      x: Math.min(crossDragState.startX, cur.x),
      y: Math.min(crossDragState.startY, cur.y),
      w: Math.abs(cur.x - crossDragState.startX),
      h: Math.abs(cur.y - crossDragState.startY)
    };
    broadcastCrossDrag({
      active: true,
      moved,
      globalRect,
      cursorX: cur.x,
      cursorY: cur.y
    });
  };

  crossDragState._emittedOnce = false;
  emitState();
  crossDragState.timer = setInterval(emitState, 16);
  return { ok: true, startX: pt.x, startY: pt.y };
});

ipcMain.on('cancel-cross-drag', () => {
  stopCrossDragTimer();
  broadcastCrossDrag({ active: false });
});

ipcMain.handle('finish-cross-drag', () => {
  const wasActive = crossDragState.active;
  const startX = crossDragState.startX;
  const startY = crossDragState.startY;
  const cur = screen.getCursorScreenPoint();
  stopCrossDragTimer();
  broadcastCrossDrag({ active: false });

  if (!wasActive) return { ok: false, moved: false };

  const moved = Math.hypot(cur.x - startX, cur.y - startY) > 7;
  const globalRect = {
    x: Math.min(startX, cur.x),
    y: Math.min(startY, cur.y),
    w: Math.abs(cur.x - startX),
    h: Math.abs(cur.y - startY)
  };

  if (!moved || globalRect.w < 10 || globalRect.h < 10) {
    return { ok: true, moved: false, globalRect };
  }

  // Find every display touched by the dragged virtual rectangle
  const touched = snipSessionDisplays.filter((d) => {
    const b = d.bounds;
    const ix1 = Math.max(globalRect.x, b.x);
    const iy1 = Math.max(globalRect.y, b.y);
    const ix2 = Math.min(globalRect.x + globalRect.w, b.x + b.width);
    const iy2 = Math.min(globalRect.y + globalRect.h, b.y + b.height);
    return (ix2 - ix1) >= 2 && (iy2 - iy1) >= 2;
  });

  if (touched.length <= 1) {
    return {
      ok: true,
      moved: true,
      spanning: false,
      globalRect,
      displayId: touched[0] ? touched[0].id : null
    };
  }

  return {
    ok: true,
    moved: true,
    spanning: true,
    globalRect,
    slices: touched.map((d) => ({
      id: d.id,
      bounds: d.bounds,
      scale: d.scale || 1,
      image: d.image
    }))
  };
});

ipcMain.handle('enter-live-scroll-mode', async (event, { centerX, centerY, isDip = false, mode }) => {
  try {
    isLiveScrollActive = true;
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    activeLiveSnipWin = senderWin || null;

    // Close overlay windows on all OTHER displays so only the scrolling monitor keeps its HUD!
    closeAllSnipperWindows(activeLiveSnipWin);

    if (activeLiveSnipWin && !activeLiveSnipWin.isDestroyed()) {
      // Exclude overlay border & live HUD from captured desktop frames (Windows DWM WDA_EXCLUDEFROMCAPTURE)
      activeLiveSnipWin.setContentProtection(true);
      activeLiveSnipWin.setAlwaysOnTop(true, 'screen-saver');
      // Pass mouse wheel, clicks & drags directly through to target app underneath!
      activeLiveSnipWin.setIgnoreMouseEvents(true, { forward: true });
      activeLiveSnipWin.blur();
    }

    // Focus target window under selection center using exact Windows physical coordinates (mixed-DPI safe!)
    let physX = Math.round(centerX || 0);
    let physY = Math.round(centerY || 0);
    if (typeof centerX === 'number' && typeof centerY === 'number') {
      if (isDip && typeof screen.dipToScreenPoint === 'function') {
        try {
          const pt = screen.dipToScreenPoint({ x: Math.round(centerX), y: Math.round(centerY) });
          physX = Math.round(pt.x);
          physY = Math.round(pt.y);
        } catch (_) { }
      }
      await execWinScrollCommand(`FOCUS ${physX} ${physY}`);
    }

    // Register temporary Escape & Enter global hotkeys while live snipper is click-through
    try {
      globalShortcut.register('Escape', () => {
        if (activeLiveSnipWin && !activeLiveSnipWin.isDestroyed()) {
          activeLiveSnipWin.webContents.send('live-scroll-command', 'cancel');
        }
      });
      globalShortcut.register('Return', () => {
        if (activeLiveSnipWin && !activeLiveSnipWin.isDestroyed()) {
          activeLiveSnipWin.webContents.send('live-scroll-command', 'finish');
        }
      });
    } catch (_) { }

    return { success: true, physX, physY };
  } catch (err) {
    debugLog('enter-live-scroll-mode error:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('set-snipper-mouse-ignore', (event, ignore) => {
  const win = BrowserWindow.fromWebContents(event.sender) || activeLiveSnipWin;
  if (win && !win.isDestroyed()) {
    try {
      if (ignore) {
        win.setIgnoreMouseEvents(true, { forward: true });
      } else {
        win.setIgnoreMouseEvents(false);
      }
    } catch (_) { }
  }
  return { success: true };
});

ipcMain.handle('start-continuous-scroll', async (event, { x, y, direction, strategy = 0, refocus = true }) => {
  const px = Math.round(x);
  const py = Math.round(y);
  const rf = refocus ? 1 : 0;
  if (direction === 'vertical') {
    if (strategy === 0) {
      // Smooth continuous precision sub-notch wheel (-38 every 28ms => silky ~450px/sec glide!)
      await execWinScrollCommand(`START_AUTO 1 ${px} ${py} -38 28 ${rf}`);
    } else {
      await execWinScrollCommand(`START_AUTO 2 ${px} ${py} -38 65 0`);
    }
  } else if (direction === 'horizontal') {
    if (strategy === 0) {
      await execWinScrollCommand(`START_AUTO 3 ${px} ${py} 38 28 ${rf}`);
    } else if (strategy === 1) {
      await execWinScrollCommand(`START_AUTO 4 ${px} ${py} 38 28 0`);
    } else {
      await execWinScrollCommand(`START_AUTO 5 ${px} ${py} 38 65 0`);
    }
  }
  return { success: true };
});

ipcMain.handle('stop-continuous-scroll', async () => {
  await execWinScrollCommand('STOP_AUTO');
  return { success: true };
});

ipcMain.handle('send-scroll-step', async (event, { x, y, direction, strategy = 0 }) => {
  const px = Math.round(x);
  const py = Math.round(y);
  if (direction === 'vertical') {
    if (strategy === 0) {
      // Smooth multi-notch wheel down (~420 wheel units = ~3.5 notches)
      await execWinScrollCommand(`SCROLL_V ${px} ${py} -420`);
    } else {
      await execWinScrollCommand(`KEY_DOWN 6`);
    }
  } else if (direction === 'horizontal') {
    if (strategy === 0) {
      // Native horizontal wheel right (+420)
      await execWinScrollCommand(`SCROLL_H ${px} ${py} 420`);
    } else if (strategy === 1) {
      // Shift + Vertical Wheel fallback (supported by Chrome, Excel, Notion, Figma, VS Code)
      await execWinScrollCommand(`SHIFT_WHEEL ${px} ${py} -420`);
    } else {
      await execWinScrollCommand(`KEY_RIGHT 7`);
    }
  }
  return { success: true };
});

ipcMain.handle('finish-snip', async (event, croppedDataUrl) => {
  closeAllSnipperWindows();
  restoreOverlayStateAfterSnip();

  if (croppedDataUrl) {
    await writeImageToClipboard(croppedDataUrl);
  }

  // Open & Focus the SnapFlow Editor (always maximized for maximum workspace!)
  if (!mainWindow) {
    createWindow();
  } else {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isMaximized()) mainWindow.maximize();
    mainWindow.show();
    mainWindow.focus();
  }

  if (croppedDataUrl && mainWindow) {
    mainWindow.webContents.send('snip-completed', croppedDataUrl);
  }
  return { success: true };
});

ipcMain.handle('cancel-snip', () => {
  closeAllSnipperWindows();
  restoreOverlayStateAfterSnip();

  if (mainWindow && wasMainVisibleBeforeSnip) {
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('snip-cancelled');
  }
  return { success: true };
});

// IPC: SnapFlow OneClick Floating Edge Widget ("ติ่งลัดขอบจอ")
ipcMain.handle('get-widget-config', () => {
  return readWidgetConfig();
});

ipcMain.handle('set-widget-enabled', (event, enabled) => {
  return setWidgetEnabledState(enabled);
});

ipcMain.on('set-widget-interactive', (event, interactive) => {
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    try {
      if (interactive) {
        widgetWindow.setIgnoreMouseEvents(false);
      } else {
        widgetWindow.setIgnoreMouseEvents(true, { forward: true });
      }
    } catch (_) { }
  }
});

ipcMain.on('move-widget', (event, pos) => {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  // ALWAYS use authoritative OS cursor point so dragging across Monitor 1 <-> Monitor 2 works 100% on mixed-DPI!
  const cursor = screen.getCursorScreenPoint();
  const cx = cursor ? cursor.x : Math.round((pos && pos.screenX) || 0);
  const cy = cursor ? cursor.y : Math.round((pos && pos.screenY) || 0);

  const targetDisplay = screen.getDisplayNearestPoint({ x: cx, y: cy }) || screen.getPrimaryDisplay();
  const allDisplays = screen.getAllDisplays();
  const b = targetDisplay.bounds;
  const work = targetDisplay.workArea;

  // Check whether left/right edge of this monitor is an OUTER edge vs shared bezel with another monitor
  const hasDisplayOnRight = allDisplays.some((d) => d.id !== targetDisplay.id && Math.abs(d.bounds.x - (b.x + b.width)) <= 40);
  const hasDisplayOnLeft = allDisplays.some((d) => d.id !== targetDisplay.id && Math.abs((d.bounds.x + d.bounds.width) - b.x) <= 40);

  const distTop = Math.abs(cy - b.y);
  const distRight = Math.abs((b.x + b.width) - cx);
  const distLeft = Math.abs(cx - b.x);

  // Use tighter snap threshold on shared monitor seams so dragging horizontally onto Monitor 2 glides smoothly!
  const rightSnap = hasDisplayOnRight ? 36 : 95;
  const leftSnap = hasDisplayOnLeft ? 36 : 95;

  const cfg = readWidgetConfig();
  const prevAnchorBottom = !!(cfg.edge !== 'top' && (cfg.offsetRatio || 0) > 0.55);
  cfg.displayId = targetDisplay.id;

  let newEdge = 'top';
  if (distRight < rightSnap && distRight < distTop) {
    newEdge = 'right';
    cfg.offsetRatio = Math.max(0.0, Math.min(1.0, (cy - work.y - 72) / Math.max(1, work.height - 144)));
  } else if (distLeft < leftSnap && distLeft < distTop) {
    newEdge = 'left';
    cfg.offsetRatio = Math.max(0.0, Math.min(1.0, (cy - work.y - 72) / Math.max(1, work.height - 144)));
  } else {
    newEdge = 'top';
    cfg.offsetRatio = Math.max(0.0, Math.min(1.0, (cx - b.x - 76) / Math.max(1, b.width - 152)));
  }

  const wb = computeWidgetWindowBounds({ ...cfg, edge: newEdge });
  const layoutChanged = cfg.edge !== newEdge || prevAnchorBottom !== !!wb.anchorBottom;
  cfg.edge = newEdge;
  writeWidgetConfig(cfg);

  widgetWindow.setBounds({ x: wb.x, y: wb.y, width: wb.width, height: wb.height });
  if (layoutChanged) {
    widgetWindow.webContents.send('widget-edge-changed', { ...cfg, anchorBottom: !!wb.anchorBottom });
  }
});

// ==========================================================
// PIN IMAGE TO SCREEN (Always-On-Top Floating Reference Windows — Issue #5)
// ==========================================================
const pinnedWindows = new Map();

function createFloatingPinWindow({ dataUrl, width, height }) {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return { success: false, error: 'Invalid image data' };
  }
  const imgW = Math.max(120, Math.round(width || 480));
  const imgH = Math.max(80, Math.round(height || 320));

  const cursorPt = screen.getCursorScreenPoint();
  const disp = screen.getDisplayNearestPoint(cursorPt) || screen.getPrimaryDisplay();
  const work = disp.workArea;

  // Fit nicely within 62% of screen if screenshot is large
  const maxInitW = Math.round(work.width * 0.62);
  const maxInitH = Math.round(work.height * 0.62);
  const initScale = Math.min(1.0, maxInitW / imgW, maxInitH / imgH);
  const winW = Math.max(160, Math.round(imgW * initScale) + 16);
  const winH = Math.max(110, Math.round(imgH * initScale) + 16);

  const cascade = (pinnedWindows.size % 6) * 28;
  const x = Math.round(work.x + Math.max(20, (work.width - winW) / 2) + cascade);
  const y = Math.round(work.y + Math.max(20, (work.height - winH) / 2) + cascade);

  const pinId = `pin_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const pinWin = new BrowserWindow({
    x,
    y,
    width: winW,
    height: winH,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  hardenWebContents(pinWin.webContents);
  try {
    pinWin.setAlwaysOnTop(true, 'screen-saver');
  } catch (_) { }

  pinnedWindows.set(pinId, pinWin);
  pinWin.on('closed', () => {
    pinnedWindows.delete(pinId);
  });

  pinWin.loadFile(path.join(__dirname, 'src', 'pin-window.html'));
  pinWin.webContents.once('did-finish-load', () => {
    if (!pinWin.isDestroyed()) {
      pinWin.webContents.send('pin-image-data', {
        pinId,
        dataUrl,
        width: imgW,
        height: imgH,
        initialScale: initScale
      });
      pinWin.show();
    }
  });

  return { success: true, pinId };
}

ipcMain.handle('pin-image', async (event, { dataUrl, width, height }) => {
  try {
    return createFloatingPinWindow({ dataUrl, width, height });
  } catch (err) {
    debugLog('pin-image error:', err);
    return { success: false, error: err.message };
  }
});

// ==========================================================
// LOCALHOST-ONLY AUTHENTICATED MCP CONTROL BRIDGE (127.0.0.1)
// ==========================================================
let mcpBridgeServer = null;
let mcpBridgeToken = '';
const mcpBridgeFile = path.join(app.getPath('userData'), 'mcp_bridge.json');

function stopMcpBridgeServer() {
  try {
    if (mcpBridgeServer) {
      mcpBridgeServer.close();
      mcpBridgeServer = null;
    }
    if (fs.existsSync(mcpBridgeFile)) {
      fs.unlinkSync(mcpBridgeFile);
    }
  } catch (_) { }
}

function startMcpBridgeServer() {
  if (mcpBridgeServer) return;
  try {
    mcpBridgeToken = crypto.randomBytes(32).toString('hex');

    const sendJson = (res, status, data) => {
      const body = JSON.stringify(data);
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(body);
    };

    const readJsonBody = (req) => new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      const MAX_BYTES = 30 * 1024 * 1024;
      req.on('data', (chunk) => {
        total += chunk.length;
        if (total > MAX_BYTES) {
          reject(new Error('Payload too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) return resolve({});
        try { resolve(JSON.parse(raw)); }
        catch (e) { reject(new Error('Invalid JSON body')); }
      });
      req.on('error', reject);
    });

    mcpBridgeServer = http.createServer(async (req, res) => {
      try {
        const remoteAddr = req.socket && req.socket.remoteAddress;
        if (remoteAddr !== '127.0.0.1' && remoteAddr !== '::1' && remoteAddr !== '::ffff:127.0.0.1') {
          return sendJson(res, 403, { ok: false, error: 'Loopback only' });
        }
        const auth = String(req.headers['authorization'] || '');
        if (auth !== `Bearer ${mcpBridgeToken}`) {
          return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        }

        const urlPath = (req.url || '/').split('?')[0];

        if (req.method === 'GET' && urlPath === '/status') {
          const meta = readCapturesMetadata();
          return sendJson(res, 200, {
            ok: true,
            version: (readLocalVersionInfo().version || app.getVersion() || '1.0.0'),
            pid: process.pid,
            captureCount: meta.length,
            pinnedWindowsCount: pinnedWindows.size
          });
        }

        if (req.method === 'POST' && urlPath === '/capture') {
          const body = await readJsonBody(req);
          const mode = String(body.mode || 'fullscreen');
          if (mode === 'fullscreen') {
            const hideSnapFlow = body.hideSnapFlow !== false;
            const openEditor = !!body.openEditor;
            const wasMainVisible = !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
            if (hideSnapFlow) {
              if (widgetWindow && !widgetWindow.isDestroyed() && widgetWindow.isVisible()) widgetWindow.hide();
              if (wasMainVisible) mainWindow.hide();
              await new Promise((r) => setTimeout(r, 200));
            }
            const { source } = await captureDisplayUnderCursor();
            restoreOverlayStateAfterSnip();
            if (!source || source.thumbnail.isEmpty()) {
              if (wasMainVisible && mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
              return sendJson(res, 500, { ok: false, error: 'Failed to capture screen thumbnail' });
            }
            const imgSize = source.thumbnail.getSize();
            const dataUrl = source.thumbnail.toDataURL();
            if (body.copyToClipboard) {
              await writeImageToClipboard(dataUrl);
            }
            ensureCapturesDir();
            const now = new Date();
            const ts = now.getTime();
            const id = ts.toString();
            const filename = `capture_${id}.png`;
            const filePath = path.join(capturesDir, filename);
            const base64Data = dataUrl.replace(/^data:image\/\w+;base64,/, '');
            await fs.promises.writeFile(filePath, Buffer.from(base64Data, 'base64'));
            const record = {
              id,
              filename,
              time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              date: now.toLocaleDateString(),
              timestamp: ts,
              isoDate: toLocalIsoDate(ts),
              pinned: false,
              pinnedAt: null
            };
            const metadata = readCapturesMetadata();
            metadata.unshift(record);
            sortCapturesMetadata(metadata);
            writeCapturesMetadata(metadata);

            if (openEditor) {
              if (!mainWindow) createWindow(false);
              else {
                if (mainWindow.isMinimized()) mainWindow.restore();
                if (!mainWindow.isMaximized()) mainWindow.maximize();
                mainWindow.show();
                mainWindow.focus();
              }
            } else if (wasMainVisible && mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.showInactive();
            }

            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('mcp-history-updated', { selectCaptureId: openEditor ? id : null, toast: '🤖 MCP แคปภาพหน้าจอใหม่ลง History แล้ว' });
            }

            return sendJson(res, 200, {
              ok: true,
              mode: 'fullscreen',
              capture: { ...record, filePath, width: imgSize.width, height: imgSize.height }
            });
          } else {
            const validModes = ['all-in-one', 'region', 'panoramic', 'scroll-down', 'scroll-right'];
            const resolvedMode = mode === 'region' ? 'all-in-one' : (validModes.includes(mode) ? mode : 'all-in-one');
            setTimeout(() => { startDesktopSnipFlow(resolvedMode); }, 60);
            return sendJson(res, 200, { ok: true, mode: resolvedMode, interactive: true });
          }
        }

        if (req.method === 'POST' && urlPath === '/float-image') {
          const body = await readJsonBody(req);
          let dataUrl = body.dataUrl || '';
          let width = body.width || 0;
          let height = body.height || 0;
          if (!dataUrl && body.captureId) {
            const meta = readCapturesMetadata();
            const found = meta.find((i) => String(i.id) === String(body.captureId));
            if (!found) return sendJson(res, 404, { ok: false, error: 'Capture not found' });
            const filePath = path.join(capturesDir, found.filename);
            if (!fs.existsSync(filePath)) return sendJson(res, 404, { ok: false, error: 'Capture file missing' });
            const buf = await fs.promises.readFile(filePath);
            const ni = nativeImage.createFromBuffer(buf);
            const sz = ni.getSize();
            width = width || sz.width;
            height = height || sz.height;
            dataUrl = `data:image/png;base64,${buf.toString('base64')}`;
          }
          if (!dataUrl) return sendJson(res, 400, { ok: false, error: 'Missing dataUrl or captureId' });
          if (!width || !height) {
            try {
              const ni = nativeImage.createFromDataURL(dataUrl);
              const sz = ni.getSize();
              width = width || sz.width || 520;
              height = height || sz.height || 360;
            } catch (_) {
              width = width || 520;
              height = height || 360;
            }
          }
          const result = createFloatingPinWindow({ dataUrl, width, height });
          return sendJson(res, result.success ? 200 : 400, { ok: !!result.success, ...result });
        }

        if (req.method === 'POST' && urlPath === '/open-capture') {
          const body = await readJsonBody(req);
          const captureId = body.captureId ? String(body.captureId) : null;
          if (!mainWindow) {
            createWindow(false);
          } else {
            if (mainWindow.isMinimized()) mainWindow.restore();
            if (!mainWindow.isMaximized()) mainWindow.maximize();
            mainWindow.show();
            mainWindow.focus();
          }
          setTimeout(() => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('mcp-history-updated', { selectCaptureId: captureId, toast: captureId ? '📂 เปิดภาพจาก MCP แล้ว' : null });
            }
          }, 150);
          return sendJson(res, 200, { ok: true, captureId });
        }

        if (req.method === 'POST' && urlPath === '/refresh-history') {
          const body = await readJsonBody(req);
          if (body.focusWindow) {
            if (!mainWindow) createWindow(false);
            else {
              if (mainWindow.isMinimized()) mainWindow.restore();
              mainWindow.show();
              mainWindow.focus();
            }
          }
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('mcp-history-updated', {
              selectCaptureId: body.selectCaptureId || null,
              toast: body.toast || null
            });
          }
          return sendJson(res, 200, { ok: true });
        }

        return sendJson(res, 404, { ok: false, error: 'Unknown bridge endpoint' });
      } catch (err) {
        debugLog('MCP bridge request error:', err);
        return sendJson(res, 500, { ok: false, error: err.message });
      }
    });

    mcpBridgeServer.listen(0, '127.0.0.1', () => {
      const addr = mcpBridgeServer.address();
      if (addr && typeof addr === 'object') {
        const info = {
          port: addr.port,
          token: mcpBridgeToken,
          pid: process.pid,
          version: (readLocalVersionInfo().version || app.getVersion() || '1.0.0'),
          startedAt: new Date().toISOString()
        };
        fs.writeFileSync(mcpBridgeFile, JSON.stringify(info, null, 2), { encoding: 'utf8', mode: 0o600 });
        debugLog('MCP Control Bridge listening on 127.0.0.1:' + addr.port);
      }
    });
  } catch (err) {
    debugLog('Failed to start MCP Control Bridge:', err);
  }
}

// ==========================================================
// BUILT-IN 1-CLICK MCP CLIENT SETUP (Antigravity / Claude / Cursor)
// ==========================================================
function buildBundledMcpServerConfig() {
  const serverPath = path.join(__dirname, 'mcp', 'server.mjs').replace(/\\/g, '/');
  const exePath = (process.execPath || '').replace(/\\/g, '/');
  return {
    command: exePath,
    args: [serverPath],
    env: {
      ELECTRON_RUN_AS_NODE: '1',
      NODE_NO_WARNINGS: '1'
    }
  };
}

function getAllowedMcpClientTargets() {
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  return {
    antigravity: {
      id: 'antigravity',
      name: 'Antigravity',
      configPath: path.join(home, '.gemini', 'config', 'mcp_config.json')
    },
    claude: {
      id: 'claude',
      name: 'Claude Desktop',
      configPath: path.join(appData, 'Claude', 'claude_desktop_config.json')
    },
    cursor: {
      id: 'cursor',
      name: 'Cursor',
      configPath: path.join(home, '.cursor', 'mcp.json')
    }
  };
}

ipcMain.handle('get-mcp-setup-info', () => {
  const serverCfg = buildBundledMcpServerConfig();
  const targets = getAllowedMcpClientTargets();
  const clients = Object.values(targets).map((t) => {
    let installed = false;
    let configExists = false;
    try {
      if (fs.existsSync(t.configPath)) {
        configExists = true;
        const parsed = JSON.parse(fs.readFileSync(t.configPath, 'utf8').replace(/^\uFEFF/, ''));
        if (parsed && parsed.mcpServers && parsed.mcpServers.snapflow) {
          installed = true;
        }
      }
    } catch (_) { }
    return {
      id: t.id,
      name: t.name,
      configPath: t.configPath,
      configExists,
      installed
    };
  });

  const addr = mcpBridgeServer ? mcpBridgeServer.address() : null;
  return {
    bridgeActive: !!(addr && typeof addr === 'object' && addr.port),
    bridgePort: addr && typeof addr === 'object' ? addr.port : null,
    serverExists: fs.existsSync(path.join(__dirname, 'mcp', 'server.mjs')),
    exePath: serverCfg.command,
    serverPath: serverCfg.args[0],
    configSnippet: JSON.stringify({ mcpServers: { snapflow: serverCfg } }, null, 2),
    clients
  };
});

ipcMain.handle('install-mcp-client', (event, clientId) => {
  try {
    const targets = getAllowedMcpClientTargets();
    const target = targets[String(clientId || '').toLowerCase()];
    if (!target) {
      return { success: false, error: 'Unsupported MCP client target' };
    }
    const dir = path.dirname(target.configPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    let data = {};
    if (fs.existsSync(target.configPath)) {
      try {
        const raw = fs.readFileSync(target.configPath, 'utf8').replace(/^\uFEFF/, '').trim();
        if (raw) data = JSON.parse(raw);
      } catch (parseErr) {
        return { success: false, error: `ไม่สามารถอ่านไฟล์ตั้งค่าเดิมได้ (${path.basename(target.configPath)}): ${parseErr.message}` };
      }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
    if (!data.mcpServers || typeof data.mcpServers !== 'object' || Array.isArray(data.mcpServers)) {
      data.mcpServers = {};
    }
    data.mcpServers.snapflow = buildBundledMcpServerConfig();
    fs.writeFileSync(target.configPath, JSON.stringify(data, null, 2), 'utf8');
    debugLog('Installed SnapFlow MCP into', target.name, '->', target.configPath);
    return { success: true, clientId: target.id, name: target.name, configPath: target.configPath };
  } catch (err) {
    debugLog('install-mcp-client error:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('copy-text-to-clipboard', (event, text) => {
  try {
    clipboard.writeText(String(text || ''));
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.on('resize-pin-window', (event, { pinId, width, height }) => {
  const win = pinnedWindows.get(pinId);
  if (!win || win.isDestroyed()) return;
  try {
    const cur = win.getBounds();
    const newW = Math.max(140, Math.min(2600, Math.round(width)));
    const newH = Math.max(100, Math.min(2000, Math.round(height)));
    // Zoom smoothly around window center
    const newX = Math.round(cur.x + (cur.width - newW) / 2);
    const newY = Math.round(cur.y + (cur.height - newH) / 2);
    win.setBounds({ x: newX, y: newY, width: newW, height: newH });
  } catch (_) { }
});

ipcMain.on('close-pin-window', (event, pinId) => {
  const win = pinnedWindows.get(pinId);
  if (win && !win.isDestroyed()) {
    win.close();
  }
});

ipcMain.handle('widget-action', async (event, action) => {
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    try {
      widgetWindow.setIgnoreMouseEvents(true, { forward: true });
    } catch (_) { }
  }

  switch (action) {
    case 'capture-all':
      await startDesktopSnipFlow('all-in-one');
      break;
    case 'capture-panoramic':
      await startDesktopSnipFlow('panoramic');
      break;
    case 'capture-scroll-down':
      await startDesktopSnipFlow('scroll-down');
      break;
    case 'capture-scroll-right':
      await startDesktopSnipFlow('scroll-right');
      break;
    case 'capture-fullscreen':
      await captureQuickFullscreenDirect();
      break;
    case 'record-video':
      if (!mainWindow) {
        createWindow(true);
        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('trigger-start-recording');
          }
        }, 500);
      } else {
        mainWindow.webContents.send('trigger-start-recording');
      }
      break;
    case 'open-combiner':
      if (!mainWindow) createWindow(false);
      else {
        mainWindow.show();
        mainWindow.focus();
      }
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('open-combiner');
        }
      }, 200);
      break;
    case 'open-editor':
      if (!mainWindow) createWindow(false);
      else {
        mainWindow.show();
        mainWindow.focus();
      }
      break;
    case 'hide-widget':
      setWidgetEnabledState(false);
      break;
  }
  return { success: true };
});

// IPC: Floating Video Recorder HUD (Excluded from Video Capture via WDA_EXCLUDEFROMCAPTURE)
ipcMain.handle('show-recorder-hud', async () => {
  try {
    if (widgetWindow && !widgetWindow.isDestroyed() && widgetWindow.isVisible()) {
      widgetWindow.hide();
    }
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      mainWindow.hide();
    }
    // Wait briefly for mainWindow hide animation so Editor doesn't appear at frame 0 of recording
    await new Promise((r) => setTimeout(r, 200));

    if (recorderHudWindow && !recorderHudWindow.isDestroyed()) {
      recorderHudWindow.showInactive();
      return { success: true };
    }

    const primaryDisplay = screen.getPrimaryDisplay();
    const work = primaryDisplay.workArea;
    const hudW = 344;
    const hudH = 62;

    recorderHudWindow = new BrowserWindow({
      x: Math.round(work.x + work.width - hudW - 24),
      y: Math.round(work.y + work.height - hudH - 20),
      width: hudW,
      height: hudH,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    hardenWebContents(recorderHudWindow.webContents);

    try {
      // Crucial: Exclude floating recorder bar from screen video capture!
      recorderHudWindow.setContentProtection(true);
      recorderHudWindow.setAlwaysOnTop(true, 'screen-saver');
    } catch (e) {
      debugLog('recorderHudWindow setContentProtection warning:', e);
    }

    recorderHudWindow.loadFile(path.join(__dirname, 'src', 'recorder-hud.html'));
    recorderHudWindow.once('ready-to-show', () => {
      if (recorderHudWindow && !recorderHudWindow.isDestroyed()) {
        recorderHudWindow.showInactive();
      }
    });
    recorderHudWindow.on('closed', () => {
      recorderHudWindow = null;
    });

    return { success: true };
  } catch (err) {
    debugLog('show-recorder-hud error:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('hide-recorder-hud', async () => {
  if (recorderHudWindow && !recorderHudWindow.isDestroyed()) {
    recorderHudWindow.destroy();
    recorderHudWindow = null;
  }
  restoreOverlayStateAfterSnip();
  if (!mainWindow) {
    createWindow(false);
  } else {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
  return { success: true };
});

ipcMain.on('update-recorder-hud-state', (event, state) => {
  if (recorderHudWindow && !recorderHudWindow.isDestroyed()) {
    recorderHudWindow.webContents.send('recorder-hud-state', state);
  }
});

ipcMain.on('recorder-hud-action', (event, action) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('recorder-hud-action-forward', action);
  }
});

function toLocalIsoDate(ts) {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function sortCapturesMetadata(metadata) {
  if (!Array.isArray(metadata)) return [];
  return metadata.sort((a, b) => {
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

// IPC: Persistent Captures Library & History
ipcMain.handle('get-captures-history', async () => {
  const metadata = sortCapturesMetadata(readCapturesMetadata());
  // Map files to base64 data URLs for fast renderer display
  const items = [];
  for (const item of metadata) {
    const filePath = path.join(capturesDir, item.filename);
    if (fs.existsSync(filePath)) {
      try {
        const fileBuf = await fs.promises.readFile(filePath);
        const parsedTs = typeof item.timestamp === 'number'
          ? item.timestamp
          : (parseInt(item.id, 10) || (await fs.promises.stat(filePath)).mtimeMs || Date.now());
        const isoDate = item.isoDate || toLocalIsoDate(parsedTs);
        items.push({
          id: item.id,
          filename: item.filename,
          time: item.time,
          date: item.date,
          timestamp: parsedTs,
          isoDate,
          pinned: !!item.pinned,
          pinnedAt: item.pinned ? (typeof item.pinnedAt === 'number' ? item.pinnedAt : parsedTs) : null,
          dataUrl: `data:image/png;base64,${fileBuf.toString('base64')}`
        });
      } catch (e) {
        console.warn('Failed to read capture file:', filePath, e);
      }
    }
  }
  return items;
});

ipcMain.handle('save-capture-to-history', async (event, dataUrl) => {
  try {
    ensureCapturesDir();
    const now = new Date();
    const ts = now.getTime();
    const id = ts.toString();
    const filename = `capture_${id}.png`;
    const filePath = path.join(capturesDir, filename);

    const base64Data = dataUrl.replace(/^data:image\/\w+;base64,/, '');
    await fs.promises.writeFile(filePath, Buffer.from(base64Data, 'base64'));

    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = now.toLocaleDateString();
    const isoDate = toLocalIsoDate(ts);

    const record = {
      id,
      filename,
      time: timeStr,
      date: dateStr,
      timestamp: ts,
      isoDate,
      pinned: false,
      pinnedAt: null
    };

    const metadata = readCapturesMetadata();
    metadata.unshift(record);
    sortCapturesMetadata(metadata);
    writeCapturesMetadata(metadata);

    return {
      id,
      filename,
      time: timeStr,
      date: dateStr,
      timestamp: ts,
      isoDate,
      pinned: false,
      pinnedAt: null,
      dataUrl
    };
  } catch (err) {
    console.error('Error saving capture to history:', err);
    throw err;
  }
});

ipcMain.handle('toggle-pin-capture-history', async (event, id) => {
  try {
    ensureCapturesDir();
    const metadata = readCapturesMetadata();
    const item = metadata.find((i) => i.id === id);
    if (!item) {
      return { success: false, error: 'Item not found' };
    }
    item.pinned = !item.pinned;
    item.pinnedAt = item.pinned ? Date.now() : null;
    sortCapturesMetadata(metadata);
    writeCapturesMetadata(metadata);
    return {
      success: true,
      id: item.id,
      pinned: item.pinned,
      pinnedAt: item.pinnedAt
    };
  } catch (err) {
    console.error('Error toggling pin capture:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('update-capture-in-history', async (event, { id, dataUrl }) => {
  try {
    ensureCapturesDir();
    const metadata = readCapturesMetadata();
    const item = metadata.find((i) => i.id === id);
    if (item && dataUrl) {
      const filePath = path.join(capturesDir, item.filename);
      const base64Data = dataUrl.replace(/^data:image\/\w+;base64,/, '');
      await fs.promises.writeFile(filePath, Buffer.from(base64Data, 'base64'));
      return { success: true };
    }
    return { success: false, error: 'Item not found' };
  } catch (err) {
    console.error('Error updating capture in history:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('delete-capture-from-history', async (event, idOrIds) => {
  try {
    ensureCapturesDir();
    let metadata = readCapturesMetadata();
    const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
    for (const id of ids) {
      const item = metadata.find((i) => i.id === id);
      if (item) {
        const filePath = path.join(capturesDir, item.filename);
        if (fs.existsSync(filePath)) {
          await fs.promises.unlink(filePath).catch(() => { });
        }
      }
    }
    metadata = metadata.filter((i) => !ids.includes(i.id));
    writeCapturesMetadata(metadata);
    return { success: true, deletedCount: ids.length };
  } catch (err) {
    console.error('Error deleting capture:', err);
    return { success: false, error: err.message };
  }
});

// IPC: Configurable Shortcuts API
ipcMain.handle('get-shortcuts-config', async () => {
  return readShortcutsConfig();
});

ipcMain.handle('set-shortcuts-config', async (event, newConfig) => {
  try {
    const cap = newConfig.capture || newConfig.captureScreen || DEFAULT_SHORTCUTS.capture;
    const tog = newConfig.toggleWindow || DEFAULT_SHORTCUTS.toggleWindow;
    const comb = newConfig.openCombiner || DEFAULT_SHORTCUTS.openCombiner;

    const clean = {
      capture: cap,
      captureScreen: cap,
      toggleWindow: tog,
      openCombiner: comb
    };
    writeShortcutsConfig(clean);
    const regResult = registerGlobalShortcuts();
    updateTrayMenu();
    return { success: true, config: clean, registered: regResult };
  } catch (err) {
    console.error('Failed to update shortcuts config:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('reset-shortcuts-config', async () => {
  try {
    writeShortcutsConfig(DEFAULT_SHORTCUTS);
    const regResult = registerGlobalShortcuts();
    updateTrayMenu();
    return { success: true, config: DEFAULT_SHORTCUTS, registered: regResult };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('clear-captures-history', async () => {
  try {
    ensureCapturesDir();
    const metadata = readCapturesMetadata();
    for (const item of metadata) {
      const filePath = path.join(capturesDir, item.filename);
      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath).catch(() => { });
      }
    }
    writeCapturesMetadata([]);
    return { success: true };
  } catch (err) {
    console.error('Error clearing history:', err);
    return { success: false, error: err.message };
  }
});

// IPC: Capture sources (Screens & Windows)
ipcMain.handle('get-sources', async (event, types = ['screen', 'window']) => {
  try {
    const sources = await desktopCapturer.getSources({
      types: types,
      thumbnailSize: { width: 480, height: 270 },
      fetchWindowIcons: true
    });

    return sources.map((source) => ({
      id: source.id,
      name: source.name,
      display_id: source.display_id,
      thumbnail: source.thumbnail.toDataURL(),
      appIcon: source.appIcon ? source.appIcon.toDataURL() : null
    }));
  } catch (error) {
    console.error('Error fetching capture sources:', error);
    throw error;
  }
});

// IPC: Clipboard
ipcMain.handle('copy-image-to-clipboard', async (event, dataUrl) => {
  return await writeImageToClipboard(dataUrl);
});

// IPC: Save Dialog & Hardened File Writing (only paths explicitly chosen via Save Dialog are writable!)
ipcMain.handle('save-file-dialog', async (event, { defaultName, defaultPath, filters }) => {
  try {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Capture',
      defaultPath: defaultName || 'SnapFlow-Capture.png',
      filters: filters || [
        { name: 'Images (PNG)', extensions: ['png'] },
        { name: 'JPEG Image', extensions: ['jpg', 'jpeg'] },
        { name: 'WebP Image', extensions: ['webp'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });
    if (result && !result.canceled && result.filePath) {
      approvedSavePaths.add(path.resolve(result.filePath));
    }
    return result;
  } catch (error) {
    console.error('Save dialog error:', error);
    return { canceled: true, error: error.message };
  }
});

ipcMain.handle('write-file', async (event, { filePath, dataUrl, bufferArray }) => {
  try {
    if (!filePath || typeof filePath !== 'string') {
      return { success: false, error: 'Missing file path' };
    }
    const resolvedPath = path.resolve(filePath);
    if (!approvedSavePaths.has(resolvedPath)) {
      debugLog('Blocked unauthorized write-file attempt:', resolvedPath);
      return { success: false, error: 'Unauthorized file path (must be chosen via Save dialog)' };
    }
    approvedSavePaths.delete(resolvedPath);

    if (dataUrl) {
      const base64Data = dataUrl.replace(/^data:image\/\w+;base64,/, '');
      const buffer = Buffer.from(base64Data, 'base64');
      await fs.promises.writeFile(resolvedPath, buffer);
    } else if (bufferArray) {
      const buffer = Buffer.from(bufferArray);
      await fs.promises.writeFile(resolvedPath, buffer);
    }
    return { success: true };
  } catch (error) {
    console.error('Write file error:', error);
    return { success: false, error: error.message };
  }
});

// ==========================================================
// IN-APP GITHUB HOT-PATCH AUTO-UPDATER & VERSION ROLLBACK
// ==========================================================
const updateConfigFile = path.join(app.getPath('userData'), 'update_config.json');
const versionBackupsDir = path.join(app.getPath('userData'), 'version_backups');
const localVersionFile = path.join(__dirname, 'version.json');

function readLocalVersionInfo() {
  try {
    if (fs.existsSync(localVersionFile)) {
      return JSON.parse(fs.readFileSync(localVersionFile, 'utf8').replace(/^\uFEFF/, ''));
    }
  } catch (e) {}
  return { version: app.getVersion() || '1.0.0', repo: '', branch: 'main' };
}

function normalizeRepoSlug(input) {
  if (!input || typeof input !== 'string') return '';
  let s = input.trim();
  s = s.replace(/^https?:\/\/(www\.)?github\.com\//i, '');
  s = s.replace(/\.git$/i, '').replace(/\/+$/, '');
  const parts = s.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return '';
}

function readUpdateSettings() {
  const localVer = readLocalVersionInfo();
  let saved = {};
  try {
    if (fs.existsSync(updateConfigFile)) {
      saved = JSON.parse(fs.readFileSync(updateConfigFile, 'utf8').replace(/^\uFEFF/, ''));
    }
  } catch (e) {}

  return {
    currentVersion: localVer.version || app.getVersion() || '1.2.1',
    repo: normalizeRepoSlug(saved.repo || localVer.repo || ''),
    branch: saved.branch || localVer.branch || 'main',
    autoUpdate: saved.autoUpdate !== undefined ? !!saved.autoUpdate : false
  };
}

function writeUpdateSettings(cfg) {
  const clean = {
    repo: normalizeRepoSlug(cfg.repo || ''),
    branch: (cfg.branch || 'main').trim() || 'main',
    autoUpdate: !!cfg.autoUpdate
  };
  fs.writeFileSync(updateConfigFile, JSON.stringify(clean, null, 2), 'utf8');
  return { ...clean, currentVersion: readLocalVersionInfo().version || '1.2.1' };
}

function compareSemver(vA, vB) {
  const a = String(vA || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const b = String(vB || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) > (b[i] || 0)) return 1;
    if ((a[i] || 0) < (b[i] || 0)) return -1;
  }
  return 0;
}

async function backupCurrentAppVersion(force = false) {
  try {
    const info = readLocalVersionInfo();
    const ver = String(info.version || app.getVersion() || '1.0.0').replace(/^v/i, '');
    const destDir = path.join(versionBackupsDir, `v${ver}`);
    if (!force && fs.existsSync(path.join(destDir, 'main.js'))) {
      return destDir;
    }
    await fs.promises.mkdir(destDir, { recursive: true });
    const filesToCopy = ['main.js', 'preload.js', 'package.json', 'version.json'];
    for (const f of filesToCopy) {
      const src = path.join(__dirname, f);
      if (fs.existsSync(src)) {
        await fs.promises.copyFile(src, path.join(destDir, f));
      }
    }
    for (const dirName of ['src', 'assets', 'mcp']) {
      const srcDir = path.join(__dirname, dirName);
      if (fs.existsSync(srcDir)) {
        await fs.promises.cp(srcDir, path.join(destDir, dirName), { recursive: true, force: true });
      }
    }
    debugLog('Backed up SnapFlow version locally:', ver, '->', destDir);
    return destDir;
  } catch (err) {
    debugLog('backupCurrentAppVersion warning:', err);
    return null;
  }
}

function listLocalBackups() {
  const out = [];
  try {
    if (!fs.existsSync(versionBackupsDir)) return out;
    const entries = fs.readdirSync(versionBackupsDir, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const dirPath = path.join(versionBackupsDir, ent.name);
      if (!fs.existsSync(path.join(dirPath, 'main.js'))) continue;
      let ver = ent.name.replace(/^v/i, '');
      let releaseDate = '';
      let changelog = [];
      const verFile = path.join(dirPath, 'version.json');
      if (fs.existsSync(verFile)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(verFile, 'utf8').replace(/^\uFEFF/, ''));
          if (parsed.version) ver = String(parsed.version).replace(/^v/i, '');
          if (parsed.releaseDate) releaseDate = parsed.releaseDate;
          if (Array.isArray(parsed.changelog)) changelog = parsed.changelog;
        } catch (_) {}
      }
      out.push({
        version: ver,
        releaseDate,
        changelog,
        hasLocalBackup: true
      });
    }
  } catch (err) {
    debugLog('listLocalBackups error:', err);
  }
  return out;
}

function buildMergedVersionList(remoteData, fallbackZipPrefix, currentVersion) {
  const map = new Map();
  const upsert = (entry) => {
    if (!entry || !entry.version) return;
    const ver = String(entry.version).replace(/^v/i, '');
    const prev = map.get(ver) || {
      version: ver,
      releaseDate: '',
      changelog: [],
      downloadUrl: '',
      hasLocalBackup: false,
      isCurrent: false
    };
    const normalizeNotes = (c) => Array.isArray(c) ? c : (typeof c === 'string' && c.trim() ? [c.trim()] : []);
    const incomingNotes = normalizeNotes(entry.changelog);
    map.set(ver, {
      version: ver,
      releaseDate: entry.releaseDate || prev.releaseDate || '',
      changelog: incomingNotes.length > 0 ? incomingNotes : prev.changelog,
      downloadUrl: entry.downloadUrl || prev.downloadUrl || '',
      sha256: entry.sha256 || prev.sha256 || '',
      hasLocalBackup: !!(entry.hasLocalBackup || prev.hasLocalBackup),
      isCurrent: compareSemver(ver, currentVersion) === 0
    });
  };

  // 1. Local version.json history (useful offline)
  const localInfo = readLocalVersionInfo();
  if (Array.isArray(localInfo.versions)) {
    for (const v of localInfo.versions) upsert(v);
  }
  upsert({
    version: currentVersion,
    releaseDate: localInfo.releaseDate || '',
    changelog: Array.isArray(localInfo.changelog) ? localInfo.changelog : []
  });

  // 2. Local version backups on disk
  for (const b of listLocalBackups()) {
    upsert(b);
  }

  // 3. Remote GitHub version.json history & latest
  if (remoteData) {
    if (Array.isArray(remoteData.versions)) {
      for (const v of remoteData.versions) {
        const ver = String(v.version || '').replace(/^v/i, '');
        const defaultUrl = fallbackZipPrefix ? `${fallbackZipPrefix}/v${ver}.zip` : '';
        upsert({
          ...v,
          version: ver,
          downloadUrl: v.downloadUrl || defaultUrl
        });
      }
    }
    if (remoteData.version) {
      upsert({
        version: remoteData.version,
        releaseDate: remoteData.releaseDate || '',
        changelog: Array.isArray(remoteData.changelog) ? remoteData.changelog : [],
        downloadUrl: remoteData.downloadUrl || (fallbackZipPrefix ? `${fallbackZipPrefix}/app-update.zip` : '')
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => compareSemver(b.version, a.version));
}

ipcMain.handle('get-update-settings', () => {
  return readUpdateSettings();
});

ipcMain.handle('save-update-settings', (event, cfg) => {
  return writeUpdateSettings(cfg || {});
});

ipcMain.handle('get-version-history', () => {
  const settings = readUpdateSettings();
  const localInfo = readLocalVersionInfo();
  return {
    currentVersion: settings.currentVersion,
    releaseDate: localInfo.releaseDate || '',
    changelog: Array.isArray(localInfo.changelog)
      ? localInfo.changelog
      : (typeof localInfo.changelog === 'string' && localInfo.changelog.trim() ? [localInfo.changelog.trim()] : []),
    versions: buildMergedVersionList(null, '', settings.currentVersion)
  };
});

ipcMain.handle('check-for-update', async () => {
  const settings = readUpdateSettings();
  if (!settings.repo) {
    return {
      configured: false,
      hasUpdate: false,
      currentVersion: settings.currentVersion,
      repo: '',
      versions: buildMergedVersionList(null, '', settings.currentVersion)
    };
  }

  const ts = Date.now();
  const candidateUrls = [
    {
      versionUrl: `https://raw.githubusercontent.com/${settings.repo}/${settings.branch}/version.json?t=${ts}`,
      releasesPrefix: `https://raw.githubusercontent.com/${settings.repo}/${settings.branch}/releases`,
      defaultZipUrl: `https://raw.githubusercontent.com/${settings.repo}/${settings.branch}/releases/app-update.zip`
    }
  ];

  try {
    let remoteData = null;
    let fallbackZip = '';
    let releasesPrefix = '';
    for (const c of candidateUrls) {
      const resp = await fetch(c.versionUrl, { cache: 'no-store' });
      if (resp.ok) {
        remoteData = await resp.json();
        fallbackZip = c.defaultZipUrl;
        releasesPrefix = c.releasesPrefix;
        break;
      }
    }

    if (!remoteData || !remoteData.version) {
      return {
        configured: true,
        hasUpdate: false,
        currentVersion: settings.currentVersion,
        repo: settings.repo,
        versions: buildMergedVersionList(null, '', settings.currentVersion),
        error: 'ไม่พบไฟล์ version.json บน GitHub Repository ที่ระบุ (ตรวจสอบว่า Push ขึ้น GitHub และตั้งเป็น Public แล้ว)'
      };
    }

    const hasUpdate = compareSemver(remoteData.version, settings.currentVersion) > 0;
    const versions = buildMergedVersionList(remoteData, releasesPrefix, settings.currentVersion);
    return {
      configured: true,
      hasUpdate,
      currentVersion: settings.currentVersion,
      latestVersion: remoteData.version,
      releaseDate: remoteData.releaseDate || '',
      changelog: Array.isArray(remoteData.changelog) ? remoteData.changelog : [],
      downloadUrl: remoteData.downloadUrl || fallbackZip,
      sha256: remoteData.sha256 || '',
      versions,
      repo: settings.repo,
      autoUpdate: settings.autoUpdate
    };
  } catch (err) {
    return {
      configured: true,
      hasUpdate: false,
      currentVersion: settings.currentVersion,
      repo: settings.repo,
      versions: buildMergedVersionList(null, '', settings.currentVersion),
      error: 'เชื่อมต่อ GitHub ไม่สำเร็จ: ' + err.message
    };
  }
});

function isStrictSemver(ver) {
  return typeof ver === 'string' && /^\d+\.\d+\.\d+$/.test(ver);
}

function isAllowedUpdateUrl(urlStr, settings) {
  try {
    const u = new URL(String(urlStr || '').trim());
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    const repo = String((settings && settings.repo) || 'wiraphong-work/SnapFlow').toLowerCase();
    const pathLower = u.pathname.toLowerCase();
    if (host === 'raw.githubusercontent.com' && pathLower.startsWith(`/${repo}/`) && pathLower.endsWith('.zip')) {
      return true;
    }
    if (host === 'github.com' && pathLower.startsWith(`/${repo}/releases/`) && pathLower.endsWith('.zip')) {
      return true;
    }
    return false;
  } catch (_) {
    return false;
  }
}

async function copyAllowlistedUpdateFiles(extractDir, targetDir) {
  const ALLOWED_ENTRIES = ['main.js', 'preload.js', 'package.json', 'version.json', 'src', 'assets', 'mcp'];
  const baseResolved = path.resolve(extractDir);
  for (const name of ALLOWED_ENTRIES) {
    const srcPath = path.resolve(extractDir, name);
    if (!srcPath.startsWith(baseResolved + path.sep)) {
      throw new Error('ตรวจพบพาธไฟล์ผิดปกติในแพ็กเกจอัปเดต');
    }
    if (fs.existsSync(srcPath)) {
      const stat = await fs.promises.lstat(srcPath);
      if (stat.isSymbolicLink()) {
        throw new Error('ตรวจพบ Symlink ที่ไม่ได้รับอนุญาตในแพ็กเกจอัปเดต');
      }
      await fs.promises.cp(srcPath, path.join(targetDir, name), { recursive: true, force: true });
    }
  }
}

ipcMain.handle('consume-post-update-notice', () => {
  const notice = pendingPostUpdateNotice;
  pendingPostUpdateNotice = null;
  return notice;
});

ipcMain.handle('apply-app-update', async (event, payload) => {
  try {
    const currentVerBeforeUpdate = String(readLocalVersionInfo().version || app.getVersion() || '1.0.0').replace(/^v/i, '');
    const opts = (typeof payload === 'string')
      ? { downloadUrl: payload }
      : (payload || {});
    const rawVer = opts.version ? String(opts.version).replace(/^v/i, '').trim() : '';
    if (rawVer && !isStrictSemver(rawVer)) {
      throw new Error('รูปแบบหมายเลขเวอร์ชันไม่ถูกต้อง');
    }
    const targetVer = rawVer;
    const updateAction = (targetVer && compareSemver(targetVer, currentVerBeforeUpdate) < 0) ? 'rollback' : 'update';
    const downloadUrl = opts.downloadUrl || '';
    const expectedSha256 = (opts.sha256 && /^[a-f0-9]{64}$/i.test(String(opts.sha256).trim()))
      ? String(opts.sha256).trim().toLowerCase()
      : '';

    let localBackupPath = '';
    if (targetVer) {
      const candidate = path.resolve(versionBackupsDir, `v${targetVer}`);
      if (candidate.startsWith(path.resolve(versionBackupsDir) + path.sep)) {
        localBackupPath = candidate;
      }
    }

    // Always backup current version first so user can safely roll back anytime!
    await backupCurrentAppVersion(true);

    // Case 1: Instant local backup rollback/switch (works even offline!)
    if (localBackupPath && fs.existsSync(path.join(localBackupPath, 'main.js')) && (opts.useLocalBackup || !downloadUrl)) {
      debugLog('Restoring SnapFlow from local version backup:', localBackupPath);
      await copyAllowlistedUpdateFiles(localBackupPath, __dirname);
      relaunchAfterUpdate({ fromVersion: currentVerBeforeUpdate, toVersion: targetVer, action: updateAction });
      return { success: true, restoredFromBackup: true };
    }

    if (!downloadUrl) {
      throw new Error('ไม่มีลิงก์ไฟล์แพ็กเกจหรือไฟล์สำรองในเครื่องสำหรับเวอร์ชันนี้');
    }

    const settings = readUpdateSettings();
    if (!isAllowedUpdateUrl(downloadUrl, settings)) {
      debugLog('Blocked untrusted update downloadUrl:', downloadUrl);
      throw new Error('ลิงก์ดาวน์โหลดอัปเดตไม่อยู่ใน GitHub Repository ที่ได้รับอนุญาต');
    }

    const resp = await fetch(downloadUrl, { cache: 'no-store' });
    if (!resp.ok) {
      // Fallback to local backup if remote download returned 404
      if (localBackupPath && fs.existsSync(path.join(localBackupPath, 'main.js'))) {
        debugLog('Remote zip unavailable, falling back to local backup:', localBackupPath);
        await copyAllowlistedUpdateFiles(localBackupPath, __dirname);
        relaunchAfterUpdate({ fromVersion: currentVerBeforeUpdate, toVersion: targetVer, action: updateAction });
        return { success: true, restoredFromBackup: true };
      }
      throw new Error(`ดาวน์โหลดแพ็กเกจอัปเดตไม่สำเร็จ (HTTP ${resp.status})`);
    }

    const arrayBuf = await resp.arrayBuffer();
    const zipBuffer = Buffer.from(arrayBuf);

    // Verify SHA-256 package integrity when checksum is provided
    if (expectedSha256) {
      const actualSha256 = crypto.createHash('sha256').update(zipBuffer).digest('hex').toLowerCase();
      if (actualSha256 !== expectedSha256) {
        debugLog('Update SHA-256 mismatch!', { expectedSha256, actualSha256 });
        throw new Error('ไฟล์อัปเดตไม่ผ่านการตรวจสอบความถูกต้อง (SHA-256 mismatch) — ยกเลิกการติดตั้งเพื่อความปลอดภัย');
      }
      debugLog('Verified update package SHA-256:', actualSha256);
    }

    const tempDir = app.getPath('temp');
    const zipPath = path.join(tempDir, `snapflow_update_${Date.now()}.zip`);
    const extractDir = path.join(tempDir, `snapflow_extract_${Date.now()}`);
    await fs.promises.writeFile(zipPath, zipBuffer);
    await fs.promises.mkdir(extractDir, { recursive: true });

    // Extract using Windows native PowerShell Expand-Archive
    await new Promise((resolve, reject) => {
      const ps = spawn('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`
      ], { windowsHide: true });
      ps.on('exit', (code) => {
        if (code === 0) resolve();
        else reject(new Error('แตกไฟล์อัปเดตไม่สำเร็จ (Exit code ' + code + ')'));
      });
      ps.on('error', reject);
    });

    // Verify package integrity before overwriting __dirname
    const checkMain = path.join(extractDir, 'main.js');
    if (!fs.existsSync(checkMain)) {
      throw new Error('โครงสร้างไฟล์แพ็กเกจอัปเดตไม่ถูกต้อง (ไม่พบ main.js)');
    }

    // Copy ONLY allowlisted app files into current app directory (resources/app)
    await copyAllowlistedUpdateFiles(extractDir, __dirname);

    // Cleanup temporary files
    await fs.promises.unlink(zipPath).catch(() => {});
    await fs.promises.rm(extractDir, { recursive: true, force: true }).catch(() => {});

    // Relaunch updated app seamlessly & bring Editor + Popup to foreground!
    relaunchAfterUpdate({ fromVersion: currentVerBeforeUpdate, toVersion: targetVer, action: updateAction });
    return { success: true };
  } catch (err) {
    debugLog('apply-app-update error:', err);
    return { success: false, error: err.message };
  }
});
