import type {
  ActionKind,
  AssetMarket,
  AssetSymbol,
  BridgeSettings,
  ExecutionReceipt,
  ExecutionTicket,
  Position,
  PriceAlert,
  TradingSessionState,
  VenueId,
} from '../types';
import { VENUE_FULL_NAMES } from './marketFeed';

const TICKET_TTL_MS = 45_000;
const TAKER_FEE_RATE = 0.0004;

export function formatUsd(value: number, signed = false): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : signed && value > 0 ? '+' : '';
  if (abs >= 1000) {
    return `${sign}$${abs.toLocaleString('en-US', {
      minimumFractionDigits: abs >= 10000 ? 0 : 1,
      maximumFractionDigits: abs >= 10000 ? 0 : 1,
    })}`;
  }
  if (abs >= 10) return `${sign}$${abs.toFixed(2)}`;
  return `${sign}$${abs.toFixed(3)}`;
}

export function formatPrice(price: number): string {
  if (price >= 10000) return `$${Math.round(price).toLocaleString('en-US')}`;
  if (price >= 100) return `$${price.toFixed(1)}`;
  if (price >= 10) return `$${price.toFixed(2)}`;
  return `$${price.toFixed(3)}`;
}

export function formatPct(pct: number, signed = true): string {
  const sign = signed && pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

export function createDefaultSession(
  markets: Record<AssetSymbol, AssetMarket>,
): TradingSessionState {
  const btc = markets.BTC.markPrice;
  const eth = markets.ETH.markPrice;
  const sol = markets.SOL.markPrice;
  return {
    spotUsdt: 4250,
    marginUsdt: 2000,
    startingEquityUsd: 10000,
    realizedPnlUsd: 64.5,
    positions: [
      {
        symbol: 'BTC',
        venue: 'binance',
        side: 'LONG',
        qty: 0.15,
        entryPrice: Number((btc * 0.986).toFixed(2)),
        leverage: 5,
        marginUsd: 1800,
      },
      {
        symbol: 'ETH',
        venue: 'okx',
        side: 'LONG',
        qty: 1.4,
        entryPrice: Number((eth * 0.992).toFixed(2)),
        leverage: 3,
        marginUsd: 1150,
      },
      {
        symbol: 'SOL',
        venue: 'bybit',
        side: 'SHORT',
        qty: 8.5,
        entryPrice: Number((sol * 1.012).toFixed(2)),
        leverage: 3,
        marginUsd: 420,
      },
    ],
    alerts: [
      {
        id: 'al-btc-up',
        symbol: 'BTC',
        direction: 'above',
        targetPrice: Math.round(btc * 1.012),
        triggered: false,
      },
      {
        id: 'al-eth-down',
        symbol: 'ETH',
        direction: 'below',
        targetPrice: Math.round(eth * 0.985),
        triggered: false,
      },
    ],
    receipts: [],
    settings: {
      backendUrl: 'http://127.0.0.1:8787',
      useBinanceTestnet: false,
      telegramEnabled: false,
      telegramChatId: '',
    },
  };
}

export function computePositionPnl(
  pos: Position,
  markPrice: number,
): {
  notionalUsd: number;
  unrealizedPnlUsd: number;
  roePct: number;
  liqPrice: number;
  liqBufferPct: number;
} {
  const notionalUsd = pos.qty * markPrice;
  const delta = pos.side === 'LONG' ? markPrice - pos.entryPrice : pos.entryPrice - markPrice;
  const unrealizedPnlUsd = delta * pos.qty;
  const roePct = pos.marginUsd > 0 ? (unrealizedPnlUsd / pos.marginUsd) * 100 : 0;

  const maintMarginRatio = 0.005;
  const perUnitMargin = pos.qty > 0 ? pos.marginUsd / pos.qty : 0;
  const liqPrice =
    pos.side === 'LONG'
      ? Math.max(0, pos.entryPrice - perUnitMargin * (1 - maintMarginRatio))
      : pos.entryPrice + perUnitMargin * (1 - maintMarginRatio);

  const liqBufferPct =
    markPrice > 0
      ? pos.side === 'LONG'
        ? Math.max(0, ((markPrice - liqPrice) / markPrice) * 100)
        : Math.max(0, ((liqPrice - markPrice) / markPrice) * 100)
      : 0;

  return { notionalUsd, unrealizedPnlUsd, roePct, liqPrice, liqBufferPct };
}

export function computeSessionTotals(
  state: TradingSessionState,
  markets: Record<AssetSymbol, AssetMarket>,
): {
  unrealizedPnlUsd: number;
  totalPnlUsd: number;
  totalPnlPct: number;
  allocatedMarginUsd: number;
  marginRatioPct: number;
  totalNotionalUsd: number;
  triggeredAlertsCount: number;
} {
  let unrealizedPnlUsd = 0;
  let allocatedMarginUsd = 0;
  let totalNotionalUsd = 0;

  for (const pos of state.positions) {
    const m = markets[pos.symbol];
    const stats = computePositionPnl(pos, m.markPrice);
    unrealizedPnlUsd += stats.unrealizedPnlUsd;
    allocatedMarginUsd += pos.marginUsd;
    totalNotionalUsd += stats.notionalUsd;
  }

  const totalPnlUsd = state.realizedPnlUsd + unrealizedPnlUsd;
  const totalPnlPct =
    state.startingEquityUsd > 0 ? (totalPnlUsd / state.startingEquityUsd) * 100 : 0;
  const totalMarginPool = state.marginUsdt + allocatedMarginUsd + unrealizedPnlUsd;
  const marginRatioPct =
    totalNotionalUsd > 0 ? Math.max(0, (totalMarginPool / totalNotionalUsd) * 100) : 100;
  const triggeredAlertsCount = state.alerts.filter((a) => a.triggered).length;

  return {
    unrealizedPnlUsd,
    totalPnlUsd,
    totalPnlPct,
    allocatedMarginUsd,
    marginRatioPct,
    totalNotionalUsd,
    triggeredAlertsCount,
  };
}

export function evaluateAlerts(
  state: TradingSessionState,
  markets: Record<AssetSymbol, AssetMarket>,
  now = Date.now(),
): {
  nextAlerts: PriceAlert[];
  newlyTriggered: PriceAlert[];
} {
  const newlyTriggered: PriceAlert[] = [];
  const nextAlerts = state.alerts.map((alert) => {
    if (alert.triggered) return alert;
    const price = markets[alert.symbol].markPrice;
    const hit =
      (alert.direction === 'above' && price >= alert.targetPrice) ||
      (alert.direction === 'below' && price <= alert.targetPrice);
    if (hit) {
      const updated = { ...alert, triggered: true, triggeredAt: now };
      newlyTriggered.push(updated);
      return updated;
    }
    return alert;
  });
  return { nextAlerts, newlyTriggered };
}

export function buildExecutionTicket(params: {
  kind: ActionKind;
  state: TradingSessionState;
  markets: Record<AssetSymbol, AssetMarket>;
  symbol?: AssetSymbol;
  amountUsd?: number;
  source: ExecutionTicket['source'];
  now?: number;
}): ExecutionTicket | { error: string } {
  const now = params.now ?? Date.now();
  const id = `TK-${String(now).slice(-5)}`;
  const { kind, state, markets } = params;

  if (kind === 'SPOT_TO_MARGIN') {
    const amount = Math.max(50, Math.min(params.amountUsd ?? 500, state.spotUsdt));
    if (amount <= 0) return { error: 'Insufficient Spot USDT balance.' };
    const beforeTot = computeSessionTotals(state, markets);
    const simulated = {
      ...state,
      spotUsdt: state.spotUsdt - amount,
      marginUsdt: state.marginUsdt + amount,
    };
    const afterTot = computeSessionTotals(simulated, markets);
    return {
      id,
      kind,
      venue: 'binance',
      title: `Move ${formatUsd(amount)} Spot -> Margin?`,
      summaryLines: [
        `Transfer: ${formatUsd(amount)} USDT (Binance)`,
        `Spot: ${formatUsd(state.spotUsdt)} -> ${formatUsd(state.spotUsdt - amount)}`,
        `Margin: ${formatUsd(state.marginUsdt)} -> ${formatUsd(state.marginUsdt + amount)}`,
        `Health: ${beforeTot.marginRatioPct.toFixed(1)}% -> ${afterTot.marginRatioPct.toFixed(1)}%`,
      ],
      amountUsd: amount,
      qtyDelta: 0,
      estPrice: 1,
      estFeeUsd: 0,
      beforeMetric: `Margin ${formatUsd(state.marginUsdt)} (${beforeTot.marginRatioPct.toFixed(1)}%)`,
      afterMetric: `Margin ${formatUsd(state.marginUsdt + amount)} (${afterTot.marginRatioPct.toFixed(1)}%)`,
      createdAt: now,
      expiresAt: now + TICKET_TTL_MS,
      source: params.source,
    };
  }

  if (kind === 'MARGIN_TO_SPOT') {
    const amount = Math.max(50, Math.min(params.amountUsd ?? 500, state.marginUsdt));
    if (amount <= 0) return { error: 'Insufficient free Margin USDT.' };
    return {
      id,
      kind,
      venue: 'binance',
      title: `Move ${formatUsd(amount)} Margin -> Spot?`,
      summaryLines: [
        `Transfer: ${formatUsd(amount)} USDT (Binance)`,
        `Margin: ${formatUsd(state.marginUsdt)} -> ${formatUsd(state.marginUsdt - amount)}`,
        `Spot: ${formatUsd(state.spotUsdt)} -> ${formatUsd(state.spotUsdt + amount)}`,
      ],
      amountUsd: amount,
      qtyDelta: 0,
      estPrice: 1,
      estFeeUsd: 0,
      beforeMetric: `Spot ${formatUsd(state.spotUsdt)}`,
      afterMetric: `Spot ${formatUsd(state.spotUsdt + amount)}`,
      createdAt: now,
      expiresAt: now + TICKET_TTL_MS,
      source: params.source,
    };
  }

  if (kind === 'FLATTEN_ALL') {
    if (state.positions.length === 0) return { error: 'No open positions to flatten.' };
    const totals = computeSessionTotals(state, markets);
    const estFee = totals.totalNotionalUsd * TAKER_FEE_RATE;
    return {
      id,
      kind,
      venue: 'binance',
      title: `Flatten ALL ${state.positions.length} Positions?`,
      summaryLines: [
        `Close ${state.positions.length} open legs across venues`,
        `Notional: ${formatUsd(totals.totalNotionalUsd)}  Fee: ${formatUsd(estFee)}`,
        `Est. Realized: ${formatUsd(totals.unrealizedPnlUsd - estFee, true)}`,
      ],
      amountUsd: totals.totalNotionalUsd,
      qtyDelta: 0,
      estPrice: 0,
      estFeeUsd: estFee,
      beforeMetric: `${state.positions.length} open (${formatUsd(totals.totalNotionalUsd)})`,
      afterMetric: `0 open · Cash ${formatUsd(state.marginUsdt + totals.allocatedMarginUsd + totals.unrealizedPnlUsd - estFee)}`,
      createdAt: now,
      expiresAt: now + TICKET_TTL_MS,
      source: params.source,
    };
  }

  const symbol = params.symbol ?? 'BTC';
  const market = markets[symbol];
  const pos = state.positions.find((p) => p.symbol === symbol);

  if (kind === 'REDUCE_HALF' || kind === 'FLATTEN_POSITION') {
    if (!pos) return { error: `No open ${symbol} position to reduce.` };
    const ratio = kind === 'REDUCE_HALF' ? 0.5 : 1;
    const closeQty = Number((pos.qty * ratio).toFixed(6));
    const fillPrice = pos.side === 'LONG' ? market.bestBid : market.bestAsk;
    const venue: VenueId = pos.side === 'LONG' ? market.bestBidVenue : market.bestAskVenue;
    const notional = closeQty * fillPrice;
    const fee = notional * TAKER_FEE_RATE;
    const delta =
      pos.side === 'LONG' ? fillPrice - pos.entryPrice : pos.entryPrice - fillPrice;
    const estRealized = delta * closeQty - fee;
    const beforeStats = computePositionPnl(pos, market.markPrice);
    const remainingQty = Math.max(0, Number((pos.qty - closeQty).toFixed(6)));
    return {
      id,
      kind,
      symbol,
      venue,
      title:
        kind === 'REDUCE_HALF'
          ? `Reduce 50% ${symbol} ${pos.side}?`
          : `Close 100% ${symbol} ${pos.side}?`,
      summaryLines: [
        `Route: ${VENUE_FULL_NAMES[venue]} (Best ${pos.side === 'LONG' ? 'Bid' : 'Ask'})`,
        `Qty: ${closeQty} ${symbol} @ ${formatPrice(fillPrice)}`,
        `Est. Realized: ${formatUsd(estRealized, true)} (Fee ${formatUsd(fee)})`,
        `Pos: ${pos.qty} -> ${remainingQty} ${symbol}  Liq ${formatPrice(beforeStats.liqPrice)}`,
      ],
      amountUsd: notional,
      qtyDelta: -closeQty,
      estPrice: fillPrice,
      estFeeUsd: fee,
      beforeMetric: `${pos.qty} ${symbol} (${formatUsd(beforeStats.unrealizedPnlUsd, true)})`,
      afterMetric: `${remainingQty} ${symbol} · Realized ${formatUsd(estRealized, true)}`,
      createdAt: now,
      expiresAt: now + TICKET_TTL_MS,
      source: params.source,
    };
  }

  // MARKET_BUY routed to best ask venue
  const amount = Math.max(50, Math.min(params.amountUsd ?? 500, state.spotUsdt));
  if (amount <= 0) return { error: 'Insufficient Spot USDT for market buy.' };
  const bestAskVenue = market.bestAskVenue;
  const fillPrice = market.bestAsk;
  const fee = amount * TAKER_FEE_RATE;
  const buyQty = Number(((amount - fee) / fillPrice).toFixed(6));
  const nextQty = Number(((pos?.side === 'LONG' ? pos.qty : 0) + buyQty).toFixed(6));
  return {
    id,
    kind: 'MARKET_BUY',
    symbol,
    venue: bestAskVenue,
    title: `Buy ${formatUsd(amount)} ${symbol} @ ${VENUE_FULL_NAMES[bestAskVenue]}?`,
    summaryLines: [
      `Best Ask: ${VENUE_FULL_NAMES[bestAskVenue]} ${formatPrice(fillPrice)}`,
      `Qty: +${buyQty} ${symbol}  Fee: ${formatUsd(fee)}`,
      `Spot USDT: ${formatUsd(state.spotUsdt)} -> ${formatUsd(state.spotUsdt - amount)}`,
    ],
    amountUsd: amount,
    qtyDelta: buyQty,
    estPrice: fillPrice,
    estFeeUsd: fee,
    beforeMetric: `Spot ${formatUsd(state.spotUsdt)}`,
    afterMetric: `+${buyQty} ${symbol} (Total ${nextQty})`,
    createdAt: now,
    expiresAt: now + TICKET_TTL_MS,
    source: params.source,
  };
}

export function applyTicketToState(
  state: TradingSessionState,
  ticket: ExecutionTicket,
  markets: Record<AssetSymbol, AssetMarket>,
  externalMeta?: {
    mode?: 'PAPER_LIVE_FEED' | 'BINANCE_TESTNET';
    externalOrderId?: string;
    telegramSent?: boolean;
  },
  now = Date.now(),
): {
  nextState: TradingSessionState;
  receipt: ExecutionReceipt;
} {
  let spotUsdt = state.spotUsdt;
  let marginUsdt = state.marginUsdt;
  let realizedPnlUsd = state.realizedPnlUsd;
  let positions = state.positions.map((p) => ({ ...p }));
  let fillPrice = ticket.estPrice;
  let tradeRealized: number | undefined;
  let headline = `DONE ${ticket.title.replace('?', '')}`;

  if (ticket.kind === 'SPOT_TO_MARGIN') {
    const amt = Math.min(ticket.amountUsd, spotUsdt);
    spotUsdt = Number((spotUsdt - amt).toFixed(2));
    marginUsdt = Number((marginUsdt + amt).toFixed(2));
    headline = `TRANSFERRED ${formatUsd(amt)} SPOT -> MARGIN`;
  } else if (ticket.kind === 'MARGIN_TO_SPOT') {
    const amt = Math.min(ticket.amountUsd, marginUsdt);
    marginUsdt = Number((marginUsdt - amt).toFixed(2));
    spotUsdt = Number((spotUsdt + amt).toFixed(2));
    headline = `TRANSFERRED ${formatUsd(amt)} MARGIN -> SPOT`;
  } else if (ticket.kind === 'FLATTEN_ALL') {
    let pnlSum = 0;
    let freedMargin = 0;
    for (const pos of positions) {
      const m = markets[pos.symbol];
      const px = pos.side === 'LONG' ? m.bestBid : m.bestAsk;
      const delta = pos.side === 'LONG' ? px - pos.entryPrice : pos.entryPrice - px;
      const fee = pos.qty * px * TAKER_FEE_RATE;
      pnlSum += delta * pos.qty - fee;
      freedMargin += pos.marginUsd;
    }
    marginUsdt = Number((marginUsdt + freedMargin + pnlSum).toFixed(2));
    realizedPnlUsd = Number((realizedPnlUsd + pnlSum).toFixed(2));
    tradeRealized = Number(pnlSum.toFixed(2));
    positions = [];
    headline = `FLATTENED ALL POSITIONS (${formatUsd(pnlSum, true)})`;
  } else if (
    (ticket.kind === 'REDUCE_HALF' || ticket.kind === 'FLATTEN_POSITION') &&
    ticket.symbol
  ) {
    const idx = positions.findIndex((p) => p.symbol === ticket.symbol);
    if (idx >= 0) {
      const pos = positions[idx];
      const m = markets[ticket.symbol];
      fillPrice = pos.side === 'LONG' ? m.bestBid : m.bestAsk;
      const closeQty = Math.min(pos.qty, Math.abs(ticket.qtyDelta));
      const closeFrac = pos.qty > 0 ? closeQty / pos.qty : 1;
      const delta =
        pos.side === 'LONG' ? fillPrice - pos.entryPrice : pos.entryPrice - fillPrice;
      const fee = closeQty * fillPrice * TAKER_FEE_RATE;
      const pnl = delta * closeQty - fee;
      const releasedMargin = pos.marginUsd * closeFrac;
      marginUsdt = Number((marginUsdt + releasedMargin + pnl).toFixed(2));
      realizedPnlUsd = Number((realizedPnlUsd + pnl).toFixed(2));
      tradeRealized = Number(pnl.toFixed(2));
      const remainingQty = Number((pos.qty - closeQty).toFixed(6));
      if (remainingQty <= 0.000001 || ticket.kind === 'FLATTEN_POSITION') {
        positions.splice(idx, 1);
      } else {
        positions[idx] = {
          ...pos,
          qty: remainingQty,
          marginUsd: Number((pos.marginUsd - releasedMargin).toFixed(2)),
        };
      }
      headline = `FILLED ${ticket.kind === 'REDUCE_HALF' ? 'REDUCE 50%' : 'CLOSE'} ${ticket.symbol} @ ${formatPrice(fillPrice)}`;
    }
  } else if (ticket.kind === 'MARKET_BUY' && ticket.symbol) {
    const m = markets[ticket.symbol];
    fillPrice = m.bestAsk;
    const amt = Math.min(ticket.amountUsd, spotUsdt);
    const fee = amt * TAKER_FEE_RATE;
    const qty = Number(((amt - fee) / fillPrice).toFixed(6));
    spotUsdt = Number((spotUsdt - amt).toFixed(2));
    const existing = positions.find((p) => p.symbol === ticket.symbol && p.side === 'LONG');
    if (existing) {
      const totalQty = existing.qty + qty;
      existing.entryPrice = Number(
        ((existing.entryPrice * existing.qty + fillPrice * qty) / totalQty).toFixed(4),
      );
      existing.qty = Number(totalQty.toFixed(6));
      existing.marginUsd = Number((existing.marginUsd + amt).toFixed(2));
    } else {
      positions.push({
        symbol: ticket.symbol,
        venue: ticket.venue,
        side: 'LONG',
        qty,
        entryPrice: fillPrice,
        leverage: 1,
        marginUsd: amt,
      });
    }
    headline = `BOUGHT ${qty} ${ticket.symbol} @ ${formatPrice(fillPrice)}`;
  }

  const receipt: ExecutionReceipt = {
    id: `PD-${String(now).slice(-4)}`,
    ticketId: ticket.id,
    kind: ticket.kind,
    symbol: ticket.symbol,
    venue: ticket.venue,
    mode: externalMeta?.mode ?? 'PAPER_LIVE_FEED',
    headline,
    beforeMetric: ticket.beforeMetric,
    afterMetric: ticket.afterMetric,
    fillPrice,
    realizedPnlUsd: tradeRealized,
    externalOrderId: externalMeta?.externalOrderId,
    telegramSent: externalMeta?.telegramSent ?? false,
    timestamp: now,
  };

  return {
    nextState: {
      ...state,
      spotUsdt,
      marginUsdt,
      realizedPnlUsd,
      positions,
      receipts: [receipt, ...state.receipts].slice(0, 20),
    },
    receipt,
  };
}

export async function dispatchOptionalExternalBridge(
  ticket: ExecutionTicket,
  settings: BridgeSettings,
): Promise<{
  mode: 'PAPER_LIVE_FEED' | 'BINANCE_TESTNET';
  externalOrderId?: string;
  telegramSent: boolean;
}> {
  const base = settings.backendUrl.replace(/\/+$/, '');
  let mode: 'PAPER_LIVE_FEED' | 'BINANCE_TESTNET' = 'PAPER_LIVE_FEED';
  let externalOrderId: string | undefined;
  let telegramSent = false;

  if (settings.useBinanceTestnet && ticket.symbol && ticket.kind === 'MARKET_BUY') {
    try {
      const res = await fetch(`${base}/api/testnet/order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: `${ticket.symbol}USDT`,
          side: 'BUY',
          quoteOrderQty: Number(ticket.amountUsd.toFixed(2)),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { orderId?: string | number };
        mode = 'BINANCE_TESTNET';
        externalOrderId = data.orderId ? String(data.orderId) : 'TESTNET-OK';
      }
    } catch {
      // Fallback transparently to paper engine when local proxy isn't running
    }
  }

  if (settings.telegramEnabled) {
    telegramSent = await sendTelegramNote(
      settings,
      `PulseDesk G2 Execution\n${ticket.title.replace('?', '')}\n${ticket.beforeMetric} -> ${ticket.afterMetric}`,
    );
  }

  return { mode, externalOrderId, telegramSent };
}

export async function sendTelegramNote(
  settings: BridgeSettings,
  text: string,
): Promise<boolean> {
  if (!settings.telegramEnabled) return false;
  const base = settings.backendUrl.replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/api/telegram/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chatId: settings.telegramChatId || undefined,
        text,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
