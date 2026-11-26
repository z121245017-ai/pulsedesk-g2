#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PROJECT_DIR = process.cwd();
const OUT_DIR = path.join(PROJECT_DIR, 'release', 'sim_frames');
const PREVIEW_PORT = 4173;
const AUTO_PORT = 9898;
const AUTO_BASE = `http://127.0.0.1:${AUTO_PORT}`;

fs.mkdirSync(OUT_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForUrl(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function sendInput(action, delayAfterMs = 950) {
  const res = await fetch(`${AUTO_BASE}/api/input`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });
  if (!res.ok) throw new Error(`Input ${action} failed: HTTP ${res.status}`);
  await sleep(delayAfterMs);
}

async function saveShot(endpoint, filename) {
  const res = await fetch(`${AUTO_BASE}${endpoint}`);
  if (!res.ok) throw new Error(`Screenshot ${endpoint} failed: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(path.join(OUT_DIR, filename), buf);
  console.log(`Captured ${filename} (${buf.length} bytes)`);
}

function killGroup(child) {
  if (!child || !child.pid) return;
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    try { child.kill('SIGTERM'); } catch {}
  }
}

async function main() {
  const viteBin = path.join(PROJECT_DIR, 'node_modules', '.bin', 'vite');
  const simBin = path.join(PROJECT_DIR, 'node_modules', '.bin', 'evenhub-simulator');

  const preview = spawn(viteBin, ['preview', '--host', '127.0.0.1', '--port', String(PREVIEW_PORT), '--strictPort'], {
    cwd: PROJECT_DIR,
    detached: true,
    stdio: 'ignore',
  });

  let sim;
  try {
    await waitForUrl(`http://127.0.0.1:${PREVIEW_PORT}/`, 12000);
    console.log(`Preview server live on http://127.0.0.1:${PREVIEW_PORT}`);

    sim = spawn(
      simBin,
      [`http://127.0.0.1:${PREVIEW_PORT}/?fresh=1`, '--automation-port', String(AUTO_PORT), '--glow'],
      {
        cwd: PROJECT_DIR,
        detached: true,
        stdio: 'ignore',
      },
    );

    await waitForUrl(`${AUTO_BASE}/api/ping`, 25000);
    console.log('EvenHub Simulator responded: pong');

    // Allow live 4-exchange quotes + 5m BTC klines + sparkline PNG to load cleanly
    await sleep(4500);

    // 1. Live Session Overview (BTC focused + sparkline + 4-venue quotes)
    await saveShot('/api/screenshot/glasses', '01_session_btc.png');
    await saveShot('/api/screenshot/webview', '00_companion_webview.png');

    // 2. Tap BTC -> Instant (<40ms) BTC 4-Venue Execution Ladder & Action Rail
    await sendInput('click', 1000);
    await saveShot('/api/screenshot/glasses', '02_asset_btc_ladder.png');

    // 3. Swipe down to index 1 ("> Move $500 Spot->Mgn") and Tap -> Default-NO Safety Gate
    await sendInput('down', 600);
    await sendInput('click', 1000);
    await saveShot('/api/screenshot/glasses', '03_safety_gate_spot_to_margin.png');

    // 4. Swipe down to index 1 ("[ YES ] Confirm & execute now") and Tap -> Verified Receipt
    await sendInput('down', 600);
    await sendInput('click', 1100);
    await saveShot('/api/screenshot/glasses', '04_receipt_spot_to_margin.png');

    // 5. Tap -> Return to live Session (Margin updated $2,000 -> $2,500, Spot $4,250 -> $3,750!)
    await sendInput('click', 1000);
    await saveShot('/api/screenshot/glasses', '05_session_after_rebalance.png');

    // 6. Swipe down to ETH (index 1) + Tap -> ETH 4-Venue Ladder
    await sendInput('down', 600);
    await sendInput('click', 1000);
    await saveShot('/api/screenshot/glasses', '06_asset_eth_ladder.png');

    // 7. Double-tap back to Session -> Long-press temple -> Voice Command HUD + Live PCM Waveform!
    await sendInput('double_click', 900);
    await sendInput('long_press', 1100);
    await saveShot('/api/screenshot/glasses', '07_voice_hud_listening.png');

    // 8. Release long-press -> Swipe down to index 1 ("Close half BTC position") -> Tap -> Safety Gate
    await sendInput('long_press_release', 800);
    await sendInput('down', 600);
    await sendInput('click', 1000);
    await saveShot('/api/screenshot/glasses', '08_voice_reduce_half_confirm.png');

    // 9. Swipe down to "[ YES ]" + Tap -> Reduce-50% Verified Receipt!
    await sendInput('down', 600);
    await sendInput('click', 1100);
    await saveShot('/api/screenshot/glasses', '09_voice_reduce_half_receipt.png');

    // 10. Return to final updated Session Overview (0.075 BTC remaining + Realized PnL + $2,500 Margin!)
    await sendInput('click', 1100);
    await saveShot('/api/screenshot/glasses', '10_session_final.png');

    const consoleRes = await fetch(`${AUTO_BASE}/api/console`);
    const consoleJson = await consoleRes.json();
    const errors = (consoleJson.entries || []).filter((e) => e.level === 'error');
    console.log(`Simulator console total=${(consoleJson.entries || []).length}, errors=${errors.length}`);
    if (errors.length > 0) {
      console.log('CONSOLE ERRORS:', JSON.stringify(errors, null, 2));
    }
  } finally {
    killGroup(sim);
    killGroup(preview);
    await sleep(500);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('VERIFICATION FAILED:', err);
    process.exit(1);
  });
