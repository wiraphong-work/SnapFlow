#!/usr/bin/env node
/**
 * ==========================================================
 * SNAPFLOW BUILT-IN ZERO-DEPENDENCY MCP SERVER (Stdio JSON-RPC 2.0)
 * ==========================================================
 * Runs directly via SnapFlow.exe (ELECTRON_RUN_AS_NODE=1) or Node.js 22+
 * with ZERO external npm dependencies!
 *
 * Exposes 13 tools covering all 6 SnapFlow AI workflows:
 *  1. Vision Context Bridge (status, list, get latest image, pin history)
 *  2. Auto-SOP Manual Export (Standalone HTML print-to-PDF & Markdown)
 *  3. Bug Report -> GitHub Issue Creator
 *  4. Bidirectional SnapFlow Control (capture, open editor, float image & sticky notes)
 *  5. Smart Privacy Guard (Solid / Pixelate / Blur redaction)
 *  6. Screenshot Memory Search (SQLite FTS5 + Thai substring search + Windows Native OCR)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import {
  getCapturesDir,
  getMemoryDbFile,
  readCapturesMetadata,
  readPngDimensions,
  resolveCapture,
  savePngBufferToHistory,
  setCapturePinnedInHistory,
  toLocalIsoDate,
  getMemoryMap,
  getMemoryRecord,
  upsertMemoryRecord,
  searchMemory
} from './lib/store.mjs';
import { callSnapFlowBridge, getBridgeInfo } from './lib/bridge-client.mjs';
import { redactImageFile, annotateImageFile, cropImageFile, renderNoteCardPng, runWindowsOcr } from './lib/image-ops.mjs';
import { exportSopManual } from './lib/sop-exporter.mjs';
import { createGitHubIssueFromCapture } from './lib/github-issues.mjs';

const SERVER_INFO = { name: 'snapflow-mcp', version: '1.0.0' };
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

function jsonText(obj) {
  return { type: 'text', text: JSON.stringify(obj, null, 2) };
}

function errorResult(message, extra = null) {
  return {
    isError: true,
    content: [jsonText({ ok: false, error: String(message), ...(extra || {}) })]
  };
}

// ==========================================================
// TOOL DEFINITIONS (JSON Schema 2020-12 / MCP Standard)
// ==========================================================
const TOOLS = [
  {
    name: 'snapflow_status',
    title: 'SnapFlow Status',
    description: 'Check whether the SnapFlow desktop app MCP bridge is online, total captures in library, and memory index statistics.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    handler: async () => {
      const captures = readCapturesMetadata();
      const memMap = getMemoryMap();
      const bridgeInfo = getBridgeInfo();
      const bridgeStatus = bridgeInfo
        ? await callSnapFlowBridge('/status', { method: 'GET', timeoutMs: 3000 })
        : { ok: false, offline: true };
      return {
        content: [
          jsonText({
            ok: true,
            runtime: { node: process.versions.node, electron: process.versions.electron || null },
            capturesDir: getCapturesDir(),
            memoryDbFile: getMemoryDbFile(),
            totalCaptures: captures.length,
            pinnedCaptures: captures.filter((c) => c.pinned).length,
            indexedCaptures: memMap.size,
            desktopBridge: bridgeStatus
          })
        ]
      };
    }
  },
  {
    name: 'snapflow_list_captures',
    title: 'List SnapFlow Captures',
    description: 'List screenshots stored in SnapFlow Captures History & Library, with optional date range, pinned-only filter, and indexed memory metadata.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max number of items to return (default 15)' },
        pinnedOnly: { type: 'boolean', description: 'Only return pinned captures' },
        dateFrom: { type: 'string', description: 'Filter start date YYYY-MM-DD' },
        dateTo: { type: 'string', description: 'Filter end date YYYY-MM-DD' }
      }
    },
    handler: async ({ limit = 15, pinnedOnly = false, dateFrom = '', dateTo = '' } = {}) => {
      const capturesDir = getCapturesDir();
      const meta = readCapturesMetadata();
      const memMap = getMemoryMap();
      const items = [];
      const maxItems = Math.max(1, Math.min(100, Number(limit) || 15));

      for (const m of meta) {
        const filePath = path.join(capturesDir, m.filename);
        if (!fs.existsSync(filePath)) continue;
        const ts = typeof m.timestamp === 'number' ? m.timestamp : (parseInt(m.id, 10) || 0);
        const isoDate = m.isoDate || toLocalIsoDate(ts);
        if (pinnedOnly && !m.pinned) continue;
        if (dateFrom && isoDate < dateFrom) continue;
        if (dateTo && isoDate > dateTo) continue;

        const dims = readPngDimensions(filePath);
        const mem = memMap.get(String(m.id)) || null;
        items.push({
          id: String(m.id),
          isoDate,
          time: m.time || '',
          pinned: !!m.pinned,
          width: dims.width,
          height: dims.height,
          filePath,
          title: mem?.title || '',
          summary: mem?.summary || '',
          tags: mem?.tags || []
        });
        if (items.length >= maxItems) break;
      }

      return {
        content: [jsonText({ ok: true, count: items.length, totalInLibrary: meta.length, captures: items })]
      };
    }
  },
  {
    name: 'snapflow_get_capture',
    title: 'Get SnapFlow Capture Image',
    description: 'Fetch a screenshot from SnapFlow History by captureId (or omit/pass "latest" for the most recent capture). Returns both metadata and the PNG image directly into AI vision context.',
    inputSchema: {
      type: 'object',
      properties: {
        captureId: { type: 'string', description: 'Capture ID or "latest" (default: latest screenshot)' },
        includeImage: { type: 'boolean', description: 'Include base64 PNG image in response (default: true)' }
      }
    },
    handler: async ({ captureId = 'latest', includeImage = true } = {}) => {
      const cap = resolveCapture(captureId);
      if (!cap) return errorResult(`Capture not found: ${captureId}`);
      const mem = getMemoryRecord(cap.id);
      const content = [
        jsonText({
          ok: true,
          capture: {
            id: cap.id,
            isoDate: cap.isoDate,
            time: cap.time,
            pinned: cap.pinned,
            width: cap.width,
            height: cap.height,
            sizeBytes: cap.sizeBytes,
            filePath: cap.filePath,
            memory: mem
          }
        })
      ];
      if (includeImage !== false) {
        const b64 = fs.readFileSync(cap.filePath).toString('base64');
        content.push({ type: 'image', data: b64, mimeType: 'image/png' });
      }
      return { content };
    }
  },
  {
    name: 'snapflow_pin_history',
    title: 'Pin/Unpin Capture in History',
    description: 'Pin a capture so it always stays at the #1 first position in SnapFlow History & Library, or unpin it.',
    inputSchema: {
      type: 'object',
      required: ['captureId'],
      properties: {
        captureId: { type: 'string', description: 'Capture ID to pin or unpin' },
        pinned: { type: 'boolean', description: 'true to pin, false to unpin; omit to toggle' }
      }
    },
    handler: async ({ captureId, pinned } = {}) => {
      if (!captureId) return errorResult('captureId is required');
      const updated = setCapturePinnedInHistory(captureId, pinned);
      if (!updated) return errorResult(`Capture ID not found: ${captureId}`);
      await callSnapFlowBridge('/refresh-history', {
        body: { toast: updated.pinned ? '📌 ปักหมุดภาพให้อยู่อันแรกแล้ว (via MCP)' : 'ยกเลิกปักหมุดภาพแล้ว (via MCP)' }
      });
      return {
        content: [jsonText({ ok: true, id: updated.id, pinned: !!updated.pinned, pinnedAt: updated.pinnedAt || null })]
      };
    }
  },
  {
    name: 'snapflow_trigger_capture',
    title: 'Trigger SnapFlow Screen Capture',
    description: 'Command SnapFlow desktop app to capture the screen. "fullscreen" captures immediately and returns the PNG image directly; interactive modes ("region", "scroll-down", "scroll-right", "panoramic") open the SnapFlow Snipper overlay.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['fullscreen', 'region', 'scroll-down', 'scroll-right', 'panoramic'], description: 'Capture mode (default: fullscreen)' },
        openEditor: { type: 'boolean', description: 'Bring SnapFlow Editor to front after fullscreen capture (default: false)' },
        hideSnapFlow: { type: 'boolean', description: 'Hide SnapFlow window before fullscreen capture (default: true)' },
        copyToClipboard: { type: 'boolean', description: 'Copy captured image to clipboard (default: false)' },
        includeImage: { type: 'boolean', description: 'Return captured PNG image directly to AI (default: true for fullscreen)' },
        crop: {
          type: 'object',
          description: 'Optional crop rectangle applied right after fullscreen capture (pixel or normalized 0..1)',
          properties: {
            x: { type: 'number', minimum: 0 },
            y: { type: 'number', minimum: 0 },
            width: { type: 'number', exclusiveMinimum: 0 },
            height: { type: 'number', exclusiveMinimum: 0 },
            normalized: { type: 'boolean' }
          },
          required: ['x', 'y', 'width', 'height']
        }
      }
    },
    handler: async ({ mode = 'fullscreen', openEditor = false, hideSnapFlow = true, copyToClipboard = false, includeImage = true, crop = null } = {}) => {
      const res = await callSnapFlowBridge('/capture', {
        body: { mode, openEditor, hideSnapFlow, copyToClipboard },
        timeoutMs: 20000
      });
      if (!res.ok) return errorResult(res.error || 'Capture bridge call failed', res);

      if (mode === 'fullscreen' && crop && res.capture?.filePath && fs.existsSync(res.capture.filePath)) {
        const tmpCrop = path.join(os.tmpdir(), `snapflow_capcrop_${Date.now()}.png`);
        const dims = await cropImageFile(res.capture.filePath, tmpCrop, crop);
        fs.copyFileSync(tmpCrop, res.capture.filePath);
        try { fs.unlinkSync(tmpCrop); } catch { }
        res.capture.width = dims.width || res.capture.width;
        res.capture.height = dims.height || res.capture.height;
        res.cropped = true;
        await callSnapFlowBridge('/refresh-history', { body: { selectCaptureId: openEditor ? res.capture.id : null } });
      }

      const content = [jsonText(res)];
      if (mode === 'fullscreen' && includeImage !== false && res.capture?.filePath && fs.existsSync(res.capture.filePath)) {
        const b64 = fs.readFileSync(res.capture.filePath).toString('base64');
        content.push({ type: 'image', data: b64, mimeType: 'image/png' });
      }
      return { content };
    }
  },
  {
    name: 'snapflow_open_in_editor',
    title: 'Open Capture in SnapFlow Editor',
    description: 'Open a specific capture (or latest) in the SnapFlow desktop Editor window and bring SnapFlow to the front.',
    inputSchema: {
      type: 'object',
      properties: {
        captureId: { type: 'string', description: 'Capture ID or "latest"' }
      }
    },
    handler: async ({ captureId = 'latest' } = {}) => {
      const cap = resolveCapture(captureId);
      if (!cap) return errorResult(`Capture not found: ${captureId}`);
      const res = await callSnapFlowBridge('/open-capture', { body: { captureId: cap.id } });
      if (!res.ok) return errorResult(res.error || 'Failed to open capture in SnapFlow', res);
      return { content: [jsonText({ ok: true, captureId: cap.id, filePath: cap.filePath })] };
    }
  },
  {
    name: 'snapflow_float_image',
    title: 'Float Image Always-On-Top',
    description: 'Open a SnapFlow capture as a draggable, zoomable Always-On-Top floating reference window on the user screen.',
    inputSchema: {
      type: 'object',
      properties: {
        captureId: { type: 'string', description: 'Capture ID or "latest"' }
      }
    },
    handler: async ({ captureId = 'latest' } = {}) => {
      const cap = resolveCapture(captureId);
      if (!cap) return errorResult(`Capture not found: ${captureId}`);
      const res = await callSnapFlowBridge('/float-image', { body: { captureId: cap.id } });
      if (!res.ok) return errorResult(res.error || 'Failed to float image', res);
      return { content: [jsonText({ ok: true, pinWindowId: res.pinId, captureId: cap.id })] };
    }
  },
  {
    name: 'snapflow_float_note',
    title: 'Float Sticky Note / Cheat Sheet on Screen',
    description: 'Render a clean Always-On-Top floating note card / checklist / cheat sheet (supports Thai & English) and display it over the user desktop via SnapFlow.',
    inputSchema: {
      type: 'object',
      required: ['title', 'items'],
      properties: {
        title: { type: 'string', description: 'Header title of the floating card' },
        items: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 20, description: 'Bullet points / checklist lines to display' },
        footer: { type: 'string', description: 'Optional footer hint line' },
        theme: { type: 'string', enum: ['blue', 'amber', 'green', 'rose', 'slate'], description: 'Card color theme (default: blue)' },
        width: { type: 'integer', minimum: 300, maximum: 720, description: 'Card width in pixels (default: 420)' }
      }
    },
    handler: async ({ title, items, footer = 'SnapFlow AI Note • Scroll to zoom • Esc to close', theme = 'blue', width = 420 } = {}) => {
      try {
        if (!title || !Array.isArray(items) || items.length === 0) {
          return errorResult('title and non-empty items array are required');
        }
        const rendered = await renderNoteCardPng({ title, items, footer, theme, width });
        const res = await callSnapFlowBridge('/float-image', {
          body: { dataUrl: rendered.dataUrl, width: rendered.width, height: rendered.height }
        });
        if (!res.ok) return errorResult(res.error || 'Failed to display floating note', res);
        return {
          content: [jsonText({ ok: true, pinWindowId: res.pinId, width: rendered.width, height: rendered.height, title })]
        };
      } catch (err) {
        return errorResult(err.message);
      }
    }
  },
  {
    name: 'snapflow_annotate_capture',
    title: 'Annotate Capture (Boxes, Arrows, Steps, Callouts, Highlights)',
    description: 'Programmatically draw polished SnapFlow annotations (rect box, ellipse, highlight, arrow, numbered step badge, callout with pointer, text, or blur/redact) onto a capture! Ideal after an AI browser/desktop agent clicks a page and wants to highlight buttons/fields automatically. Supports pixel OR normalized 0..1 coordinates.',
    inputSchema: {
      type: 'object',
      required: ['annotations'],
      properties: {
        captureId: { type: 'string', description: 'Capture ID or "latest"' },
        annotations: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['type'],
            properties: {
              type: { type: 'string', enum: ['rect', 'ellipse', 'highlight', 'arrow', 'step', 'callout', 'text', 'redact', 'blur'] },
              x: { type: 'number', minimum: 0 },
              y: { type: 'number', minimum: 0 },
              width: { type: 'number', exclusiveMinimum: 0 },
              height: { type: 'number', exclusiveMinimum: 0 },
              x1: { type: 'number', minimum: 0 },
              y1: { type: 'number', minimum: 0 },
              x2: { type: 'number', minimum: 0 },
              y2: { type: 'number', minimum: 0 },
              tailX: { type: 'number', minimum: 0 },
              tailY: { type: 'number', minimum: 0 },
              number: { type: 'integer', minimum: 1 },
              radius: { type: 'number', minimum: 8 },
              text: { type: 'string' },
              label: { type: 'string' },
              color: { type: 'string', description: 'Hex color e.g. #EF4444, #0066FF, #F59E0B' },
              fillColor: { type: 'string' },
              bgColor: { type: 'string' },
              strokeWidth: { type: 'number', minimum: 1, maximum: 24 },
              fontSize: { type: 'number', minimum: 8, maximum: 72 },
              opacity: { type: 'number', minimum: 0.05, maximum: 1 },
              mode: { type: 'string', enum: ['solid', 'pixelate', 'blur'] },
              normalized: { type: 'boolean', description: 'true when coordinates are 0..1 percentages of image width/height' }
            }
          }
        },
        saveAsNew: { type: 'boolean', description: 'Save annotated image as a new History capture (default: true so original stays clean)' },
        openInEditor: { type: 'boolean', description: 'Open annotated capture in SnapFlow Editor (default: true)' },
        includeImage: { type: 'boolean', description: 'Return annotated PNG preview directly to AI (default: true)' }
      }
    },
    handler: async ({ captureId = 'latest', annotations, saveAsNew = true, openInEditor = true, includeImage = true } = {}) => {
      try {
        const cap = resolveCapture(captureId);
        if (!cap) return errorResult(`Capture not found: ${captureId}`);

        const tmpOut = path.join(os.tmpdir(), `snapflow_annotated_${Date.now()}.png`);
        const dims = await annotateImageFile(cap.filePath, tmpOut, annotations);
        const outBuf = fs.readFileSync(tmpOut);
        try { fs.unlinkSync(tmpOut); } catch { }

        let targetCapture = null;
        if (saveAsNew !== false) {
          targetCapture = savePngBufferToHistory(outBuf, { pinned: false });
        } else {
          fs.writeFileSync(cap.filePath, outBuf);
          targetCapture = { ...cap, sizeBytes: outBuf.length, width: dims.width || cap.width, height: dims.height || cap.height };
        }

        await callSnapFlowBridge('/refresh-history', {
          body: {
            selectCaptureId: openInEditor !== false ? targetCapture.id : null,
            focusWindow: openInEditor !== false,
            toast: `🎨 AI ใส่กรอบ/สัญลักษณ์ให้เรียบร้อย (${annotations.length} จุด)`
          }
        });

        const content = [
          jsonText({
            ok: true,
            sourceCaptureId: cap.id,
            annotatedCaptureId: targetCapture.id,
            filePath: targetCapture.filePath,
            annotationsApplied: annotations.length,
            width: targetCapture.width,
            height: targetCapture.height,
            savedAsNew: saveAsNew !== false
          })
        ];
        if (includeImage !== false) {
          content.push({ type: 'image', data: outBuf.toString('base64'), mimeType: 'image/png' });
        }
        return { content };
      } catch (err) {
        return errorResult(err.message);
      }
    }
  },
  {
    name: 'snapflow_redact_capture',
    title: 'Redact Sensitive Regions on Capture',
    description: 'Apply irreversible Solid Mask, Pixelate, or Blur redaction over sensitive areas (phones, emails, tokens, prices, IDs) on a SnapFlow capture. Coordinates can be pixel values OR normalized 0..1 ratios.',
    inputSchema: {
      type: 'object',
      required: ['regions'],
      properties: {
        captureId: { type: 'string', description: 'Capture ID or "latest"' },
        regions: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['x', 'y', 'width', 'height'],
            properties: {
              x: { type: 'number', minimum: 0 },
              y: { type: 'number', minimum: 0 },
              width: { type: 'number', exclusiveMinimum: 0 },
              height: { type: 'number', exclusiveMinimum: 0 },
              normalized: { type: 'boolean', description: 'Set true if x,y,width,height are 0..1 percentages of image size' },
              mode: { type: 'string', enum: ['solid', 'pixelate', 'blur'], description: 'Mask style (default: solid)' },
              color: { type: 'string', description: 'Hex fill color for solid mode (default: #0F172A)' },
              label: { type: 'string', description: 'Optional centered label text on solid mask (e.g. REDACTED)' },
              strength: { type: 'integer', minimum: 4, maximum: 60, description: 'Block size for pixelate/blur mode' }
            }
          }
        },
        saveAsNew: { type: 'boolean', description: 'Save redacted image as a new capture in History so original stays safe (default: true)' },
        openInEditor: { type: 'boolean', description: 'Open the redacted capture in SnapFlow Editor (default: true)' },
        includeImage: { type: 'boolean', description: 'Return the redacted PNG preview to AI (default: true)' }
      }
    },
    handler: async ({ captureId = 'latest', regions, saveAsNew = true, openInEditor = true, includeImage = true } = {}) => {
      try {
        const cap = resolveCapture(captureId);
        if (!cap) return errorResult(`Capture not found: ${captureId}`);

        const tmpOut = path.join(os.tmpdir(), `snapflow_redacted_${Date.now()}.png`);
        const dims = await redactImageFile(cap.filePath, tmpOut, regions);
        const outBuf = fs.readFileSync(tmpOut);
        try { fs.unlinkSync(tmpOut); } catch { }

        let targetCapture = null;
        if (saveAsNew !== false) {
          targetCapture = savePngBufferToHistory(outBuf, { pinned: false });
        } else {
          fs.writeFileSync(cap.filePath, outBuf);
          targetCapture = { ...cap, sizeBytes: outBuf.length, width: dims.width || cap.width, height: dims.height || cap.height };
        }

        await callSnapFlowBridge('/refresh-history', {
          body: {
            selectCaptureId: openInEditor !== false ? targetCapture.id : null,
            focusWindow: openInEditor !== false,
            toast: `🛡️ เซ็นเซอร์ข้อมูลลับเรียบร้อย (${regions.length} จุด)`
          }
        });

        const content = [
          jsonText({
            ok: true,
            sourceCaptureId: cap.id,
            redactedCaptureId: targetCapture.id,
            filePath: targetCapture.filePath,
            regionsApplied: regions.length,
            width: targetCapture.width,
            height: targetCapture.height,
            savedAsNew: saveAsNew !== false
          })
        ];
        if (includeImage !== false) {
          content.push({ type: 'image', data: outBuf.toString('base64'), mimeType: 'image/png' });
        }
        return { content };
      } catch (err) {
        return errorResult(err.message);
      }
    }
  },
  {
    name: 'snapflow_export_sop_manual',
    title: 'Export SOP / Work Instruction Manual',
    description: 'Generate a polished, ready-to-share SOP / Step-by-Step Manual in Standalone HTML (print-to-PDF ready with embedded images) and/or Markdown from SnapFlow captures.',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string', description: 'Document title (Thai or English)' },
        subtitle: { type: 'string', description: 'Short overview/subtitle' },
        author: { type: 'string', description: 'Author name' },
        format: { type: 'string', enum: ['html', 'markdown', 'both'], description: 'Output format (default: both)' },
        outputDir: { type: 'string', description: 'Destination folder (default: Desktop/SnapFlow-SOP)' },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            required: ['heading'],
            properties: {
              captureId: { type: 'string' },
              heading: { type: 'string' },
              description: { type: 'string' },
              note: { type: 'string' }
            }
          }
        },
        captureIds: { type: 'array', items: { type: 'string' } },
        includeLatestCount: { type: 'integer', minimum: 1, maximum: 30 }
      }
    },
    handler: async (args = {}) => {
      try {
        const defaultOut = path.join(os.homedir(), 'Desktop', 'SnapFlow-SOP');
        const result = exportSopManual({ outputDir: defaultOut, ...args });
        return { content: [jsonText({ ok: true, ...result })] };
      } catch (err) {
        return errorResult(err.message);
      }
    }
  },
  {
    name: 'snapflow_create_github_issue',
    title: 'Create GitHub Issue from Capture',
    description: 'Format and open a structured Bug Report or Feature Request GitHub Issue linked to a SnapFlow capture using the local git credential (supports dryRun=true to preview before posting).',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: {
        repo: { type: 'string', description: 'Target GitHub repo owner/name (default: wiraphong-work/SnapFlow)' },
        title: { type: 'string', description: 'Issue title' },
        summary: { type: 'string', description: 'Problem summary' },
        stepsToReproduce: { type: 'array', items: { type: 'string' } },
        expectedBehavior: { type: 'string' },
        actualBehavior: { type: 'string' },
        labels: { type: 'array', items: { type: 'string' } },
        captureId: { type: 'string', description: 'Related SnapFlow capture ID or "latest"' },
        dryRun: { type: 'boolean', description: 'Preview formatted issue without posting to GitHub (default: false)' }
      }
    },
    handler: async (args = {}) => {
      try {
        const result = await createGitHubIssueFromCapture(args);
        return { content: [jsonText(result)] };
      } catch (err) {
        return errorResult(err.message);
      }
    }
  },
  {
    name: 'snapflow_index_capture',
    title: 'Index Capture into Screenshot Memory',
    description: 'Store searchable title, summary, OCR text, tags, and app name for a capture in local SQLite FTS5 memory. Can also run built-in Windows Native OCR automatically (autoOcr=true).',
    inputSchema: {
      type: 'object',
      properties: {
        captureId: { type: 'string', description: 'Capture ID or "latest"' },
        title: { type: 'string', description: 'Short descriptive title' },
        summary: { type: 'string', description: 'Description of what is in the screenshot' },
        ocrText: { type: 'string', description: 'Extracted text (manual or AI-read)' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Searchable tags' },
        appName: { type: 'string', description: 'Source app name' },
        autoOcr: { type: 'boolean', description: 'Run offline Windows Native OCR and append extracted text (default: false)' }
      }
    },
    handler: async ({ captureId = 'latest', title, summary, ocrText, tags, appName, autoOcr = false } = {}) => {
      try {
        const cap = resolveCapture(captureId);
        if (!cap) return errorResult(`Capture not found: ${captureId}`);

        let finalOcr = ocrText;
        let windowsOcrOutput = null;
        if (autoOcr) {
          windowsOcrOutput = await runWindowsOcr(cap.filePath);
          if (windowsOcrOutput && !windowsOcrOutput.startsWith('[Windows OCR unavailable:')) {
            finalOcr = finalOcr ? `${finalOcr}\n${windowsOcrOutput}` : windowsOcrOutput;
          }
        }

        const saved = upsertMemoryRecord({
          captureId: cap.id,
          title,
          summary,
          ocrText: finalOcr,
          tags,
          appName
        });

        return {
          content: [jsonText({ ok: true, memory: saved, autoOcrRan: !!autoOcr, windowsOcrChars: windowsOcrOutput ? windowsOcrOutput.length : 0 })]
        };
      } catch (err) {
        return errorResult(err.message);
      }
    }
  },
  {
    name: 'snapflow_search_memory',
    title: 'Search Screenshot Memory',
    description: 'Search indexed SnapFlow screenshots by Thai/English keywords, tags, date range, or pinned status using SQLite FTS5 + substring matching.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search keywords (Thai or English)' },
        tags: { type: 'array', items: { type: 'string' } },
        dateFrom: { type: 'string', description: 'Start date YYYY-MM-DD' },
        dateTo: { type: 'string', description: 'End date YYYY-MM-DD' },
        pinnedOnly: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 100 }
      }
    },
    handler: async (args = {}) => {
      try {
        const matches = searchMemory(args);
        return { content: [jsonText({ ok: true, count: matches.length, matches })] };
      } catch (err) {
        return errorResult(err.message);
      }
    }
  }
];

const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]));

// ==========================================================
// MINIMAL ZERO-DEPENDENCY MCP STDIO JSON-RPC 2.0 TRANSPORT
// ==========================================================
function sendMessage(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handleRequest(req) {
  const { id, method, params = {} } = req;
  const isNotification = id === undefined || id === null;

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return;
  }

  try {
    if (method === 'initialize') {
      const requestedVer = params?.protocolVersion;
      const negotiatedVer = SUPPORTED_PROTOCOL_VERSIONS.includes(requestedVer)
        ? requestedVer
        : SUPPORTED_PROTOCOL_VERSIONS[0];
      if (!isNotification) {
        sendMessage({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: negotiatedVer,
            capabilities: { tools: { listChanged: false } },
            serverInfo: SERVER_INFO
          }
        });
      }
      return;
    }

    if (method === 'ping') {
      if (!isNotification) sendMessage({ jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'tools/list') {
      if (!isNotification) {
        sendMessage({
          jsonrpc: '2.0',
          id,
          result: {
            tools: TOOLS.map(({ name, title, description, inputSchema }) => ({
              name,
              title,
              description,
              inputSchema
            }))
          }
        });
      }
      return;
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const tool = TOOL_MAP.get(toolName);
      if (!tool) {
        if (!isNotification) {
          sendMessage({
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Unknown tool: ${toolName}` }
          });
        }
        return;
      }
      const result = await tool.handler(toolArgs);
      if (!isNotification) {
        sendMessage({ jsonrpc: '2.0', id, result });
      }
      return;
    }

    if (!isNotification) {
      sendMessage({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` }
      });
    }
  } catch (err) {
    if (!isNotification) {
      sendMessage({
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: err?.message || 'Internal MCP server error' }
      });
    }
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed = null;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return;
  }
  handleRequest(parsed).catch((err) => {
    process.stderr.write(`[snapflow-mcp] unhandled error: ${err?.stack || err}\n`);
  });
});

process.stdin.on('end', () => process.exit(0));
