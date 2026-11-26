#!/usr/bin/env node
/**
 * PulseDesk G2 — Optional Zero-Dependency Local Bridge Server
 *
 * Keeps sensitive credentials strictly server-side (never bundled into frontend WebView):
 *   - BINANCE_TESTNET_API_KEY / BINANCE_TESTNET_API_SECRET -> https://testnet.binance.vision
 *   - TELEGRAM_BOT_TOKEN / TELEGRAM_DEFAULT_CHAT_ID       -> https://api.telegram.org
 *
 * Run:
 *   PORT=8787 node server/testnet-proxy.mjs
 */
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const BINANCE_KEY = process.env.BINANCE_TESTNET_API_KEY || '';
const BINANCE_SECRET = process.env.BINANCE_TESTNET_API_SECRET || '';
const TG_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TG_DEFAULT_CHAT = process.env.TELEGRAM_DEFAULT_CHAT_ID || '';

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 65536) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

function signQuery(query) {
  return crypto.createHmac('sha256', BINANCE_SECRET).update(query).digest('hex');
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    sendJson(res, 200, { ok: true });
    return;
  }

  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, {
      ok: true,
      service: 'pulsedesk-g2-bridge',
      binanceTestnetConfigured: Boolean(BINANCE_KEY && BINANCE_SECRET),
      telegramConfigured: Boolean(TG_TOKEN),
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/testnet/order') {
    if (!BINANCE_KEY || !BINANCE_SECRET) {
      sendJson(res, 503, {
        ok: false,
        error: 'BINANCE_TESTNET_API_KEY / BINANCE_TESTNET_API_SECRET not set in server env.',
      });
      return;
    }
    try {
      const body = await readBody(req);
      const symbol = String(body.symbol || 'BTCUSDT').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const side = body.side === 'SELL' ? 'SELL' : 'BUY';
      const quoteOrderQty = Number(body.quoteOrderQty || 50);
      const qs = new URLSearchParams({
        symbol,
        side,
        type: 'MARKET',
        quoteOrderQty: String(Math.max(10, Math.min(quoteOrderQty, 2000))),
        timestamp: String(Date.now()),
      }).toString();
      const signature = signQuery(qs);
      const resp = await fetch(`https://testnet.binance.vision/api/v3/order?${qs}&signature=${signature}`, {
        method: 'POST',
        headers: { 'X-MBX-APIKEY': BINANCE_KEY },
      });
      const data = await resp.json();
      sendJson(res, resp.status, data);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: String(err) });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/telegram/send') {
    if (!TG_TOKEN) {
      sendJson(res, 503, { ok: false, error: 'TELEGRAM_BOT_TOKEN not set in server env.' });
      return;
    }
    try {
      const body = await readBody(req);
      const chatId = String(body.chatId || TG_DEFAULT_CHAT).trim();
      const text = String(body.text || '').slice(0, 1500);
      if (!chatId || !text) {
        sendJson(res, 400, { ok: false, error: 'chatId and text are required.' });
        return;
      }
      const resp = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text }),
      });
      const data = await resp.json();
      sendJson(res, resp.status, data);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: String(err) });
    }
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Not found' });
});

server.listen(PORT, HOST, () => {
  console.log(`[PulseDesk G2 Bridge] listening on http://${HOST}:${PORT}`);
});
