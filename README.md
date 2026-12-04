<p align="center">
  <a href="https://snapflow.work/">
    <img src="docs/og-banner.png" alt="SnapFlow — Fast Windows Screen Capture, Smart Annotator & Built-in AI / MCP" width="100%" />
  </a>
</p>

<p align="center">
  <strong>English</strong> &nbsp;|&nbsp; <a href="README.th.md">ภาษาไทย (Thai)</a>
</p>

<p align="center">
  <a href="https://snapflow.work/"><img src="https://img.shields.io/badge/Website-snapflow.work-0284c7?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Official Website" /></a>
  <a href="https://github.com/wiraphong-work/SnapFlow/releases/latest"><img src="https://img.shields.io/github/v/release/wiraphong-work/SnapFlow?style=for-the-badge&color=10b981" alt="Latest Release" /></a>
  <a href="https://snapflow.work/#downloads"><img src="https://img.shields.io/github/downloads/wiraphong-work/SnapFlow/total?style=for-the-badge&color=6366f1" alt="Total Downloads" /></a>
  <img src="https://img.shields.io/badge/Platform-Windows%2064--bit-0078D6?style=for-the-badge&logo=windows&logoColor=white" alt="Windows 64-bit" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-f59e0b?style=for-the-badge" alt="MIT License" /></a>
</p>

# SnapFlow

**SnapFlow** is a fast, free, portable screen capture, scrolling stitcher, smart annotator, screen recorder, and **zero-dependency Built-in AI / MCP Server** for **Windows 10 & 11 (64-bit)**.

> **🌐 Official Download Portal (All Versions):** **[https://snapflow.work/](https://snapflow.work/)** *(Dark/Light theme · EN/TH · Live multi-version archive)*

---

## 📥 Download & Quick Start (No Installer Needed)

1. Visit **[https://snapflow.work/](https://snapflow.work/)** *(or [GitHub Releases](https://github.com/wiraphong-work/SnapFlow/releases/latest))*
2. Download `SnapFlow-vX.X.X-win64.zip`
3. Extract anywhere and double-click **`SnapFlow.exe`** — ready immediately with zero admin privileges required.

---

## ✨ Key Features

- **🎯 Smart Auto-Detect & 1-Click Capture (`Ctrl+Q`)** — Hover to automatically detect windows and child panels (Win32 DWM shadow-trimmed). Click once for instant capture, press `Shift` to toggle full window vs. sub-panel, or click-and-drag freely.
- **🖥️ Dual-Monitor Mixed-DPI & Cross-Monitor Drag Capture (1:1 Native)** — Dedicated per-display overlays render at true `1:1` native resolution on Mixed-DPI setups (e.g., `100%` external monitor + `150%` laptop display) with zero shrinking or overlap, plus 60fps synchronized cross-monitor drag selection and seamless stitching.
- **📜 Auto-Scroll & Panoramic Capture** — Capture long web pages, chats, and spreadsheets into one sharp stitched image with a live floating HUD and a multi-image **Combiner**.
- **🎨 Smart Annotator, Privacy Blur & Screen Pinning** — Arrows, continuous `1-2-3` step counters, dynamic-tail callouts, live privacy masks (`Pixelate` / `Smooth Blur` / `Solid Mask`), persistent pinned History (`📌`), and always-on-top floating screen pins (`Ctrl+P`).
- **🤖 Built-in AI / MCP Server (14 Native Tools — Zero Node.js Install)** — Runs directly on `SnapFlow.exe`'s embedded Node + SQLite FTS5 runtime (`ELECTRON_RUN_AS_NODE=1`). Click **`🤖 AI / MCP`** inside the app for 1-click setup with **Antigravity**, **Claude Desktop**, or **Cursor**.
- **⚡ Floating Quick Bar & Hidden Video Recorder** — Multi-monitor edge-docked Quick Bar plus a floating video recorder HUD automatically excluded from recordings.
- **🔄 3-Second SHA-256 Hot-Patch Updates & Offline Rollback** — Click **`🔄 Updates`** inside SnapFlow to patch (~380 KB) in 3 seconds with automatic local version backups and 100% preserved capture history in `%APPDATA%\SnapFlow\`.

---

## 🤖 Built-in AI / MCP Tools

Connect your AI assistant in 1 click from **`🤖 AI / MCP`** inside SnapFlow:

| Capability | MCP Tools |
| :--- | :--- |
| **Inspect & Search History** | `snapflow_status`, `snapflow_list_captures`, `snapflow_get_capture`, `snapflow_pin_history` |
| **Remote Capture & Window Control** | `snapflow_trigger_capture`, `snapflow_open_in_editor`, `snapflow_float_image`, `snapflow_float_note` |
| **AI Image Markup & Privacy** | `snapflow_annotate_capture`, `snapflow_redact_capture` |
| **Docs, Issues & OCR Memory** | `snapflow_export_sop_manual`, `snapflow_create_github_issue`, `snapflow_index_capture`, `snapflow_search_memory` |

---

## ⌨️ Default Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+Q` | Start Screen Capture (Auto-Detect / Drag / Auto-Scroll) |
| `Ctrl+Shift+S` | Show / Hide SnapFlow Editor |
| `Ctrl+Shift+M` | Open Image Combiner |
| `Ctrl+P` | Float Current Image Always-On-Top |
| `Ctrl+C` / `Ctrl+S` | Copy to Clipboard / Save Image |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo (layout-independent) |

---

## 🔒 Security & Privacy

- All BrowserWindows run with strict `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and explicit Content-Security-Policy (CSP).
- In-app updater enforces HTTPS GitHub URL allowlists, file entry allowlists, and SHA-256 checksum verification.
- Local MCP Control Bridge binds strictly to `127.0.0.1` with a per-session 256-bit random Bearer token.
- All captures and OCR memory remain 100% local on your machine (`%APPDATA%\SnapFlow\`).

---

## 🐞 Feedback & Issues

Found a bug or have a feature idea? Open an issue on [GitHub Issues](https://github.com/wiraphong-work/SnapFlow/issues/new).

---

## 📄 License

Released under the [MIT License](LICENSE) © 2026 [wiraphong-work](https://github.com/wiraphong-work).
