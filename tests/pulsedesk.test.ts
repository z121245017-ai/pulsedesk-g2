import { describe, expect, it } from 'vitest';
import { validateEvenHubPageContainer } from '@evenrealities/even_hub_sdk';
import { computeCrossVenueSummary, createInitialMarkets } from '../src/services/marketFeed';
import {
  applyTicketToState,
  buildExecutionTicket,
  computePositionPnl,
  computeSessionTotals,
  createDefaultSession,
  evaluateAlerts,
} from '../src/services/tradingEngine';
import { parseVoiceCommand } from '../src/services/voiceParser';
import { renderSparklinePng, renderVoiceWaveformPng } from '../src/render/microLedCharts';
import {
  buildPageSpec,
  toRebuildPayload,
  toStartUpPayload,
} from '../src/glasses/pageBuilders';

const encoder = new TextEncoder();

describe('PulseDesk G2 — Multi-Exchange Core & Even Hub SDK Safety', () => {
  it('routes best bid/ask and computes accurate cross-venue spread', () => {
    const markets = createInitialMarkets(1_700_000_000_000);
    const venues = markets.BTC.venues;
    venues.binance = { ...venues.binance, price: 60485, bid: 60484, ask: 60486, live: true };
    venues.okx = { ...venues.okx, price: 60510, bid: 60509, ask: 60511, live: true };
    venues.bybit = { ...venues.bybit, price: 60492, bid: 60491, ask: 60493, live: true };
    venues.coinbase = { ...venues.coinbase, price: 60410, bid: 60409, ask: 60411, live: true };

    const summary = computeCrossVenueSummary(venues);
    expect(summary.bestBidVenue).toBe('okx');
    expect(summary.bestAskVenue).toBe('coinbase');
    expect(summary.crossSpreadUsd).toBe(100);
    expect(summary.crossSpreadBps).toBeGreaterThan(15);
  });

  it('executes Spot -> Margin transfer and updates margin health deterministically', () => {
    const markets = createInitialMarkets(1_700_000_000_000);
    const state = createDefaultSession(markets);
    const beforeTotals = computeSessionTotals(state, markets);

    const ticket = buildExecutionTicket({
      kind: 'SPOT_TO_MARGIN',
      state,
      markets,
      amountUsd: 500,
      source: 'voice',
      now: 1_700_000_010_000,
    });
    expect('error' in ticket).toBe(false);
    if ('error' in ticket) return;

    expect(ticket.title).toContain('Spot -> Margin');
    const { nextState, receipt } = applyTicketToState(state, ticket, markets);
    const afterTotals = computeSessionTotals(nextState, markets);

    expect(nextState.spotUsdt).toBe(state.spotUsdt - 500);
    expect(nextState.marginUsdt).toBe(state.marginUsdt + 500);
    expect(afterTotals.marginRatioPct).toBeGreaterThan(beforeTotals.marginRatioPct);
    expect(receipt.headline).toContain('SPOT -> MARGIN');
  });

  it('reduces 50% of a live position, releases margin, and records realized PnL', () => {
    const markets = createInitialMarkets(1_700_000_000_000);
    const state = createDefaultSession(markets);
    const btcBefore = state.positions.find((p) => p.symbol === 'BTC')!;
    const stats = computePositionPnl(btcBefore, markets.BTC.markPrice);
    expect(stats.unrealizedPnlUsd).toBeGreaterThan(0);

    const ticket = buildExecutionTicket({
      kind: 'REDUCE_HALF',
      state,
      markets,
      symbol: 'BTC',
      source: 'glasses',
      now: 1_700_000_020_000,
    });
    expect('error' in ticket).toBe(false);
    if ('error' in ticket) return;

    const { nextState, receipt } = applyTicketToState(state, ticket, markets);
    const btcAfter = nextState.positions.find((p) => p.symbol === 'BTC')!;
    expect(btcAfter.qty).toBeCloseTo(btcBefore.qty / 2, 5);
    expect(receipt.realizedPnlUsd).toBeTypeOf('number');
    expect(nextState.receipts.length).toBe(1);
  });

  it('triggers live price threshold alerts accurately', () => {
    const markets = createInitialMarkets(1_700_000_000_000);
    const state = createDefaultSession(markets);
    state.alerts.push({
      id: 'test-hit',
      symbol: 'BTC',
      direction: 'above',
      targetPrice: markets.BTC.markPrice - 10,
      triggered: false,
    });

    const { newlyTriggered } = evaluateAlerts(state, markets, 1_700_000_030_000);
    expect(newlyTriggered.map((a) => a.id)).toContain('test-hit');
  });

  it('parses natural trader voice commands into strict intents', () => {
    const t1 = parseVoiceCommand('Move $500 from spot to margin');
    expect(t1.kind).toBe('TICKET');
    expect(t1.actionKind).toBe('SPOT_TO_MARGIN');
    expect(t1.amountUsd).toBe(500);

    const t2 = parseVoiceCommand('Close half BTC position');
    expect(t2.kind).toBe('TICKET');
    expect(t2.actionKind).toBe('REDUCE_HALF');
    expect(t2.symbol).toBe('BTC');

    const t3 = parseVoiceCommand('Buy 750 SOL on best exchange');
    expect(t3.kind).toBe('TICKET');
    expect(t3.actionKind).toBe('MARKET_BUY');
    expect(t3.symbol).toBe('SOL');
    expect(t3.amountUsd).toBe(750);

    const t4 = parseVoiceCommand('Alert ETH below 2300');
    expect(t4.kind).toBe('ALERT');
    expect(t4.symbol).toBe('ETH');
    expect(t4.alertDirection).toBe('below');
    expect(t4.alertPrice).toBe(2300);
  });

  it('renders valid 8-bit grayscale PNG sparkline and voice waveform buffers', () => {
    const markets = createInitialMarkets(1_700_000_000_000);
    const png1 = renderSparklinePng({
      width: 262,
      height: 106,
      market: markets.BTC,
      entryPrice: markets.BTC.markPrice * 0.995,
    });
    // PNG magic signature: 89 50 4E 47 0D 0A 1A 0A
    expect(Array.from(png1.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);

    const png2 = renderVoiceWaveformPng({
      width: 260,
      height: 84,
      levels: Array.from({ length: 24 }, () => 0.6),
      active: true,
    });
    expect(Array.from(png2.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });

  it('produces firmware-compliant EvenHub payloads across all 5 views with Default-NO safety gate', () => {
    const markets = createInitialMarkets(1_700_000_000_000);
    const state = createDefaultSession(markets);
    const ticket = buildExecutionTicket({
      kind: 'SPOT_TO_MARGIN',
      state,
      markets,
      amountUsd: 500,
      source: 'glasses',
    });
    if ('error' in ticket) throw new Error(ticket.error);
    const { receipt } = applyTicketToState(state, ticket, markets);

    const views = ['session', 'asset', 'confirm', 'receipt', 'voice'] as const;
    for (const view of views) {
      const spec = buildPageSpec({
        view,
        state,
        markets,
        focusedSymbol: 'BTC',
        liveVenueCount: 4,
        activeTicket: ticket,
        lastReceipt: receipt,
        statusBanner: '',
        voiceListening: view === 'voice',
        voiceTranscript: 'Move $500 from spot to margin',
        voiceParsedLabel: 'Move $500 Spot -> Margin',
      });

      const payload = view === 'session' ? toStartUpPayload(spec) : toRebuildPayload(spec);
      const validation = validateEvenHubPageContainer(payload);
      expect(validation.valid).toBe(true);

      // Firmware invariant: exactly one isEventCapture === 1 per page
      const captureCount =
        (spec.listObject.filter((l) => l.isEventCapture === 1).length) +
        (spec.textObject.filter((t) => t.isEventCapture === 1).length);
      expect(captureCount).toBe(1);

      // Firmware invariant: image bounds 20..288 x 20..144
      for (const img of spec.imageObject) {
        expect(img.width!).toBeGreaterThanOrEqual(20);
        expect(img.width!).toBeLessThanOrEqual(288);
        expect(img.height!).toBeGreaterThanOrEqual(20);
        expect(img.height!).toBeLessThanOrEqual(144);
      }

      // Firmware invariant: list item text <= 63 UTF-8 bytes, text content <= 999 UTF-8 bytes
      for (const list of spec.listObject) {
        for (const label of list.itemContainer?.itemName ?? []) {
          expect(encoder.encode(label).length).toBeLessThanOrEqual(63);
        }
      }
      for (const txt of spec.textObject) {
        expect(encoder.encode(txt.content ?? '').length).toBeLessThanOrEqual(999);
      }

      // Safety invariant: Confirm view item 0 MUST always be NO (safe default)
      if (view === 'confirm') {
        const firstChoice = spec.listObject[0].itemContainer?.itemName?.[0] ?? '';
        expect(firstChoice.toUpperCase()).toContain('NO');
      }
    }
  });
});
