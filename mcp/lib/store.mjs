import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';

export function getSnapFlowUserDataDir() {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const primaryDir = path.join(appData, 'SnapFlow');
  const legacyDir = path.join(appData, 'SnagitStudio');
  if (fs.existsSync(primaryDir) || !fs.existsSync(legacyDir)) {
    return primaryDir;
  }
  return legacyDir;
}

export function getCapturesDir() {
  return path.join(getSnapFlowUserDataDir(), 'captures');
}

export function getMetadataFile() {
  return path.join(getCapturesDir(), 'metadata.json');
}

export function getMemoryDbFile() {
  return path.join(getSnapFlowUserDataDir(), 'memory_index.sqlite');
}

export function toLocalIsoDate(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function ensureCapturesDir() {
  const dir = getCapturesDir();
  const metaFile = getMetadataFile();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(metaFile)) fs.writeFileSync(metaFile, '[]', 'utf8');
}

export function sortCapturesMetadata(list) {
  if (!Array.isArray(list)) return [];
  return list.sort((a, b) => {
    const ap = a && a.pinned ? 1 : 0;
    const bp = b && b.pinned ? 1 : 0;
    if (ap !== bp) return bp - ap;
    if (ap === 1) {
      const aPin = typeof a.pinnedAt === 'number' ? a.pinnedAt : (typeof a.timestamp === 'number' ? a.timestamp : (parseInt(a.id, 10) || 0));
      const bPin = typeof b.pinnedAt === 'number' ? b.pinnedAt : (typeof b.timestamp === 'number' ? b.timestamp : (parseInt(b.id, 10) || 0));
      return bPin - aPin;
    }
    const aTs = typeof a.timestamp === 'number' ? a.timestamp : (parseInt(a.id, 10) || 0);
    const bTs = typeof b.timestamp === 'number' ? b.timestamp : (parseInt(b.id, 10) || 0);
    return bTs - aTs;
  });
}

export function readCapturesMetadata() {
  try {
    ensureCapturesDir();
    const raw = fs.readFileSync(getMetadataFile(), 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    return sortCapturesMetadata(Array.isArray(parsed) ? parsed : []);
  } catch {
    return [];
  }
}

export function writeCapturesMetadata(list) {
  ensureCapturesDir();
  const sorted = sortCapturesMetadata(Array.isArray(list) ? list : []);
  fs.writeFileSync(getMetadataFile(), JSON.stringify(sorted, null, 2), 'utf8');
  return sorted;
}

export function readPngDimensions(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(24);
    const bytes = fs.readSync(fd, buf, 0, 24, 0);
    fs.closeSync(fd);
    if (bytes >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
  } catch { }
  return { width: null, height: null };
}

export function resolveCapture(idOrLatest = null) {
  const list = readCapturesMetadata();
  if (list.length === 0) return null;
  let item = null;
  if (!idOrLatest || idOrLatest === 'latest') {
    // Prefer most recent capture by timestamp (even if older items are pinned)
    item = [...list].sort((a, b) => {
      const aTs = typeof a.timestamp === 'number' ? a.timestamp : (parseInt(a.id, 10) || 0);
      const bTs = typeof b.timestamp === 'number' ? b.timestamp : (parseInt(b.id, 10) || 0);
      return bTs - aTs;
    })[0];
  } else {
    item = list.find((i) => String(i.id) === String(idOrLatest));
  }
  if (!item) return null;
  const filePath = path.join(getCapturesDir(), item.filename);
  if (!fs.existsSync(filePath)) return null;
  const stat = fs.statSync(filePath);
  const ts = typeof item.timestamp === 'number' ? item.timestamp : (parseInt(item.id, 10) || stat.mtimeMs);
  const dims = readPngDimensions(filePath);
  return {
    ...item,
    timestamp: ts,
    isoDate: item.isoDate || toLocalIsoDate(ts),
    pinned: !!item.pinned,
    filePath,
    sizeBytes: stat.size,
    width: dims.width,
    height: dims.height
  };
}

export function savePngBufferToHistory(pngBuffer, { pinned = false } = {}) {
  ensureCapturesDir();
  const now = new Date();
  const ts = now.getTime();
  const id = String(ts);
  const filename = `capture_${id}.png`;
  const filePath = path.join(getCapturesDir(), filename);
  fs.writeFileSync(filePath, pngBuffer);

  const record = {
    id,
    filename,
    time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    date: now.toLocaleDateString(),
    timestamp: ts,
    isoDate: toLocalIsoDate(ts),
    pinned: !!pinned,
    pinnedAt: pinned ? ts : null
  };

  const list = readCapturesMetadata();
  list.unshift(record);
  writeCapturesMetadata(list);

  const dims = readPngDimensions(filePath);
  return { ...record, filePath, sizeBytes: pngBuffer.length, width: dims.width, height: dims.height };
}

export function setCapturePinnedInHistory(id, pinned = null) {
  const list = readCapturesMetadata();
  const item = list.find((i) => String(i.id) === String(id));
  if (!item) return null;
  const nextPinned = typeof pinned === 'boolean' ? pinned : !item.pinned;
  item.pinned = nextPinned;
  item.pinnedAt = nextPinned ? Date.now() : null;
  writeCapturesMetadata(list);
  return item;
}

// ==========================================================
// SQLITE FTS5 + THAI-FRIENDLY MEMORY INDEX
// ==========================================================
let memoryDb = null;

function getMemoryDb() {
  if (memoryDb) return memoryDb;
  ensureCapturesDir();
  const dbPath = getMemoryDbFile();
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS capture_memory (
      capture_id TEXT PRIMARY KEY,
      title TEXT DEFAULT '',
      summary TEXT DEFAULT '',
      ocr_text TEXT DEFAULT '',
      tags_json TEXT DEFAULT '[]',
      tags_text TEXT DEFAULT '',
      app_name TEXT DEFAULT '',
      updated_at INTEGER NOT NULL
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS capture_memory_fts USING fts5(
      capture_id UNINDEXED,
      title,
      summary,
      ocr_text,
      tags_text,
      app_name
    );
  `);
  memoryDb = db;
  return db;
}

export function getMemoryRecord(captureId) {
  const db = getMemoryDb();
  const row = db.prepare('SELECT * FROM capture_memory WHERE capture_id = ?').get(String(captureId));
  if (!row) return null;
  let tags = [];
  try { tags = JSON.parse(row.tags_json || '[]'); } catch { }
  return {
    captureId: row.capture_id,
    title: row.title || '',
    summary: row.summary || '',
    ocrText: row.ocr_text || '',
    tags,
    appName: row.app_name || '',
    updatedAt: row.updated_at
  };
}

export function getMemoryMap(captureIds = null) {
  const db = getMemoryDb();
  const rows = db.prepare('SELECT * FROM capture_memory').all();
  const map = new Map();
  const filterSet = Array.isArray(captureIds) ? new Set(captureIds.map(String)) : null;
  for (const row of rows) {
    if (filterSet && !filterSet.has(String(row.capture_id))) continue;
    let tags = [];
    try { tags = JSON.parse(row.tags_json || '[]'); } catch { }
    map.set(String(row.capture_id), {
      captureId: row.capture_id,
      title: row.title || '',
      summary: row.summary || '',
      ocrText: row.ocr_text || '',
      tags,
      appName: row.app_name || '',
      updatedAt: row.updated_at
    });
  }
  return map;
}

export function upsertMemoryRecord({ captureId, title, summary, ocrText, tags, appName }) {
  const db = getMemoryDb();
  const existing = getMemoryRecord(captureId) || {
    title: '',
    summary: '',
    ocrText: '',
    tags: [],
    appName: ''
  };

  const mergedTitle = title !== undefined ? String(title) : existing.title;
  const mergedSummary = summary !== undefined ? String(summary) : existing.summary;
  const mergedOcr = ocrText !== undefined ? String(ocrText) : existing.ocrText;
  const mergedApp = appName !== undefined ? String(appName) : existing.appName;
  const mergedTags = Array.isArray(tags)
    ? Array.from(new Set(tags.map((t) => String(t).trim()).filter(Boolean)))
    : existing.tags;
  const tagsJson = JSON.stringify(mergedTags);
  const tagsText = mergedTags.join(' ');
  const now = Date.now();

  db.prepare(`
    INSERT INTO capture_memory (capture_id, title, summary, ocr_text, tags_json, tags_text, app_name, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(capture_id) DO UPDATE SET
      title = excluded.title,
      summary = excluded.summary,
      ocr_text = excluded.ocr_text,
      tags_json = excluded.tags_json,
      tags_text = excluded.tags_text,
      app_name = excluded.app_name,
      updated_at = excluded.updated_at
  `).run(String(captureId), mergedTitle, mergedSummary, mergedOcr, tagsJson, tagsText, mergedApp, now);

  db.prepare('DELETE FROM capture_memory_fts WHERE capture_id = ?').run(String(captureId));
  db.prepare(`
    INSERT INTO capture_memory_fts (capture_id, title, summary, ocr_text, tags_text, app_name)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(String(captureId), mergedTitle, mergedSummary, mergedOcr, tagsText, mergedApp);

  return {
    captureId: String(captureId),
    title: mergedTitle,
    summary: mergedSummary,
    ocrText: mergedOcr,
    tags: mergedTags,
    appName: mergedApp,
    updatedAt: now
  };
}

export function searchMemory({ query = '', tags = [], dateFrom = '', dateTo = '', pinnedOnly = false, limit = 20 } = {}) {
  const db = getMemoryDb();
  const allCaptures = readCapturesMetadata();
  const captureMap = new Map();
  for (const item of allCaptures) {
    const filePath = path.join(getCapturesDir(), item.filename);
    if (!fs.existsSync(filePath)) continue;
    const ts = typeof item.timestamp === 'number' ? item.timestamp : (parseInt(item.id, 10) || 0);
    const isoDate = item.isoDate || toLocalIsoDate(ts);
    captureMap.set(String(item.id), { ...item, timestamp: ts, isoDate, pinned: !!item.pinned, filePath });
  }

  const trimmedQuery = String(query || '').trim();
  const normalizedTags = Array.isArray(tags) ? tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean) : [];
  const rankedIds = new Map();

  if (trimmedQuery) {
    // 1. Try SQLite FTS5 prefix search (fast for English / spaced terms)
    try {
      const ftsTokens = trimmedQuery
        .split(/\s+/)
        .map((tok) => tok.replace(/["'()*^:+-]/g, '').trim())
        .filter(Boolean)
        .map((tok) => `"${tok}"*`);
      if (ftsTokens.length > 0) {
        const ftsExpr = ftsTokens.join(' OR ');
        const rows = db.prepare(`
          SELECT capture_id, bm25(capture_memory_fts) AS rank
          FROM capture_memory_fts
          WHERE capture_memory_fts MATCH ?
          ORDER BY rank ASC
          LIMIT 100
        `).all(ftsExpr);
        rows.forEach((r, idx) => {
          rankedIds.set(String(r.capture_id), 100 - idx);
        });
      }
    } catch { }

    // 2. Substring LIKE search (critical for Thai text without spaces!)
    const terms = trimmedQuery.split(/\s+/).filter(Boolean);
    const likeRows = db.prepare('SELECT * FROM capture_memory').all();
    for (const row of likeRows) {
      const hay = `${row.title}\n${row.summary}\n${row.ocr_text}\n${row.tags_text}\n${row.app_name}`.toLowerCase();
      let score = 0;
      for (const term of terms) {
        const tl = term.toLowerCase();
        if (hay.includes(tl)) score += 20;
        if ((row.title || '').toLowerCase().includes(tl)) score += 30;
        if ((row.tags_text || '').toLowerCase().includes(tl)) score += 25;
      }
      if (score > 0) {
        const prev = rankedIds.get(String(row.capture_id)) || 0;
        rankedIds.set(String(row.capture_id), prev + score);
      }
    }
  }

  const memMap = getMemoryMap();
  const results = [];

  for (const [id, cap] of captureMap.entries()) {
    if (pinnedOnly && !cap.pinned) continue;
    if (dateFrom && cap.isoDate < dateFrom) continue;
    if (dateTo && cap.isoDate > dateTo) continue;

    const mem = memMap.get(id) || null;
    if (normalizedTags.length > 0) {
      const itemTags = (mem?.tags || []).map((t) => t.toLowerCase());
      const hasAll = normalizedTags.every((t) => itemTags.includes(t));
      if (!hasAll) continue;
    }

    if (trimmedQuery && !rankedIds.has(id)) {
      // Also allow matching by capture id or isoDate directly
      if (!id.includes(trimmedQuery) && !cap.isoDate.includes(trimmedQuery)) continue;
    }

    results.push({
      id,
      isoDate: cap.isoDate,
      time: cap.time,
      pinned: cap.pinned,
      filePath: cap.filePath,
      score: rankedIds.get(id) || 0,
      timestamp: cap.timestamp,
      memory: mem
    });
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.pinned !== b.pinned) return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
    return b.timestamp - a.timestamp;
  });

  return results.slice(0, Math.max(1, Math.min(100, limit || 20)));
}
