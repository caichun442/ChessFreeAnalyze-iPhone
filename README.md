<p align="center">
  <img src="./icons/apple-touch-icon.png" alt="ChessPulse iPhone Icon" width="104" />
</p>

<h1 align="center">ChessPulse — iPhone Safari Edition</h1>

<p align="center">
  Touch-first iOS Safari PWA for Chess Match Analysis powered by local <strong>Stockfish 19 WASM</strong>.<br />
  <a href="https://caichun442.github.io/ChessFreeAnalyze-iPhone/"><strong>📱 Open in iPhone Safari</strong></a> ·
  <a href="./CHANGELOG.md"><strong>📋 Changelog</strong></a> ·
  <a href="https://github.com/caichun442/ChessFreeAnalyze"><strong>💻 PC Desktop Edition</strong></a>
</p>

---

## Add to iPhone Home Screen (Safari)
1. Open **https://caichun442.github.io/ChessFreeAnalyze-iPhone/** in **Safari** on your iPhone.
2. Tap the **Share** button (`⎋`) at the bottom bar of Safari.
3. Scroll down and tap **Add to Home Screen** → **Add**.
4. Launch **ChessPulse** from your Home Screen for full-screen standalone mode, Dynamic Island / notch safe-area layout, offline app-shell caching (`sw.js`), and cached local Stockfish 19 WASM.

## iPhone-Specific Optimizations
- **iOS Memory-Safe Engine Pool**: Runs 1 local Stockfish 19 WASM worker (`16 MB` hash) with live download percentage feedback (`Loading Engine… XX%`) and Depth 12 Fast Review default (toggleable to Depth 16) to stay cleanly within iOS Safari WebKit memory limits.
- **Native iOS Touch Experience**: Edge-to-edge chessboard with a horizontal evaluation bar, frosted-glass bottom tab bar (`Review`, `Moves`, `Charts`, `Import`), 44px Apple HIG tap targets, `16px` anti-zoom inputs, `touch-action: none` dragging with top-held air-drag pendulum physics, **Best** / **Threats** toggles, dark-blue split-second **Great (`!`)** move flashes, interactive live exploration, and a native slide-up iOS Settings sheet (`⚙`).

See [CHANGELOG.md](./CHANGELOG.md) for the complete history of changes and bug fixes.
