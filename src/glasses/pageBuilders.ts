import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ListContainerProperty,
  ListItemContainerProperty,
  MenuContainerProperty,
  MenuItemProperty,
  RebuildPageContainer,
  TextContainerProperty,
  validateEvenHubPageContainer,
} from '@evenrealities/even_hub_sdk';
import type {
  AssetMarket,
  AssetSymbol,
  ExecutionReceipt,
  ExecutionTicket,
  HudView,
  TradingSessionState,
} from '../types';
import { TRACKED_ASSETS, VENUE_LABELS } from '../services/marketFeed';
import {
  computePositionPnl,
  computeSessionTotals,
  formatPct,
  formatPrice,
  formatUsd,
} from '../services/tradingEngine';

const encoder = new TextEncoder();

export function clampUtf8(input: string, maxBytes: number): string {
  if (encoder.encode(input).length <= maxBytes) return input;
  let out = '';
  for (const ch of input) {
    if (encoder.encode(out + ch).length > maxBytes - 1) break;
    out += ch;
  }
  return `${out}~`;
}

function compactPrice(price: number): string {
  if (price <= 0) return '--';
  if (price >= 10000) return `$${Math.round(price).toLocaleString('en-US')}`;
  if (price >= 1000) return `$${Math.round(price).toLocaleString('en-US')}`;
  if (price >= 100) return `$${price.toFixed(1)}`;
  if (price >= 10) return `$${price.toFixed(2)}`;
  return `$${price.toFixed(3)}`;
}

function compactK(price: number): string {
  if (price >= 10000) return `$${(price / 1000).toFixed(1)}k`;
  return compactPrice(price);
}

function compactUsdShort(value: number, signed = false): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : signed && value > 0 ? '+' : '';
  if (abs >= 1000) return `${sign}$${Math.round(abs).toLocaleString('en-US')}`;
  if (abs >= 100) return `${sign}$${Math.round(abs)}`;
  return `${sign}$${abs.toFixed(1)}`;
}

function compactQty(qty: number): string {
  if (qty >= 10) return qty.toFixed(1);
  if (qty >= 1) return qty.toFixed(2);
  return qty.toFixed(3);
}

export const CONTEXT_MENU_IDS = {
  MOVE_SPOT_TO_MARGIN: 1,
  REDUCE_HALF_FOCUSED: 2,
  OPEN_VOICE_HUD: 3,
  REFRESH_FEEDS: 4,
  SEND_TG_BRIEF: 5,
  RESET_SESSION: 6,
} as const;

export function buildContextMenu(): MenuContainerProperty {
  return new MenuContainerProperty({
    menuItems: [
      new MenuItemProperty({ itemID: CONTEXT_MENU_IDS.MOVE_SPOT_TO_MARGIN, itemName: clampUtf8('Move $500 Spot->Mgn', 32) }),
      new MenuItemProperty({ itemID: CONTEXT_MENU_IDS.REDUCE_HALF_FOCUSED, itemName: clampUtf8('Reduce 50% Focused', 32) }),
      new MenuItemProperty({ itemID: CONTEXT_MENU_IDS.OPEN_VOICE_HUD, itemName: clampUtf8('Voice Command (PTT)', 32) }),
      new MenuItemProperty({ itemID: CONTEXT_MENU_IDS.REFRESH_FEEDS, itemName: clampUtf8('Refresh 4 Venues', 32) }),
      new MenuItemProperty({ itemID: CONTEXT_MENU_IDS.SEND_TG_BRIEF, itemName: clampUtf8('Send Brief to TG', 32) }),
      new MenuItemProperty({ itemID: CONTEXT_MENU_IDS.RESET_SESSION, itemName: clampUtf8('Reset Demo Session', 32) }),
    ],
  });
}

export interface PageSpec {
  view: HudView;
  listObject: ListContainerProperty[];
  textObject: TextContainerProperty[];
  imageObject: ImageContainerProperty[];
  menuObject?: MenuContainerProperty;
  imageContainerTarget?: { containerID: number; containerName: string; width: number; height: number };
}

export function buildSessionListItems(
  state: TradingSessionState,
  markets: Record<AssetSymbol, AssetMarket>,
): string[] {
  return TRACKED_ASSETS.map(({ symbol }) => {
    const m = markets[symbol];
    const pos = state.positions.find((p) => p.symbol === symbol);
    const px = compactPrice(m.markPrice);
    if (pos) {
      const stats = computePositionPnl(pos, m.markPrice);
      const sideTag = pos.side === 'LONG' ? 'L' : 'S';
      return clampUtf8(
        `${symbol} ${px} ${compactUsdShort(stats.unrealizedPnlUsd, true)} ${sideTag}`,
        60,
      );
    }
    return clampUtf8(
      `${symbol} ${px} ${formatPct(m.change24hPct)}`,
      60,
    );
  });
}

export function buildAssetActionItems(
  state: TradingSessionState,
  symbol: AssetSymbol,
): string[] {
  const hasPos = state.positions.some((p) => p.symbol === symbol);
  return [
    clampUtf8(hasPos ? `> Reduce 50% ${symbol}` : `> Buy $500 ${symbol}`, 60),
    clampUtf8('> Move $500 Spot->Mgn', 60),
    clampUtf8(`> Buy $500 ${symbol} (Best)`, 60),
    clampUtf8(`> Set ${symbol} Alert -1.5%`, 60),
    clampUtf8(hasPos ? `> Close 100% ${symbol}` : '> Move $500 Mgn->Spot', 60),
    clampUtf8('< Back to Session', 60),
  ];
}

export const VOICE_PRESET_COMMANDS = [
  'Move $500 from spot to margin',
  'Close half BTC position',
  'Buy $500 SOL on best exchange',
  'Alert BTC below 59500',
] as const;

export function buildPageSpec(params: {
  view: HudView;
  state: TradingSessionState;
  markets: Record<AssetSymbol, AssetMarket>;
  focusedSymbol: AssetSymbol;
  liveVenueCount: number;
  activeTicket: ExecutionTicket | null;
  lastReceipt: ExecutionReceipt | null;
  statusBanner: string;
  voiceListening: boolean;
  voiceTranscript: string;
  voiceParsedLabel: string;
}): PageSpec {
  const {
    view,
    state,
    markets,
    focusedSymbol,
    liveVenueCount,
    activeTicket,
    lastReceipt,
    statusBanner,
    voiceListening,
    voiceTranscript,
    voiceParsedLabel,
  } = params;
  const totals = computeSessionTotals(state, markets);
  const focusedMarket = markets[focusedSymbol];
  const focusedPos = state.positions.find((p) => p.symbol === focusedSymbol);

  if (view === 'session') {
    const modeTag = state.settings.useBinanceTestnet ? 'TESTNET' : 'PAPER';
    const header = clampUtf8(
      `PULSEDESK  PnL ${compactUsdShort(totals.totalPnlUsd, true)} (${formatPct(totals.totalPnlPct)})  ${liveVenueCount}/4 ${modeTag}`,
      200,
    );
    const items = buildSessionListItems(state, markets);
    const v = focusedMarket.venues;
    const cbStr = v.coinbase.live ? compactPrice(v.coinbase.price) : '--';
    const posLine = focusedPos
      ? (() => {
          const ps = computePositionPnl(focusedPos, focusedMarket.markPrice);
          const s = focusedPos.side === 'LONG' ? 'L' : 'S';
          return `${compactQty(focusedPos.qty)}${s} ${compactUsdShort(ps.unrealizedPnlUsd, true)} Liq${compactK(ps.liqPrice)}`;
        })()
      : `${focusedSymbol} Flat  Best ${VENUE_LABELS[focusedMarket.bestAskVenue]}`;

    // Strictly 4 lines <= 22 chars each inside 266x128 container (zero wrap, zero scrollbar on G2 LVGL)
    const detailContent = clampUtf8(
      [
        `BN ${compactPrice(v.binance.price)} OKX ${compactPrice(v.okx.price)}`,
        `BYB ${compactPrice(v.bybit.price)} CB ${cbStr}`,
        posLine,
        `Sp ${compactUsdShort(state.spotUsdt)} Mgn ${compactUsdShort(state.marginUsdt)}`,
      ].join('\n'),
      950,
    );

    const footer = clampUtf8(
      statusBanner || 'SWIPE:Pick  TAP:Trade  HOLD:Voice  MENU:Act',
      200,
    );

    return {
      view,
      listObject: [
        new ListContainerProperty({
          containerID: 2,
          containerName: 'session-list',
          xPosition: 8,
          yPosition: 36,
          width: 286,
          height: 218,
          borderWidth: 1,
          borderColor: 6,
          borderRadius: 4,
          paddingLength: 4,
          isEventCapture: 1,
          zOrderIndex: 2,
          itemContainer: new ListItemContainerProperty({
            itemCount: items.length,
            itemWidth: 274,
            isItemSelectBorderEn: 1,
            itemName: items,
          }),
        }),
      ],
      textObject: [
        new TextContainerProperty({
          containerID: 1,
          containerName: 'session-header',
          xPosition: 8,
          yPosition: 4,
          width: 560,
          height: 30,
          content: header,
          textColor: 4,
          isEventCapture: 0,
          zOrderIndex: 1,
        }),
        new TextContainerProperty({
          containerID: 4,
          containerName: 'session-detail',
          xPosition: 302,
          yPosition: 126,
          width: 266,
          height: 128,
          borderWidth: 1,
          borderColor: 5,
          borderRadius: 4,
          paddingLength: 6,
          content: detailContent,
          textColor: 3,
          isEventCapture: 0,
          zOrderIndex: 4,
        }),
        new TextContainerProperty({
          containerID: 5,
          containerName: 'session-footer',
          xPosition: 8,
          yPosition: 258,
          width: 560,
          height: 26,
          content: footer,
          textColor: 2,
          isEventCapture: 0,
          zOrderIndex: 5,
        }),
      ],
      imageObject: [
        new ImageContainerProperty({
          containerID: 3,
          containerName: 'session-sparkline',
          xPosition: 302,
          yPosition: 36,
          width: 266,
          height: 86,
          zOrderIndex: 3,
        }),
      ],
      menuObject: buildContextMenu(),
      imageContainerTarget: {
        containerID: 3,
        containerName: 'session-sparkline',
        width: 266,
        height: 86,
      },
    };
  }

  if (view === 'asset') {
    const fundStr =
      focusedMarket.fundingRatePct !== null
        ? `Fund ${formatPct(focusedMarket.fundingRatePct)}`
        : 'Spot';
    const header = clampUtf8(
      `${focusedMarket.pair} ${formatPrice(focusedMarket.markPrice)} (${formatPct(focusedMarket.change24hPct)}) ${fundStr}`,
      200,
    );
    const items = buildAssetActionItems(state, focusedSymbol);
    const v = focusedMarket.venues;
    const cbStr = v.coinbase.live ? compactPrice(v.coinbase.price) : '--';

    // 4 crisp lines <= 23 chars each inside 278x124 container (zero scrollbar)
    const ladder = clampUtf8(
      [
        `4-VENUE LADDER (${focusedSymbol})`,
        `BN ${compactPrice(v.binance.price)}  OKX ${compactPrice(v.okx.price)}`,
        `BYB ${compactPrice(v.bybit.price)}  CB ${cbStr}`,
        `BUY:${VENUE_LABELS[focusedMarket.bestAskVenue]} SELL:${VENUE_LABELS[focusedMarket.bestBidVenue]} ${focusedMarket.crossSpreadBps.toFixed(0)}bp`,
      ].join('\n'),
      950,
    );

    // 3 crisp lines <= 23 chars each inside 278x92 container (zero scrollbar)
    const riskText = focusedPos
      ? (() => {
          const ps = computePositionPnl(focusedPos, focusedMarket.markPrice);
          const s = focusedPos.side === 'LONG' ? 'L' : 'S';
          return clampUtf8(
            [
              `${compactQty(focusedPos.qty)} ${focusedSymbol} ${s} @${compactPrice(focusedPos.entryPrice)}`,
              `PnL ${compactUsdShort(ps.unrealizedPnlUsd, true)} (${formatPct(ps.roePct)}) ${focusedPos.leverage}x`,
              `Liq ${compactK(ps.liqPrice)} (${ps.liqBufferPct.toFixed(0)}% buf)`,
            ].join('\n'),
            950,
          );
        })()
      : clampUtf8(
          [
            `Position: FLAT (${focusedSymbol})`,
            `Spot: ${compactUsdShort(state.spotUsdt)}`,
            `Margin: ${compactUsdShort(state.marginUsdt)}`,
          ].join('\n'),
          950,
        );

    return {
      view,
      listObject: [
        new ListContainerProperty({
          containerID: 12,
          containerName: 'asset-actions',
          xPosition: 8,
          yPosition: 36,
          width: 274,
          height: 218,
          borderWidth: 1,
          borderColor: 7,
          borderRadius: 4,
          paddingLength: 4,
          isEventCapture: 1,
          zOrderIndex: 2,
          itemContainer: new ListItemContainerProperty({
            itemCount: items.length,
            itemWidth: 262,
            isItemSelectBorderEn: 1,
            itemName: items,
          }),
        }),
      ],
      textObject: [
        new TextContainerProperty({
          containerID: 11,
          containerName: 'asset-header',
          xPosition: 8,
          yPosition: 4,
          width: 560,
          height: 30,
          content: header,
          textColor: 4,
          isEventCapture: 0,
          zOrderIndex: 1,
        }),
        new TextContainerProperty({
          containerID: 13,
          containerName: 'asset-ladder',
          xPosition: 290,
          yPosition: 36,
          width: 278,
          height: 120,
          borderWidth: 1,
          borderColor: 6,
          borderRadius: 4,
          paddingLength: 4,
          content: ladder,
          textColor: 4,
          isEventCapture: 0,
          zOrderIndex: 3,
        }),
        new TextContainerProperty({
          containerID: 14,
          containerName: 'asset-risk',
          xPosition: 290,
          yPosition: 160,
          width: 278,
          height: 94,
          borderWidth: 1,
          borderColor: 4,
          borderRadius: 4,
          paddingLength: 4,
          content: riskText,
          textColor: 3,
          isEventCapture: 0,
          zOrderIndex: 4,
        }),
        new TextContainerProperty({
          containerID: 15,
          containerName: 'asset-footer',
          xPosition: 8,
          yPosition: 258,
          width: 560,
          height: 26,
          content: clampUtf8(statusBanner || 'SWIPE:Pick  TAP:Safety Gate  2xTAP:Back', 200),
          textColor: 2,
          isEventCapture: 0,
          zOrderIndex: 5,
        }),
      ],
      imageObject: [],
      menuObject: buildContextMenu(),
    };
  }

  if (view === 'confirm' && activeTicket) {
    const ttlSec = Math.max(0, Math.ceil((activeTicket.expiresAt - Date.now()) / 1000));
    const modeLabel = state.settings.useBinanceTestnet ? 'TESTNET' : 'PAPER';
    const compactTitle = activeTicket.title.replace(/\.00\b/g, '');
    const compactAfter = activeTicket.afterMetric
      .replace(/\.0\b/g, '')
      .replace('Realized ', 'PnL ');
    // Strictly 4 lines <= 43 chars inside 560x124 box; leaves 90px for [NO]/[YES] list
    const lines = [
      clampUtf8(`${compactTitle} [${activeTicket.id} ${ttlSec}s]`, 43),
      ...activeTicket.summaryLines
        .slice(0, 2)
        .map((l) => clampUtf8(l.replace(/\.00\b/g, ''), 43)),
      clampUtf8(`After: ${compactAfter} | ${modeLabel}`, 43),
    ];
    const cardBody = clampUtf8(lines.join('\n'), 950);
    const choices = [
      clampUtf8('[ NO ]  Cancel safely (default)', 60),
      clampUtf8('[ YES ] Confirm & execute now', 60),
    ];
    return {
      view,
      listObject: [
        new ListContainerProperty({
          containerID: 23,
          containerName: 'confirm-choice',
          xPosition: 8,
          yPosition: 164,
          width: 560,
          height: 90,
          borderWidth: 1,
          borderColor: 9,
          borderRadius: 4,
          paddingLength: 4,
          isEventCapture: 1,
          zOrderIndex: 3,
          itemContainer: new ListItemContainerProperty({
            itemCount: choices.length,
            itemWidth: 544,
            isItemSelectBorderEn: 1,
            itemName: choices,
          }),
        }),
      ],
      textObject: [
        new TextContainerProperty({
          containerID: 21,
          containerName: 'confirm-header',
          xPosition: 8,
          yPosition: 4,
          width: 560,
          height: 30,
          content: 'SAFETY GATE  ·  DEFAULT = NO',
          textColor: 4,
          isEventCapture: 0,
          zOrderIndex: 1,
        }),
        new TextContainerProperty({
          containerID: 22,
          containerName: 'confirm-body',
          xPosition: 8,
          yPosition: 36,
          width: 560,
          height: 124,
          borderWidth: 1,
          borderColor: 10,
          borderRadius: 4,
          paddingLength: 6,
          content: cardBody,
          textColor: 4,
          isEventCapture: 0,
          zOrderIndex: 2,
        }),
        new TextContainerProperty({
          containerID: 24,
          containerName: 'confirm-footer',
          xPosition: 8,
          yPosition: 258,
          width: 560,
          height: 26,
          content: 'TAP = SAFE CANCEL  |  SWIPE DOWN + TAP = YES',
          textColor: 2,
          isEventCapture: 0,
          zOrderIndex: 4,
        }),
      ],
      imageObject: [],
      menuObject: buildContextMenu(),
    };
  }

  if (view === 'receipt' && lastReceipt) {
    // 4 crisp lines inside 560x160 box -> generous vertical margin, ZERO scrollbar!
    const proofText = clampUtf8(
      [
        clampUtf8(lastReceipt.headline, 46),
        clampUtf8(`Before: ${lastReceipt.beforeMetric}`, 46),
        clampUtf8(`After: ${lastReceipt.afterMetric}`, 46),
        clampUtf8(
          `${lastReceipt.mode}${lastReceipt.externalOrderId ? ` #${lastReceipt.externalOrderId}` : ''} · TG: ${lastReceipt.telegramSent ? 'SENT' : 'LOCAL'}`,
          46,
        ),
      ].join('\n'),
      950,
    );
    const backItems = [clampUtf8('< Return to Trading Session', 60)];
    return {
      view,
      listObject: [
        new ListContainerProperty({
          containerID: 33,
          containerName: 'receipt-nav',
          xPosition: 8,
          yPosition: 202,
          width: 560,
          height: 52,
          borderWidth: 1,
          borderColor: 7,
          borderRadius: 4,
          paddingLength: 4,
          isEventCapture: 1,
          zOrderIndex: 3,
          itemContainer: new ListItemContainerProperty({
            itemCount: 1,
            itemWidth: 544,
            isItemSelectBorderEn: 1,
            itemName: backItems,
          }),
        }),
      ],
      textObject: [
        new TextContainerProperty({
          containerID: 31,
          containerName: 'receipt-header',
          xPosition: 8,
          yPosition: 4,
          width: 560,
          height: 30,
          content: clampUtf8(`EXECUTION RECEIPT ${lastReceipt.id}  ·  VERIFIED`, 200),
          textColor: 4,
          isEventCapture: 0,
          zOrderIndex: 1,
        }),
        new TextContainerProperty({
          containerID: 32,
          containerName: 'receipt-body',
          xPosition: 8,
          yPosition: 38,
          width: 560,
          height: 158,
          borderWidth: 1,
          borderColor: 10,
          borderRadius: 4,
          paddingLength: 8,
          content: proofText,
          textColor: 4,
          isEventCapture: 0,
          zOrderIndex: 2,
        }),
        new TextContainerProperty({
          containerID: 34,
          containerName: 'receipt-footer',
          xPosition: 8,
          yPosition: 258,
          width: 560,
          height: 26,
          content: 'TAP OR DOUBLE-TAP TO RETURN TO SESSION',
          textColor: 2,
          isEventCapture: 0,
          zOrderIndex: 4,
        }),
      ],
      imageObject: [],
      menuObject: buildContextMenu(),
    };
  }

  // Voice HUD
  const voiceItems = [
    ...VOICE_PRESET_COMMANDS.map((cmd) => clampUtf8(`"${cmd}"`, 60)),
    clampUtf8('< Back to Session', 60),
  ];
  // Strictly 3 crisp lines <= 22 chars inside 296x100 box -> zero wrap, zero scrollbar
  const voiceBox = clampUtf8(
    [
      voiceListening ? 'MIC ACTIVE (16kHz PCM)' : 'VOICE INTENT READY',
      clampUtf8(`Heard: ${voiceTranscript || 'Hold or pick'}`, 22),
      clampUtf8(`Gate: ${voiceParsedLabel || 'Default-NO'}`, 22),
    ].join('\n'),
    950,
  );
  return {
    view: 'voice',
    listObject: [
      new ListContainerProperty({
        containerID: 44,
        containerName: 'voice-presets',
        xPosition: 8,
        yPosition: 136,
        width: 560,
        height: 118,
        borderWidth: 1,
        borderColor: 6,
        borderRadius: 4,
        paddingLength: 4,
        isEventCapture: 1,
        zOrderIndex: 4,
        itemContainer: new ListItemContainerProperty({
          itemCount: voiceItems.length,
          itemWidth: 544,
          isItemSelectBorderEn: 1,
          itemName: voiceItems,
        }),
      }),
    ],
    textObject: [
      new TextContainerProperty({
        containerID: 41,
        containerName: 'voice-header',
        xPosition: 8,
        yPosition: 4,
        width: 560,
        height: 30,
        content: voiceListening
          ? 'VOICE HUD  ·  LISTENING ON G2 MIC'
          : 'VOICE HUD  ·  HANDS-FREE INTENT ROUTER',
        textColor: 4,
        isEventCapture: 0,
        zOrderIndex: 1,
      }),
      new TextContainerProperty({
        containerID: 43,
        containerName: 'voice-transcript',
        xPosition: 272,
        yPosition: 36,
        width: 296,
        height: 96,
        borderWidth: 1,
        borderColor: 7,
        borderRadius: 4,
        paddingLength: 4,
        content: voiceBox,
        textColor: 3,
        isEventCapture: 0,
        zOrderIndex: 3,
      }),
      new TextContainerProperty({
        containerID: 45,
        containerName: 'voice-footer',
        xPosition: 8,
        yPosition: 258,
        width: 560,
        height: 26,
        content: 'HOLD:Speak  TAP:Run Intent  2xTAP:Back',
        textColor: 2,
        isEventCapture: 0,
        zOrderIndex: 5,
      }),
    ],
    imageObject: [
      new ImageContainerProperty({
        containerID: 42,
        containerName: 'voice-wave',
        xPosition: 8,
        yPosition: 36,
        width: 256,
        height: 96,
        zOrderIndex: 2,
      }),
    ],
    menuObject: buildContextMenu(),
    imageContainerTarget: {
      containerID: 42,
      containerName: 'voice-wave',
      width: 256,
      height: 96,
    },
  };
}

export function toStartUpPayload(spec: PageSpec): CreateStartUpPageContainer {
  const payload = new CreateStartUpPageContainer({
    containerTotalNum:
      spec.listObject.length + spec.textObject.length + spec.imageObject.length,
    listObject: spec.listObject.length ? spec.listObject : undefined,
    textObject: spec.textObject.length ? spec.textObject : undefined,
    imageObject: spec.imageObject.length ? spec.imageObject : undefined,
    menuObject: spec.menuObject,
  });
  const check = validateEvenHubPageContainer(payload);
  if (!check.valid) {
    throw new Error(`Invalid EvenHub startup container: ${check.code} - ${check.message}`);
  }
  return payload;
}

export function toRebuildPayload(spec: PageSpec): RebuildPageContainer {
  const payload = new RebuildPageContainer({
    containerTotalNum:
      spec.listObject.length + spec.textObject.length + spec.imageObject.length,
    listObject: spec.listObject.length ? spec.listObject : undefined,
    textObject: spec.textObject.length ? spec.textObject : undefined,
    imageObject: spec.imageObject.length ? spec.imageObject : undefined,
    menuObject: spec.menuObject,
  });
  const check = validateEvenHubPageContainer(payload);
  if (!check.valid) {
    throw new Error(`Invalid EvenHub rebuild container: ${check.code} - ${check.message}`);
  }
  return payload;
}
