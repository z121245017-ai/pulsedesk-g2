import Foundation
import AVFoundation
import CoreGraphics
import CoreText
import ImageIO
import AppKit

// Renders a crisp 1280x720 30fps H.264 MP4 demo video from real EvenHub Simulator
// 576x288 glasses screenshots and companion WebView capture using native macOS AVFoundation.

struct Slide {
    let imagePath: String?
    let badge: String
    let title: String
    let subtitle: String
    let caption: String
    let durationSec: Double
    let isWebView: Bool
}

let args = CommandLine.arguments
let framesDir = args.count > 1 ? args[1] : "release/sim_frames"
let outPath = args.count > 2 ? args[2] : "release/pulsedesk-g2-demo.mp4"

let slides: [Slide] = [
    Slide(
        imagePath: nil,
        badge: "HEADS UP: EVEN REALITIES HACKATHON · TRACK 03 EXCHANGES & STOCKS",
        title: "PulseDesk G2",
        subtitle: "Multi-Exchange Hands-Free Trading Session HUD for Even G2 + R1 Ring",
        caption: "Live Binance · OKX · Bybit · Coinbase  |  Default-NO Safety Gate  |  4-Bit Micro-LED Sparklines  |  Voice PTT",
        durationSec: 4.5,
        isWebView: false
    ),
    Slide(
        imagePath: "\(framesDir)/01_session_btc.png",
        badge: "01 · LIVE SESSION GLANCE VIEW (576×288 EVENHUB SIMULATOR)",
        title: "Real-Time Multi-Exchange Portfolio & Micro-LED Sparkline",
        subtitle: "Live 4-venue quotes, 4-bit grayscale PNG sparkline + bid/ask depth bar via updateImageRawData",
        caption: "Zero API keys needed · Instant session PnL, liquidation price, and Spot/Margin balances at a glance",
        durationSec: 7.0,
        isWebView: false
    ),
    Slide(
        imagePath: "\(framesDir)/02_asset_btc_ladder.png",
        badge: "02 · SINGLE TAP -> 4-VENUE EXECUTION LADDER",
        title: "Cross-Exchange Best Bid/Ask Routing & Risk Telemetry",
        subtitle: "Compares Binance, OKX, Bybit & Coinbase live to highlight Best Buy / Best Sell venue and spread in bps",
        caption: "Action rail: Reduce 50%, Move $500 Spot->Margin, Buy at Best Ask, Set Alert, Close 100%",
        durationSec: 7.0,
        isWebView: false
    ),
    Slide(
        imagePath: "\(framesDir)/03_safety_gate_spot_to_margin.png",
        badge: "03 · SAFETY-FIRST DEFAULT-NO CONFIRMATION GATE",
        title: "Move $500 Spot -> Margin? Explicit Two-Step Hardware Guard",
        subtitle: "Option 0 is ALWAYS [ NO ] Cancel safely — accidental temple taps can never fire an order",
        caption: "Shows exact before -> after Spot, Margin & Health delta with 45-second single-use ticket TTL",
        durationSec: 7.5,
        isWebView: false
    ),
    Slide(
        imagePath: "\(framesDir)/04_receipt_spot_to_margin.png",
        badge: "04 · SWIPE DOWN + TAP [ YES ] -> IMMUTABLE PROOF RECEIPT",
        title: "Verified Before -> After Execution Receipt",
        subtitle: "Margin increases $2,000 -> $2,500 immediately with optional server-side Telegram Bot receipt sync",
        caption: "Same architecture supports signed Binance Spot Testnet orders via zero-dependency local bridge",
        durationSec: 6.5,
        isWebView: false
    ),
    Slide(
        imagePath: "\(framesDir)/05_session_after_rebalance.png",
        badge: "05 · UPDATED LIVE SESSION STATE",
        title: "Instant On-Glasses Balance & Risk Sync",
        subtitle: "Spot $3,750 | Margin $2,500 reflected immediately across glasses HUD and local storage",
        caption: "Swipe down to inspect ETH across all 4 live venues",
        durationSec: 5.5,
        isWebView: false
    ),
    Slide(
        imagePath: "\(framesDir)/06_asset_eth_ladder.png",
        badge: "06 · MULTI-ASSET 4-VENUE EXECUTION",
        title: "ETH/USDT Cross-Venue Ladder & Live Funding Rate",
        subtitle: "Live Binance Futures funding rate + 4-exchange spread + ROE & liquidation buffer",
        caption: "Double-tap temple anytime to return immediately to Session Overview",
        durationSec: 6.0,
        isWebView: false
    ),
    Slide(
        imagePath: "\(framesDir)/07_voice_hud_listening.png",
        badge: "07 · LONG-PRESS TEMPLE -> PUSH-TO-TALK VOICE HUD",
        title: "Real G2 16kHz PCM Microphone Stream + Live 24-Bar Waveform",
        subtitle: "Uses SDK LONG_PRESS_EVENT + audioControl(true, Glasses) + live grayscale PCM visualizer",
        caption: "Natural trader parser: \"Move $500 spot to margin\", \"Close half BTC\", \"Alert ETH below 1650\"",
        durationSec: 7.0,
        isWebView: false
    ),
    Slide(
        imagePath: "\(framesDir)/08_voice_reduce_half_confirm.png",
        badge: "08 · VOICE INTENT -> DEFAULT-NO SAFETY GATE",
        title: "Voice \"Close Half BTC Position\" Routed to Best Bid Venue",
        subtitle: "Every voice command STILL requires deliberate Swipe Down + Tap [ YES ] confirmation",
        caption: "Preview shows exact fill venue, estimated fee, realized PnL, and post-trade position size",
        durationSec: 7.0,
        isWebView: false
    ),
    Slide(
        imagePath: "\(framesDir)/09_voice_reduce_half_receipt.png",
        badge: "09 · VOICE TRADE EXECUTED -> VERIFIED RECEIPT",
        title: "50% Position Reduced with Realized PnL Proof",
        subtitle: "Position trimmed 0.15 -> 0.075 BTC with before/after audit receipt logged",
        caption: "Zero real user funds ever touched — live-feed paper mode or Binance Spot Testnet only",
        durationSec: 6.5,
        isWebView: false
    ),
    Slide(
        imagePath: "\(framesDir)/10_session_final.png",
        badge: "10 · UPDATED FINAL SESSION OVERVIEW",
        title: "Live Post-Trade Portfolio, Realized PnL & Sparkline",
        subtitle: "BTC trimmed to 0.075L, margin fortified with realized PnL & released collateral immediately",
        caption: "Zero console errors across full gesture, voice, safety-gate & receipt lifecycle",
        durationSec: 6.0,
        isWebView: false
    ),
    Slide(
        imagePath: "\(framesDir)/00_companion_webview.png",
        badge: "11 · DUAL-MODE COMPANION WEBVIEW & LIVE BROWSER EMULATOR",
        title: "Companion Control Panel + Interactive Judge Preview",
        subtitle: "Live 4-venue matrix, voice intent tester, price alerts, and optional Binance Testnet / Telegram bridge",
        caption: "Runs natively in EvenHub Simulator (.ehpk included) AND live in any browser on GitHub Pages",
        durationSec: 7.5,
        isWebView: true
    ),
    Slide(
        imagePath: nil,
        badge: "PULSEDESK G2 · BUILT WITH @EVENREALITIES/EVEN_HUB_SDK 0.0.16",
        title: "Glance. Speak. Confirm Safely.",
        subtitle: "Open-Source MIT · Verified in Official EvenHub Simulator (0 Console Errors) · Ready .ehpk Package",
        caption: "GitHub: z121245017-ai/pulsedesk-g2  |  Live Demo: z121245017-ai.github.io/pulsedesk-g2",
        durationSec: 4.5,
        isWebView: false
    )
]

let width = 1280
let height = 720
let fps: Int32 = 30

func loadImage(_ path: String) -> CGImage? {
    let url = URL(fileURLWithPath: path)
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(src, 0, nil)
}

func drawText(_ ctx: CGContext, text: String, rect: CGRect, fontSize: CGFloat, weight: NSFont.Weight, color: NSColor, align: NSTextAlignment = .center, mono: Bool = false) {
    let font: NSFont = mono
        ? NSFont.monospacedSystemFont(ofSize: fontSize, weight: weight)
        : NSFont.systemFont(ofSize: fontSize, weight: weight)
    let para = NSMutableParagraphStyle()
    para.alignment = align
    para.lineBreakMode = .byWordWrapping
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: color,
        .paragraphStyle: para
    ]
    let nsStr = NSAttributedString(string: text, attributes: attrs)
    NSGraphicsContext.saveGraphicsState()
    let gctx = NSGraphicsContext(cgContext: ctx, flipped: true)
    NSGraphicsContext.current = gctx
    nsStr.draw(in: rect)
    NSGraphicsContext.restoreGraphicsState()
}

func renderSlideBuffer(_ slide: Slide, pool: CVPixelBufferPool) -> CVPixelBuffer? {
    var pixelBufferOut: CVPixelBuffer?
    guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pixelBufferOut) == kCVReturnSuccess,
          let pb = pixelBufferOut else { return nil }
    CVPixelBufferLockBaseAddress(pb, [])
    defer { CVPixelBufferUnlockBaseAddress(pb, []) }

    guard let base = CVPixelBufferGetBaseAddress(pb) else { return nil }
    let bytesPerRow = CVPixelBufferGetBytesPerRow(pb)
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: base,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: bytesPerRow,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
    ) else { return nil }

    // Flip coordinate system to top-left origin for crisp UI drawing
    ctx.translateBy(x: 0, y: CGFloat(height))
    ctx.scaleBy(x: 1, y: -1)

    // Deep obsidian-emerald background
    ctx.setFillColor(NSColor(red: 0.025, green: 0.048, blue: 0.035, alpha: 1.0).cgColor)
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))

    // Subtle top accent bar
    ctx.setFillColor(NSColor(red: 0.25, green: 0.92, blue: 0.52, alpha: 0.85).cgColor)
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: 4))

    let greenBright = NSColor(red: 0.35, green: 0.98, blue: 0.58, alpha: 1.0)
    let whiteSoft = NSColor(red: 0.92, green: 0.97, blue: 0.94, alpha: 1.0)
    let muted = NSColor(red: 0.56, green: 0.72, blue: 0.62, alpha: 1.0)

    if let imgPath = slide.imagePath, let cgImg = loadImage(imgPath) {
        // Header section
        drawText(ctx, text: slide.badge, rect: CGRect(x: 60, y: 24, width: 1160, height: 24), fontSize: 14, weight: .bold, color: greenBright, align: .center, mono: true)
        drawText(ctx, text: slide.title, rect: CGRect(x: 60, y: 50, width: 1160, height: 40), fontSize: 28, weight: .bold, color: whiteSoft, align: .center)
        drawText(ctx, text: slide.subtitle, rect: CGRect(x: 80, y: 92, width: 1120, height: 30), fontSize: 16, weight: .regular, color: muted, align: .center)

        // Frame container
        let frameRect: CGRect
        if slide.isWebView {
            let aspect = CGFloat(cgImg.width) / CGFloat(max(1, cgImg.height))
            let maxH: CGFloat = 480
            let maxW: CGFloat = 960
            var drawW = maxH * aspect
            var drawH = maxH
            if drawW > maxW {
                drawW = maxW
                drawH = maxW / aspect
            }
            frameRect = CGRect(x: (CGFloat(width) - drawW) / 2, y: 142 + (maxH - drawH) / 2, width: drawW, height: drawH)
        } else {
            // Exact 576x288 G2 display scaled cleanly at 1.65x -> 950x475 inside sleek dark glasses bezel
            let drawW: CGFloat = 920
            let drawH: CGFloat = 460
            frameRect = CGRect(x: (CGFloat(width) - drawW) / 2, y: 142, width: drawW, height: drawH)
        }

        // Glow bezel around captured simulator display
        let bezel = frameRect.insetBy(dx: -12, dy: -12)
        ctx.setFillColor(NSColor(red: 0.01, green: 0.03, blue: 0.02, alpha: 1.0).cgColor)
        ctx.fill(bezel)
        ctx.setStrokeColor(NSColor(red: 0.25, green: 0.85, blue: 0.48, alpha: 0.55).cgColor)
        ctx.setLineWidth(2.0)
        ctx.stroke(bezel)

        // Draw captured PNG right-side-up in flipped context
        ctx.saveGState()
        ctx.translateBy(x: frameRect.origin.x, y: frameRect.origin.y + frameRect.size.height)
        ctx.scaleBy(x: 1, y: -1)
        ctx.interpolationQuality = slide.isWebView ? .high : .none
        ctx.draw(cgImg, in: CGRect(origin: .zero, size: frameRect.size))
        ctx.restoreGState()

        // Bottom caption strip
        ctx.setFillColor(NSColor(red: 0.05, green: 0.11, blue: 0.075, alpha: 1.0).cgColor)
        ctx.fill(CGRect(x: 60, y: 636, width: 1160, height: 52))
        ctx.setStrokeColor(NSColor(red: 0.18, green: 0.42, blue: 0.28, alpha: 0.8).cgColor)
        ctx.setLineWidth(1.0)
        ctx.stroke(CGRect(x: 60, y: 636, width: 1160, height: 52))
        drawText(ctx, text: slide.caption, rect: CGRect(x: 80, y: 650, width: 1120, height: 28), fontSize: 16, weight: .medium, color: greenBright, align: .center, mono: true)
    } else {
        // Title / Closing card
        let box = CGRect(x: 110, y: 150, width: 1060, height: 420)
        ctx.setFillColor(NSColor(red: 0.04, green: 0.085, blue: 0.06, alpha: 1.0).cgColor)
        ctx.fill(box)
        ctx.setStrokeColor(NSColor(red: 0.30, green: 0.90, blue: 0.54, alpha: 0.65).cgColor)
        ctx.setLineWidth(2.0)
        ctx.stroke(box)

        drawText(ctx, text: slide.badge, rect: CGRect(x: 140, y: 210, width: 1000, height: 30), fontSize: 16, weight: .bold, color: greenBright, align: .center, mono: true)
        drawText(ctx, text: slide.title, rect: CGRect(x: 140, y: 268, width: 1000, height: 76), fontSize: 58, weight: .bold, color: whiteSoft, align: .center)
        drawText(ctx, text: slide.subtitle, rect: CGRect(x: 150, y: 364, width: 980, height: 64), fontSize: 22, weight: .medium, color: muted, align: .center)
        drawText(ctx, text: slide.caption, rect: CGRect(x: 140, y: 472, width: 1000, height: 42), fontSize: 16, weight: .semibold, color: greenBright, align: .center, mono: true)
    }

    return pb
}

let outURL = URL(fileURLWithPath: outPath)
try? FileManager.default.removeItem(at: outURL)

let writer = try AVAssetWriter(outputURL: outURL, fileType: .mp4)
let videoSettings: [String: Any] = [
    AVVideoCodecKey: AVVideoCodecType.h264,
    AVVideoWidthKey: width,
    AVVideoHeightKey: height,
    AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: 2_800_000,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
        AVVideoMaxKeyFrameIntervalKey: 60
    ]
]
let input = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings)
input.expectsMediaDataInRealTime = false

let poolAttrs: [String: Any] = [
    kCVPixelBufferPixelFormatTypeKey as String: Int(kCVPixelFormatType_32BGRA),
    kCVPixelBufferWidthKey as String: width,
    kCVPixelBufferHeightKey as String: height
]
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: poolAttrs)

writer.add(input)
writer.startWriting()
writer.startSession(atSourceTime: .zero)

guard let pool = adaptor.pixelBufferPool else {
    fatalError("Failed to create CVPixelBufferPool")
}

var currentFrame: Int64 = 0
for slide in slides {
    guard let pb = renderSlideBuffer(slide, pool: pool) else {
        fatalError("Failed to render slide: \(slide.title)")
    }
    let frameCount = Int64(slide.durationSec * Double(fps))
    // Append slide at start and every 15 frames so H.264 timeline stays tight and scrubbable
    var offset: Int64 = 0
    while offset < frameCount {
        while !input.isReadyForMoreMediaData {
            Thread.sleep(forTimeInterval: 0.005)
        }
        let pts = CMTime(value: currentFrame + offset, timescale: fps)
        adaptor.append(pb, withPresentationTime: pts)
        offset += 15
    }
    currentFrame += frameCount
}

// Final tail frame to lock exact total duration
if let lastSlide = slides.last, let pb = renderSlideBuffer(lastSlide, pool: pool) {
    while !input.isReadyForMoreMediaData {
        Thread.sleep(forTimeInterval: 0.005)
    }
    adaptor.append(pb, withPresentationTime: CMTime(value: currentFrame, timescale: fps))
}

input.markAsFinished()
let sem = DispatchSemaphore(value: 0)
writer.finishWriting { sem.signal() }
sem.wait()

if writer.status == .completed {
    let attrs = try FileManager.default.attributesOfItem(atPath: outPath)
    let bytes = attrs[.size] as? Int64 ?? 0
    print(String(format: "Rendered demo video: %@ (%.1fs, %lld bytes)", outPath, Double(currentFrame) / Double(fps), bytes))
} else {
    fatalError("AVAssetWriter failed: \(String(describing: writer.error))")
}
