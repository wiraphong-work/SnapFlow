import { spawn } from 'node:child_process';
import { resolveCapture } from './store.mjs';

function runSilentCommand(cmd, args, stdinText = '') {
  return new Promise((resolve) => {
    try {
      const proc = spawn(cmd, args, {
        windowsHide: true,
        env: { ...process.env, GCM_INTERACTIVE: 'never', GIT_TERMINAL_PROMPT: '0' }
      });
      let stdout = '';
      proc.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
      proc.on('error', () => resolve({ ok: false, stdout: '' }));
      proc.on('close', (code) => resolve({ ok: code === 0, stdout }));
      if (stdinText) proc.stdin.write(stdinText);
      proc.stdin.end();
    } catch {
      resolve({ ok: false, stdout: '' });
    }
  });
}

async function getGitHubTokenSilent() {
  // 1. Environment token (GITHUB_TOKEN / GH_TOKEN) — instant, zero browser!
  const envToken = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
  if (envToken) return { token: envToken, source: 'env' };

  // 2. GitHub CLI (`gh auth token`) — silent, zero browser!
  const gh = await runSilentCommand('gh', ['auth', 'token']);
  if (gh.ok && gh.stdout.trim()) {
    return { token: gh.stdout.trim(), source: 'gh-cli' };
  }

  // 3. Git Credential Manager with GCM_INTERACTIVE=never — returns cached token ONLY, NEVER pops a browser!
  const gitCred = await runSilentCommand('git', ['credential', 'fill'], 'protocol=https\nhost=github.com\n\n');
  if (gitCred.ok) {
    const line = gitCred.stdout.split(/\r?\n/).find((l) => l.startsWith('password='));
    const pw = line ? line.slice('password='.length).trim() : '';
    if (pw) return { token: pw, source: 'git-credential' };
  }

  return { token: null, source: null };
}

function buildPrefilledNewIssueUrl(cleanRepo, title, body, labels = []) {
  const params = new URLSearchParams();
  params.set('title', String(title || '').trim());
  params.set('body', String(body || '').slice(0, 5500));
  if (Array.isArray(labels) && labels.length > 0) {
    params.set('labels', labels.join(','));
  }
  return `https://github.com/${cleanRepo}/issues/new?${params.toString()}`;
}

export async function createGitHubIssueFromCapture({
  repo = 'wiraphong-work/SnapFlow',
  title,
  summary = '',
  stepsToReproduce = [],
  expectedBehavior = '',
  actualBehavior = '',
  labels = [],
  captureId = null,
  dryRun = false
}) {
  if (!title || !String(title).trim()) {
    throw new Error('Issue title is required.');
  }
  const cleanRepo = String(repo).trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(cleanRepo)) {
    throw new Error(`Invalid GitHub repository format: ${repo} (expected owner/repo)`);
  }

  const cap = captureId ? resolveCapture(captureId) : null;
  const sections = [];

  if (summary) {
    sections.push(`### สรุปปัญหา / Summary\n${summary}`);
  }
  if (Array.isArray(stepsToReproduce) && stepsToReproduce.length > 0) {
    sections.push(
      '### ขั้นตอนการทำซ้ำ / Steps to Reproduce\n' +
      stepsToReproduce.map((s, i) => `${i + 1}. ${s}`).join('\n')
    );
  }
  if (expectedBehavior) {
    sections.push(`### ผลลัพธ์ที่คาดหวัง / Expected\n${expectedBehavior}`);
  }
  if (actualBehavior) {
    sections.push(`### ผลลัพธ์ที่เกิดขึ้นจริง / Actual\n${actualBehavior}`);
  }
  if (cap) {
    sections.push(
      `### ภาพอ้างอิงจาก SnapFlow\n` +
      `- **Capture ID:** \`${cap.id}\`\n` +
      `- **วันที่/เวลา:** ${cap.isoDate} ${cap.time || ''}\n` +
      `- **ขนาดภาพ:** ${cap.width || '?'} × ${cap.height || '?'} px\n` +
      `- **ไฟล์ในเครื่อง:** \`${cap.filePath}\``
    );
  }
  sections.push('---\n*Created via SnapFlow MCP*');

  const body = sections.join('\n\n');

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      repo: cleanRepo,
      title: String(title).trim(),
      labels,
      body,
      prefilledUrl: buildPrefilledNewIssueUrl(cleanRepo, title, body, labels),
      capture: cap ? { id: cap.id, filePath: cap.filePath } : null
    };
  }

  const auth = await getGitHubTokenSilent();
  if (!auth.token) {
    // Graceful fallback: NEVER pop an unexpected OAuth browser — return a 1-click pre-filled GitHub Issue URL!
    return {
      ok: false,
      needsAuth: true,
      repo: cleanRepo,
      prefilledUrl: buildPrefilledNewIssueUrl(cleanRepo, title, body, labels),
      message: 'เครื่องนี้ยังไม่ได้ล็อกอิน GitHub Token ในระบบ (Git / gh CLI / GITHUB_TOKEN) — สามารถคลิกลิงก์ prefilledUrl เพื่อส่ง Issue ได้ใน 1 คลิก หรือตั้งค่า `gh auth login` / `GITHUB_TOKEN` เพื่อให้ MCP ยิงสร้าง Issue ตรงโดยไม่ต้องเปิด Browser'
    };
  }

  const payload = {
    title: String(title).trim(),
    body,
    ...(Array.isArray(labels) && labels.length > 0 ? { labels } : {})
  };

  const res = await fetch(`https://api.github.com/repos/${cleanRepo}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'SnapFlow-MCP/1.0',
      'Content-Type': 'application/json; charset=utf-8'
    },
    body: JSON.stringify(payload)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`GitHub API error (${res.status}): ${data.message || JSON.stringify(data)}`);
  }

  return {
    ok: true,
    dryRun: false,
    authSource: auth.source,
    repo: cleanRepo,
    issueNumber: data.number,
    url: data.html_url,
    title: data.title,
    state: data.state
  };
}
