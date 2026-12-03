import fs from 'node:fs';
import path from 'node:path';
import { getSnapFlowUserDataDir } from './store.mjs';

export function getBridgeInfo() {
  const bridgeFile = path.join(getSnapFlowUserDataDir(), 'mcp_bridge.json');
  if (!fs.existsSync(bridgeFile)) return null;
  try {
    const raw = fs.readFileSync(bridgeFile, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.port || !parsed.token) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function callSnapFlowBridge(endpoint, { method = 'POST', body = null, timeoutMs = 15000 } = {}) {
  const info = getBridgeInfo();
  if (!info) {
    return {
      ok: false,
      offline: true,
      error: 'SnapFlow desktop app is not running (or MCP bridge is not active yet). Please open SnapFlow.exe first.'
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://127.0.0.1:${info.port}${endpoint}`, {
      method,
      headers: {
        Authorization: `Bearer ${info.token}`,
        ...(body ? { 'Content-Type': 'application/json; charset=utf-8' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = { ok: res.ok, raw: text }; }
    if (!res.ok) {
      return { ok: false, status: res.status, error: json?.error || `Bridge HTTP ${res.status}`, ...json };
    }
    return json;
  } catch (err) {
    return {
      ok: false,
      offline: true,
      error: `Unable to reach SnapFlow bridge on 127.0.0.1:${info.port}: ${err.message}`
    };
  } finally {
    clearTimeout(timer);
  }
}
