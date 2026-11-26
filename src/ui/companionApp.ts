import { HudController, type HudSnapshot } from '../glasses/hudController';
import { CONTEXT_MENU_IDS, VOICE_PRESET_COMMANDS } from '../glasses/pageBuilders';
import { TRACKED_ASSETS, VENUE_FULL_NAMES } from '../services/marketFeed';
import {
  computePositionPnl,
  computeSessionTotals,
  formatPct,
  formatPrice,
  formatUsd,
} from '../services/tradingEngine';
import { drawG2EmulatorCanvas } from './browserEmulator';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function mountCompanionApp(root: HTMLElement, controller: HudController): void {
  root.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <div class="brand">
          <span class="dot"></span>
          <div>
            <h1>PulseDesk G2</h1>
            <p class="sub">Multi-Exchange Trading Session HUD · Binance · OKX · Bybit · Coinbase</p>
          </div>
        </div>
        <div class="badges" id="status-badges"></div>
      </header>

      <section class="g2-stage" id="g2-stage">
        <div class="stage-head">
          <span class="pill" id="runtime-pill">LIVE 576×288 G2 PREVIEW</span>
          <span class="hint-text" id="view-pill">VIEW: SESSION</span>
        </div>
        <div class="lens-frame">
          <canvas id="g2-canvas" width="576" height="288"></canvas>
        </div>
        <div class="ring-controls">
          <button data-sim="up" class="btn">▲ Ring Up</button>
          <button data-sim="down" class="btn">▼ Ring Down</button>
          <button data-sim="click" class="btn btn-primary">● Tap / Select</button>
          <button data-sim="double_click" class="btn">●● Double-Tap (Back)</button>
          <button id="btn-ptt" class="btn btn-accent">🎙 Hold Voice</button>
          <button data-menu="${CONTEXT_MENU_IDS.MOVE_SPOT_TO_MARGIN}" class="btn">⚡ Quick $500 Spot→Mgn</button>
        </div>
      </section>

      <main class="grid">
        <section class="card">
          <div class="card-head">
            <h2>Live 4-Venue Matrix</h2>
            <button id="btn-refresh" class="btn btn-sm">Refresh</button>
          </div>
          <div id="market-table"></div>
        </section>

        <section class="card">
          <div class="card-head">
            <h2>Hands-Free Voice Intent</h2>
            <span class="mini">Every write passes Default-NO Safety Gate</span>
          </div>
          <form id="voice-form" class="voice-row">
            <input id="voice-input" type="text" placeholder='Try: "Move 500 spot to margin" or "Close half BTC"' />
            <button type="submit" class="btn btn-primary">Parse</button>
          </form>
          <div class="chip-row" id="voice-chips">
            ${VOICE_PRESET_COMMANDS.map(
              (cmd) => `<button type="button" class="chip" data-voice="${escapeHtml(cmd)}">${escapeHtml(cmd)}</button>`,
            ).join('')}
          </div>
          <div class="summary-grid" id="account-summary"></div>
        </section>

        <section class="card">
          <div class="card-head">
            <h2>Open Positions & Price Alerts</h2>
            <button id="btn-reset" class="btn btn-sm">Reset Session</button>
          </div>
          <div id="positions-box"></div>
          <div id="alerts-box" class="alerts-box"></div>
        </section>

        <section class="card">
          <div class="card-head">
            <h2>Optional Testnet & Telegram Bridge</h2>
            <button id="btn-tg-brief" class="btn btn-sm">Send TG Brief</button>
          </div>
          <p class="note">
            Zero-key by default (live-feed paper execution). To route real Binance Spot Testnet orders or Telegram receipts without exposing keys in WebView, run <code>npm run server</code>.
          </p>
          <div class="settings-grid">
            <label>
              <span>Local Bridge URL</span>
              <input id="cfg-url" type="text" />
            </label>
            <label>
              <span>Telegram Chat ID (optional)</span>
              <input id="cfg-tg-chat" type="text" placeholder="e.g. 123456789" />
            </label>
            <label class="toggle">
              <input id="cfg-testnet" type="checkbox" />
              <span>Enable Binance Spot Testnet bridge</span>
            </label>
            <label class="toggle">
              <input id="cfg-tg-en" type="checkbox" />
              <span>Send execution receipts & alerts to Telegram</span>
            </label>
          </div>
        </section>

        <section class="card card-wide">
          <div class="card-head">
            <h2>Execution Receipts & Hardware Event Trace</h2>
            <span class="mini">Immutable before → after proof</span>
          </div>
          <div class="dual-logs">
            <div id="receipts-log"></div>
            <div id="event-log"></div>
          </div>
        </section>
      </main>
    </div>
  `;

  const canvas = root.querySelector<HTMLCanvasElement>('#g2-canvas')!;
  const badgesEl = root.querySelector<HTMLElement>('#status-badges')!;
  const runtimePill = root.querySelector<HTMLElement>('#runtime-pill')!;
  const viewPill = root.querySelector<HTMLElement>('#view-pill')!;
  const marketTableEl = root.querySelector<HTMLElement>('#market-table')!;
  const accountSummaryEl = root.querySelector<HTMLElement>('#account-summary')!;
  const positionsBoxEl = root.querySelector<HTMLElement>('#positions-box')!;
  const alertsBoxEl = root.querySelector<HTMLElement>('#alerts-box')!;
  const receiptsLogEl = root.querySelector<HTMLElement>('#receipts-log')!;
  const eventLogEl = root.querySelector<HTMLElement>('#event-log')!;

  const cfgUrl = root.querySelector<HTMLInputElement>('#cfg-url')!;
  const cfgTgChat = root.querySelector<HTMLInputElement>('#cfg-tg-chat')!;
  const cfgTestnet = root.querySelector<HTMLInputElement>('#cfg-testnet')!;
  const cfgTgEn = root.querySelector<HTMLInputElement>('#cfg-tg-en')!;

  root.querySelectorAll<HTMLButtonElement>('[data-sim]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.sim as Parameters<HudController['simulateInput']>[0];
      void controller.simulateInput(act);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-menu]').forEach((btn) => {
    btn.addEventListener('click', () => {
      void controller.handleContextMenuId(Number(btn.dataset.menu));
    });
  });

  const pttBtn = root.querySelector<HTMLButtonElement>('#btn-ptt')!;
  pttBtn.addEventListener('mousedown', () => void controller.simulateInput('long_press'));
  pttBtn.addEventListener('mouseup', () => void controller.simulateInput('long_press_release'));
  pttBtn.addEventListener('click', () => {
    if (!controller.getSnapshot().voiceListening) {
      void controller.handleContextMenuId(CONTEXT_MENU_IDS.OPEN_VOICE_HUD);
    }
  });

  root.querySelector('#btn-refresh')!.addEventListener('click', () => {
    void controller.handleContextMenuId(CONTEXT_MENU_IDS.REFRESH_FEEDS);
  });
  root.querySelector('#btn-reset')!.addEventListener('click', () => {
    void controller.resetSession();
  });
  root.querySelector('#btn-tg-brief')!.addEventListener('click', () => {
    void controller.sendSessionBriefToTelegram();
  });

  const voiceForm = root.querySelector<HTMLFormElement>('#voice-form')!;
  const voiceInput = root.querySelector<HTMLInputElement>('#voice-input')!;
  voiceForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = voiceInput.value.trim();
    if (!text) return;
    voiceInput.value = '';
    void controller.submitVoiceText(text);
  });

  root.querySelectorAll<HTMLButtonElement>('[data-voice]').forEach((chip) => {
    chip.addEventListener('click', () => {
      void controller.submitVoiceText(chip.dataset.voice || '');
    });
  });

  const syncSettings = () => {
    controller.updateSettings({
      backendUrl: cfgUrl.value.trim() || 'http://127.0.0.1:8787',
      telegramChatId: cfgTgChat.value.trim(),
      useBinanceTestnet: cfgTestnet.checked,
      telegramEnabled: cfgTgEn.checked,
    });
  };
  cfgUrl.addEventListener('change', syncSettings);
  cfgTgChat.addEventListener('change', syncSettings);
  cfgTestnet.addEventListener('change', syncSettings);
  cfgTgEn.addEventListener('change', syncSettings);

  // Keyboard shortcuts for desktop demos
  window.addEventListener('keydown', (e) => {
    if (document.activeElement?.tagName === 'INPUT') return;
    if (e.key === 'ArrowUp') { e.preventDefault(); void controller.simulateInput('up'); }
    if (e.key === 'ArrowDown') { e.preventDefault(); void controller.simulateInput('down'); }
    if (e.key === 'Enter') { e.preventDefault(); void controller.simulateInput('click'); }
    if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); void controller.simulateInput('double_click'); }
  });

  const render = (snap: HudSnapshot) => {
    drawG2EmulatorCanvas(canvas, snap);

    const totals = computeSessionTotals(snap.state, snap.markets);
    runtimePill.textContent =
      snap.runtimeMode === 'even_bridge'
        ? 'EVEN HUB BRIDGE ACTIVE (G2 / SIMULATOR)'
        : 'STANDALONE BROWSER G2 EMULATOR (576×288)';
    viewPill.textContent = `VIEW: ${snap.view.toUpperCase()} · FOCUS: ${snap.focusedSymbol}`;

    badgesEl.innerHTML = `
      <span class="badge ${snap.liveVenueCount > 0 ? 'ok' : ''}">${snap.liveVenueCount}/4 Venues Live</span>
      <span class="badge ${totals.totalPnlUsd >= 0 ? 'ok' : 'warn'}">PnL ${formatUsd(totals.totalPnlUsd, true)} (${formatPct(totals.totalPnlPct)})</span>
      <span class="badge">${snap.state.settings.useBinanceTestnet ? 'Binance Testnet' : 'Live Paper Mode'}</span>
    `;

    marketTableEl.innerHTML = `
      <table class="tbl">
        <thead>
          <tr><th>Asset</th><th>Binance</th><th>OKX</th><th>Bybit</th><th>Coinbase</th><th>Spread</th></tr>
        </thead>
        <tbody>
          ${TRACKED_ASSETS.map(({ symbol }) => {
            const m = snap.markets[symbol];
            const active = symbol === snap.focusedSymbol ? 'active-row' : '';
            return `<tr class="${active}">
              <td><strong>${symbol}</strong></td>
              <td>${m.venues.binance.live ? formatPrice(m.venues.binance.price) : '—'}</td>
              <td>${m.venues.okx.live ? formatPrice(m.venues.okx.price) : '—'}</td>
              <td>${m.venues.bybit.live ? formatPrice(m.venues.bybit.price) : '—'}</td>
              <td>${m.venues.coinbase.live ? formatPrice(m.venues.coinbase.price) : '—'}</td>
              <td>${m.crossSpreadBps.toFixed(1)} bp</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    `;

    accountSummaryEl.innerHTML = `
      <div class="stat"><span>Spot USDT</span><strong>${formatUsd(snap.state.spotUsdt)}</strong></div>
      <div class="stat"><span>Free Margin</span><strong>${formatUsd(snap.state.marginUsdt)}</strong></div>
      <div class="stat"><span>Margin Health</span><strong>${totals.marginRatioPct.toFixed(1)}%</strong></div>
      <div class="stat"><span>Realized PnL</span><strong>${formatUsd(snap.state.realizedPnlUsd, true)}</strong></div>
    `;

    positionsBoxEl.innerHTML = snap.state.positions.length
      ? snap.state.positions
          .map((pos) => {
            const m = snap.markets[pos.symbol];
            const ps = computePositionPnl(pos, m.markPrice);
            return `<div class="pos-row">
              <div><strong>${pos.symbol} ${pos.side}</strong> · ${pos.qty} @ ${formatPrice(pos.entryPrice)} (${VENUE_FULL_NAMES[pos.venue]})</div>
              <div class="${ps.unrealizedPnlUsd >= 0 ? 'pos-green' : 'pos-red'}">${formatUsd(ps.unrealizedPnlUsd, true)} · Liq ${formatPrice(ps.liqPrice)}</div>
            </div>`;
          })
          .join('')
      : '<p class="muted">No open positions — all flat.</p>';

    alertsBoxEl.innerHTML = `
      <div class="mini-head">Active Price Alerts (${snap.state.alerts.length})</div>
      ${snap.state.alerts
        .map(
          (a) => `<div class="alert-row ${a.triggered ? 'hit' : ''}">
            <span>${a.symbol} ${a.direction} ${formatPrice(a.targetPrice)}</span>
            <span>${a.triggered ? 'TRIGGERED' : 'WATCHING'}</span>
          </div>`,
        )
        .join('')}
    `;

    if (document.activeElement !== cfgUrl) cfgUrl.value = snap.state.settings.backendUrl;
    if (document.activeElement !== cfgTgChat) cfgTgChat.value = snap.state.settings.telegramChatId;
    cfgTestnet.checked = snap.state.settings.useBinanceTestnet;
    cfgTgEn.checked = snap.state.settings.telegramEnabled;

    receiptsLogEl.innerHTML = snap.state.receipts.length
      ? snap.state.receipts
          .slice(0, 6)
          .map(
            (r) => `<div class="log-item">
              <strong>${escapeHtml(r.id)} · ${escapeHtml(r.headline)}</strong>
              <div>${escapeHtml(r.beforeMetric)} → ${escapeHtml(r.afterMetric)}</div>
            </div>`,
          )
          .join('')
      : '<p class="muted">No executions yet. Tap any asset or try "Quick $500 Spot→Mgn" above.</p>';

    eventLogEl.innerHTML = snap.eventLog
      .map((line) => `<div class="trace-line">${escapeHtml(line)}</div>`)
      .join('');
  };

  controller.subscribe(render);
}
