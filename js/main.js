/**
 * ChessPulse — iPhone Safari & Home Screen PWA Controller
 * Touch-first interactive chessboard, memory-safe local Stockfish 19 WASM worker,
 * top-held air-drag pendulum physics, dark-blue Great move flash,
 * iOS bottom tab bar, slide-up Settings sheet, and Safari Add-to-Home-Screen UX.
 */

import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1/+esm';
import { Chessground } from 'https://cdn.jsdelivr.net/npm/chessground@9.2.1/+esm';
import { StockfishPool, formatEvalScore } from './stockfish-pool.js';
import {
  parseGamePgn,
  classifyMove,
  computeGameSummary,
  formatClock,
  uciLineToSan,
} from './analysis.js';
import {
  fetchChessComGames,
  fetchLichessGames,
  SAMPLE_PGN,
} from './importer.js';
import {
  analyzePositionThreats,
  buildThreatAutoShapes,
  squareToBoardPercent,
} from './threats.js';
import { AnalysisCharts } from './charts.js';

const DEFAULT_CONFIG = {
  reviewDepth: 12, // Fast D12 default for iPhone battery & speed (toggleable to D16)
  airDrag: 35,
  pickupLift: 1.08,
  slideSpeed: 220,
  hoverHalo: true,
  moveFlash: true,
  theme: 'green',
};

function loadConfig() {
  try {
    const raw = localStorage.getItem('chesspulse_ios_cfg');
    if (!raw) return { ...DEFAULT_CONFIG };
    const p = JSON.parse(raw);
    return {
      reviewDepth: p.reviewDepth === 16 ? 16 : 12,
      airDrag: Number.isFinite(p.airDrag) ? Math.max(0, Math.min(100, p.airDrag)) : DEFAULT_CONFIG.airDrag,
      pickupLift: Number.isFinite(p.pickupLift) ? Math.max(1, Math.min(1.22, p.pickupLift)) : DEFAULT_CONFIG.pickupLift,
      slideSpeed: Number.isFinite(p.slideSpeed) ? Math.max(0, Math.min(350, p.slideSpeed)) : DEFAULT_CONFIG.slideSpeed,
      hoverHalo: typeof p.hoverHalo === 'boolean' ? p.hoverHalo : DEFAULT_CONFIG.hoverHalo,
      moveFlash: typeof p.moveFlash === 'boolean' ? p.moveFlash : DEFAULT_CONFIG.moveFlash,
      theme: ['green', 'walnut', 'slate'].includes(p.theme) ? p.theme : DEFAULT_CONFIG.theme,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function saveConfig(cfg) {
  try {
    localStorage.setItem('chesspulse_ios_cfg', JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

const state = {
  game: null,
  currentPly: 0,
  orientation: 'white',
  showBestMove: false,
  showThreats: false,
  platform: 'chesscom',
  activeTab: 'review',
  autoplayTimer: null,
  threatCache: new Map(),
  threatLookupSeq: 0,
  liveAnalysisSeq: 0,
  lastFlashedKey: null,
  engineReady: false,
  pendingAutoReview: false,
  config: loadConfig(),
  variation: null,
};

const dom = {
  engineStatus: document.getElementById('engine-status'),
  engineStatusText: document.getElementById('engine-status-text'),
  a2hsBanner: document.getElementById('a2hs-banner'),
  btnDismissA2hs: document.getElementById('btn-dismiss-a2hs'),

  toggleBestMove: document.getElementById('toggle-best-move'),
  toggleThreats: document.getElementById('toggle-threats'),
  threatLegend: document.getElementById('threat-legend'),
  threatDetailText: document.getElementById('threat-detail-text'),
  moveCallout: document.getElementById('move-callout'),
  btnFlip: document.getElementById('btn-flip'),

  swatchTop: document.getElementById('swatch-top'),
  nameTop: document.getElementById('name-top'),
  eloTop: document.getElementById('elo-top'),
  clockTop: document.getElementById('clock-top'),
  swatchBottom: document.getElementById('swatch-bottom'),
  nameBottom: document.getElementById('name-bottom'),
  eloBottom: document.getElementById('elo-bottom'),
  clockBottom: document.getElementById('clock-bottom'),

  evalBarFill: document.getElementById('eval-bar-fill'),
  evalLabelLeft: document.getElementById('eval-label-left'),
  evalLabelRight: document.getElementById('eval-label-right'),
  boardContainer: document.getElementById('board-container'),
  boardEl: document.getElementById('board'),
  boardFlashLayer: document.getElementById('board-flash-layer'),
  boardHoverSquare: document.getElementById('board-hover-square'),
  boardOverlay: document.getElementById('board-overlay'),
  promotionPicker: document.getElementById('promotion-picker'),

  btnFirst: document.getElementById('btn-first'),
  btnPrev: document.getElementById('btn-prev'),
  btnPlay: document.getElementById('btn-play'),
  btnNext: document.getElementById('btn-next'),
  btnLast: document.getElementById('btn-last'),
  btnExitVariation: document.getElementById('btn-exit-variation'),
  plyCounter: document.getElementById('ply-counter'),

  reviewProgressText: document.getElementById('review-progress-text'),
  reviewDepthBadge: document.getElementById('review-depth-badge'),
  reviewProgressFill: document.getElementById('review-progress-fill'),
  pvDepth: document.getElementById('pv-depth'),
  pvLines: document.getElementById('pv-lines'),

  tabButtons: document.querySelectorAll('.tabbar-btn'),
  tabPanels: document.querySelectorAll('.tab-panel'),

  platformBtns: document.querySelectorAll('.platform-btn'),
  usernameForm: document.getElementById('username-form'),
  usernameInput: document.getElementById('username-input'),
  btnFetchGames: document.getElementById('btn-fetch-games'),
  pgnForm: document.getElementById('pgn-form'),
  pgnInput: document.getElementById('pgn-input'),
  btnLoadSample: document.getElementById('btn-load-sample'),
  importStatus: document.getElementById('import-status'),
  importedGamesList: document.getElementById('imported-games-list'),

  gameMetaPill: document.getElementById('game-meta-pill'),
  sumWhiteName: document.getElementById('sum-white-name'),
  sumWhiteElo: document.getElementById('sum-white-elo'),
  sumWhiteAcc: document.getElementById('sum-white-acc'),
  sumWhitePerf: document.getElementById('sum-white-perf'),
  sumWhiteBadges: document.getElementById('sum-white-badges'),
  sumBlackName: document.getElementById('sum-black-name'),
  sumBlackElo: document.getElementById('sum-black-elo'),
  sumBlackAcc: document.getElementById('sum-black-acc'),
  sumBlackPerf: document.getElementById('sum-black-perf'),
  sumBlackBadges: document.getElementById('sum-black-badges'),

  phaseGrid: document.getElementById('phase-grid'),
  evalChart: document.getElementById('eval-chart'),
  timeChart: document.getElementById('time-chart'),
  panicSummaryInline: document.getElementById('panic-summary-inline'),
  moveList: document.getElementById('move-list'),

  btnOpenSettings: document.getElementById('btn-open-settings'),
  btnCloseSettings: document.getElementById('btn-close-settings'),
  settingsBackdrop: document.getElementById('settings-backdrop'),
  btnConfigReset: document.getElementById('btn-config-reset'),
  depthBtns: document.querySelectorAll('.seg-btn[data-depth]'),
  cfgDepthLabel: document.getElementById('cfg-depth-label'),
  cfgAirDrag: document.getElementById('cfg-air-drag'),
  cfgAirDragVal: document.getElementById('cfg-air-drag-val'),
  cfgPickupLift: document.getElementById('cfg-pickup-lift'),
  cfgPickupLiftVal: document.getElementById('cfg-pickup-lift-val'),
  cfgSlideSpeed: document.getElementById('cfg-slide-speed'),
  cfgSlideSpeedVal: document.getElementById('cfg-slide-speed-val'),
  cfgHoverHalo: document.getElementById('cfg-hover-halo'),
  cfgMoveFlash: document.getElementById('cfg-move-flash'),
  themePills: document.querySelectorAll('#cfg-board-theme .theme-pill'),
};

function computeLegalDests(fen) {
  const dests = new Map();
  try {
    const chess = new Chess(fen);
    if (chess.isGameOver()) return dests;
    for (const m of chess.moves({ verbose: true })) {
      if (!dests.has(m.from)) dests.set(m.from, []);
      const list = dests.get(m.from);
      if (!list.includes(m.to)) list.push(m.to);
    }
  } catch {
    // ignore
  }
  return dests;
}

function computeTerminalEval(chess, moverColor) {
  if (chess.isCheckmate()) {
    const winnerIsWhite = moverColor === 'w';
    return {
      scoreWhite: { type: 'mate', value: winnerIsWhite ? 1 : -1 },
      winPctWhite: winnerIsWhite ? 100 : 0,
      bestMove: null,
      lines: [],
      depth: 0,
      isTerminal: true,
    };
  }
  if (chess.isStalemate() || chess.isInsufficientMaterial() || chess.isThreefoldRepetition()) {
    return {
      scoreWhite: { type: 'cp', value: 0 },
      winPctWhite: 50,
      bestMove: null,
      lines: [],
      depth: 0,
      isTerminal: true,
    };
  }
  return null;
}

const ground = Chessground(dom.boardEl, {
  orientation: 'white',
  viewOnly: false,
  movable: {
    free: false,
    color: 'both',
    showDests: true,
    events: {
      after: (orig, dest) => onBoardPieceMoved(orig, dest),
    },
  },
  highlight: { lastMove: true, check: true },
  animation: {
    enabled: state.config.slideSpeed > 0,
    duration: state.config.slideSpeed,
  },
  draggable: {
    enabled: true,
    distance: 2,
    autoDistance: true,
    showGhost: true,
  },
  drawable: {
    enabled: true,
    visible: true,
    brushes: {
      bestMove: { key: 'bestMove', color: '#22c55e', opacity: 0.88, lineWidth: 10 },
      threat: { key: 'threat', color: '#f43f5e', opacity: 0.92, lineWidth: 9 },
      green: { key: 'green', color: '#22c55e', opacity: 0.85, lineWidth: 10 },
      red: { key: 'red', color: '#ef4444', opacity: 0.85, lineWidth: 10 },
    },
  },
});

const charts = new AnalysisCharts({
  evalContainer: dom.evalChart,
  timeContainer: dom.timeChart,
  onSelectPly: (ply) => jumpToPly(ply),
});

// Memory-safe 1-worker Stockfish 19 pool for iOS Safari
const stockfishPool = new StockfishPool(
  (status) => {
    if (status.allFailed) {
      dom.engineStatus.className = 'engine-badge error';
      dom.engineStatusText.textContent = 'Engine Error';
      return;
    }

    if (status.isReady) {
      dom.engineStatus.className = 'engine-badge ready';
      dom.engineStatusText.textContent = 'SF19 Ready';
      if (!state.engineReady) {
        state.engineReady = true;
        if (state.pendingAutoReview && state.game) {
          state.pendingAutoReview = false;
          startFullReview();
        }
        if (state.variation) triggerLiveVariationAnalysis();
      }
    } else {
      dom.engineStatus.className = 'engine-badge loading';
      const pctText =
        typeof status.downloadPct === 'number' && status.downloadPct < 100
          ? ` ${status.downloadPct}%`
          : '';
      dom.engineStatusText.textContent = `Loading Engine…${pctText}`;
    }
  },
  { maxWorkers: 1 }
);

let renderScheduled = false;
function scheduleLiveMetricsRender() {
  if (renderScheduled) return;
  renderScheduled = true;
  requestAnimationFrame(() => {
    renderScheduled = false;
    updateProgressUI();
    renderSummaryAndPhases();
    charts.render(state.game, state.currentPly);
    renderMoveList();
    if (!state.variation) {
      renderCurrentPositionUI({ skipThreatLookup: true });
    }
  });
}

function getActiveViewState() {
  if (state.variation && state.variation.index > 0) {
    const node = state.variation.nodes[state.variation.index];
    const prevNode = state.variation.nodes[state.variation.index - 1];
    return {
      isVariation: true,
      fen: node.fen,
      turn: node.turn,
      evalObj: node.eval,
      lastMove: node.move,
      prevEvalObj: prevNode?.eval || null,
      cacheKey: `var:${node.fen}`,
    };
  }

  if (state.game) {
    const pos = state.game.positions[state.currentPly];
    const lastMove = state.currentPly > 0 ? state.game.moves[state.currentPly - 1] : null;
    const prevPos = state.currentPly > 0 ? state.game.positions[state.currentPly - 1] : null;
    return {
      isVariation: false,
      fen: pos.fen,
      turn: pos.turn,
      evalObj: pos.eval,
      lastMove,
      prevEvalObj: prevPos?.eval || null,
      cacheKey: `ply:${state.currentPly}`,
    };
  }

  return {
    isVariation: false,
    fen: new Chess().fen(),
    turn: 'w',
    evalObj: null,
    lastMove: null,
    prevEvalObj: null,
    cacheKey: 'start',
  };
}

function onBoardPieceMoved(orig, dest) {
  stopAutoplay();
  hidePromotionPicker();
  const view = getActiveViewState();
  const chess = new Chess(view.fen);
  const matching = chess.moves({ verbose: true }).filter((m) => m.from === orig && m.to === dest);
  if (matching.length === 0) {
    renderCurrentPositionUI({ skipThreatLookup: true });
    return;
  }

  if (matching.some((m) => m.promotion)) {
    showPromotionPicker(
      chess.turn(),
      (promo) => applyInteractiveBoardMove(orig, dest, promo),
      () => renderCurrentPositionUI({ skipThreatLookup: true })
    );
    return;
  }

  applyInteractiveBoardMove(orig, dest, undefined);
}

function showPromotionPicker(color, onChoose, onCancel) {
  const pieces =
    color === 'w'
      ? [
          { code: 'q', glyph: '♕' },
          { code: 'r', glyph: '♖' },
          { code: 'b', glyph: '♗' },
          { code: 'n', glyph: '♘' },
        ]
      : [
          { code: 'q', glyph: '♛' },
          { code: 'r', glyph: '♜' },
          { code: 'b', glyph: '♝' },
          { code: 'n', glyph: '♞' },
        ];

  dom.promotionPicker.innerHTML = `
    <div class="promotion-dialog">
      <div class="promotion-title">Promote Pawn</div>
      <div class="promotion-choices">
        ${pieces.map((p) => `<button type="button" class="promo-btn" data-promo="${p.code}">${p.glyph}</button>`).join('')}
      </div>
    </div>
  `;
  dom.promotionPicker.classList.remove('hidden');

  dom.promotionPicker.querySelectorAll('.promo-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const promo = btn.dataset.promo;
      hidePromotionPicker();
      onChoose(promo);
    });
  });

  dom.promotionPicker.onclick = (e) => {
    if (e.target === dom.promotionPicker) {
      hidePromotionPicker();
      onCancel();
    }
  };
}

function hidePromotionPicker() {
  dom.promotionPicker.classList.add('hidden');
  dom.promotionPicker.innerHTML = '';
  dom.promotionPicker.onclick = null;
}

function applyInteractiveBoardMove(orig, dest, promotion) {
  const uciPlayed = `${orig}${dest}${promotion || ''}`;

  if (!state.variation && state.game && state.currentPly < state.game.moves.length) {
    const nextMain = state.game.moves[state.currentPly];
    if (nextMain && nextMain.uci === uciPlayed) {
      jumpToPly(state.currentPly + 1);
      return;
    }
  }

  let variation = state.variation;
  if (!variation) {
    const basePos = state.game
      ? state.game.positions[state.currentPly]
      : { fen: new Chess().fen(), turn: 'w', eval: null };
    variation = {
      branchPly: state.currentPly,
      index: 0,
      nodes: [
        {
          fen: basePos.fen,
          turn: basePos.turn,
          move: null,
          eval: basePos.eval || null,
          isTerminal: Boolean(basePos.eval?.isTerminal),
        },
      ],
    };
    state.variation = variation;
  }

  if (variation.index < variation.nodes.length - 1) {
    variation.nodes = variation.nodes.slice(0, variation.index + 1);
  }

  const prevNode = variation.nodes[variation.index];
  const chess = new Chess(prevNode.fen);
  const applied = chess.move({ from: orig, to: dest, promotion });
  if (!applied) {
    renderCurrentPositionUI({ skipThreatLookup: true });
    return;
  }

  const fenAfter = chess.fen();
  const plyNum = variation.branchPly + variation.index + 1;
  const fullMove = Math.ceil(plyNum / 2);

  const countMat = (fenStr) => {
    const c = new Chess(fenStr);
    const vals = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    let w = 0;
    let b = 0;
    for (const row of c.board()) {
      for (const sq of row) {
        if (!sq) continue;
        if (sq.color === 'w') w += vals[sq.type] || 0;
        else b += vals[sq.type] || 0;
      }
    }
    return { w, b };
  };
  const mBefore = countMat(prevNode.fen);
  const mAfter = countMat(fenAfter);
  const materialDeltaForMover =
    applied.color === 'w'
      ? mAfter.w - mAfter.b - (mBefore.w - mBefore.b)
      : mAfter.b - mAfter.w - (mBefore.b - mBefore.w);

  const terminalEval = computeTerminalEval(chess, applied.color);
  const varMove = {
    ply: plyNum,
    fullMove,
    color: applied.color,
    san: applied.san,
    uci: uciPlayed,
    from: applied.from,
    to: applied.to,
    piece: applied.piece,
    captured: applied.captured || null,
    promotion: applied.promotion || null,
    isCheck: applied.san.includes('+') || applied.san.includes('#'),
    isCheckmate: applied.san.includes('#'),
    fenBefore: prevNode.fen,
    fenAfter,
    clockSec: null,
    timeSpent: null,
    materialDeltaForMover,
    evalBefore: prevNode.eval || null,
    evalAfter: terminalEval || null,
    winPctLoss: null,
    accuracy: null,
    classification: null,
    panicTag: null,
    bestMoveBefore: prevNode.eval?.bestMove || null,
  };

  if (prevNode.eval && terminalEval) {
    classifyMove(varMove, prevNode.eval, terminalEval);
  }

  variation.nodes.push({
    fen: fenAfter,
    turn: chess.turn(),
    move: varMove,
    eval: terminalEval || null,
    isTerminal: Boolean(terminalEval),
  });
  variation.index = variation.nodes.length - 1;

  renderCurrentPositionUI({ skipThreatLookup: false });
  triggerLiveVariationAnalysis();
}

async function triggerLiveVariationAnalysis() {
  if (!state.variation || state.variation.index === 0 || !state.engineReady) return;
  const seq = ++state.liveAnalysisSeq;
  const variation = state.variation;
  const idx = variation.index;
  const currNode = variation.nodes[idx];
  const prevNode = variation.nodes[idx - 1];

  if (prevNode && !prevNode.eval && !prevNode.isTerminal) {
    try {
      const parentRes = await stockfishPool.analyzeLive(prevNode.fen, { maxDepth: 11, multiPV: 3 });
      if (seq !== state.liveAnalysisSeq || state.variation !== variation) return;
      prevNode.eval = parentRes;
      if (currNode.move && currNode.eval) {
        classifyMove(currNode.move, prevNode.eval, currNode.eval);
        renderCurrentPositionUI({ skipThreatLookup: true });
      }
    } catch {
      return;
    }
  }

  if (currNode.isTerminal) {
    if (prevNode?.eval && currNode.move) classifyMove(currNode.move, prevNode.eval, currNode.eval);
    renderCurrentPositionUI({ skipThreatLookup: true });
    return;
  }

  let lastUiUpdate = 0;
  const applyLiveResult = (res, isFinal = false) => {
    if (seq !== state.liveAnalysisSeq || state.variation !== variation || variation.index !== idx) return;
    currNode.eval = res;
    if (prevNode?.eval && currNode.move) classifyMove(currNode.move, prevNode.eval, res);
    const now = performance.now();
    if (isFinal || now - lastUiUpdate > 100) {
      lastUiUpdate = now;
      renderCurrentPositionUI({ skipThreatLookup: !isFinal });
    }
  };

  try {
    const finalRes = await stockfishPool.analyzeLive(currNode.fen, {
      maxDepth: state.config.reviewDepth === 16 ? 16 : 14,
      multiPV: 3,
      onUpdate: (snap) => applyLiveResult(snap, false),
    });
    applyLiveResult(finalRes, true);
  } catch {
    // aborted
  }
}

function exitVariation({ targetPly = null } = {}) {
  if (!state.variation) return;
  stockfishPool.cancelLive();
  state.liveAnalysisSeq += 1;
  const restorePly = targetPly !== null ? targetPly : state.variation.branchPly;
  state.variation = null;
  hidePromotionPicker();
  jumpToPly(restorePly);
}

function loadPgnGame(pgn) {
  stopAutoplay();
  stockfishPool.cancelLive();
  stockfishPool.cancelReview();
  state.variation = null;
  state.threatCache.clear();
  hidePromotionPicker();

  let parsed;
  try {
    parsed = parseGamePgn(pgn);
  } catch (err) {
    showImportStatus(err.message || 'Could not parse PGN.', true);
    return false;
  }

  state.game = parsed;
  state.currentPly = 0;

  setTab('review');
  updatePlayerHeaders();
  updateProgressUI();
  renderSummaryAndPhases();
  renderMoveList();
  charts.render(state.game, state.currentPly);
  jumpToPly(0);

  if (state.engineReady) {
    startFullReview();
  } else {
    state.pendingAutoReview = true;
    startFullReview();
  }

  return true;
}

function startFullReview() {
  if (!state.game) return;
  const game = state.game;
  const depth = state.config.reviewDepth;

  for (const pos of game.positions) pos.eval = null;
  for (const m of game.moves) {
    m.evalBefore = null;
    m.evalAfter = null;
    m.winPctLoss = null;
    m.accuracy = null;
    m.classification = null;
    m.panicTag = null;
    m.bestMoveBefore = null;
  }
  state.threatCache.clear();

  dom.reviewDepthBadge.textContent = `Depth ${depth} · MultiPV 3`;
  updateProgressUI();
  renderMoveList();
  charts.render(game, state.currentPly);

  stockfishPool.analyzeGame(game.positions, {
    depth,
    onPositionEvaluated: (result) => {
      if (state.game !== game) return;
      const pos = game.positions[result.ply];
      if (!pos) return;
      pos.eval = result;

      if (result.ply > 0) {
        const move = game.moves[result.ply - 1];
        const prevEval = game.positions[result.ply - 1]?.eval;
        if (move && prevEval) classifyMove(move, prevEval, result);
      }

      if (result.ply < game.moves.length) {
        const nextMove = game.moves[result.ply];
        const nextEval = game.positions[result.ply + 1]?.eval;
        if (nextMove && nextEval) classifyMove(nextMove, result, nextEval);
      }

      scheduleLiveMetricsRender();
    },
  });
}

function updateProgressUI() {
  if (!state.game) {
    dom.reviewProgressText.textContent = 'Reviewed 0 / 0 moves';
    dom.reviewProgressFill.style.width = '0%';
    return;
  }
  const totalMoves = state.game.moves.length;
  const reviewedMoves = state.game.moves.filter((m) => m.classification !== null).length;
  const pct = totalMoves > 0 ? Math.round((reviewedMoves / totalMoves) * 100) : 0;

  dom.reviewProgressText.textContent =
    reviewedMoves === totalMoves && totalMoves > 0
      ? `Reviewed ${reviewedMoves} / ${totalMoves} · Done`
      : `Reviewed ${reviewedMoves} / ${totalMoves} moves`;
  dom.reviewProgressFill.style.width = `${pct}%`;
  dom.reviewDepthBadge.textContent = `Depth ${state.config.reviewDepth} · MultiPV 3`;
}

function updatePlayerHeaders() {
  if (!state.game) return;
  const { meta } = state.game;
  const whiteTop = state.orientation === 'black';

  dom.swatchTop.className = `color-swatch ${whiteTop ? 'white' : 'black'}`;
  dom.nameTop.textContent = whiteTop ? meta.white : meta.black;
  dom.eloTop.textContent = whiteTop ? `${meta.whiteElo}` : `${meta.blackElo}`;

  dom.swatchBottom.className = `color-swatch ${whiteTop ? 'black' : 'white'}`;
  dom.nameBottom.textContent = whiteTop ? meta.black : meta.white;
  dom.eloBottom.textContent = whiteTop ? `${meta.blackElo}` : `${meta.whiteElo}`;

  dom.sumWhiteName.textContent = meta.white;
  dom.sumWhiteElo.textContent = meta.whiteRated ? `${meta.whiteElo}` : '1500';
  dom.sumBlackName.textContent = meta.black;
  dom.sumBlackElo.textContent = meta.blackRated ? `${meta.blackElo}` : '1500';

  const metaBits = [meta.opening, meta.timeControl.label !== 'Unknown' ? meta.timeControl.label : '', meta.result !== '*' ? meta.result : ''].filter(Boolean);
  dom.gameMetaPill.textContent = metaBits.join(' · ') || 'Loaded';
}

function getLatestClockAtPly(color, ply) {
  if (!state.game || !state.game.meta.hasClocks) return null;
  for (let p = ply; p >= 1; p--) {
    const m = state.game.moves[p - 1];
    if (m.color === color && m.clockSec !== null) return m.clockSec;
  }
  return state.game.meta.timeControl.base;
}

function updateClocksAtPly(ply) {
  const whiteTop = state.orientation === 'black';
  const wClk = getLatestClockAtPly('w', ply);
  const bClk = getLatestClockAtPly('b', ply);
  const topSec = whiteTop ? wClk : bClk;
  const botSec = whiteTop ? bClk : wClk;

  dom.clockTop.textContent = topSec !== null ? formatClock(topSec) : '--:--';
  dom.clockBottom.textContent = botSec !== null ? formatClock(botSec) : '--:--';
  dom.clockTop.classList.toggle('low-time', topSec !== null && topSec < 15);
  dom.clockBottom.classList.toggle('low-time', botSec !== null && botSec < 15);
}

function jumpToPly(ply) {
  if (!state.game) return;
  if (state.variation) {
    stockfishPool.cancelLive();
    state.liveAnalysisSeq += 1;
    state.variation = null;
  }
  hidePromotionPicker();

  const clamped = Math.max(0, Math.min(state.game.moves.length, ply));
  state.currentPly = clamped;

  renderCurrentPositionUI({ skipThreatLookup: false });
  charts.updateCurrentPly(clamped);
  highlightActiveMoveInList(clamped);
}

function stepBackward() {
  stopAutoplay();
  if (state.variation) {
    if (state.variation.index > 1) {
      state.variation.index -= 1;
      stockfishPool.cancelLive();
      renderCurrentPositionUI({ skipThreatLookup: false });
      triggerLiveVariationAnalysis();
    } else {
      exitVariation();
    }
    return;
  }
  jumpToPly(state.currentPly - 1);
}

function stepForward() {
  stopAutoplay();
  if (state.variation) {
    if (state.variation.index < state.variation.nodes.length - 1) {
      state.variation.index += 1;
      stockfishPool.cancelLive();
      renderCurrentPositionUI({ skipThreatLookup: false });
      triggerLiveVariationAnalysis();
    }
    return;
  }
  jumpToPly(state.currentPly + 1);
}

function renderCurrentPositionUI({ skipThreatLookup = false } = {}) {
  const view = getActiveViewState();
  const { isVariation, fen, turn, evalObj, lastMove, prevEvalObj, cacheKey } = view;
  const bestMoveUci = evalObj?.bestMove || null;

  dom.btnExitVariation.classList.toggle('hidden', !isVariation);
  dom.moveCallout.classList.toggle('exploring', isVariation);

  // Horizontal Eval Bar (White on left, Black on right)
  const winPctWhite = evalObj ? evalObj.winPctWhite : 50;
  const scoreLabel = evalObj ? formatEvalScore(evalObj.scoreWhite) : '0.0';
  dom.evalBarFill.style.width = `${Math.max(4, Math.min(96, winPctWhite))}%`;
  const whiteAhead = winPctWhite >= 50;
  dom.evalLabelLeft.textContent = whiteAhead ? scoreLabel : '';
  dom.evalLabelRight.textContent = whiteAhead ? '' : scoreLabel;

  updateClocksAtPly(state.currentPly);

  if (isVariation) {
    dom.plyCounter.textContent = `+${state.variation.index} ${lastMove.san}`;
  } else if (state.game) {
    dom.plyCounter.textContent = `${state.currentPly}/${state.game.moves.length}`;
  } else {
    dom.plyCounter.textContent = '0/0';
  }

  const bestSanForPos = state.showBestMove && bestMoveUci ? uciLineToSan(fen, [bestMoveUci], 1) : '';

  if (!lastMove) {
    const bestBit = bestSanForPos
      ? `<span class="callout-sub" style="color:#86efac">Best ${escapeHtml(bestSanForPos)}</span>`
      : '';
    dom.moveCallout.innerHTML = `<span class="callout-placeholder">Tap or drag pieces</span>${bestBit}`;
  } else if (lastMove.classification) {
    const cls = lastMove.classification;
    const prefix = isVariation
      ? `<span class="callout-badge" style="background:rgba(56,189,248,0.18);color:#7dd3fc">LIVE</span>`
      : '';
    const panicHtml =
      lastMove.panicTag === 'time-trouble'
        ? `<span class="panic-pill time-trouble">TT</span>`
        : lastMove.panicTag === 'rushed'
        ? `<span class="panic-pill rushed">Rush</span>`
        : '';

    let extraHint = '';
    if (bestSanForPos) {
      const compactBest = bestSanForPos.replace(/^\d+\.+\s*/, '');
      extraHint = `<span class="callout-sub" style="color:#86efac">→ ${escapeHtml(compactBest)}</span>`;
    } else if (isVariation && evalObj) {
      const bestBefore = prevEvalObj?.bestMove;
      const bestSan =
        bestBefore && bestBefore !== lastMove.uci && lastMove.fenBefore
          ? uciLineToSan(lastMove.fenBefore, [bestBefore], 1).replace(/^\d+\.+\s*/, '')
          : '';
      extraHint = bestSan
        ? `<span class="callout-sub">${formatEvalScore(evalObj.scoreWhite)} · →${escapeHtml(bestSan)}</span>`
        : `<span class="callout-sub">${formatEvalScore(evalObj.scoreWhite)}</span>`;
    } else if (evalObj) {
      extraHint = `<span class="callout-sub">${formatEvalScore(evalObj.scoreWhite)}</span>`;
    }

    const labelSpan = bestSanForPos
      ? ''
      : `<span style="color:${cls.color};font-weight:600">${cls.label}</span>`;

    dom.moveCallout.innerHTML = `
      ${prefix}
      <span class="callout-badge" style="background:${cls.bg};color:${cls.color}">${cls.symbol}</span>
      <strong>${escapeHtml(lastMove.san)}</strong>
      ${labelSpan}
      ${panicHtml}
      ${extraHint}
    `;
  } else {
    const prefix = isVariation
      ? `<span class="callout-badge" style="background:rgba(56,189,248,0.18);color:#7dd3fc">LIVE</span>`
      : '';
    const hint = bestSanForPos
      ? `<span class="callout-sub" style="color:#86efac">Best ${escapeHtml(bestSanForPos)}</span>`
      : evalObj
      ? `<span class="callout-sub">${formatEvalScore(evalObj.scoreWhite)}</span>`
      : '';
    dom.moveCallout.innerHTML = `${prefix}<strong>${escapeHtml(lastMove.san)}</strong><span class="callout-placeholder">Analyzing…</span>${hint}`;
  }

  renderMultiPvLines({ fen, eval: evalObj, isVariation });

  const threatAnalysis = analyzePositionThreats(fen);
  const cachedThreat = state.threatCache.get(cacheKey);
  const activeThreatArrow = cachedThreat || threatAnalysis.fallbackThreat;
  const showGreenBest = state.showBestMove || state.showThreats || isVariation;

  const autoShapes = buildThreatAutoShapes({
    showThreats: state.showThreats,
    bestMoveUci: showGreenBest ? bestMoveUci : null,
    threatArrow: activeThreatArrow,
  });

  const turnColor = turn === 'w' ? 'white' : 'black';
  const legalDests = computeLegalDests(fen);

  ground.set({
    fen,
    orientation: state.orientation,
    turnColor,
    check: threatAnalysis.inCheck,
    lastMove: lastMove ? [lastMove.from, lastMove.to] : undefined,
    movable: {
      free: false,
      color: legalDests.size > 0 ? turnColor : undefined,
      dests: legalDests,
      showDests: true,
    },
    drawable: { autoShapes },
  });

  renderBoardOverlay({
    hangingSquares: state.showThreats ? threatAnalysis.hangingSquares : [],
    lastMove,
  });

  if (state.config.moveFlash && lastMove && lastMove.classification) {
    const clsKey = lastMove.classification.key;
    if (clsKey === 'great' || clsKey === 'brilliant' || clsKey === 'blunder') {
      const flashKey = `${cacheKey}:${lastMove.to}:${clsKey}`;
      if (state.lastFlashedKey !== flashKey) {
        state.lastFlashedKey = flashKey;
        triggerMoveSquareFlash(lastMove.to, clsKey);
      }
    }
  } else {
    state.lastFlashedKey = null;
  }

  dom.threatLegend.classList.toggle('hidden', !state.showThreats);
  if (state.showThreats) {
    const parts = [];
    if (threatAnalysis.hangingSquares.length > 0) parts.push(`Hanging: ${threatAnalysis.hangingSquares.join(', ')}`);
    if (activeThreatArrow?.reason) parts.push(activeThreatArrow.reason);
    dom.threatDetailText.textContent = parts.join(' · ') || 'No immediate threats';

    if (!skipThreatLookup && !cachedThreat && threatAnalysis.nullMoveFen && state.engineReady) {
      const targetKey = cacheKey;
      const seq = ++state.threatLookupSeq;
      stockfishPool
        .evaluateSingle(threatAnalysis.nullMoveFen, 10, 1)
        .then((res) => {
          if (seq !== state.threatLookupSeq || getActiveViewState().cacheKey !== targetKey || !state.showThreats) return;
          if (res.bestMove && res.bestMove.length >= 4) {
            const san = uciLineToSan(threatAnalysis.nullMoveFen, [res.bestMove], 1).replace(/^\d+\.+\s*/, '');
            state.threatCache.set(targetKey, {
              orig: res.bestMove.slice(0, 2),
              dest: res.bestMove.slice(2, 4),
              reason: `Threatens ${san || res.bestMove}`,
            });
            renderCurrentPositionUI({ skipThreatLookup: true });
          }
        })
        .catch(() => {});
    }
  }
}

function renderBoardOverlay({ hangingSquares, lastMove }) {
  dom.boardOverlay.innerHTML = '';
  for (const sq of hangingSquares) {
    const pos = squareToBoardPercent(sq, state.orientation);
    const ring = document.createElement('div');
    ring.className = 'hanging-ring';
    ring.style.left = pos.left;
    ring.style.top = pos.top;
    dom.boardOverlay.appendChild(ring);
  }
  if (lastMove && lastMove.classification) {
    const pos = squareToBoardPercent(lastMove.to, state.orientation);
    const badgeWrap = document.createElement('div');
    badgeWrap.className = 'move-square-badge';
    badgeWrap.style.left = pos.left;
    badgeWrap.style.top = pos.top;
    const pill = document.createElement('span');
    pill.textContent = lastMove.classification.symbol;
    pill.style.background = lastMove.classification.color;
    badgeWrap.appendChild(pill);
    dom.boardOverlay.appendChild(badgeWrap);
  }
}

function triggerMoveSquareFlash(square, clsKey) {
  if (!dom.boardFlashLayer || !square) return;
  const pos = squareToBoardPercent(square, state.orientation);
  const flash = document.createElement('div');
  flash.className = `square-flash flash-${clsKey}`;
  flash.style.left = pos.left;
  flash.style.top = pos.top;
  flash.addEventListener('animationend', () => flash.remove(), { once: true });
  dom.boardFlashLayer.appendChild(flash);
}

function applyConfig({ persist = true, restartIfDepthChanged = false } = {}) {
  const cfg = state.config;
  dom.boardContainer.dataset.theme = cfg.theme;
  dom.boardEl.style.setProperty('--drag-scale', cfg.pickupLift.toFixed(2));
  if (cfg.airDrag === 0) dom.boardEl.style.setProperty('--drag-tilt', '0deg');
  if (!cfg.hoverHalo) dom.boardHoverSquare.classList.add('hidden');

  ground.set({
    animation: {
      enabled: cfg.slideSpeed > 0,
      duration: cfg.slideSpeed,
    },
  });

  dom.cfgDepthLabel.textContent = cfg.reviewDepth === 16 ? 'Deep (D16)' : 'Fast (D12)';
  dom.depthBtns.forEach((b) => b.classList.toggle('active', parseInt(b.dataset.depth, 10) === cfg.reviewDepth));
  dom.cfgAirDrag.value = String(cfg.airDrag);
  dom.cfgAirDragVal.textContent = cfg.airDrag === 0 ? 'Off' : `${cfg.airDrag}%`;
  dom.cfgPickupLift.value = String(Math.round(cfg.pickupLift * 100));
  dom.cfgPickupLiftVal.textContent = `${cfg.pickupLift.toFixed(2)}×`;
  dom.cfgSlideSpeed.value = String(cfg.slideSpeed);
  dom.cfgSlideSpeedVal.textContent = cfg.slideSpeed === 0 ? 'Instant' : `${cfg.slideSpeed}ms`;
  dom.cfgHoverHalo.checked = cfg.hoverHalo;
  dom.cfgMoveFlash.checked = cfg.moveFlash;
  dom.themePills.forEach((p) => p.classList.toggle('active', p.dataset.theme === cfg.theme));

  if (persist) saveConfig(cfg);
  if (restartIfDepthChanged && state.game) {
    startFullReview();
  }
}

function initBoardDragPhysics() {
  const container = dom.boardContainer;
  if (!container) return;

  let isPointerDown = false;
  let lastX = 0;
  let lastTime = 0;
  let targetAngle = 0;
  let angle = 0;
  let angularVel = 0;
  let rafId = null;

  const stopPhysics = () => {
    isPointerDown = false;
    targetAngle = 0;
    angle = 0;
    angularVel = 0;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    dom.boardEl.style.setProperty('--drag-tilt', '0deg');
    dom.boardEl.style.setProperty('--drag-scale', state.config.pickupLift.toFixed(2));
    dom.boardHoverSquare.classList.add('hidden');
  };

  const stepPhysics = () => {
    const draggingPiece = dom.boardEl.querySelector('piece.dragging');
    if (!isPointerDown && !draggingPiece) {
      stopPhysics();
      return;
    }

    const intensity = state.config.airDrag / 100;
    if (draggingPiece && intensity > 0) {
      targetAngle *= 0.80;
      const force = (targetAngle - angle) * 0.24;
      angularVel = (angularVel + force) * 0.68;
      angle += angularVel;
      if (Math.abs(angle) < 0.03 && Math.abs(targetAngle) < 0.03) {
        angle = 0;
        angularVel = 0;
      }
      dom.boardEl.style.setProperty('--drag-tilt', `${angle.toFixed(2)}deg`);
      dom.boardEl.style.setProperty('--drag-scale', state.config.pickupLift.toFixed(2));
    } else if (draggingPiece) {
      dom.boardEl.style.setProperty('--drag-tilt', '0deg');
      dom.boardEl.style.setProperty('--drag-scale', state.config.pickupLift.toFixed(2));
    } else {
      dom.boardHoverSquare.classList.add('hidden');
    }

    rafId = requestAnimationFrame(stepPhysics);
  };

  container.addEventListener('pointerdown', (e) => {
    isPointerDown = true;
    lastX = e.clientX;
    lastTime = performance.now();
    targetAngle = 0;
    angle = 0;
    angularVel = 0;
    if (!rafId) rafId = requestAnimationFrame(stepPhysics);
  });

  window.addEventListener('pointermove', (e) => {
    if (!isPointerDown) return;
    const draggingPiece = dom.boardEl.querySelector('piece.dragging');
    if (!draggingPiece) {
      dom.boardHoverSquare.classList.add('hidden');
      return;
    }

    const now = performance.now();
    const dt = Math.max(8, now - lastTime);
    const vx = ((e.clientX - lastX) / dt) * 16;
    lastX = e.clientX;
    lastTime = now;

    const intensity = state.config.airDrag / 100;
    const maxAngle = 15 * intensity;
    targetAngle = Math.max(-maxAngle, Math.min(maxAngle, vx * 0.55 * intensity));

    if (state.config.hoverHalo) {
      const rect = dom.boardEl.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const relY = e.clientY - rect.top;
      if (relX >= 0 && relX < rect.width && relY >= 0 && relY < rect.height) {
        dom.boardHoverSquare.style.left = `${Math.floor((relX / rect.width) * 8) * 12.5}%`;
        dom.boardHoverSquare.style.top = `${Math.floor((relY / rect.height) * 8) * 12.5}%`;
        dom.boardHoverSquare.classList.remove('hidden');
      } else {
        dom.boardHoverSquare.classList.add('hidden');
      }
    } else {
      dom.boardHoverSquare.classList.add('hidden');
    }
  });

  window.addEventListener('pointerup', stopPhysics);
  window.addEventListener('pointercancel', stopPhysics);
}

function renderMultiPvLines(pos) {
  const evalObj = pos.eval;
  if (!evalObj) {
    dom.pvDepth.textContent = pos.isVariation ? 'Live…' : 'Analyzing…';
    dom.pvLines.innerHTML = '<div class="pv-empty">Waiting for Stockfish…</div>';
    return;
  }
  if (evalObj.isTerminal) {
    dom.pvDepth.textContent = 'Terminal';
    dom.pvLines.innerHTML = `<div class="pv-empty">Finished (${formatEvalScore(evalObj.scoreWhite)})</div>`;
    return;
  }
  dom.pvDepth.textContent = pos.isVariation ? `Live d${evalObj.depth}` : `d${evalObj.depth}`;
  if (!evalObj.lines || evalObj.lines.length === 0) {
    dom.pvLines.innerHTML = '<div class="pv-empty">No lines available.</div>';
    return;
  }
  dom.pvLines.innerHTML = evalObj.lines
    .slice(0, 3)
    .map((line) => {
      const scoreText = formatEvalScore(line.scoreWhite);
      const isWhiteAdv = line.winPctWhite >= 50;
      const sanText = uciLineToSan(pos.fen, line.pv, 5);
      return `<div class="pv-row"><span class="pv-score ${isWhiteAdv ? 'white-adv' : 'black-adv'}">${scoreText}</span><span class="pv-moves">${escapeHtml(sanText)}</span></div>`;
    })
    .join('');
}

function renderSummaryAndPhases() {
  if (!state.game) return;
  const summary = computeGameSummary(state.game);
  if (!summary) return;

  dom.sumWhiteAcc.textContent = summary.white.accuracy !== null ? `${summary.white.accuracy.toFixed(1)}%` : '—';
  dom.sumWhitePerf.textContent = summary.white.perfElo !== null ? `${summary.white.perfElo}` : '—';
  dom.sumBlackAcc.textContent = summary.black.accuracy !== null ? `${summary.black.accuracy.toFixed(1)}%` : '—';
  dom.sumBlackPerf.textContent = summary.black.perfElo !== null ? `${summary.black.perfElo}` : '—';

  const renderBadges = (c) =>
    [
      { n: c.brilliant, sym: '!!', color: '#26c2a3' },
      { n: c.great, sym: '!', color: '#38bdf8' },
      { n: c.best, sym: '★', color: '#81b64c' },
      { n: c.inaccuracy, sym: '?!', color: '#f0c15c' },
      { n: c.mistake, sym: '?', color: '#f59e0b' },
      { n: c.blunder, sym: '??', color: '#ef4444' },
      { n: c.timeTrouble, sym: 'TT', color: '#fca5a5' },
      { n: c.rushed, sym: 'Rush', color: '#fcd34d' },
    ]
      .filter((x) => x.n > 0)
      .map((x) => `<span class="mini-stat" style="color:${x.color}">${x.sym} ${x.n}</span>`)
      .join('');

  dom.sumWhiteBadges.innerHTML = renderBadges(summary.white.counts);
  dom.sumBlackBadges.innerHTML = renderBadges(summary.black.counts);

  const totalTT = summary.white.counts.timeTrouble + summary.black.counts.timeTrouble;
  const totalRush = summary.white.counts.rushed + summary.black.counts.rushed;
  dom.panicSummaryInline.textContent = state.game.meta.hasClocks ? `${totalTT} TT · ${totalRush} Rush` : 'No clocks';

  const statusLabels = { solid: 'Solid', shaky: 'Shaky', collapsed: 'Collapsed', pending: 'Pending', unreached: '—' };
  for (const p of summary.phases) {
    const card = dom.phaseGrid.querySelector(`.phase-card[data-phase="${p.key}"]`);
    if (!card) continue;
    const badge = card.querySelector('.phase-status-badge');
    badge.className = `phase-status-badge ${p.status}`;
    badge.textContent = statusLabels[p.status] || p.status;
    card.querySelector('.phase-range').textContent = p.moveRange;
    card.querySelector('.phase-acc').textContent = p.accuracy !== null ? `${p.accuracy.toFixed(0)}%` : '—';
    card.querySelector('.phase-blunders').textContent = p.status === 'unreached' ? '—' : `${p.blunders}`;
    card.querySelector('.phase-split').textContent =
      p.status === 'unreached'
        ? '—'
        : `W ${p.whiteAccuracy !== null ? `${p.whiteAccuracy.toFixed(0)}%` : '—'} · B ${p.blackAccuracy !== null ? `${p.blackAccuracy.toFixed(0)}%` : '—'}`;
  }
}

function renderMoveList() {
  if (!state.game || state.game.moves.length === 0) {
    dom.moveList.innerHTML = '<div class="move-list-empty">No game loaded yet.</div>';
    return;
  }
  const prevScrollTop = dom.moveList.scrollTop;
  const moves = state.game.moves;
  const frag = document.createDocumentFragment();

  for (let i = 0; i < moves.length; i += 2) {
    const wMove = moves[i];
    const bMove = moves[i + 1] || null;
    const row = document.createElement('div');
    row.className = 'move-row';
    const num = document.createElement('div');
    num.className = 'move-num';
    num.textContent = `${wMove.fullMove}.`;
    row.appendChild(num);
    row.appendChild(createMoveCell(wMove));
    row.appendChild(bMove ? createMoveCell(bMove) : document.createElement('div'));
    frag.appendChild(row);
  }

  dom.moveList.innerHTML = '';
  dom.moveList.appendChild(frag);
  dom.moveList.scrollTop = prevScrollTop;
}

function createMoveCell(move) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `move-cell${state.currentPly === move.ply ? ' active' : ''}`;
  btn.dataset.ply = String(move.ply);

  const left = document.createElement('span');
  left.className = 'move-cell-left';
  const san = document.createElement('span');
  san.className = 'move-san';
  san.textContent = move.san;
  left.appendChild(san);

  if (move.classification) {
    const chip = document.createElement('span');
    chip.className = 'cls-chip';
    chip.textContent = move.classification.symbol;
    chip.style.color = move.classification.color;
    chip.style.background = move.classification.bg;
    left.appendChild(chip);
  }

  const right = document.createElement('span');
  right.className = 'move-cell-right';
  if (move.panicTag === 'time-trouble') {
    const p = document.createElement('span');
    p.className = 'panic-pill time-trouble';
    p.textContent = 'TT';
    right.appendChild(p);
  } else if (move.panicTag === 'rushed') {
    const p = document.createElement('span');
    p.className = 'panic-pill rushed';
    p.textContent = 'Rush';
    right.appendChild(p);
  }

  if (move.clockSec !== null) {
    const clk = document.createElement('span');
    clk.className = `clk-badge${move.clockSec < 15 ? ' low' : ''}`;
    clk.textContent = formatClock(move.clockSec);
    right.appendChild(clk);
  }

  btn.appendChild(left);
  btn.appendChild(right);
  btn.addEventListener('click', () => jumpToPly(move.ply));
  return btn;
}

function scrollChildIntoContainerOnly(container, child) {
  if (!container || !child) return;
  const cRect = container.getBoundingClientRect();
  const elRect = child.getBoundingClientRect();
  if (elRect.top < cRect.top) container.scrollTop -= cRect.top - elRect.top + 6;
  else if (elRect.bottom > cRect.bottom) container.scrollTop += elRect.bottom - cRect.bottom + 6;
}

function highlightActiveMoveInList(ply) {
  const prev = dom.moveList.querySelector('.move-cell.active');
  if (prev) prev.classList.remove('active');
  if (ply > 0) {
    const next = dom.moveList.querySelector(`.move-cell[data-ply="${ply}"]`);
    if (next) {
      next.classList.add('active');
      scrollChildIntoContainerOnly(dom.moveList, next);
    }
  }
}

function setTab(tabName) {
  state.activeTab = tabName;
  dom.tabButtons.forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  dom.tabPanels.forEach((panel) => {
    panel.classList.toggle('active', panel.dataset.panel === tabName);
  });
}

function setPlatform(platform) {
  state.platform = platform;
  dom.platformBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.platform === platform));
  if (platform === 'pgn') {
    dom.usernameForm.classList.add('hidden');
    dom.pgnForm.classList.remove('hidden');
    dom.importedGamesList.classList.add('hidden');
  } else {
    dom.pgnForm.classList.add('hidden');
    dom.usernameForm.classList.remove('hidden');
    dom.usernameInput.placeholder =
      platform === 'chesscom' ? 'Chess.com username (e.g. hikaru)' : 'Lichess username (e.g. DrNykterstein)';
  }
  hideImportStatus();
}

function showImportStatus(msg, isError = false) {
  dom.importStatus.textContent = msg;
  dom.importStatus.className = `import-status${isError ? ' error' : ''}`;
}
function hideImportStatus() {
  dom.importStatus.className = 'import-status hidden';
}

function renderImportedGames(games) {
  dom.importedGamesList.innerHTML = '';
  dom.importedGamesList.classList.remove('hidden');
  for (const g of games) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'game-item';
    const wElo = g.whiteElo ? ` (${g.whiteElo})` : '';
    const bElo = g.blackElo ? ` (${g.blackElo})` : '';
    const subParts = [g.timeControl, g.date, g.opening].filter(Boolean);
    btn.innerHTML = `
      <div class="game-item-main">
        <div class="game-players">${escapeHtml(g.white)}${wElo} vs ${escapeHtml(g.black)}${bElo}</div>
        <div class="game-sub">${escapeHtml(subParts.join(' · '))}</div>
      </div>
      <span class="outcome-pill ${g.userOutcome}">${escapeHtml(g.result)}</span>
    `;
    btn.addEventListener('click', () => loadPgnGame(g.pgn));
    dom.importedGamesList.appendChild(btn);
  }
}

function stopAutoplay() {
  if (state.autoplayTimer) {
    clearInterval(state.autoplayTimer);
    state.autoplayTimer = null;
    dom.btnPlay.textContent = '▶';
  }
}

function toggleAutoplay() {
  if (!state.game) return;
  if (state.variation) exitVariation();
  if (state.autoplayTimer) {
    stopAutoplay();
    return;
  }
  if (state.currentPly >= state.game.moves.length) jumpToPly(0);
  dom.btnPlay.textContent = '⏸';
  state.autoplayTimer = setInterval(() => {
    if (!state.game || state.currentPly >= state.game.moves.length) {
      stopAutoplay();
      return;
    }
    jumpToPly(state.currentPly + 1);
  }, 750);
}

function openSettingsSheet() {
  dom.settingsBackdrop.classList.remove('hidden');
  dom.settingsBackdrop.setAttribute('aria-hidden', 'false');
}

function closeSettingsSheet() {
  dom.settingsBackdrop.classList.add('hidden');
  dom.settingsBackdrop.setAttribute('aria-hidden', 'true');
}

function maybeShowIosInstallBanner() {
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  const dismissed = localStorage.getItem('chesspulse_a2hs_dismissed') === '1';
  if (isIos && !isStandalone && !dismissed) {
    dom.a2hsBanner.classList.remove('hidden');
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* Events */
dom.tabButtons.forEach((btn) => btn.addEventListener('click', () => setTab(btn.dataset.tab)));
dom.platformBtns.forEach((btn) => btn.addEventListener('click', () => setPlatform(btn.dataset.platform)));

dom.usernameForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = dom.usernameInput.value.trim();
  if (!username) {
    showImportStatus('Enter a username first.', true);
    return;
  }
  dom.btnFetchGames.disabled = true;
  dom.importedGamesList.classList.add('hidden');
  showImportStatus(`Fetching games for ${username}…`);
  try {
    const games = state.platform === 'chesscom' ? await fetchChessComGames(username) : await fetchLichessGames(username);
    showImportStatus(`Found ${games.length} recent games. Tap one to analyze.`);
    renderImportedGames(games);
  } catch (err) {
    showImportStatus(err.message || 'Failed to fetch games.', true);
  } finally {
    dom.btnFetchGames.disabled = false;
  }
});

dom.pgnForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const pgn = dom.pgnInput.value.trim();
  if (!pgn) {
    showImportStatus('Paste a PGN first.', true);
    return;
  }
  hideImportStatus();
  loadPgnGame(pgn);
});

dom.btnLoadSample.addEventListener('click', () => {
  hideImportStatus();
  dom.pgnInput.value = SAMPLE_PGN;
  loadPgnGame(SAMPLE_PGN);
});

dom.toggleBestMove.addEventListener('change', () => {
  state.showBestMove = dom.toggleBestMove.checked;
  renderCurrentPositionUI({ skipThreatLookup: true });
});

dom.toggleThreats.addEventListener('change', () => {
  state.showThreats = dom.toggleThreats.checked;
  renderCurrentPositionUI({ skipThreatLookup: false });
});

dom.btnFlip.addEventListener('click', () => {
  state.orientation = state.orientation === 'white' ? 'black' : 'white';
  updatePlayerHeaders();
  renderCurrentPositionUI({ skipThreatLookup: true });
});

dom.btnFirst.addEventListener('click', () => { stopAutoplay(); jumpToPly(0); });
dom.btnPrev.addEventListener('click', stepBackward);
dom.btnPlay.addEventListener('click', toggleAutoplay);
dom.btnNext.addEventListener('click', stepForward);
dom.btnLast.addEventListener('click', () => { stopAutoplay(); if (state.game) jumpToPly(state.game.moves.length); });
dom.btnExitVariation.addEventListener('click', () => exitVariation());

dom.btnOpenSettings.addEventListener('click', openSettingsSheet);
dom.btnCloseSettings.addEventListener('click', closeSettingsSheet);
dom.settingsBackdrop.addEventListener('click', (e) => {
  if (e.target === dom.settingsBackdrop) closeSettingsSheet();
});

dom.depthBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const nextDepth = parseInt(btn.dataset.depth, 10);
    if (state.config.reviewDepth !== nextDepth) {
      state.config.reviewDepth = nextDepth;
      applyConfig({ restartIfDepthChanged: true });
    }
  });
});

dom.cfgAirDrag.addEventListener('input', () => {
  state.config.airDrag = parseInt(dom.cfgAirDrag.value, 10);
  applyConfig();
});
dom.cfgPickupLift.addEventListener('input', () => {
  state.config.pickupLift = parseInt(dom.cfgPickupLift.value, 10) / 100;
  applyConfig();
});
dom.cfgSlideSpeed.addEventListener('input', () => {
  state.config.slideSpeed = parseInt(dom.cfgSlideSpeed.value, 10);
  applyConfig();
});
dom.cfgHoverHalo.addEventListener('change', () => {
  state.config.hoverHalo = dom.cfgHoverHalo.checked;
  applyConfig();
});
dom.cfgMoveFlash.addEventListener('change', () => {
  state.config.moveFlash = dom.cfgMoveFlash.checked;
  applyConfig();
});
dom.themePills.forEach((pill) => {
  pill.addEventListener('click', () => {
    state.config.theme = pill.dataset.theme;
    applyConfig();
  });
});
dom.btnConfigReset.addEventListener('click', () => {
  const depthChanged = state.config.reviewDepth !== DEFAULT_CONFIG.reviewDepth;
  state.config = { ...DEFAULT_CONFIG };
  applyConfig({ restartIfDepthChanged: depthChanged });
});

dom.btnDismissA2hs.addEventListener('click', () => {
  dom.a2hsBanner.classList.add('hidden');
  try { localStorage.setItem('chesspulse_a2hs_dismissed', '1'); } catch {}
});

// Keyboard support (for iPad / external iPhone keyboards too)
document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); stepBackward(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); stepForward(); }
  else if (e.key === 'Escape') {
    if (!dom.settingsBackdrop.classList.contains('hidden')) closeSettingsSheet();
    else if (state.variation) exitVariation();
  }
});

// Boot
applyConfig({ persist: false });
initBoardDragPhysics();
maybeShowIosInstallBanner();
registerServiceWorker();
stockfishPool.init();
loadPgnGame(SAMPLE_PGN);
