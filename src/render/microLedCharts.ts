import type { AssetMarket, PriceAlert } from '../types';

// Pure TypeScript uncompressed PNG encoder (grayscale 8-bit) so charts render identically
// on Even G2 firmware, evenhub-simulator, and standalone browser previews with zero deps.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function u32be(n: number): Uint8Array {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  out.set(u32be(data.length), 0);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.set(u32be(crc), 8 + data.length);
  return out;
}

function zlibStore(raw: Uint8Array): Uint8Array {
  const maxBlock = 65535;
  const blocks = Math.max(1, Math.ceil(raw.length / maxBlock));
  const out = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let dst = 2;
  let src = 0;
  while (src < raw.length || dst === 2) {
    const len = Math.min(maxBlock, raw.length - src);
    const isLast = src + len >= raw.length ? 1 : 0;
    out[dst++] = isLast;
    out[dst++] = len & 0xff;
    out[dst++] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    out[dst++] = nlen & 0xff;
    out[dst++] = (nlen >>> 8) & 0xff;
    out.set(raw.subarray(src, src + len), dst);
    dst += len;
    src += len;
  }
  out.set(u32be(adler32(raw)), dst);
  return out;
}

export function encodeGray8ToPng(
  width: number,
  height: number,
  pixels: Uint8Array,
): Uint8Array {
  const raw = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width + 1)] = 0; // filter type None
    raw.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  ihdr.set(u32be(width), 0);
  ihdr.set(u32be(height), 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // color type 0 = grayscale
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIhdr = makeChunk('IHDR', ihdr);
  const cIdat = makeChunk('IDAT', zlibStore(raw));
  const cIend = makeChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let o = 0;
  png.set(sig, o); o += sig.length;
  png.set(cIhdr, o); o += cIhdr.length;
  png.set(cIdat, o); o += cIdat.length;
  png.set(cIend, o);
  return png;
}

class GrayCanvas {
  readonly width: number;
  readonly height: number;
  readonly buf: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.buf = new Uint8Array(width * height);
  }

  px(x: number, y: number, val: number): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return;
    const idx = iy * this.width + ix;
    if (val > this.buf[idx]) this.buf[idx] = val;
  }

  rect(x: number, y: number, w: number, h: number, val: number): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy += 1) {
      for (let xx = x0; xx < x1; xx += 1) {
        this.px(xx, yy, val);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, val: number): void {
    for (let xx = x; xx < x + w; xx += 1) {
      this.px(xx, y, val);
      this.px(xx, y + h - 1, val);
    }
    for (let yy = y; yy < y + h; yy += 1) {
      this.px(x, yy, val);
      this.px(x + w - 1, yy, val);
    }
  }

  dashedHLine(x0: number, x1: number, y: number, val: number, dash = 4, gap = 3): void {
    let x = x0;
    while (x <= x1) {
      for (let i = 0; i < dash && x + i <= x1; i += 1) {
        this.px(x + i, y, val);
      }
      x += dash + gap;
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, val: number, thick = 1): void {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const steps = Math.max(1, Math.ceil(Math.max(dx, dy)));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      this.px(x, y, val);
      if (thick >= 2) {
        this.px(x, y + 1, val);
        this.px(x + 1, y, val);
      }
    }
  }

  toPng(): Uint8Array {
    return encodeGray8ToPng(this.width, this.height, this.buf);
  }
}

export function renderSparklinePng(params: {
  width: number;
  height: number;
  market: AssetMarket;
  entryPrice?: number;
  alerts?: PriceAlert[];
}): Uint8Array {
  const { width, height, market, entryPrice, alerts = [] } = params;
  const c = new GrayCanvas(width, height);
  // Subtle frame border
  c.strokeRect(0, 0, width, height, 68);

  const padL = 6;
  const padR = 8;
  const padT = 8;
  const barH = 10;
  const chartBottom = height - barH - 8;
  const chartW = width - padL - padR;
  const chartH = Math.max(20, chartBottom - padT);

  const pts = market.candles.length >= 2 ? market.candles : [market.markPrice, market.markPrice];
  const allVals = [...pts];
  if (entryPrice && entryPrice > 0) allVals.push(entryPrice);
  for (const a of alerts) {
    if (a.symbol === market.symbol && a.targetPrice > 0) allVals.push(a.targetPrice);
  }

  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const span = Math.max(rawMax - rawMin, market.markPrice * 0.002, 0.0001);
  const minV = rawMin - span * 0.08;
  const maxV = rawMax + span * 0.08;

  const yOf = (v: number): number =>
    padT + (1 - (v - minV) / (maxV - minV)) * chartH;

  // Faint horizontal thirds grid
  for (let g = 1; g <= 2; g += 1) {
    const gy = Math.round(padT + (chartH * g) / 3);
    c.dashedHLine(padL, width - padR, gy, 42, 2, 6);
  }

  // Entry price dashed guide
  if (entryPrice && entryPrice > 0) {
    c.dashedHLine(padL, width - padR, Math.round(yOf(entryPrice)), 135, 5, 3);
  }

  // Alert guide lines
  for (const alert of alerts) {
    if (alert.symbol === market.symbol) {
      c.dashedHLine(padL, width - padR, Math.round(yOf(alert.targetPrice)), 185, 2, 2);
    }
  }

  // Area shade + crisp 2px bright green-white polyline
  const coords = pts.map((v, i) => ({
    x: padL + (i / Math.max(1, pts.length - 1)) * chartW,
    y: yOf(v),
  }));

  for (let i = 0; i < coords.length; i += 1) {
    const { x, y } = coords[i];
    for (let yy = Math.ceil(y) + 2; yy <= chartBottom; yy += 2) {
      c.px(x, yy, 52);
    }
  }

  for (let i = 1; i < coords.length; i += 1) {
    c.line(coords[i - 1].x, coords[i - 1].y, coords[i].x, coords[i].y, 245, 2);
  }

  // Live pulse marker dot on latest tick
  const last = coords[coords.length - 1];
  c.rect(last.x - 2, last.y - 2, 5, 5, 255);

  // Orderbook bid/ask imbalance bar at bottom
  const bidVol = market.depthBids.reduce((s, [, q]) => s + q, 0);
  const askVol = market.depthAsks.reduce((s, [, q]) => s + q, 0);
  const totalVol = Math.max(0.0001, bidVol + askVol);
  const bidRatio = bidVol / totalVol;
  const barY = height - barH - 3;
  c.strokeRect(padL, barY, chartW, barH, 85);
  const splitX = Math.round(padL + 1 + (chartW - 2) * bidRatio);
  c.rect(padL + 1, barY + 1, Math.max(1, splitX - padL - 1), barH - 2, 220);
  c.rect(splitX + 1, barY + 1, Math.max(1, padL + chartW - 1 - splitX), barH - 2, 95);
  c.line(splitX, barY - 1, splitX, barY + barH, 255, 1);

  return c.toPng();
}

export function renderVoiceWaveformPng(params: {
  width: number;
  height: number;
  levels: number[];
  active: boolean;
}): Uint8Array {
  const { width, height, levels, active } = params;
  const c = new GrayCanvas(width, height);
  c.strokeRect(0, 0, width, height, active ? 180 : 72);

  const bars = 24;
  const gap = 3;
  const innerW = width - 16;
  const barW = Math.max(3, Math.floor((innerW - gap * (bars - 1)) / bars));
  const midY = Math.floor(height / 2);
  const maxHalf = Math.floor((height - 16) / 2);

  for (let i = 0; i < bars; i += 1) {
    const lvl = Math.max(0.06, Math.min(1, levels[i] ?? 0.1));
    const halfH = Math.max(2, Math.round(lvl * maxHalf));
    const x = 8 + i * (barW + gap);
    c.rect(x, midY - halfH, barW, halfH * 2, active ? 240 : 120);
  }
  return c.toPng();
}
