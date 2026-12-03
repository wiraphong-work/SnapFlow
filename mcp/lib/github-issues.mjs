import { spawn } from 'node:child_process';
import { resolveCapture } from './store.mjs';

function getGitHubTokenFromGitCredential() {
  return new Promise((resolve, reject) => {
    const proc = spawn('git', ['credential', 'fill'], { windowsHide: true });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    proc.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(stderr || `git credential fill exited with ${code}`));
      const line = stdout.split(/\r?\n/).find((l) => l.startsWith('password='));
      if (!line) return reject(new Error('No GitHub credential found via git credential fill'));
      resolve(line.slice('password='.length).trim());
    });
    proc.stdin.write('protocol=https\nhost=github.com\n\n');
    proc.stdin.end();
  });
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
      capture: cap ? { id: cap.id, filePath: cap.filePath } : null
    };
  }

  const token = await getGitHubTokenFromGitCredential();
  const payload = {
    title: String(title).trim(),
    body,
    ...(Array.isArray(labels) && labels.length > 0 ? { labels } : {})
  };

  const res = await fetch(`https://api.github.com/repos/${cleanRepo}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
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
    repo: cleanRepo,
    issueNumber: data.number,
    url: data.html_url,
    title: data.title,
    state: data.state
  };
}
