import type { AssetSymbol, VoiceIntent } from '../types';

const SYMBOL_PATTERNS: Array<{ symbol: AssetSymbol; regex: RegExp }> = [
  { symbol: 'BTC', regex: /\b(btc|bitcoin)\b/i },
  { symbol: 'ETH', regex: /\b(eth|ethereum|ether)\b/i },
  { symbol: 'SOL', regex: /\b(sol|solana)\b/i },
  { symbol: 'TON', regex: /\b(ton|toncoin)\b/i },
  { symbol: 'PAXG', regex: /\b(paxg|gold)\b/i },
];

function extractSymbol(text: string): AssetSymbol | undefined {
  for (const item of SYMBOL_PATTERNS) {
    if (item.regex.test(text)) return item.symbol;
  }
  return undefined;
}

function extractNumber(text: string): number | undefined {
  const cleaned = text.replace(/,/g, '');
  const match = cleaned.match(/\$?\s*(\d+(?:\.\d+)?)\s*(k)?/i);
  if (!match) return undefined;
  const base = Number(match[1]);
  if (!Number.isFinite(base)) return undefined;
  return match[2] ? base * 1000 : base;
}

export function parseVoiceCommand(
  rawInput: string,
  fallbackSymbol: AssetSymbol = 'BTC',
): VoiceIntent {
  const raw = rawInput.trim();
  const lower = raw.toLowerCase();
  if (!raw) {
    return { raw, confidence: 0, kind: 'UNKNOWN', label: 'No speech detected' };
  }

  // 1. Spot <-> Margin rebalance (e.g. "Move $500 from spot to margin")
  if (/(spot\s*to\s*margin|to\s*margin|add\s*margin|fund\s*margin)/i.test(lower)) {
    const amountUsd = extractNumber(lower) ?? 500;
    return {
      raw,
      confidence: 0.96,
      kind: 'TICKET',
      actionKind: 'SPOT_TO_MARGIN',
      amountUsd,
      label: `Move $${amountUsd} Spot -> Margin`,
    };
  }
  if (/(margin\s*to\s*spot|to\s*spot|withdraw\s*margin)/i.test(lower)) {
    const amountUsd = extractNumber(lower) ?? 500;
    return {
      raw,
      confidence: 0.95,
      kind: 'TICKET',
      actionKind: 'MARGIN_TO_SPOT',
      amountUsd,
      label: `Move $${amountUsd} Margin -> Spot`,
    };
  }

  // 2. Flatten all positions
  if (/(flatten\s*all|close\s*all|exit\s*all)/i.test(lower)) {
    return {
      raw,
      confidence: 0.95,
      kind: 'TICKET',
      actionKind: 'FLATTEN_ALL',
      label: 'Flatten all open positions',
    };
  }

  // 3. Reduce half / take profit 50%
  if (/(close\s*half|reduce\s*half|take\s*profit|trim\s*half|50\s*%|half\s+of)/i.test(lower)) {
    const symbol = extractSymbol(lower) ?? fallbackSymbol;
    return {
      raw,
      confidence: 0.95,
      kind: 'TICKET',
      actionKind: 'REDUCE_HALF',
      symbol,
      label: `Reduce 50% ${symbol} position`,
    };
  }

  // 4. Close / flatten single position
  if (/(flatten|close)\b/i.test(lower)) {
    const symbol = extractSymbol(lower) ?? fallbackSymbol;
    return {
      raw,
      confidence: 0.92,
      kind: 'TICKET',
      actionKind: 'FLATTEN_POSITION',
      symbol,
      label: `Close 100% ${symbol} position`,
    };
  }

  // 5. Market buy on best exchange
  if (/\b(buy|long|accumulate)\b/i.test(lower)) {
    const symbol = extractSymbol(lower) ?? fallbackSymbol;
    const amountUsd = extractNumber(lower) ?? 500;
    return {
      raw,
      confidence: 0.94,
      kind: 'TICKET',
      actionKind: 'MARKET_BUY',
      symbol,
      amountUsd,
      label: `Buy $${amountUsd} ${symbol} (Best Ask)`,
    };
  }

  // 6. Price alert ("alert btc below 59500" / "ping me if eth above 2600")
  if (/\b(alert|notify|warn|ping)\b/i.test(lower)) {
    const symbol = extractSymbol(lower) ?? fallbackSymbol;
    const direction: 'above' | 'below' = /\b(below|under|drops|falls|<)\b/i.test(lower)
      ? 'below'
      : 'above';
    const price = extractNumber(lower);
    if (price && price > 0) {
      return {
        raw,
        confidence: 0.94,
        kind: 'ALERT',
        symbol,
        alertDirection: direction,
        alertPrice: price,
        label: `Alert ${symbol} ${direction} $${price}`,
      };
    }
  }

  // 7. Telegram brief
  if (/\b(telegram|brief|digest|summary|send)\b/i.test(lower)) {
    return {
      raw,
      confidence: 0.9,
      kind: 'TG_BRIEF',
      label: 'Send session brief to Telegram',
    };
  }

  // 8. Refresh quotes
  if (/\b(refresh|sync|update|reload)\b/i.test(lower)) {
    return {
      raw,
      confidence: 0.92,
      kind: 'REFRESH',
      label: 'Refresh all 4 exchange feeds',
    };
  }

  // 9. Switch asset focus
  const sym = extractSymbol(lower);
  if (sym) {
    return {
      raw,
      confidence: 0.88,
      kind: 'SWITCH_ASSET',
      symbol: sym,
      label: `Inspect ${sym} cross-venue ladder`,
    };
  }

  return {
    raw,
    confidence: 0.2,
    kind: 'UNKNOWN',
    label: `Unrecognized: "${raw.slice(0, 28)}"`,
  };
}
