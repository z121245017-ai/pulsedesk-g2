# PulseDesk G2 — Multi-Exchange Trading Session HUD for Even Realities G2

**Track:** `03 · Exchanges & Stocks` (Primary) + `Best Telegram Integration` (Optional Server Bridge)  
**Built for:** *Heads Up: Even Realities Hackathon by TVM Ventures & Daos Hub* (All code written fresh during Nov 23–29, 2026 build week; zero pre-existing code).

- **Live Interactive Demo (G2 Simulator + Browser Emulator):** https://z121245017-ai.github.io/pulsedesk-g2/
- **Demo Video (82s, Real Official EvenHub Simulator 0.9.5 Captures):** https://github.com/z121245017-ai/pulsedesk-g2/releases/download/v1.0.0/pulsedesk-g2-demo.mp4
- **Packaged `.ehpk` Build (`min_app_version 2.2.10`, SDK `0.0.16`):** https://github.com/z121245017-ai/pulsedesk-g2/releases/download/v1.0.0/pulsedesk-g2.ehpk

PulseDesk G2 turns Even Realities G2 glasses (`576 × 288` 4-bit green micro-LED) and the R1 Ring into a **glanceable, safety-first multi-exchange trading desk** connected live to **Binance, OKX, Bybit, and Coinbase** — with a **Default-NO two-step confirmation gate**, hands-free **Push-to-Talk voice intents**, native **4-bit micro-LED sparkline + orderbook depth rendering**, and an optional **server-side Binance Spot Testnet + Telegram receipt bridge**.

---

## Verified Captures from Official `@evenrealities/evenhub-simulator@0.9.5` (0 Console Errors)

| Live Session Overview & 4-Bit Sparkline | 4-Venue Execution Ladder (BN/OKX/BYB/CB) |
| :---: | :---: |
| ![Session Overview](release/sim_frames/01_session_btc.png) | ![BTC 4-Venue Ladder](release/sim_frames/02_asset_btc_ladder.png) |

| Safety-First Default-NO Confirmation Gate | Immutable Before -> After Execution Receipt |
| :---: | :---: |
| ![Default-NO Safety Gate](release/sim_frames/03_safety_gate_spot_to_margin.png) | ![Execution Receipt](release/sim_frames/04_receipt_spot_to_margin.png) |

| Push-to-Talk Voice HUD (16kHz PCM Waveform) | Voice Reduce-50% Confirmed Receipt |
| :---: | :---: |
| ![Voice HUD](release/sim_frames/07_voice_hud_listening.png) | ![Voice Reduce Receipt](release/sim_frames/09_voice_reduce_half_receipt.png) |

---

## Why PulseDesk G2?

Active traders constantly unlock their phones mid-walk or mid-meeting just to check live PnL, cross-exchange spread, or whether margin health needs a quick rebalance. Existing alerts only tell you something happened — they don't let you act safely without pulling out a phone.

PulseDesk G2 solves both halves strictly for glasses:
1. **Glanceable Multi-Venue Session HUD (`576 × 288`):** Live positions, session PnL, margin health, 4-venue prices (`Binance`, `OKX`, `Bybit`, `Coinbase`), Binance Futures funding rate, cross-exchange spread in bps, and a real **4-bit grayscale micro-LED sparkline + bid/ask depth bar** pushed directly via `updateImageRawData`.
2. **Fast Read + Write with Safety-First Default-NO Gate:** One tap opens an asset's 4-venue execution ladder and quick actions (including **`Move $500 Spot -> Margin`**, **`Reduce 50% Position`**, **`Buy $500 at Best Ask`**, **`Set Alert (-1.5%)`**, and **`Close 100%`**). Every state-changing write routes through a **45-second expiring confirmation ticket where Option 0 is ALWAYS `[ NO ] Cancel safely`** — accidental temple taps never fire an order.
3. **Hands-Free Voice & Native Contextual Menu:** Long-press temple/R1 (`LONG_PRESS_EVENT` / `LONG_PRESS_RELEASE_EVENT`) opens the G2 microphone (`audioControl(true, AudioInputSource.Glasses)`) with a live 24-bar PCM waveform and natural trader intent parsing (`"Move $500 from spot to margin"`, `"Close half BTC"`, `"Buy $500 SOL on best exchange"`, `"Alert BTC below 59500"`). Contextual menu (`MenuContainerProperty`) puts top actions one click away from any screen.
4. **Zero-Key Live Paper Mode + Optional Server-Side Testnet & Telegram Bridge:** Runs out-of-the-box in the EvenHub Simulator or browser with real live Binance/OKX/Bybit/Coinbase orderbook quotes (paper trading only — never touches real user funds). Optional local Node bridge (`npm run server`) keeps Binance Spot Testnet HMAC keys and Telegram Bot tokens strictly server-side (never bundled into WebView) to execute signed testnet orders and push instant trade receipts & price alerts to Telegram.

---

## Architecture & Even Hub SDK (`0.0.16`) Usage

- **SDK Surface Used:** `waitForEvenAppBridge`, `createStartUpPageContainer`, `rebuildPageContainer`, `textContainerUpgrade`, `updateImageRawData`, `audioControl(true, AudioInputSource.Glasses)`, `setLocalStorage` / `getLocalStorage`, `onLaunchSource`, `onEvenHubEvent` (`listEvent`, `sysEvent`, `menuItemClickEvent`, `audioEvent`), `MenuContainerProperty`, `textColor` (0–4 hierarchy), `zOrderIndex`, and pre-send `validateEvenHubPageContainer`.
- **Firmware Guardrails Enforced & Unit-Tested:**
  - Exact `576 × 288` coordinate geometry, `containerTotalNum <= 12`, exactly ONE `isEventCapture: 1` container per page.
  - `ImageContainerProperty` strictly within `20..288 × 20..144`, rendered via zero-dependency pure TypeScript 8-bit grayscale PNG encoder.
  - UTF-8 byte clamping (`<= 63` bytes per list item, `<= 32` bytes per menu item, `<= 999` bytes per text container).
- **Dual-Mode Runtime:** Inside Even App / EvenHub Simulator, PulseDesk drives the native glasses HUD over the Flutter bridge. When opened directly in a normal desktop browser (live URL), it automatically mounts a pixel-accurate `576 × 288` green micro-LED emulator with interactive R1 Ring / Temple controls so judges can test the entire read+write flow in one click.

---

## Quick Start (Simulator & Browser)

```bash
npm install
npm test            # Run Vitest unit + SDK invariant tests
npm run dev         # Start local WebView app on http://127.0.0.1:5173
```

### Run inside Official EvenHub Simulator

```bash
npx evenhub-simulator http://127.0.0.1:5173 --automation-port 9898
```

### Build & Package `.ehpk`

```bash
npm run build
npm run pack        # Outputs release/pulsedesk-g2.ehpk via @evenrealities/evenhub-cli
```

### Optional: Real Binance Spot Testnet + Telegram Receipt Bridge

Never put API keys in frontend code. Run the included zero-dependency bridge locally:

```bash
BINANCE_TESTNET_API_KEY=... \
BINANCE_TESTNET_API_SECRET=... \
TELEGRAM_BOT_TOKEN=... \
TELEGRAM_DEFAULT_CHAT_ID=... \
npm run server
```

Then enable **Binance Spot Testnet** and/or **Telegram Receipts** in the PulseDesk companion panel.

---

## Safety & Money Policy

- **No real funds, ever:** Default mode is live-feed paper trading; optional execution targets `https://testnet.binance.vision` only.
- **No frontend secrets:** All exchange signing (HMAC-SHA256) and Telegram Bot API calls happen strictly in `server/testnet-proxy.mjs`.
- **Default-NO confirmation gate:** Every write action displays exact before -> after balance/risk deltas, expires in 45 seconds, and defaults selection to `[ NO ] Cancel safely`.
- **Transparent network permissions:** `app.json` whitelists only the required public market endpoints and optional local bridge.

---

## API Feature Requests for Integrated Exchanges (Even G2 UX)

1. **Binance / OKX / Bybit:** Lightweight signed WebSocket/REST session-scoped read+reduce-only API tokens (able to close/rebalance without withdrawal or new leverage permissions) for wearables.
2. **Coinbase:** Public WebSocket Level-1 best bid/ask stream for all USD/USDT pairs without authentication boilerplate for low-bandwidth wearable HUDs.
3. **Interactive Brokers:** OAuth2 / mobile-biometric session delegation so Client Portal API can serve glanceable read-only portfolio PnL without requiring a desktop gateway process.
