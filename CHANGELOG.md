# Changelog — ChessPulse (iPhone Safari Edition)

All notable changes, iOS Safari PWA optimizations, and bug fixes for the iPhone Edition are documented here.

## [1.0.0] — 2026-12-27
### Added
- **Dedicated iPhone Safari & Home Screen PWA Edition**:
  - Full iOS Home Screen manifest ([manifest.json](manifest.json)) configured with `display: "standalone"`, `orientation: "portrait"`, and opaque Home Screen icons (`icons/apple-touch-icon.png` `180×180`, `icon-192.png`, `icon-512.png`) with solid `#0c1018` background so iOS never renders black transparent corners.
  - Apple Safari meta tags (`apple-mobile-web-app-capable`, `black-translucent` status bar, `apple-mobile-web-app-title`, `viewport-fit=cover`) with CSS `env(safe-area-inset-*)` padding for Dynamic Island / notch and Home Indicator clearance.
  - Offline-capable Service Worker ([sw.js](sw.js)) using network-first caching for the app shell and cache-first caching for `stockfish-19-single.wasm` and CDN assets for fast Home Screen relaunches.
  - Automatic dismissible **Add to Home Screen** Safari hint banner (shown only on iOS Safari outside standalone mode) plus permanent 3-step install instructions inside the `⚙` Settings sheet.
  - GitHub Pages deployment workflow ([.github/workflows/pages.yml](.github/workflows/pages.yml)) bundling the local Stockfish 19 WASM release asset directly onto the same GitHub Pages origin (zero third-party Stockfish CDN, clean lightweight Git history).
- **iOS Memory-Safe Local Stockfish 19 Engine Pool** ([js/stockfish-pool.js](js/stockfish-pool.js)):
  - Defaults to 1 local Stockfish 19 WASM worker (`16 MB` hash) and **Fast Review (Depth 12)** (toggleable to **Deep D16**) to prevent iOS Safari WebKit Jetsam memory crashes on the 99 MB WASM binary.
  - Streams live WASM download progress (`Loading Engine… XX%`) via Stockfish's `MessageChannel` (`progressPort`).
  - Reverse-order game review queue (`MultiPV 3`), streaming real-time board move evaluation (`analyzeLive()`), and lockstep `draining_bestmove` → `draining_ready` abort synchronization.
- **Touch-First Native iOS Layout** ([index.html](index.html), [styles.css](styles.css), [js/main.js](js/main.js)):
  - Edge-to-edge full-width chessboard with a sleek **horizontal evaluation bar** (`#eval-bar`) to maximize touch square size on 375–430px iPhones.
  - Fixed frosted-glass iOS bottom tab bar (`Review`, `Moves`, `Charts`, `Import`) with Apple HIG 44px tap targets and thumb-friendly playback controls.
  - Interactive touch board (`touch-action: none`, `-webkit-touch-callout: none`) supporting legal drag-and-drop & tap-to-move, inline pawn promotion picker, **Best** & **Threats** quick pills, dark-blue split-second square flash on **Great (`!`)** moves, and top-held crown-pivot (`50% 16%`) air-drag pendulum physics.
  - Native iOS slide-up Settings bottom sheet (`⚙`) with Review Depth (`D12` / `D16`), Air Drag Swing, Pickup Lift, Move Slide Speed, Board Themes (`Tournament`, `Walnut`, `Slate`), hover outline toggle, Great/Brilliant flash toggle, and `localStorage` persistence (`chesspulse_ios_cfg`).
  - Complete Match Analysis suite: Chess.com & Lichess 15-game importer, Paste PGN, Time-Management & Panic Detector (`TT` / `Rush`), Estimated Performance Elo cards, 3-column Phase Breakdown, and interactive Win% + Time Spent charts.

### Fixed
- **iOS Safari Input Auto-Zoom Prevention**: Set `.ios-input` font size to `16px` so tapping the Chess.com / Lichess username field on iPhone never triggers unwanted Safari viewport zoom.
- **Compact Callout Clipping on Narrow `390px` Screens**: Shortened the `Best` move hint in `#move-callout` to `→ <SAN>` and omitted duplicate classification text (`Best Best`) when the `Best` pill is toggled ON during `LIVE` exploration so the move badge never clips at the right edge on 390px viewports.
- **Zero Layout Shift on Toggles & Clocks**: Applied `1px solid transparent` border on `.player-clock`, container-only scrolling on `.move-list` (no outer viewport `scrollIntoView` shake), fixed heights on `.move-callout` and `.pv-lines`, and `0px` board shift when toggling `Best`.
- **Zero Horizontal Overflow**: Verified `375px <= 390px` document width across all 4 tabs (`Review`, `Moves`, `Charts`, `Import`) with `0` console errors.
