/**
 * Chess Match Analysis Engine
 * - PGN + [%clk H:MM:SS(.d)] parser
 * - Move classification (Brilliant !!, Great !, Best, Good, Inaccuracy ?!, Mistake ?, Blunder ??)
 * - Time-management & Panic detector (Time Trouble / Rushed)
 * - Accuracy & Estimated Performance Elo
 * - Phase-by-Phase breakdown (Opening, Middlegame, Endgame)
 */

import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1/+esm';
import { scoreToWinPct } from './stockfish-pool.js';

export const PIECE_VALUES = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export const CLASSIFICATIONS = {
  brilliant: {
    key: 'brilliant',
    label: 'Brilliant',
    symbol: '!!',
    color: '#26c2a3',
    bg: 'rgba(38, 194, 163, 0.16)',
  },
  great: {
    key: 'great',
    label: 'Great',
    symbol: '!',
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.16)',
  },
  best: {
    key: 'best',
    label: 'Best',
    symbol: '★',
    color: '#81b64c',
    bg: 'rgba(129, 182, 76, 0.16)',
  },
  good: {
    key: 'good',
    label: 'Good',
    symbol: '✓',
    color: '#a3be8c',
    bg: 'rgba(163, 190, 140, 0.14)',
  },
  inaccuracy: {
    key: 'inaccuracy',
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#f0c15c',
    bg: 'rgba(240, 193, 92, 0.18)',
  },
  mistake: {
    key: 'mistake',
    label: 'Mistake',
    symbol: '?',
    color: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.18)',
  },
  blunder: {
    key: 'blunder',
    label: 'Blunder',
    symbol: '??',
    color: '#ef4444',
    bg: 'rgba(239, 68, 68, 0.2)',
  },
};

/**
 * Parse [%clk H:MM:SS] or [%clk H:MM:SS.d] string to seconds.
 */
export function parseClockComment(comment) {
  if (!comment) return null;
  const match = comment.match(/\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/i);
  if (!match) return null;
  const hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const seconds = parseFloat(match[3]);
  return hours * 3600 + minutes * 60 + seconds;
}

export function formatClock(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '';
  const clamped = Math.max(0, seconds);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  if (clamped < 20) {
    const tenths = Math.floor((clamped - Math.floor(clamped)) * 10);
    return `${m}:${String(s).padStart(2, '0')}.${tenths}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '—';
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

/**
 * Parse PGN [TimeControl "..."] header into { base, increment } in seconds.
 */
export function parseTimeControl(tc) {
  if (!tc || tc === '-' || tc === '?') return { base: null, increment: 0, label: 'Unknown' };
  const clean = tc.trim();
  const plusMatch = clean.match(/^(\d+)\+(\d+)$/);
  if (plusMatch) {
    const base = parseInt(plusMatch[1], 10);
    const inc = parseInt(plusMatch[2], 10);
    return {
      base,
      increment: inc,
      label: `${Math.round(base / 60)}+${inc}`,
    };
  }
  const plainMatch = clean.match(/^(\d+)$/);
  if (plainMatch) {
    const base = parseInt(plainMatch[1], 10);
    return {
      base,
      increment: 0,
      label: `${Math.round(base / 60)}+0`,
    };
  }
  return { base: null, increment: 0, label: clean };
}

/**
 * Extract ordered per-move comments directly from PGN movetext
 * (safe even when a position/FEN repeats multiple times in a game).
 */
function extractOrderedComments(pgn) {
  // Strip header lines
  const body = pgn.replace(/^\[[^\]]*\]\s*$/gm, '').trim();
  const commentsByMoveIndex = [];

  let i = 0;
  const len = body.length;
  let parenDepth = 0;
  let moveIdx = -1;

  while (i < len) {
    const ch = body[i];

    // Skip whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Handle recursive variations (...)
    if (ch === '(') {
      parenDepth++;
      i++;
      continue;
    }
    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      i++;
      continue;
    }

    // Handle brace comments { ... }
    if (ch === '{') {
      const start = i + 1;
      let end = body.indexOf('}', start);
      if (end === -1) end = len;
      if (parenDepth === 0 && moveIdx >= 0) {
        const text = body.slice(start, end);
        commentsByMoveIndex[moveIdx] = commentsByMoveIndex[moveIdx]
          ? `${commentsByMoveIndex[moveIdx]} ${text}`
          : text;
      }
      i = end + 1;
      continue;
    }

    // Handle semicolon line comments
    if (ch === ';') {
      const nl = body.indexOf('\n', i);
      i = nl === -1 ? len : nl + 1;
      continue;
    }

    // Read token
    let j = i;
    while (j < len && !/[\s(){};]/.test(body[j])) {
      j++;
    }
    const token = body.slice(i, j);
    i = j;

    if (parenDepth > 0) continue;

    // Ignore move numbers (e.g. "1.", "1...", "12."), NAGs ("$1"), and result markers
    if (
      /^\d+\.+$/.test(token) ||
      /^\$\d+$/.test(token) ||
      token === '1-0' ||
      token === '0-1' ||
      token === '1/2-1/2' ||
      token === '*'
    ) {
      continue;
    }

    // Strip embedded move number prefix like "1.e4" or "12...Nf6"
    const sanCandidate = token.replace(/^\d+\.+/, '');
    if (sanCandidate.length > 0) {
      moveIdx += 1;
      commentsByMoveIndex[moveIdx] = commentsByMoveIndex[moveIdx] || '';
    }
  }

  return commentsByMoveIndex;
}

/**
 * Compute material counts from a chess.js instance.
 */
function inspectBoardMaterial(chess) {
  const board = chess.board();
  let nonPawnMaterial = 0;
  let whiteMaterial = 0;
  let blackMaterial = 0;
  let whiteQueens = 0;
  let blackQueens = 0;
  let centralPawns = 0; // pawns on d/e files

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      const val = PIECE_VALUES[sq.type] || 0;
      if (sq.color === 'w') whiteMaterial += val;
      else blackMaterial += val;
      if (sq.type !== 'p' && sq.type !== 'k') {
        nonPawnMaterial += val;
      }
      if (sq.type === 'q') {
        if (sq.color === 'w') whiteQueens++;
        else blackQueens++;
      }
      if (sq.type === 'p' && (c === 3 || c === 4)) {
        centralPawns++;
      }
    }
  }

  return {
    nonPawnMaterial,
    whiteMaterial,
    blackMaterial,
    whiteQueens,
    blackQueens,
    centralPawns,
  };
}

/**
 * Parse a PGN into structured game data with positions, clocks, time spent, and phases.
 */
export function parseGamePgn(rawPgn) {
  const pgn = (rawPgn || '').trim();
  if (!pgn) {
    throw new Error('PGN is empty.');
  }

  const loader = new Chess();
  loader.loadPgn(pgn);

  const headers = loader.header();
  const verboseMoves = loader.history({ verbose: true });
  if (verboseMoves.length === 0) {
    throw new Error('No legal moves found in this PGN.');
  }

  const orderedComments = extractOrderedComments(pgn);
  const timeControl = parseTimeControl(headers.TimeControl);

  const replay = new Chess();
  if (headers.FEN) {
    replay.load(headers.FEN);
  }

  const startMaterial = inspectBoardMaterial(replay);
  const positions = [
    {
      ply: 0,
      fen: replay.fen(),
      turn: replay.turn(),
      material: startMaterial,
      terminalEval: null,
      eval: null,
    },
  ];

  const moves = [];
  let prevWhiteClock = timeControl.base;
  let prevBlackClock = timeControl.base;
  let hasClocks = false;

  let openingEnded = false;
  let endgameStarted = startMaterial.nonPawnMaterial <= 26;
  let centralBreaksCount = 0;

  for (let i = 0; i < verboseMoves.length; i++) {
    const vm = verboseMoves[i];
    const ply = i + 1;
    const fullMove = Math.ceil(ply / 2);
    const prevMat = positions[positions.length - 1].material;

    const applied = replay.move({
      from: vm.from,
      to: vm.to,
      promotion: vm.promotion,
    });

    const fenAfter = replay.fen();
    const matAfter = inspectBoardMaterial(replay);

    // Determine terminal evaluation if game position has no legal moves
    let terminalEval = null;
    if (replay.isCheckmate()) {
      // Side to move is checkmated -> side that just moved won
      const winnerIsWhite = applied.color === 'w';
      const scoreWhite = { type: 'mate', value: winnerIsWhite ? 0 : -0 };
      terminalEval = {
        scoreWhite: { type: 'mate', value: winnerIsWhite ? 1 : -1 },
        winPctWhite: winnerIsWhite ? 100 : 0,
        isCheckmate: true,
      };
      void scoreWhite;
    } else if (replay.isStalemate() || replay.isInsufficientMaterial()) {
      terminalEval = {
        scoreWhite: { type: 'cp', value: 0 },
        winPctWhite: 50,
        isDraw: true,
      };
    }

    // Parse clock and time spent
    const comment = orderedComments[i] || '';
    const clockSec = parseClockComment(comment);
    let timeSpent = null;

    if (clockSec !== null) {
      hasClocks = true;
      if (applied.color === 'w') {
        if (prevWhiteClock !== null) {
          // On White's first move, Lichess/Chess.com typically start the clock at base without adding increment
          const inc = ply === 1 ? 0 : timeControl.increment;
          timeSpent = Math.max(0, prevWhiteClock - clockSec + inc);
        } else {
          timeSpent = 0;
        }
        prevWhiteClock = clockSec;
      } else {
        if (prevBlackClock !== null) {
          const inc = ply === 2 ? 0 : timeControl.increment;
          timeSpent = Math.max(0, prevBlackClock - clockSec + inc);
        } else {
          timeSpent = 0;
        }
        prevBlackClock = clockSec;
      }
    }

    // Phase detection:
    // - Endgame: once total non-pawn material drops to <= 26 points
    // - Opening: first 10 full moves OR until queens trade OR major central breaks
    // - Middlegame: everything between
    if (!endgameStarted && matAfter.nonPawnMaterial <= 26) {
      endgameStarted = true;
    }

    const isCentralSquare = ['d4', 'd5', 'e4', 'e5'].includes(applied.to);
    if (applied.captured && isCentralSquare) {
      centralBreaksCount += 1;
    }

    const queensTraded = matAfter.whiteQueens === 0 && matAfter.blackQueens === 0;
    const majorCentralBreak =
      fullMove >= 5 && (centralBreaksCount >= 2 || (isCentralSquare && matAfter.centralPawns <= 2));

    let phase;
    if (endgameStarted) {
      phase = 'endgame';
    } else if (!openingEnded && fullMove <= 10 && !queensTraded && !majorCentralBreak) {
      phase = 'opening';
    } else {
      openingEnded = true;
      phase = 'middlegame';
    }

    positions.push({
      ply,
      fen: fenAfter,
      turn: replay.turn(),
      material: matAfter,
      terminalEval,
      eval: null,
    });

    const uci = `${applied.from}${applied.to}${applied.promotion || ''}`;
    const materialDeltaForMover =
      applied.color === 'w'
        ? matAfter.whiteMaterial - matAfter.blackMaterial - (prevMat.whiteMaterial - prevMat.blackMaterial)
        : matAfter.blackMaterial - matAfter.whiteMaterial - (prevMat.blackMaterial - prevMat.whiteMaterial);

    moves.push({
      ply,
      fullMove,
      color: applied.color,
      san: applied.san,
      uci,
      from: applied.from,
      to: applied.to,
      piece: applied.piece,
      captured: applied.captured || null,
      promotion: applied.promotion || null,
      isCheck: applied.san.includes('+') || applied.san.includes('#'),
      isCheckmate: applied.san.includes('#'),
      fenBefore: positions[ply - 1].fen,
      fenAfter,
      clockSec,
      timeSpent,
      phase,
      materialDeltaForMover,
      // Populated live by Stockfish review:
      evalBefore: null,
      evalAfter: null,
      winPctLoss: null,
      accuracy: null,
      classification: null,
      panicTag: null, // 'time-trouble' | 'rushed' | null
      bestMoveBefore: null,
    });
  }

  const parseElo = (val) => {
    const n = parseInt(val, 10);
    return Number.isFinite(n) && n >= 100 && n <= 3500 ? n : 1500;
  };

  const hasWhiteElo = Number.isFinite(parseInt(headers.WhiteElo, 10));
  const hasBlackElo = Number.isFinite(parseInt(headers.BlackElo, 10));

  return {
    pgn,
    headers,
    meta: {
      white: headers.White || 'White',
      black: headers.Black || 'Black',
      whiteElo: parseElo(headers.WhiteElo),
      blackElo: parseElo(headers.BlackElo),
      whiteRated: hasWhiteElo,
      blackRated: hasBlackElo,
      result: headers.Result || '*',
      date: headers.UTCDate || headers.Date || '',
      opening: headers.Opening || extractOpeningFromEcoUrl(headers.ECOUrl) || headers.ECO || '',
      event: headers.Event || 'Chess Match',
      timeControl,
      hasClocks,
    },
    positions,
    moves,
  };
}

function extractOpeningFromEcoUrl(url) {
  if (!url) return '';
  try {
    const slug = url.split('/').pop() || '';
    return decodeURIComponent(slug).replace(/-/g, ' ').trim();
  } catch {
    return '';
  }
}

/**
 * Compute per-move accuracy from Win% loss (standard Lichess Win%-loss curve).
 */
export function winPctLossToAccuracy(winPctLoss) {
  const loss = Math.max(0, winPctLoss);
  const acc = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

/**
 * Heuristic check for whether a move sacrifices material onto an attacked square
 * (used to distinguish Brilliant !! moves).
 */
function isTacticalSacrifice(move) {
  if (move.piece === 'k' || move.piece === 'p') return false;

  try {
    const chessAfter = new Chess(move.fenAfter);
    const opponent = move.color === 'w' ? 'b' : 'w';
    const movedVal = PIECE_VALUES[move.piece] || 0;
    const capturedVal = move.captured ? PIECE_VALUES[move.captured] || 0 : 0;

    // Did the mover leave the moved piece (or a higher-value piece) capturable by the opponent?
    const oppMoves = chessAfter.moves({ verbose: true });
    const capturesOnDest = oppMoves.filter((m) => m.to === move.to && m.captured);

    if (capturesOnDest.length > 0 && movedVal > capturedVal) {
      // Check if piece is undefended or attacked by a lesser piece
      const minAttackerVal = Math.min(...capturesOnDest.map((m) => PIECE_VALUES[m.piece] || 9));
      if (minAttackerVal < movedVal) return true;
      // Or if moved piece was moved onto an attacked square with net sacrifice (e.g. Q/R/B/N sac)
      const defenders = chessAfter.attackers ? chessAfter.attackers(move.to, move.color).length : 0;
      if (defenders === 0 && movedVal >= 3) return true;
      // Even if defended, a Queen or Rook sacrifice onto an enemy pawn/minor-piece capture
      if (movedVal >= 5 && minAttackerVal <= 3) return true;
    }

    // Or did the mover intentionally leave another piece (>=3 pts) hanging to launch an attack?
    if (move.materialDeltaForMover <= -2) return true;

    const hangingFriendly = oppMoves.some((m) => {
      if (!m.captured || m.to === move.to) return false;
      const capVal = PIECE_VALUES[m.captured] || 0;
      const attVal = PIECE_VALUES[m.piece] || 9;
      return capVal >= 3 && attVal < capVal;
    });
    if (hangingFriendly && movedVal >= 3) return true;
  } catch {
    return false;
  }

  return false;
}

/**
 * Classify a single move once both evalBefore (ply - 1) and evalAfter (ply) are available.
 */
export function classifyMove(move, evalBefore, evalAfter) {
  if (!evalBefore || !evalAfter) return null;

  const isWhite = move.color === 'w';
  const moverWinBefore = isWhite ? evalBefore.winPctWhite : 100 - evalBefore.winPctWhite;
  const moverWinAfter = isWhite ? evalAfter.winPctWhite : 100 - evalAfter.winPctWhite;

  const rawLoss = moverWinBefore - moverWinAfter;
  const winPctLoss = Math.max(0, rawLoss);

  const bestMoveUci = evalBefore.bestMove || evalBefore.lines?.[0]?.move || null;
  const playedBestMove = bestMoveUci && move.uci === bestMoveUci;

  // Gap between MultiPV #1 and MultiPV #2 (in mover's Win%)
  let topTwoGap = 0;
  if (evalBefore.lines && evalBefore.lines.length >= 2) {
    const pv1Win = isWhite ? evalBefore.lines[0].winPctWhite : 100 - evalBefore.lines[0].winPctWhite;
    const pv2Win = isWhite ? evalBefore.lines[1].winPctWhite : 100 - evalBefore.lines[1].winPctWhite;
    topTwoGap = Math.max(0, pv1Win - pv2Win);
  }

  const accuracy = playedBestMove && winPctLoss < 2.5 ? 100 : winPctLossToAccuracy(winPctLoss);

  let clsKey;

  if (move.isCheckmate) {
    clsKey = 'best';
  } else if (
    (playedBestMove || winPctLoss <= 2.0) &&
    moverWinBefore < 88 &&
    moverWinAfter >= 45 &&
    isTacticalSacrifice(move) &&
    (topTwoGap >= 6 || move.materialDeltaForMover <= -2)
  ) {
    clsKey = 'brilliant';
  } else if (
    (playedBestMove || winPctLoss <= 1.5) &&
    topTwoGap >= 11 &&
    moverWinBefore >= 20 &&
    moverWinBefore <= 88
  ) {
    clsKey = 'great';
  } else if (playedBestMove || winPctLoss <= 1.5) {
    clsKey = 'best';
  } else if (winPctLoss <= 5.0) {
    clsKey = 'good';
  } else if (winPctLoss <= 10.0) {
    clsKey = 'inaccuracy';
  } else if (winPctLoss <= 20.0) {
    clsKey = 'mistake';
  } else {
    clsKey = 'blunder';
  }

  // Panic detector: applies to mistakes and blunders
  let panicTag = null;
  if (clsKey === 'mistake' || clsKey === 'blunder') {
    if (move.clockSec !== null && move.clockSec < 15) {
      panicTag = 'time-trouble';
    } else if (
      move.timeSpent !== null &&
      move.timeSpent < 3 &&
      move.clockSec !== null &&
      move.clockSec > 60
    ) {
      panicTag = 'rushed';
    }
  }

  move.evalBefore = evalBefore;
  move.evalAfter = evalAfter;
  move.winPctLoss = winPctLoss;
  move.accuracy = accuracy;
  move.classification = CLASSIFICATIONS[clsKey];
  move.panicTag = panicTag;
  move.bestMoveBefore = bestMoveUci;

  return move;
}

/**
 * Aggregate accuracy for a list of classified moves using a balanced arithmetic/harmonic mean.
 */
function aggregateAccuracy(classifiedMoves) {
  if (!classifiedMoves.length) return null;
  const vals = classifiedMoves.map((m) => m.accuracy);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  // Slightly weight sharp drops via RMS-complement so blunders are felt accurately
  const harmonicDenom = vals.reduce((acc, v) => acc + 1 / Math.max(v, 5), 0);
  const harmonic = vals.length / harmonicDenom;
  const blended = 0.65 * mean + 0.35 * harmonic;
  return Math.max(0, Math.min(100, blended));
}

/**
 * Estimate Performance Elo combining Win%-based Accuracy with PGN WhiteElo / BlackElo headers.
 */
function computePerformanceElo(accuracy, playerElo, opponentElo, outcomeScore) {
  if (accuracy === null) return null;

  // Map accuracy (0-100) onto an expected rating anchor curve:
  // ~55% -> 850, ~70% -> 1400, ~80% -> 1800, ~88% -> 2150, ~95% -> 2550, ~99% -> 2800
  const accuracyRating = 400 + 2450 * Math.pow(Math.max(0, Math.min(100, accuracy)) / 100, 1.55);

  // Combine with game rating context (header Elos, defaulting to 1500)
  const gameContextElo = 0.45 * playerElo + 0.55 * opponentElo;
  const resultAdjustment = outcomeScore === 1 ? 65 : outcomeScore === 0 ? -65 : 0;

  // Blend 65% pure accuracy performance + 35% rating context + modest outcome nudge
  const rawEstimate = 0.65 * accuracyRating + 0.35 * gameContextElo + resultAdjustment;

  // Round to nearest 25 Elo and clamp to realistic range [400, 3200]
  return Math.round(Math.max(400, Math.min(3200, rawEstimate)) / 25) * 25;
}

/**
 * Compute full game summary stats: player accuracies, Performance Elo, move counts,
 * panic totals, and Opening/Middlegame/Endgame phase breakdown.
 */
export function computeGameSummary(game) {
  if (!game) return null;

  const classified = game.moves.filter((m) => m.classification);
  const whiteMoves = classified.filter((m) => m.color === 'w');
  const blackMoves = classified.filter((m) => m.color === 'b');

  const whiteAcc = aggregateAccuracy(whiteMoves);
  const blackAcc = aggregateAccuracy(blackMoves);

  const result = game.meta.result;
  const whiteOutcome = result === '1-0' ? 1 : result === '0-1' ? 0 : 0.5;
  const blackOutcome = result === '0-1' ? 1 : result === '1-0' ? 0 : 0.5;

  const whitePerfElo = computePerformanceElo(
    whiteAcc,
    game.meta.whiteElo,
    game.meta.blackElo,
    whiteOutcome
  );
  const blackPerfElo = computePerformanceElo(
    blackAcc,
    game.meta.blackElo,
    game.meta.whiteElo,
    blackOutcome
  );

  const countClasses = (list) => {
    const counts = {
      brilliant: 0,
      great: 0,
      best: 0,
      good: 0,
      inaccuracy: 0,
      mistake: 0,
      blunder: 0,
      timeTrouble: 0,
      rushed: 0,
    };
    for (const m of list) {
      if (m.classification) counts[m.classification.key]++;
      if (m.panicTag === 'time-trouble') counts.timeTrouble++;
      if (m.panicTag === 'rushed') counts.rushed++;
    }
    return counts;
  };

  // Phase-by-phase breakdown
  const phaseKeys = ['opening', 'middlegame', 'endgame'];
  const phaseTitles = {
    opening: 'Opening',
    middlegame: 'Middlegame',
    endgame: 'Endgame',
  };

  const phases = phaseKeys.map((key) => {
    const allInPhase = game.moves.filter((m) => m.phase === key);
    const analyzedInPhase = allInPhase.filter((m) => m.classification);
    const wInPhase = analyzedInPhase.filter((m) => m.color === 'w');
    const bInPhase = analyzedInPhase.filter((m) => m.color === 'b');

    const accAll = aggregateAccuracy(analyzedInPhase);
    const accWhite = aggregateAccuracy(wInPhase);
    const accBlack = aggregateAccuracy(bInPhase);

    const blundersAll = analyzedInPhase.filter((m) => m.classification.key === 'blunder').length;
    const blundersWhite = wInPhase.filter((m) => m.classification.key === 'blunder').length;
    const blundersBlack = bInPhase.filter((m) => m.classification.key === 'blunder').length;

    let status = 'pending';
    if (allInPhase.length === 0) {
      status = 'unreached';
    } else if (accAll !== null) {
      if (accAll >= 80 && blundersAll === 0) {
        status = 'solid';
      } else if (accAll >= 65 && blundersAll <= 1) {
        status = 'shaky';
      } else {
        status = 'collapsed';
      }
    }

    const startMove = allInPhase.length ? allInPhase[0].fullMove : null;
    const endMove = allInPhase.length ? allInPhase[allInPhase.length - 1].fullMove : null;

    return {
      key,
      title: phaseTitles[key],
      moveCount: allInPhase.length,
      analyzedCount: analyzedInPhase.length,
      moveRange: startMove ? `Moves ${startMove}${endMove > startMove ? `–${endMove}` : ''}` : 'Not reached',
      accuracy: accAll,
      whiteAccuracy: accWhite,
      blackAccuracy: accBlack,
      blunders: blundersAll,
      whiteBlunders: blundersWhite,
      blackBlunders: blundersBlack,
      status,
    };
  });

  const reviewedMoves = classified.length;
  const totalMoves = game.moves.length;

  return {
    reviewedMoves,
    totalMoves,
    white: {
      accuracy: whiteAcc,
      perfElo: whitePerfElo,
      counts: countClasses(whiteMoves),
    },
    black: {
      accuracy: blackAcc,
      perfElo: blackPerfElo,
      counts: countClasses(blackMoves),
    },
    phases,
  };
}

/**
 * Convert a UCI move string (e.g. "e2e4", "e7e8q") into SAN for display in PV lines.
 */
export function uciLineToSan(fen, uciMoves, maxPlies = 5) {
  if (!fen || !uciMoves || !uciMoves.length) return '';
  try {
    const chess = new Chess(fen);
    const out = [];
    const limit = Math.min(uciMoves.length, maxPlies);
    for (let i = 0; i < limit; i++) {
      const uci = uciMoves[i];
      if (!uci || uci.length < 4) break;
      const moveNum = chess.moveNumber();
      const turn = chess.turn();
      const res = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      if (!res) break;
      if (turn === 'w') {
        out.push(`${moveNum}. ${res.san}`);
      } else if (i === 0) {
        out.push(`${moveNum}... ${res.san}`);
      } else {
        out.push(res.san);
      }
    }
    return out.join(' ');
  } catch {
    return uciMoves.slice(0, maxPlies).join(' ');
  }
}
