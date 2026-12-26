/**
 * Threat & Hanging-Piece Detector
 * - Identifies undefended/hanging pieces on the current position
 * - Finds the opponent's immediate threat (check, hanging capture, or null-move Stockfish threat)
 * - Generates Chessground autoShapes (dashed red threat arrow + green best-move arrow)
 */

import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1/+esm';
import { PIECE_VALUES } from './analysis.js';

const FILES = 'abcdefgh';

function coordsToSquare(r, c) {
  return `${FILES[c]}${8 - r}`;
}

function squareToCoords(sq) {
  return {
    c: FILES.indexOf(sq[0]),
    r: 8 - parseInt(sq[1], 10),
  };
}

/**
 * Find all pieces of `attackerColor` that attack square (tr, tc) on `board`.
 */
function findAttackers(board, tr, tc, attackerColor) {
  const attackers = [];
  const inBounds = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;

  // 1. Pawns
  // White pawns sit on higher row index (r+1) attacking upward (r); Black pawns sit on (r-1) attacking downward (r)
  const pawnSourceRow = attackerColor === 'w' ? tr + 1 : tr - 1;
  for (const dc of [-1, 1]) {
    const pc = tc + dc;
    if (inBounds(pawnSourceRow, pc)) {
      const p = board[pawnSourceRow][pc];
      if (p && p.color === attackerColor && p.type === 'p') {
        attackers.push({ type: 'p', value: 1, square: coordsToSquare(pawnSourceRow, pc) });
      }
    }
  }

  // 2. Knights
  const knightOffsets = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of knightOffsets) {
    const nr = tr + dr;
    const nc = tc + dc;
    if (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p && p.color === attackerColor && p.type === 'n') {
        attackers.push({ type: 'n', value: 3, square: coordsToSquare(nr, nc) });
      }
    }
  }

  // 3. King
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const kr = tr + dr;
      const kc = tc + dc;
      if (inBounds(kr, kc)) {
        const p = board[kr][kc];
        if (p && p.color === attackerColor && p.type === 'k') {
          attackers.push({ type: 'k', value: 100, square: coordsToSquare(kr, kc) });
        }
      }
    }
  }

  // 4. Sliding pieces (Rook/Queen orthogonal, Bishop/Queen diagonal)
  const rayGroups = [
    {
      dirs: [[-1, 0], [1, 0], [0, -1], [0, 1]],
      types: ['r', 'q'],
    },
    {
      dirs: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
      types: ['b', 'q'],
    },
  ];

  for (const group of rayGroups) {
    for (const [dr, dc] of group.dirs) {
      let r = tr + dr;
      let c = tc + dc;
      while (inBounds(r, c)) {
        const p = board[r][c];
        if (p) {
          if (p.color === attackerColor && group.types.includes(p.type)) {
            attackers.push({
              type: p.type,
              value: PIECE_VALUES[p.type],
              square: coordsToSquare(r, c),
            });
          }
          break;
        }
        r += dr;
        c += dc;
      }
    }
  }

  return attackers;
}

/**
 * Build a null-move FEN (opponent to move) if the side-to-move is not in check.
 * Returns null if flipping turn would create an illegal position (side-to-move is in check).
 */
export function buildNullMoveFen(fen) {
  try {
    const chess = new Chess(fen);
    if (chess.inCheck()) return null;
    const parts = fen.split(' ');
    if (parts.length < 4) return null;
    parts[1] = parts[1] === 'w' ? 'b' : 'w';
    parts[3] = '-'; // Clear en passant target square on null move
    const nullFen = parts.join(' ');
    // Validate legality with chess.js
    const test = new Chess(nullFen);
    if (test.moves().length === 0) return null;
    return nullFen;
  } catch {
    return null;
  }
}

/**
 * Analyze hanging pieces and instant heuristic opponent threat for a FEN.
 */
export function analyzePositionThreats(fen) {
  const chess = new Chess(fen);
  const board = chess.board();
  const sideToMove = chess.turn();
  const opponent = sideToMove === 'w' ? 'b' : 'w';

  const hangingPieces = [];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece || piece.type === 'k') continue;

      const enemyColor = piece.color === 'w' ? 'b' : 'w';
      const attackers = findAttackers(board, r, c, enemyColor);
      if (attackers.length === 0) continue;

      const defenders = findAttackers(board, r, c, piece.color);
      const pieceVal = PIECE_VALUES[piece.type] || 1;
      const minAttacker = attackers.reduce((min, a) => (a.value < min.value ? a : min), attackers[0]);

      const isUndefended = defenders.length === 0;
      const isEnPrise = minAttacker.value < pieceVal;

      if (isUndefended || isEnPrise) {
        hangingPieces.push({
          square: coordsToSquare(r, c),
          color: piece.color,
          type: piece.type,
          value: pieceVal,
          isUndefended,
          isEnPrise,
          attackers,
          defenders,
          bestAttacker: minAttacker,
        });
      }
    }
  }

  // Compute immediate heuristic opponent threat arrow
  let fallbackThreat = null;

  if (chess.inCheck()) {
    // Side to move is in check: threat arrow from checking piece to king
    let kingSq = null;
    let kingR = 0;
    let kingC = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (p && p.type === 'k' && p.color === sideToMove) {
          kingSq = coordsToSquare(r, c);
          kingR = r;
          kingC = c;
        }
      }
    }
    if (kingSq) {
      const checkers = findAttackers(board, kingR, kingC, opponent);
      if (checkers.length > 0) {
        fallbackThreat = {
          orig: checkers[0].square,
          dest: kingSq,
          reason: 'Check threat',
        };
      }
    }
  } else {
    // Check null-move legal captures & mate-in-1 by opponent
    const nullFen = buildNullMoveFen(fen);
    if (nullFen) {
      try {
        const oppChess = new Chess(nullFen);
        const oppMoves = oppChess.moves({ verbose: true });

        // First look for checkmate in 1
        const mateMove = oppMoves.find((m) => m.san.includes('#'));
        if (mateMove) {
          fallbackThreat = {
            orig: mateMove.from,
            dest: mateMove.to,
            reason: `Mate threat (${mateMove.san})`,
          };
        } else {
          // Next, look for best tactical capture on a hanging/en-prise piece of sideToMove
          const targetHanging = hangingPieces
            .filter((h) => h.color === sideToMove)
            .sort((a, b) => b.value - a.value);

          if (targetHanging.length > 0) {
            const top = targetHanging[0];
            const legalCapture = oppMoves.find(
              (m) => m.to === top.square && m.from === top.bestAttacker.square
            ) || oppMoves.find((m) => m.to === top.square);

            if (legalCapture) {
              fallbackThreat = {
                orig: legalCapture.from,
                dest: legalCapture.to,
                reason: `Threatens ${legalCapture.san}`,
              };
            }
          }
        }
      } catch {
        // Ignore null-move parse errors
      }
    }
  }

  return {
    hangingPieces,
    hangingSquares: hangingPieces.map((h) => h.square),
    fallbackThreat,
    inCheck: chess.inCheck(),
    nullMoveFen: buildNullMoveFen(fen),
  };
}

/**
 * Build Chessground drawable autoShapes for Best Move (green) + Opponent Threat (dashed red).
 */
export function buildThreatAutoShapes({ showThreats, bestMoveUci, threatArrow }) {
  const shapes = [];

  if (showThreats && threatArrow && threatArrow.orig && threatArrow.dest) {
    shapes.push({
      orig: threatArrow.orig,
      dest: threatArrow.dest,
      brush: 'threat',
    });
  }

  if (bestMoveUci && bestMoveUci.length >= 4) {
    const orig = bestMoveUci.slice(0, 2);
    const dest = bestMoveUci.slice(2, 4);
    shapes.push({
      orig,
      dest,
      brush: 'bestMove',
    });
  }

  return shapes;
}

/**
 * Convert algebraic square ("e4") to percentage board coordinates (0..87.5%) respecting board orientation.
 */
export function squareToBoardPercent(sq, orientation = 'white') {
  const { r, c } = squareToCoords(sq);
  const col = orientation === 'white' ? c : 7 - c;
  const row = orientation === 'white' ? r : 7 - r;
  return {
    left: `${col * 12.5}%`,
    top: `${row * 12.5}%`,
  };
}
