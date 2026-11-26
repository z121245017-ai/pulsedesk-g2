import type { AssetMarket, AssetSymbol, VenueId, VenueQuote } from '../types';

export const TRACKED_ASSETS: ReadonlyArray<{
  symbol: AssetSymbol;
  name: string;
  binance: string;
  okx: string;
  bybit: string;
  coinbase: string | null;
  perp: string | null;
  fallbackPrice: number;
}> = [
  {
    symbol: 'BTC',
    name: 'Bitcoin',
    binance: 'BTCUSDT',
    okx: 'BTC-USDT',
    bybit: 'BTCUSDT',
    coinbase: 'BTC-USD',
    perp: 'BTCUSDT',
    fallbackPrice: 60500,
  },
  {
    symbol: 'ETH',
    name: 'Ethereum',
    binance: 'ETHUSDT',
    okx: 'ETH-USDT',
    bybit: 'ETHUSDT',
    coinbase: 'ETH-USD',
    perp: 'ETHUSDT',
    fallbackPrice: 1700,
  },
  {
    symbol: 'SOL',
    name: 'Solana',
    binance: 'SOLUSDT',
    okx: 'SOL-USDT',
    bybit: 'SOLUSDT',
    coinbase: 'SOL-USD',
    perp: 'SOLUSDT',
    fallbackPrice: 130,
  },
  {
    symbol: 'TON',
    name: 'Toncoin',
    binance: 'TONUSDT',
    okx: 'TON-USDT',
    bybit: 'TONUSDT',
    coinbase: null,
    perp: 'TONUSDT',
    fallbackPrice: 1.6,
  },
  {
    symbol: 'PAXG',
    name: 'Gold (PAXG)',
    binance: 'PAXGUSDT',
    okx: 'PAXG-USDT',
    bybit: 'PAXGUSDT',
    coinbase: 'PAXG-USD',
    perp: null,
    fallbackPrice: 3560,
  },
];

export const VENUE_LABELS: Record<VenueId, string> = {
  binance: 'BN',
  okx: 'OKX',
  bybit: 'BYB',
  coinbase: 'CB',
};

export const VENUE_FULL_NAMES: Record<VenueId, string> = {
  binance: 'Binance',
  okx: 'OKX',
  bybit: 'Bybit',
  coinbase: 'Coinbase',
};

async function fetchJson<T>(url: string, timeoutMs = 5000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function makeQuote(
  venue: VenueId,
  price: number,
  bid: number,
  ask: number,
  change24hPct: number,
  live: boolean,
  now: number,
): VenueQuote {
  return {
    venue,
    label: VENUE_LABELS[venue],
    price,
    bid: bid > 0 ? bid : price * 0.9999,
    ask: ask > 0 ? ask : price * 1.0001,
    change24hPct,
    updatedAt: now,
    live,
  };
}

export function synthesizeFallbackCandles(basePrice: number, count = 40): number[] {
  const out: number[] = [];
  let p = basePrice * 0.994;
  for (let i = 0; i < count; i += 1) {
    const wave = Math.sin(i * 0.35) * 0.0022 + Math.cos(i * 0.17) * 0.0014;
    p = i === count - 1 ? basePrice : Math.max(basePrice * 0.95, p * (1 + wave * 0.35));
    out.push(Number(p.toPrecision(6)));
  }
  return out;
}

export function computeCrossVenueSummary(
  venues: Record<VenueId, VenueQuote>,
): {
  markPrice: number;
  change24hPct: number;
  bestBidVenue: VenueId;
  bestAskVenue: VenueId;
  bestBid: number;
  bestAsk: number;
  crossSpreadUsd: number;
  crossSpreadBps: number;
} {
  const all = Object.values(venues);
  const liveQuotes = all.filter((q) => q.live && q.price > 0);
  const active = liveQuotes.length > 0 ? liveQuotes : all;

  const prices = active.map((q) => q.price).sort((a, b) => a - b);
  const mid = Math.floor(prices.length / 2);
  const markPrice =
    prices.length % 2 === 1 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;

  const avgChange =
    active.reduce((sum, q) => sum + q.change24hPct, 0) / Math.max(1, active.length);

  let bestBidQ = active[0];
  let bestAskQ = active[0];
  for (const q of active) {
    if (q.bid > bestBidQ.bid) bestBidQ = q;
    if (q.ask < bestAskQ.ask) bestAskQ = q;
  }

  const maxP = Math.max(...active.map((q) => q.price));
  const minP = Math.min(...active.map((q) => q.price));
  const crossSpreadUsd = Math.max(0, maxP - minP);
  const crossSpreadBps = markPrice > 0 ? (crossSpreadUsd / markPrice) * 10000 : 0;

  return {
    markPrice,
    change24hPct: avgChange,
    bestBidVenue: bestBidQ.venue,
    bestAskVenue: bestAskQ.venue,
    bestBid: bestBidQ.bid,
    bestAsk: bestAskQ.ask,
    crossSpreadUsd,
    crossSpreadBps,
  };
}

export function createInitialMarkets(now = Date.now()): Record<AssetSymbol, AssetMarket> {
  const out = {} as Record<AssetSymbol, AssetMarket>;
  for (const cfg of TRACKED_ASSETS) {
    const p = cfg.fallbackPrice;
    const venues: Record<VenueId, VenueQuote> = {
      binance: makeQuote('binance', p, p * 0.9999, p * 1.0001, 0, false, now),
      okx: makeQuote('okx', p, p * 0.9999, p * 1.0001, 0, false, now),
      bybit: makeQuote('bybit', p, p * 0.9999, p * 1.0001, 0, false, now),
      coinbase: makeQuote('coinbase', p, p * 0.9999, p * 1.0001, 0, false, now),
    };
    const summary = computeCrossVenueSummary(venues);
    out[cfg.symbol] = {
      symbol: cfg.symbol,
      name: cfg.name,
      pair: `${cfg.symbol}/USDT`,
      ...summary,
      fundingRatePct: cfg.perp ? 0.01 : null,
      candles: synthesizeFallbackCandles(p),
      depthBids: [
        [p * 0.9999, 4.2],
        [p * 0.9997, 6.8],
        [p * 0.9994, 9.1],
      ],
      depthAsks: [
        [p * 1.0001, 3.6],
        [p * 1.0003, 5.9],
        [p * 1.0006, 8.4],
      ],
      venues,
      updatedAt: now,
    };
  }
  return out;
}

interface BinanceTicker24h {
  symbol: string;
  lastPrice: string;
  bidPrice: string;
  askPrice: string;
  priceChangePercent: string;
}

interface BinancePremiumIndex {
  symbol: string;
  lastFundingRate: string;
}

interface OkxTickerResp {
  code: string;
  data?: Array<{
    instId: string;
    last: string;
    bidPx: string;
    askPx: string;
    open24h: string;
  }>;
}

interface BybitTickerResp {
  retCode: number;
  result?: {
    list?: Array<{
      symbol: string;
      lastPrice: string;
      bid1Price: string;
      ask1Price: string;
      price24hPcnt: string;
    }>;
  };
}

interface CoinbaseTickerResp {
  price?: string;
  bid?: string;
  ask?: string;
}

interface BinanceDepthResp {
  bids?: Array<[string, string]>;
  asks?: Array<[string, string]>;
}

export async function fetchAllMarkets(
  previous: Record<AssetSymbol, AssetMarket>,
  focusedSymbol: AssetSymbol = 'BTC',
): Promise<{
  markets: Record<AssetSymbol, AssetMarket>;
  liveVenueCount: number;
}> {
  const now = Date.now();
  const binanceSymbols = JSON.stringify(TRACKED_ASSETS.map((a) => a.binance));
  const focusedCfg =
    TRACKED_ASSETS.find((a) => a.symbol === focusedSymbol) ?? TRACKED_ASSETS[0];

  // Use tiny targeted per-symbol endpoints (<500 bytes each) so every venue answers in <300ms
  // without aborting multi-MB full-exchange dumps inside WebView.
  const [
    binanceTickers,
    focusedKlines,
    focusedDepth,
    fundingResults,
    okxResults,
    bybitResults,
    coinbaseResults,
  ] = await Promise.all([
    fetchJson<BinanceTicker24h[]>(
      `https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(binanceSymbols)}`,
    ),
    fetchJson<Array<Array<string | number>>>(
      `https://api.binance.com/api/v3/klines?symbol=${focusedCfg.binance}&interval=5m&limit=44`,
    ),
    fetchJson<BinanceDepthResp>(
      `https://api.binance.com/api/v3/depth?symbol=${focusedCfg.binance}&limit=5`,
    ),
    Promise.all(
      TRACKED_ASSETS.map((a) =>
        a.perp
          ? fetchJson<BinancePremiumIndex>(
              `https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${a.perp}`,
            )
          : Promise.resolve(null),
      ),
    ),
    Promise.all(
      TRACKED_ASSETS.map((a) =>
        fetchJson<OkxTickerResp>(
          `https://www.okx.com/api/v5/market/ticker?instId=${encodeURIComponent(a.okx)}`,
        ),
      ),
    ),
    Promise.all(
      TRACKED_ASSETS.map((a) =>
        fetchJson<BybitTickerResp>(
          `https://api.bybit.com/v5/market/tickers?category=spot&symbol=${encodeURIComponent(a.bybit)}`,
        ),
      ),
    ),
    Promise.all(
      TRACKED_ASSETS.map((a) =>
        a.coinbase
          ? fetchJson<CoinbaseTickerResp>(
              `https://api.exchange.coinbase.com/products/${a.coinbase}/ticker`,
            )
          : Promise.resolve(null),
      ),
    ),
  ]);

  const bnMap = new Map<string, BinanceTicker24h>();
  if (Array.isArray(binanceTickers)) {
    for (const item of binanceTickers) bnMap.set(item.symbol, item);
  }

  const liveVenues = new Set<VenueId>();
  const next = {} as Record<AssetSymbol, AssetMarket>;

  TRACKED_ASSETS.forEach((cfg, idx) => {
    const prev = previous[cfg.symbol];
    const venues: Record<VenueId, VenueQuote> = {
      binance: { ...prev.venues.binance },
      okx: { ...prev.venues.okx },
      bybit: { ...prev.venues.bybit },
      coinbase: { ...prev.venues.coinbase },
    };

    const bn = bnMap.get(cfg.binance);
    if (bn && Number(bn.lastPrice) > 0) {
      liveVenues.add('binance');
      venues.binance = makeQuote(
        'binance',
        Number(bn.lastPrice),
        Number(bn.bidPrice),
        Number(bn.askPrice),
        Number(bn.priceChangePercent) || 0,
        true,
        now,
      );
    }

    const okxRow = okxResults[idx]?.data?.[0];
    if (okxRow && Number(okxRow.last) > 0) {
      liveVenues.add('okx');
      const last = Number(okxRow.last);
      const open24h = Number(okxRow.open24h);
      venues.okx = makeQuote(
        'okx',
        last,
        Number(okxRow.bidPx) || last * 0.9999,
        Number(okxRow.askPx) || last * 1.0001,
        open24h > 0 ? ((last - open24h) / open24h) * 100 : 0,
        true,
        now,
      );
    }

    const bybRow = bybitResults[idx]?.result?.list?.[0];
    if (bybRow && Number(bybRow.lastPrice) > 0) {
      liveVenues.add('bybit');
      const last = Number(bybRow.lastPrice);
      venues.bybit = makeQuote(
        'bybit',
        last,
        Number(bybRow.bid1Price) || last * 0.9999,
        Number(bybRow.ask1Price) || last * 1.0001,
        Number(bybRow.price24hPcnt) * 100 || 0,
        true,
        now,
      );
    }

    const cb = coinbaseResults[idx];
    if (cb && Number(cb.price) > 0) {
      liveVenues.add('coinbase');
      const p = Number(cb.price);
      venues.coinbase = makeQuote(
        'coinbase',
        p,
        Number(cb.bid) || p * 0.9999,
        Number(cb.ask) || p * 1.0001,
        venues.binance.live ? venues.binance.change24hPct : prev.change24hPct,
        true,
        now,
      );
    } else if (!cfg.coinbase) {
      venues.coinbase = makeQuote('coinbase', 0, 0, 0, 0, false, now);
    }

    const summary = computeCrossVenueSummary(venues);

    let candles = prev.candles;
    if (cfg.symbol === focusedSymbol && Array.isArray(focusedKlines) && focusedKlines.length > 4) {
      candles = focusedKlines
        .map((row) => Number(row[4]))
        .filter((n) => Number.isFinite(n) && n > 0);
    } else if (summary.markPrice > 0) {
      // If switching from stale fallback to live price, anchor series cleanly
      const lastCandle = prev.candles[prev.candles.length - 1] ?? summary.markPrice;
      const drift = Math.abs(summary.markPrice - lastCandle) / Math.max(0.0001, summary.markPrice);
      if (drift > 0.15) {
        candles = synthesizeFallbackCandles(summary.markPrice);
      } else {
        const updated = prev.candles.slice(-43);
        updated.push(summary.markPrice);
        candles = updated;
      }
    }

    let depthBids = prev.depthBids;
    let depthAsks = prev.depthAsks;
    if (cfg.symbol === focusedSymbol && focusedDepth?.bids && focusedDepth?.asks) {
      depthBids = focusedDepth.bids.slice(0, 5).map(([p, q]) => [Number(p), Number(q)]);
      depthAsks = focusedDepth.asks.slice(0, 5).map(([p, q]) => [Number(p), Number(q)]);
    }

    const fRow = fundingResults[idx];
    const funding =
      fRow && Number.isFinite(Number(fRow.lastFundingRate))
        ? Number(fRow.lastFundingRate) * 100
        : prev.fundingRatePct;

    next[cfg.symbol] = {
      ...prev,
      ...summary,
      fundingRatePct: funding,
      candles,
      depthBids,
      depthAsks,
      venues,
      updatedAt: now,
    };
  });

  return {
    markets: next,
    liveVenueCount: liveVenues.size,
  };
}
