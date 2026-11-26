import {
  AudioInputSource,
  ImageRawDataUpdate,
  OsEventTypeList,
  StartUpPageCreateResult,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk';
import type {
  AssetMarket,
  AssetSymbol,
  BridgeSettings,
  ExecutionReceipt,
  ExecutionTicket,
  HudView,
  TradingSessionState,
} from '../types';
import { TRACKED_ASSETS, createInitialMarkets, fetchAllMarkets } from '../services/marketFeed';
import {
  applyTicketToState,
  buildExecutionTicket,
  computeSessionTotals,
  createDefaultSession,
  dispatchOptionalExternalBridge,
  evaluateAlerts,
  formatPct,
  formatPrice,
  formatUsd,
  sendTelegramNote,
} from '../services/tradingEngine';
import { parseVoiceCommand } from '../services/voiceParser';
import { renderSparklinePng, renderVoiceWaveformPng } from '../render/microLedCharts';
import {
  CONTEXT_MENU_IDS,
  VOICE_PRESET_COMMANDS,
  buildPageSpec,
  toRebuildPayload,
  toStartUpPayload,
  type PageSpec,
} from './pageBuilders';

const STORAGE_KEY = 'pulsedesk_g2_session_v1';

export interface HudSnapshot {
  runtimeMode: 'even_bridge' | 'browser_preview';
  view: HudView;
  focusedSymbol: AssetSymbol;
  selectedIndex: number;
  liveVenueCount: number;
  markets: Record<AssetSymbol, AssetMarket>;
  state: TradingSessionState;
  activeTicket: ExecutionTicket | null;
  lastReceipt: ExecutionReceipt | null;
  statusBanner: string;
  voiceListening: boolean;
  voiceTranscript: string;
  voiceParsedLabel: string;
  currentPage: PageSpec | null;
  currentImagePng: Uint8Array | null;
  eventLog: string[];
}

export type SimulatorAction =
  | 'up'
  | 'down'
  | 'click'
  | 'double_click'
  | 'long_press'
  | 'long_press_release'
  | 'context_menu';

function hasNativeFlutterBridge(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return Boolean(
    w.flutter_inappwebview ||
      w._evenAppBridge ||
      w.EvenAppBridgeNative ||
      navigator.userAgent.includes('EvenHub'),
  );
}

export class HudController {
  private bridge: EvenAppBridge | null = null;
  private startupCreated = false;
  private runtimeMode: 'even_bridge' | 'browser_preview' = 'browser_preview';

  private view: HudView = 'session';
  private focusedIndex = 0;
  private selectedIndex = 0;
  private liveVenueCount = 0;
  private markets: Record<AssetSymbol, AssetMarket> = createInitialMarkets();
  private state: TradingSessionState = createDefaultSession(this.markets);
  private activeTicket: ExecutionTicket | null = null;
  private lastReceipt: ExecutionReceipt | null = null;
  private statusBanner = '';
  private voiceListening = false;
  private voiceTranscript = '';
  private voiceParsedLabel = '';
  private voiceLevels: number[] = Array.from({ length: 24 }, (_, i) => 0.14 + (i % 5) * 0.08);
  private currentPage: PageSpec | null = null;
  private currentImagePng: Uint8Array | null = null;
  private eventLog: string[] = [];

  private listeners = new Set<(snap: HudSnapshot) => void>();
  private pollTimer: number | null = null;
  private renderInFlight = false;
  private renderPending = false;
  private lastImagePushAt = 0;

  subscribe(fn: (snap: HudSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.getSnapshot());
    return () => this.listeners.delete(fn);
  }

  getSnapshot(): HudSnapshot {
    return {
      runtimeMode: this.runtimeMode,
      view: this.view,
      focusedSymbol: this.getFocusedSymbol(),
      selectedIndex: this.selectedIndex,
      liveVenueCount: this.liveVenueCount,
      markets: this.markets,
      state: this.state,
      activeTicket: this.activeTicket,
      lastReceipt: this.lastReceipt,
      statusBanner: this.statusBanner,
      voiceListening: this.voiceListening,
      voiceTranscript: this.voiceTranscript,
      voiceParsedLabel: this.voiceParsedLabel,
      currentPage: this.currentPage,
      currentImagePng: this.currentImagePng,
      eventLog: this.eventLog.slice(0, 14),
    };
  }

  private getFocusedSymbol(): AssetSymbol {
    return TRACKED_ASSETS[this.focusedIndex]?.symbol ?? 'BTC';
  }

  private log(msg: string): void {
    const ts = new Date().toTimeString().slice(0, 8);
    this.eventLog = [`[${ts}] ${msg}`, ...this.eventLog].slice(0, 20);
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) fn(snap);
  }

  async init(): Promise<void> {
    const freshDemo = new URLSearchParams(window.location.search).get('fresh') === '1';
    if (!freshDemo) {
      this.loadLocalState();
    }
    this.log('Booting PulseDesk G2 HUD...');

    // Attempt native Even Hub Bridge with fast fallback so browser preview stays instant.
    try {
      const bridgePromise = waitForEvenAppBridge();
      const timeoutMs = hasNativeFlutterBridge() ? 2800 : 350;
      const bridge = await Promise.race<EvenAppBridge | null>([
        bridgePromise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
      ]);
      if (bridge) {
        // Probe lightweight method to ensure host Flutter handler is actually attached
        const testStart = await this.tryAttachBridge(bridge, freshDemo);
        if (testStart) {
          this.runtimeMode = 'even_bridge';
          this.log('Connected to Even Hub SDK bridge (0.0.16)');
        }
      }
    } catch (err) {
      this.log(`Standalone browser preview mode (${String(err).slice(0, 48)})`);
    }

    await this.renderFullPage(true);
    await this.refreshMarkets(true);

    this.pollTimer = window.setInterval(() => {
      void this.refreshMarkets(false);
    }, 5000);
  }

  private async tryAttachBridge(bridge: EvenAppBridge, skipRestore = false): Promise<boolean> {
    this.bridge = bridge;
    try {
      const saved = await bridge.getLocalStorage(STORAGE_KEY);
      if (saved && !skipRestore) this.restoreStateJson(saved);
    } catch {
      // Simulator / browser without Flutter handler throws here -> fallback cleanly
      if (!hasNativeFlutterBridge()) {
        this.bridge = null;
        return false;
      }
    }

    bridge.onLaunchSource((source) => {
      this.log(`Launch source: ${source}`);
      this.emit();
    });

    bridge.onEvenHubEvent((event) => {
      void this.handleBridgeEvent(event);
    });
    return true;
  }

  destroy(): void {
    if (this.pollTimer !== null) clearInterval(this.pollTimer);
  }

  private loadLocalState(): void {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) this.restoreStateJson(raw);
    } catch {
      // ignore storage errors
    }
  }

  private restoreStateJson(raw: string): void {
    try {
      const parsed = JSON.parse(raw) as Partial<TradingSessionState>;
      if (
        typeof parsed.spotUsdt === 'number' &&
        typeof parsed.marginUsdt === 'number' &&
        Array.isArray(parsed.positions)
      ) {
        this.state = {
          ...this.state,
          ...parsed,
          settings: {
            ...this.state.settings,
            ...(parsed.settings ?? {}),
          },
        };
      }
    } catch {
      // ignore corrupt persisted payload
    }
  }

  private persistState(): void {
    const json = JSON.stringify(this.state);
    try {
      window.localStorage.setItem(STORAGE_KEY, json);
    } catch {
      // ignore
    }
    if (this.bridge) {
      void this.bridge.setLocalStorage(STORAGE_KEY, json).catch(() => undefined);
    }
  }

  async refreshMarkets(forceFullRender: boolean): Promise<void> {
    const { markets, liveVenueCount } = await fetchAllMarkets(
      this.markets,
      this.getFocusedSymbol(),
    );
    const firstLiveSync = this.liveVenueCount === 0 && liveVenueCount > 0;
    this.markets = markets;
    this.liveVenueCount = liveVenueCount;

    // Anchor initial demo entries smoothly around live prices on first live pull
    if (firstLiveSync && this.state.receipts.length === 0) {
      this.state = {
        ...createDefaultSession(this.markets),
        settings: this.state.settings,
      };
      this.persistState();
    }

    // Evaluate live price alerts
    const { nextAlerts, newlyTriggered } = evaluateAlerts(this.state, this.markets);
    if (newlyTriggered.length > 0) {
      this.state = { ...this.state, alerts: nextAlerts };
      const top = newlyTriggered[0];
      this.statusBanner = `ALERT HIT: ${top.symbol} ${top.direction.toUpperCase()} ${formatPrice(top.targetPrice)}`;
      this.log(this.statusBanner);
      this.persistState();
      if (this.state.settings.telegramEnabled) {
        void sendTelegramNote(
          this.state.settings,
          `PulseDesk G2 Price Alert\n${top.symbol} crossed ${top.direction} ${formatPrice(top.targetPrice)} (Live ${formatPrice(this.markets[top.symbol].markPrice)})`,
        );
      }
    }

    if (forceFullRender) {
      await this.renderFullPage(false);
    } else if (this.view === 'session' || this.view === 'asset') {
      // In-place text/image refresh ONLY — never call rebuildPageContainer during background
      // polling so the user's ListContainer highlight cursor never resets mid-gesture!
      await this.refreshSessionInPlace();
    } else {
      // On confirm / receipt / voice screens, keep G2 interactive list cursor 100% undisturbed
      this.emit();
    }
  }

  private async refreshSessionInPlace(): Promise<void> {
    const spec = this.composeCurrentSpec();
    this.currentPage = spec;

    if (this.bridge && this.startupCreated) {
      // Lightweight textContainerUpgrade keeps list focus untouched while ticks update live!
      for (const txt of spec.textObject) {
        if (txt.containerID && txt.containerName && txt.content !== undefined) {
          await this.bridge
            .textContainerUpgrade(
              new TextContainerUpgrade({
                containerID: txt.containerID,
                containerName: txt.containerName,
                content: txt.content,
                textColor: txt.textColor,
              }),
            )
            .catch(() => undefined);
        }
      }
    }

    const now = Date.now();
    if (now - this.lastImagePushAt >= 4500) {
      await this.pushCurrentImage(spec);
    }
    this.emit();
  }

  private composeCurrentSpec(): PageSpec {
    return buildPageSpec({
      view: this.view,
      state: this.state,
      markets: this.markets,
      focusedSymbol: this.getFocusedSymbol(),
      liveVenueCount: this.liveVenueCount,
      activeTicket: this.activeTicket,
      lastReceipt: this.lastReceipt,
      statusBanner: this.statusBanner,
      voiceListening: this.voiceListening,
      voiceTranscript: this.voiceTranscript,
      voiceParsedLabel: this.voiceParsedLabel,
    });
  }

  private async renderFullPage(isBoot: boolean): Promise<void> {
    if (this.renderInFlight) {
      this.renderPending = true;
      return;
    }
    this.renderInFlight = true;
    try {
      const spec = this.composeCurrentSpec();
      this.currentPage = spec;

      if (this.bridge) {
        try {
          if (!this.startupCreated || isBoot) {
            const payload = toStartUpPayload(spec);
            const res = await this.bridge.createStartUpPageContainer(payload);
            if (res === StartUpPageCreateResult.success) {
              this.startupCreated = true;
              this.runtimeMode = 'even_bridge';
            } else {
              this.log(`Startup page status: ${String(res)}`);
            }
          } else {
            const payload = toRebuildPayload(spec);
            await this.bridge.rebuildPageContainer(payload);
          }
        } catch (err) {
          // If bridge fails on non-Even browser, seamlessly stay in browser_preview
          if (!this.startupCreated) {
            this.bridge = null;
            this.runtimeMode = 'browser_preview';
          }
          this.log(`Bridge render fallback: ${String(err).slice(0, 60)}`);
        }
      }

      await this.pushCurrentImage(spec);
      this.emit();
    } finally {
      this.renderInFlight = false;
      if (this.renderPending) {
        this.renderPending = false;
        void this.renderFullPage(false);
      }
    }
  }

  private async pushCurrentImage(spec: PageSpec): Promise<void> {
    const target = spec.imageContainerTarget;
    if (!target) {
      this.currentImagePng = null;
      return;
    }

    let png: Uint8Array;
    if (spec.view === 'voice') {
      png = renderVoiceWaveformPng({
        width: target.width,
        height: target.height,
        levels: this.voiceLevels,
        active: this.voiceListening,
      });
    } else {
      const sym = this.getFocusedSymbol();
      const pos = this.state.positions.find((p) => p.symbol === sym);
      png = renderSparklinePng({
        width: target.width,
        height: target.height,
        market: this.markets[sym],
        entryPrice: pos?.entryPrice,
        alerts: this.state.alerts,
      });
    }

    this.currentImagePng = png;
    this.lastImagePushAt = Date.now();

    if (this.bridge && this.startupCreated) {
      await this.bridge
        .updateImageRawData(
          new ImageRawDataUpdate({
            containerID: target.containerID,
            containerName: target.containerName,
            imageData: Array.from(png),
          }),
        )
        .catch((err) => {
          this.log(`Image push note: ${String(err).slice(0, 50)}`);
        });
    }
  }

  // Handle native SDK events from Even G2 / EvenHub Simulator
  async handleBridgeEvent(event: EvenHubEvent): Promise<void> {
    if (event.audioEvent) {
      this.handleAudioFrame(event.audioEvent.audioPcm);
      return;
    }

    if (event.menuItemClickEvent?.itemID) {
      await this.handleContextMenuId(event.menuItemClickEvent.itemID);
      return;
    }

    if (event.sysEvent) {
      const et = event.sysEvent.eventType;
      if (et === OsEventTypeList.LONG_PRESS_EVENT) {
        await this.startVoiceCapture();
        return;
      }
      if (et === OsEventTypeList.LONG_PRESS_RELEASE_EVENT) {
        await this.stopVoiceCapture();
        return;
      }
      if (et === OsEventTypeList.DOUBLE_CLICK_EVENT) {
        await this.navigateBack();
        return;
      }
    }

    if (event.listEvent) {
      const le = event.listEvent;
      const idx = le.currentSelectItemIndex ?? this.selectedIndex;
      const et = le.eventType;

      if (et === OsEventTypeList.LONG_PRESS_EVENT) {
        await this.startVoiceCapture();
        return;
      }
      if (et === OsEventTypeList.LONG_PRESS_RELEASE_EVENT) {
        await this.stopVoiceCapture();
        return;
      }
      if (et === OsEventTypeList.DOUBLE_CLICK_EVENT) {
        await this.navigateBack();
        return;
      }
      if (et === OsEventTypeList.SCROLL_TOP_EVENT || et === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
        this.selectedIndex = idx;
        if (this.view === 'session') {
          this.focusedIndex = Math.max(0, Math.min(TRACKED_ASSETS.length - 1, idx));
          await this.refreshSessionInPlace();
          await this.pushCurrentImage(this.composeCurrentSpec());
          this.emit();
        } else {
          this.emit();
        }
        return;
      }

      // Click / select event (note: simulator may emit CLICK_EVENT = 0 or undefined)
      if (et === undefined || et === OsEventTypeList.CLICK_EVENT) {
        this.selectedIndex = idx;
        await this.activateListItem(idx);
      }
    }
  }

  // Drive identical interactions from the browser emulator R1 Ring / Temple pad
  async simulateInput(action: SimulatorAction): Promise<void> {
    const itemCount = this.currentPage?.listObject[0]?.itemContainer?.itemCount ?? 1;
    if (action === 'up') {
      this.selectedIndex = Math.max(0, this.selectedIndex - 1);
      if (this.view === 'session') {
        this.focusedIndex = this.selectedIndex;
        await this.refreshSessionInPlace();
        await this.pushCurrentImage(this.composeCurrentSpec());
      }
      this.log(`Ring UP -> item #${this.selectedIndex + 1}`);
      this.emit();
      return;
    }
    if (action === 'down') {
      this.selectedIndex = Math.min(Math.max(0, itemCount - 1), this.selectedIndex + 1);
      if (this.view === 'session') {
        this.focusedIndex = this.selectedIndex;
        await this.refreshSessionInPlace();
        await this.pushCurrentImage(this.composeCurrentSpec());
      }
      this.log(`Ring DOWN -> item #${this.selectedIndex + 1}`);
      this.emit();
      return;
    }
    if (action === 'click') {
      this.log(`Tap -> activate item #${this.selectedIndex + 1}`);
      await this.activateListItem(this.selectedIndex);
      return;
    }
    if (action === 'double_click') {
      this.log('Double-tap -> Back');
      await this.navigateBack();
      return;
    }
    if (action === 'long_press') {
      await this.startVoiceCapture();
      return;
    }
    if (action === 'long_press_release') {
      await this.stopVoiceCapture();
      return;
    }
    if (action === 'context_menu') {
      await this.handleContextMenuId(CONTEXT_MENU_IDS.MOVE_SPOT_TO_MARGIN);
    }
  }

  async handleContextMenuId(itemID: number): Promise<void> {
    if (itemID === CONTEXT_MENU_IDS.MOVE_SPOT_TO_MARGIN) {
      await this.openTicket('SPOT_TO_MARGIN', undefined, 500, 'menu');
    } else if (itemID === CONTEXT_MENU_IDS.REDUCE_HALF_FOCUSED) {
      await this.openTicket('REDUCE_HALF', this.getFocusedSymbol(), undefined, 'menu');
    } else if (itemID === CONTEXT_MENU_IDS.OPEN_VOICE_HUD) {
      this.view = 'voice';
      this.selectedIndex = 0;
      this.log('Opened Voice Command HUD via contextual menu');
      await this.renderFullPage(false);
    } else if (itemID === CONTEXT_MENU_IDS.REFRESH_FEEDS) {
      this.statusBanner = 'Syncing Binance / OKX / Bybit / Coinbase...';
      await this.refreshMarkets(true);
      this.statusBanner = `Synced ${this.liveVenueCount}/4 venues @ ${new Date().toTimeString().slice(0, 8)}`;
      await this.renderFullPage(false);
    } else if (itemID === CONTEXT_MENU_IDS.SEND_TG_BRIEF) {
      await this.sendSessionBriefToTelegram();
    } else if (itemID === CONTEXT_MENU_IDS.RESET_SESSION) {
      await this.resetSession();
    }
  }

  private async activateListItem(index: number): Promise<void> {
    if (this.view === 'session') {
      this.focusedIndex = Math.max(0, Math.min(TRACKED_ASSETS.length - 1, index));
      this.view = 'asset';
      this.selectedIndex = 0;
      this.statusBanner = '';
      this.log(`Opened ${this.getFocusedSymbol()} 4-venue ladder`);
      // Render immediately (<40ms) from live cached quotes, refresh focused klines/depth in background
      await this.renderFullPage(false);
      void this.refreshMarkets(false);
      return;
    }

    if (this.view === 'asset') {
      const sym = this.getFocusedSymbol();
      const hasPos = this.state.positions.some((p) => p.symbol === sym);
      if (index === 0) {
        await this.openTicket(hasPos ? 'REDUCE_HALF' : 'MARKET_BUY', sym, 500, 'glasses');
      } else if (index === 1) {
        await this.openTicket('SPOT_TO_MARGIN', undefined, 500, 'glasses');
      } else if (index === 2) {
        await this.openTicket('MARKET_BUY', sym, 500, 'glasses');
      } else if (index === 3) {
        const target = Number((this.markets[sym].markPrice * 0.985).toPrecision(5));
        this.addPriceAlert(sym, 'below', target);
        this.statusBanner = `Alert set: ${sym} < ${formatPrice(target)}`;
        this.log(this.statusBanner);
        await this.renderFullPage(false);
      } else if (index === 4) {
        await this.openTicket(
          hasPos ? 'FLATTEN_POSITION' : 'MARGIN_TO_SPOT',
          hasPos ? sym : undefined,
          500,
          'glasses',
        );
      } else {
        await this.navigateBack();
      }
      return;
    }

    if (this.view === 'confirm') {
      if (index === 0) {
        this.activeTicket = null;
        this.view = 'session';
        // G2 OS resets ListContainer highlight to index 0 on rebuildPageContainer -> sync focus to BTC
        this.focusedIndex = 0;
        this.selectedIndex = 0;
        this.statusBanner = 'Cancelled safely (Default NO).';
        this.log('Safety gate: cancelled safely');
        await this.renderFullPage(false);
      } else if (index === 1 && this.activeTicket) {
        await this.confirmActiveTicket();
      }
      return;
    }

    if (this.view === 'receipt') {
      this.view = 'session';
      this.focusedIndex = 0;
      this.selectedIndex = 0;
      await this.renderFullPage(false);
      return;
    }

    if (this.view === 'voice') {
      if (index >= 0 && index < VOICE_PRESET_COMMANDS.length) {
        await this.submitVoiceText(VOICE_PRESET_COMMANDS[index]);
      } else {
        await this.navigateBack();
      }
    }
  }

  async openTicket(
    kind: Parameters<typeof buildExecutionTicket>[0]['kind'],
    symbol?: AssetSymbol,
    amountUsd?: number,
    source: ExecutionTicket['source'] = 'glasses',
  ): Promise<void> {
    const built = buildExecutionTicket({
      kind,
      state: this.state,
      markets: this.markets,
      symbol,
      amountUsd,
      source,
    });
    if ('error' in built) {
      this.statusBanner = built.error;
      this.log(`Blocked ticket: ${built.error}`);
      await this.renderFullPage(false);
      return;
    }
    this.activeTicket = built;
    this.view = 'confirm';
    this.selectedIndex = 0; // ALWAYS default to [NO] safe option!
    this.log(`Opened Safety Gate: ${built.title} (Default NO)`);
    await this.renderFullPage(false);
  }

  async confirmActiveTicket(): Promise<void> {
    const ticket = this.activeTicket;
    if (!ticket) return;
    if (Date.now() > ticket.expiresAt) {
      this.activeTicket = null;
      this.view = 'session';
      this.statusBanner = 'Ticket expired (45s safety TTL).';
      this.log('Ticket expired before confirm');
      await this.renderFullPage(false);
      return;
    }

    const externalMeta = await dispatchOptionalExternalBridge(ticket, this.state.settings);
    const { nextState, receipt } = applyTicketToState(
      this.state,
      ticket,
      this.markets,
      externalMeta,
    );
    this.state = nextState;
    this.activeTicket = null;
    this.lastReceipt = receipt;
    this.view = 'receipt';
    this.selectedIndex = 0;
    this.statusBanner = receipt.headline;
    this.log(`Executed ${receipt.id}: ${receipt.headline}`);
    this.persistState();
    await this.renderFullPage(false);
  }

  async navigateBack(): Promise<void> {
    if (this.voiceListening) {
      await this.stopVoiceCapture();
    }
    this.activeTicket = null;
    if (this.view !== 'session') {
      this.view = 'session';
      // Keep left list highlight (reset to 0 by G2 OS on rebuild) aligned with right detail panel
      this.focusedIndex = 0;
      this.selectedIndex = 0;
      await this.renderFullPage(false);
    }
  }

  async startVoiceCapture(): Promise<void> {
    this.view = 'voice';
    this.voiceListening = true;
    this.selectedIndex = 0;
    this.voiceTranscript = 'G2 mic active';
    this.voiceParsedLabel = 'Default-NO';
    this.log('Long-press start -> G2 MIC opened (16kHz PCM)');

    if (this.bridge) {
      await this.bridge.audioControl(true, AudioInputSource.Glasses).catch(() => undefined);
    }
    await this.renderFullPage(false);
  }

  async stopVoiceCapture(): Promise<void> {
    this.voiceListening = false;
    this.log('Long-press release -> G2 MIC closed');
    if (this.bridge) {
      await this.bridge.audioControl(false).catch(() => undefined);
    }
    if (this.voiceTranscript === 'G2 mic active') {
      this.voiceTranscript = 'Pick command';
    }
    await this.renderFullPage(false);
  }

  private handleAudioFrame(pcm: Uint8Array): void {
    if (!pcm || pcm.length < 2) return;
    let sumSq = 0;
    const samples = Math.floor(pcm.length / 2);
    const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    for (let i = 0; i < samples; i += 1) {
      const s = view.getInt16(i * 2, true) / 32768;
      sumSq += s * s;
    }
    const rms = Math.min(1, Math.sqrt(sumSq / Math.max(1, samples)) * 4.5);
    this.voiceLevels = [...this.voiceLevels.slice(1), Math.max(0.08, rms)];
    if (this.view === 'voice' && this.currentPage) {
      void this.pushCurrentImage(this.currentPage);
      this.emit();
    }
  }

  async submitVoiceText(phrase: string): Promise<void> {
    const intent = parseVoiceCommand(phrase, this.getFocusedSymbol());
    this.voiceTranscript = phrase;
    this.voiceParsedLabel = intent.label;
    this.log(`Voice intent: "${phrase}" -> ${intent.label}`);

    if (intent.kind === 'TICKET' && intent.actionKind) {
      await this.openTicket(intent.actionKind, intent.symbol, intent.amountUsd, 'voice');
      return;
    }
    if (intent.kind === 'ALERT' && intent.symbol && intent.alertDirection && intent.alertPrice) {
      this.addPriceAlert(intent.symbol, intent.alertDirection, intent.alertPrice);
      this.statusBanner = `Voice Alert Set: ${intent.symbol} ${intent.alertDirection} ${formatPrice(intent.alertPrice)}`;
      this.view = 'session';
      this.selectedIndex = this.focusedIndex;
      await this.renderFullPage(false);
      return;
    }
    if (intent.kind === 'SWITCH_ASSET' && intent.symbol) {
      const idx = TRACKED_ASSETS.findIndex((a) => a.symbol === intent.symbol);
      if (idx >= 0) this.focusedIndex = idx;
      this.view = 'asset';
      this.selectedIndex = 0;
      await this.refreshMarkets(true);
      return;
    }
    if (intent.kind === 'REFRESH') {
      await this.refreshMarkets(true);
      return;
    }
    if (intent.kind === 'TG_BRIEF') {
      await this.sendSessionBriefToTelegram();
      return;
    }
    await this.renderFullPage(false);
  }

  addPriceAlert(symbol: AssetSymbol, direction: 'above' | 'below', targetPrice: number): void {
    const id = `al-${Date.now().toString(36)}`;
    this.state = {
      ...this.state,
      alerts: [
        { id, symbol, direction, targetPrice, triggered: false },
        ...this.state.alerts,
      ].slice(0, 12),
    };
    this.persistState();
    this.emit();
  }

  removePriceAlert(id: string): void {
    this.state = {
      ...this.state,
      alerts: this.state.alerts.filter((a) => a.id !== id),
    };
    this.persistState();
    this.emit();
  }

  updateSettings(patch: Partial<BridgeSettings>): void {
    this.state = {
      ...this.state,
      settings: { ...this.state.settings, ...patch },
    };
    this.persistState();
    this.log('Updated companion bridge settings');
    void this.renderFullPage(false);
  }

  async sendSessionBriefToTelegram(): Promise<void> {
    const totals = computeSessionTotals(this.state, this.markets);
    const lines = [
      `PulseDesk G2 Session Brief (${this.liveVenueCount}/4 Venues Live)`,
      `Total PnL: ${formatUsd(totals.totalPnlUsd, true)} (${formatPct(totals.totalPnlPct)})`,
      `Spot: ${formatUsd(this.state.spotUsdt)} | Margin: ${formatUsd(this.state.marginUsdt)}`,
      ...this.state.positions.map(
        (p) => `- ${p.side} ${p.qty} ${p.symbol} @ ${formatPrice(p.entryPrice)}`,
      ),
    ];
    const sent = await sendTelegramNote(this.state.settings, lines.join('\n'));
    this.statusBanner = sent
      ? 'Telegram session brief sent!'
      : 'TG bridge offline (start server/testnet-proxy.mjs)';
    this.log(this.statusBanner);
    await this.renderFullPage(false);
  }

  async resetSession(): Promise<void> {
    this.state = {
      ...createDefaultSession(this.markets),
      settings: this.state.settings,
    };
    this.activeTicket = null;
    this.lastReceipt = null;
    this.view = 'session';
    this.focusedIndex = 0;
    this.selectedIndex = 0;
    this.statusBanner = 'Paper session reset to live baselines.';
    this.log(this.statusBanner);
    this.persistState();
    await this.renderFullPage(false);
  }
}
