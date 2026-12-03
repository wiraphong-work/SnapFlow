import fs from 'node:fs';
import path from 'node:path';
import { getCapturesDir, readCapturesMetadata, getMemoryMap, toLocalIsoDate } from './store.mjs';

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugify(name) {
  const base = String(name || 'snapflow-sop')
    .trim()
    .replace(/[<>:"/\\|?*]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return base || 'snapflow-sop';
}

export function exportSopManual({
  title = 'คู่มือการทำงาน (Standard Operating Procedure)',
  subtitle = '',
  author = 'SnapFlow + AI',
  format = 'html', // 'html' | 'markdown' | 'both'
  outputDir = 'c:/Users/usEr/Desktop/myprogram/exports/sop',
  steps = [],
  captureIds = [],
  includeLatestCount = 0
} = {}) {
  const capturesDir = getCapturesDir();
  const allMeta = readCapturesMetadata();
  const metaMap = new Map(allMeta.map((m) => [String(m.id), m]));
  const memMap = getMemoryMap();

  let resolvedSteps = [];

  if (Array.isArray(steps) && steps.length > 0) {
    resolvedSteps = steps.map((st, idx) => {
      const m = st.captureId ? metaMap.get(String(st.captureId)) : null;
      const mem = st.captureId ? memMap.get(String(st.captureId)) : null;
      const filePath = m ? path.join(capturesDir, m.filename) : null;
      return {
        index: idx + 1,
        captureId: st.captureId ? String(st.captureId) : null,
        heading: st.heading || mem?.title || `ขั้นตอนที่ ${idx + 1}`,
        description: st.description || mem?.summary || '',
        note: st.note || '',
        time: m?.time || '',
        isoDate: m?.isoDate || (m ? toLocalIsoDate(m.timestamp || parseInt(m.id, 10)) : ''),
        filePath: filePath && fs.existsSync(filePath) ? filePath : null
      };
    });
  } else {
    let ids = Array.isArray(captureIds) && captureIds.length > 0 ? captureIds.map(String) : [];
    if (ids.length === 0) {
      const count = Math.max(1, Math.min(30, includeLatestCount || 5));
      // Sort chronologically oldest -> newest so step 1 is first action
      const latest = [...allMeta]
        .sort((a, b) => (b.timestamp || parseInt(b.id, 10) || 0) - (a.timestamp || parseInt(a.id, 10) || 0))
        .slice(0, count)
        .reverse();
      ids = latest.map((m) => String(m.id));
    }
    resolvedSteps = ids
      .map((id, idx) => {
        const m = metaMap.get(id);
        if (!m) return null;
        const filePath = path.join(capturesDir, m.filename);
        if (!fs.existsSync(filePath)) return null;
        const mem = memMap.get(id);
        return {
          index: idx + 1,
          captureId: id,
          heading: mem?.title || `ขั้นตอนที่ ${idx + 1}`,
          description: mem?.summary || '',
          note: '',
          time: m.time || '',
          isoDate: m.isoDate || toLocalIsoDate(m.timestamp || parseInt(m.id, 10)),
          filePath
        };
      })
      .filter(Boolean);
  }

  if (resolvedSteps.length === 0) {
    throw new Error('No valid captures or steps found to export into SOP manual.');
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const folderName = `${slugify(title)}-${stamp}`;
  const outRoot = path.resolve(outputDir);
  const docDir = path.join(outRoot, folderName);
  fs.mkdirSync(docDir, { recursive: true });

  const createdFiles = [];
  const todayStr = toLocalIsoDate(Date.now());

  if (format === 'markdown' || format === 'both') {
    const imgDir = path.join(docDir, 'images');
    fs.mkdirSync(imgDir, { recursive: true });

    const mdLines = [
      `# ${title}`,
      '',
      subtitle ? `> ${subtitle}\n` : '',
      `- **วันที่จัดทำ:** ${todayStr}`,
      `- **ผู้จัดทำ:** ${author}`,
      `- **จำนวนขั้นตอน:** ${resolvedSteps.length} ขั้นตอน`,
      '',
      '---',
      ''
    ];

    for (const st of resolvedSteps) {
      mdLines.push(`## ${st.index}. ${st.heading}`);
      mdLines.push('');
      if (st.description) {
        mdLines.push(st.description);
        mdLines.push('');
      }
      if (st.filePath) {
        const imgName = `step-${String(st.index).padStart(2, '0')}.png`;
        fs.copyFileSync(st.filePath, path.join(imgDir, imgName));
        mdLines.push(`![Step ${st.index}: ${st.heading}](./images/${imgName})`);
        mdLines.push('');
      }
      if (st.note) {
        mdLines.push(`> 💡 **หมายเหตุ:** ${st.note}`);
        mdLines.push('');
      }
    }

    const mdPath = path.join(docDir, 'SOP-Manual.md');
    fs.writeFileSync(mdPath, mdLines.join('\n'), 'utf8');
    createdFiles.push(mdPath);
  }

  if (format === 'html' || format === 'both') {
    const stepCardsHtml = resolvedSteps.map((st) => {
      let imgTag = '';
      if (st.filePath) {
        const b64 = fs.readFileSync(st.filePath).toString('base64');
        imgTag = `<div class="step-img-wrap"><img src="data:image/png;base64,${b64}" alt="${escapeHtml(st.heading)}"></div>`;
      }
      return `
      <section class="step-card">
        <div class="step-head">
          <span class="step-num">${st.index}</span>
          <div class="step-head-text">
            <h2>${escapeHtml(st.heading)}</h2>
            ${st.isoDate ? `<span class="step-meta">📅 ${escapeHtml(st.isoDate)} ${escapeHtml(st.time)}</span>` : ''}
          </div>
        </div>
        ${st.description ? `<p class="step-desc">${escapeHtml(st.description).replace(/\n/g, '<br>')}</p>` : ''}
        ${imgTag}
        ${st.note ? `<div class="step-note"><strong>💡 หมายเหตุ:</strong> ${escapeHtml(st.note)}</div>` : ''}
      </section>`;
    }).join('\n');

    const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 18px 60px;
      background: #F1F5F9;
      color: #0F172A;
      font-family: "Segoe UI", "Leelawadee UI", "Noto Sans Thai", system-ui, sans-serif;
      line-height: 1.65;
    }
    .doc-shell { max-width: 920px; margin: 0 auto; }
    .doc-hero {
      background: linear-gradient(135deg, #0066FF 0%, #2563EB 60%, #4F46E5 100%);
      color: #FFFFFF;
      border-radius: 18px;
      padding: 28px 32px;
      margin-bottom: 24px;
      box-shadow: 0 12px 28px rgba(0, 102, 255, 0.18);
    }
    .doc-hero h1 { margin: 0 0 8px; font-size: 26px; font-weight: 800; }
    .doc-hero p { margin: 0 0 14px; opacity: 0.92; font-size: 14.5px; }
    .doc-meta-row { display: flex; flex-wrap: wrap; gap: 10px; font-size: 12.5px; font-weight: 600; }
    .doc-pill {
      background: rgba(255,255,255,0.18);
      border: 1px solid rgba(255,255,255,0.32);
      padding: 4px 12px;
      border-radius: 999px;
    }
    .step-card {
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 14px;
      padding: 22px 24px;
      margin-bottom: 18px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.05);
      page-break-inside: avoid;
    }
    .step-head { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
    .step-num {
      width: 34px; height: 34px; border-radius: 999px;
      background: #0066FF; color: #FFFFFF;
      font-weight: 800; font-size: 15px;
      display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
    }
    .step-head-text h2 { margin: 0; font-size: 18px; font-weight: 800; color: #0F172A; }
    .step-meta { font-size: 11.5px; color: #64748B; font-weight: 600; }
    .step-desc { margin: 6px 0 14px; font-size: 14px; color: #334155; }
    .step-img-wrap {
      border: 1px solid #E2E8F0;
      border-radius: 10px;
      overflow: hidden;
      background: #F8FAFC;
      text-align: center;
    }
    .step-img-wrap img { max-width: 100%; height: auto; display: block; margin: 0 auto; }
    .step-note {
      margin-top: 12px;
      padding: 10px 14px;
      border-radius: 10px;
      background: #FFFBEB;
      border: 1px solid #FDE68A;
      color: #92400E;
      font-size: 13px;
    }
    .doc-footer { text-align: center; color: #64748B; font-size: 12px; margin-top: 24px; }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .step-card { box-shadow: none; border-color: #CBD5E1; }
    }
  </style>
</head>
<body>
  <div class="doc-shell">
    <header class="doc-hero">
      <h1>${escapeHtml(title)}</h1>
      ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
      <div class="doc-meta-row">
        <span class="doc-pill">📅 ${escapeHtml(todayStr)}</span>
        <span class="doc-pill">👤 ${escapeHtml(author)}</span>
        <span class="doc-pill">📋 ${resolvedSteps.length} ขั้นตอน</span>
      </div>
    </header>
    ${stepCardsHtml}
    <footer class="doc-footer">Generated automatically by SnapFlow MCP • Print or Save as PDF (Ctrl+P)</footer>
  </div>
</body>
</html>`;

    const htmlPath = path.join(docDir, 'SOP-Manual.html');
    fs.writeFileSync(htmlPath, html, 'utf8');
    createdFiles.push(htmlPath);
  }

  return {
    outputDir: docDir,
    files: createdFiles,
    stepCount: resolvedSteps.length
  };
}
