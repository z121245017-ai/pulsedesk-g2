export type VenueId = 'binance' | 'okx' | 'bybit' | 'coinbase';

export type AssetSymbol = 'BTC' | 'ETH' | 'SOL' | 'TON' | 'PAXG';

export interface VenueQuote {
  venue: VenueId;
  label: string;
  price: number;
  bid: number;
  ask: number;
  change24hPct: number;
  updatedAt: number;
  live: boolean;
}

export interface AssetMarket {
  symbol: AssetSymbol;
  name: string;
  pair: string;
  markPrice: number;
  change24hPct: number;
  fundingRatePct: number | null;
  bestBidVenue: VenueId;
  bestAskVenue: VenueId;
  bestBid: number;
  bestAsk: number;
  crossSpreadUsd: number;
  crossSpreadBps: number;
  candles: number[];
  depthBids: Array<[number, number]>;
  depthAsks: Array<[number, number]>;
  venues: Record<VenueId, VenueQuote>;
  updatedAt: number;
}

export interface Position {
  symbol: AssetSymbol;
  venue: VenueId;
  side: 'LONG' | 'SHORT';
  qty: number;
  entryPrice: number;
  leverage: number;
  marginUsd: number;
}

export interface PriceAlert {
  id: string;
  symbol: AssetSymbol;
  direction: 'above' | 'below';
  targetPrice: number;
  triggered: boolean;
  triggeredAt?: number;
}

export type ActionKind =
  | 'SPOT_TO_MARGIN'
  | 'MARGIN_TO_SPOT'
  | 'REDUCE_HALF'
  | 'MARKET_BUY'
  | 'FLATTEN_POSITION'
  | 'FLATTEN_ALL';

export interface ExecutionTicket {
  id: string;
  kind: ActionKind;
  symbol?: AssetSymbol;
  venue: VenueId;
  title: string;
  summaryLines: string[];
  amountUsd: number;
  qtyDelta: number;
  estPrice: number;
  estFeeUsd: number;
  beforeMetric: string;
  afterMetric: string;
  createdAt: number;
  expiresAt: number;
  source: 'glasses' | 'voice' | 'menu' | 'companion';
}

export interface ExecutionReceipt {
  id: string;
  ticketId: string;
  kind: ActionKind;
  symbol?: AssetSymbol;
  venue: VenueId;
  mode: 'PAPER_LIVE_FEED' | 'BINANCE_TESTNET';
  headline: string;
  beforeMetric: string;
  afterMetric: string;
  fillPrice?: number;
  realizedPnlUsd?: number;
  externalOrderId?: string;
  telegramSent: boolean;
  timestamp: number;
}

export interface BridgeSettings {
  backendUrl: string;
  useBinanceTestnet: boolean;
  telegramEnabled: boolean;
  telegramChatId: string;
}

export interface TradingSessionState {
  spotUsdt: number;
  marginUsdt: number;
  startingEquityUsd: number;
  realizedPnlUsd: number;
  positions: Position[];
  alerts: PriceAlert[];
  receipts: ExecutionReceipt[];
  settings: BridgeSettings;
}

export type HudView = 'session' | 'asset' | 'confirm' | 'receipt' | 'voice';

export interface VoiceIntent {
  raw: string;
  confidence: number;
  kind:
    | 'TICKET'
    | 'ALERT'
    | 'SWITCH_ASSET'
    | 'REFRESH'
    | 'TG_BRIEF'
    | 'UNKNOWN';
  actionKind?: ActionKind;
  symbol?: AssetSymbol;
  amountUsd?: number;
  alertDirection?: 'above' | 'below';
  alertPrice?: number;
  label: string;
}
