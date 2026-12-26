/**
 * Interactive SVG Charts:
 * 1. Win% Evaluation Chart (0–100% White perspective)
 * 2. Time Spent per Move Bar Chart (aligned by ply, highlighting Time Trouble & Rushed)
 * Both support hover tooltips and click-to-ply navigation.
 */

import { formatClock, formatDuration } from './analysis.js';
import { formatEvalScore } from './stockfish-pool.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (parent) parent.appendChild(node);
  return node;
}

export class AnalysisCharts {
  constructor({ evalContainer, timeContainer, onSelectPly }) {
    this.evalContainer = evalContainer;
    this.timeContainer = timeContainer;
    this.onSelectPly = onSelectPly;

    this.game = null;
    this.currentPly = 0;

    // Shared floating tooltip
    this.tooltip = document.createElement('div');
    this.tooltip.className = 'chart-tooltip hidden';
    document.body.appendChild(this.tooltip);

    this.hideTooltip = () => this.tooltip.classList.add('hidden');
  }

  render(game, currentPly) {
    this.game = game;
    this.currentPly = currentPly;
    this._renderEvalChart();
    this._renderTimeChart();
  }

  updateCurrentPly(currentPly) {
    this.currentPly = currentPly;
    this._updatePlayhead(this.evalContainer, true);
    this._updatePlayhead(this.timeContainer, false);
  }

  _updatePlayhead(container, isEval) {
    if (!this.game || !container) return;
    const svg = container.querySelector('svg');
    if (!svg) return;
    const line = svg.querySelector('.chart-playhead');
    if (!line) return;

    const totalPlies = Math.max(1, this.game.moves.length);
    const padL = 34;
    const padR = 12;
    const w = 520;
    const plotW = w - padL - padR;

    const x = isEval
      ? padL + (this.currentPly / totalPlies) * plotW
      : this.currentPly === 0
      ? padL
      : padL + ((this.currentPly - 0.5) / totalPlies) * plotW;

    line.setAttribute('x1', x.toFixed(1));
    line.setAttribute('x2', x.toFixed(1));

    const dot = svg.querySelector('.chart-playhead-dot');
    if (dot && isEval) {
      const pos = this.game.positions[this.currentPly];
      const winPct = pos?.eval ? pos.eval.winPctWhite : 50;
      const padT = 10;
      const padB = 18;
      const h = 136;
      const plotH = h - padT - padB;
      const y = padT + (1 - winPct / 100) * plotH;
      dot.setAttribute('cx', x.toFixed(1));
      dot.setAttribute('cy', y.toFixed(1));
    }
  }

  _showTooltip(event, html) {
    this.tooltip.innerHTML = html;
    this.tooltip.classList.remove('hidden');
    const pad = 14;
    const rect = this.tooltip.getBoundingClientRect();
    let left = event.clientX + pad;
    let top = event.clientY - rect.height - 10;
    if (left + rect.width > window.innerWidth - 10) {
      left = event.clientX - rect.width - pad;
    }
    if (top < 10) {
      top = event.clientY + 14;
    }
    this.tooltip.style.left = `${Math.max(8, left)}px`;
    this.tooltip.style.top = `${Math.max(8, top)}px`;
  }

  _renderEvalChart() {
    const container = this.evalContainer;
    if (!container) return;
    container.innerHTML = '';

    if (!this.game || this.game.positions.length === 0) {
      container.innerHTML = '<div class="chart-empty">Load a game to view Win% evaluation</div>';
      return;
    }

    const w = 520;
    const h = 136;
    const padL = 34;
    const padR = 12;
    const padT = 10;
    const padB = 18;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const totalPlies = Math.max(1, this.game.moves.length);

    const xForPly = (ply) => padL + (ply / totalPlies) * plotW;
    const yForWin = (winPct) => padT + (1 - Math.max(0, Math.min(100, winPct)) / 100) * plotH;
    const midY = yForWin(50);

    const svg = el(
      'svg',
      {
        viewBox: `0 0 ${w} ${h}`,
        class: 'analysis-svg',
        role: 'img',
        'aria-label': 'Win percentage evaluation chart across moves',
      },
      container
    );

    const defs = el('defs', {}, svg);

    // Clip paths above and below 50%
    const clipWhite = el('clipPath', { id: 'clip-win-white' }, defs);
    el('rect', { x: padL, y: padT, width: plotW, height: midY - padT }, clipWhite);

    const clipBlack = el('clipPath', { id: 'clip-win-black' }, defs);
    el('rect', { x: padL, y: midY, width: plotW, height: padT + plotH - midY }, clipBlack);

    // Background plot area
    el(
      'rect',
      {
        x: padL,
        y: padT,
        width: plotW,
        height: plotH,
        rx: 4,
        fill: '#131720',
      },
      svg
    );

    // Horizontal grid lines (25%, 50%, 75%)
    for (const pct of [25, 50, 75]) {
      const gy = yForWin(pct);
      el(
        'line',
        {
          x1: padL,
          x2: padL + plotW,
          y1: gy,
          y2: gy,
          stroke: pct === 50 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.06)',
          'stroke-width': pct === 50 ? 1 : 0.75,
          'stroke-dasharray': pct === 50 ? '3 3' : '',
        },
        svg
      );
    }

    // Y-axis labels
    const yLabels = [
      { pct: 100, text: '100%' },
      { pct: 50, text: '50%' },
      { pct: 0, text: '0%' },
    ];
    for (const lbl of yLabels) {
      const t = el(
        'text',
        {
          x: padL - 6,
          y: yForWin(lbl.pct) + 3,
          'text-anchor': 'end',
          fill: '#7d8799',
          'font-size': 9,
          'font-family': 'var(--font-mono)',
        },
        svg
      );
      t.textContent = lbl.text;
    }

    // Build points from evaluated positions (interpolate/carry 50 for pending plies)
    const pts = this.game.positions.map((pos) => {
      const winPct = pos.eval ? pos.eval.winPctWhite : 50;
      return {
        ply: pos.ply,
        x: xForPly(pos.ply),
        y: yForWin(winPct),
        winPct,
        evaluated: Boolean(pos.eval),
      };
    });

    if (pts.length > 1) {
      const linePath = pts
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ');
      const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${midY.toFixed(
        1
      )} L${pts[0].x.toFixed(1)},${midY.toFixed(1)} Z`;

      // White advantage area (above 50%)
      el(
        'path',
        {
          d: areaPath,
          fill: 'rgba(235, 240, 247, 0.28)',
          'clip-path': 'url(#clip-win-white)',
        },
        svg
      );

      // Black advantage area (below 50%)
      el(
        'path',
        {
          d: areaPath,
          fill: 'rgba(99, 115, 148, 0.34)',
          'clip-path': 'url(#clip-win-black)',
        },
        svg
      );

      // Main curve stroke
      el(
        'path',
        {
          d: linePath,
          fill: 'none',
          stroke: '#e2e8f0',
          'stroke-width': 1.75,
          'stroke-linejoin': 'round',
          'stroke-linecap': 'round',
        },
        svg
      );
    }

    // Highlight notable moves (Brilliant, Great, Mistake, Blunder)
    for (const move of this.game.moves) {
      if (!move.classification) continue;
      const key = move.classification.key;
      if (key === 'blunder' || key === 'mistake' || key === 'brilliant' || key === 'great') {
        const pt = pts[move.ply];
        if (!pt) continue;
        el(
          'circle',
          {
            cx: pt.x.toFixed(1),
            cy: pt.y.toFixed(1),
            r: key === 'blunder' || key === 'brilliant' ? 3.2 : 2.5,
            fill: move.classification.color,
            stroke: '#0d1017',
            'stroke-width': 0.9,
          },
          svg
        );
      }
    }

    // Playhead cursor
    const curPt = pts[this.currentPly] || pts[0];
    el(
      'line',
      {
        class: 'chart-playhead',
        x1: curPt.x.toFixed(1),
        x2: curPt.x.toFixed(1),
        y1: padT,
        y2: padT + plotH,
        stroke: '#38bdf8',
        'stroke-width': 1.4,
      },
      svg
    );
    el(
      'circle',
      {
        class: 'chart-playhead-dot',
        cx: curPt.x.toFixed(1),
        cy: curPt.y.toFixed(1),
        r: 3.8,
        fill: '#38bdf8',
        stroke: '#0d1017',
        'stroke-width': 1.4,
      },
      svg
    );

    // X-axis move tick labels
    const fullMoves = Math.ceil(totalPlies / 2);
    const step = fullMoves <= 20 ? 5 : fullMoves <= 50 ? 10 : 15;
    for (let m = 1; m <= fullMoves; m += m === 1 ? step - 1 : step) {
      const ply = Math.min(totalPlies, m * 2 - 1);
      const tx = el(
        'text',
        {
          x: xForPly(ply).toFixed(1),
          y: h - 4,
          'text-anchor': 'middle',
          fill: '#647084',
          'font-size': 8.5,
          'font-family': 'var(--font-mono)',
        },
        svg
      );
      tx.textContent = `${m}`;
    }

    // Transparent interaction overlay
    const hit = el(
      'rect',
      {
        x: padL,
        y: padT,
        width: plotW,
        height: plotH,
        fill: 'transparent',
        class: 'chart-hit-area',
      },
      svg
    );

    const plyFromClientX = (clientX) => {
      const rect = svg.getBoundingClientRect();
      const relX = ((clientX - rect.left) / rect.width) * w;
      const ratio = Math.max(0, Math.min(1, (relX - padL) / plotW));
      return Math.round(ratio * totalPlies);
    };

    hit.addEventListener('mousemove', (e) => {
      const ply = plyFromClientX(e.clientX);
      const pos = this.game.positions[ply];
      const move = ply > 0 ? this.game.moves[ply - 1] : null;
      const evalTxt = pos?.eval ? formatEvalScore(pos.eval.scoreWhite) : 'Pending';
      const winTxt = pos?.eval ? `${pos.eval.winPctWhite.toFixed(1)}% White` : '—';
      const clsTxt = move?.classification
        ? `<span style="color:${move.classification.color};font-weight:700">${move.classification.label} (${move.classification.symbol})</span>`
        : '';
      const moveTitle = move
        ? `${move.fullMove}${move.color === 'w' ? '.' : '...'} ${move.san}`
        : 'Start Position';

      this._showTooltip(
        e,
        `<div class="tt-title">${moveTitle}</div>
         <div class="tt-row"><span>Eval</span><strong>${evalTxt}</strong></div>
         <div class="tt-row"><span>Win%</span><strong>${winTxt}</strong></div>
         ${clsTxt ? `<div class="tt-badge">${clsTxt}</div>` : ''}`
      );
    });

    hit.addEventListener('mouseleave', this.hideTooltip);
    hit.addEventListener('click', (e) => {
      const ply = plyFromClientX(e.clientX);
      this.onSelectPly(ply);
    });
  }

  _renderTimeChart() {
    const container = this.timeContainer;
    if (!container) return;
    container.innerHTML = '';

    if (!this.game || this.game.moves.length === 0) {
      container.innerHTML = '<div class="chart-empty">Load a game to view move times</div>';
      return;
    }

    if (!this.game.meta.hasClocks) {
      container.innerHTML =
        '<div class="chart-empty">No <code>[%clk]</code> clock annotations found in this PGN</div>';
      return;
    }

    const w = 520;
    const h = 104;
    const padL = 34;
    const padR = 12;
    const padT = 10;
    const padB = 18;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const totalPlies = this.game.moves.length;

    const spentValues = this.game.moves.map((m) => m.timeSpent ?? 0);
    const maxSpent = Math.max(10, ...spentValues);

    const svg = el(
      'svg',
      {
        viewBox: `0 0 ${w} ${h}`,
        class: 'analysis-svg',
        role: 'img',
        'aria-label': 'Time spent per move bar chart',
      },
      container
    );

    el(
      'rect',
      {
        x: padL,
        y: padT,
        width: plotW,
        height: plotH,
        rx: 4,
        fill: '#131720',
      },
      svg
    );

    // Midline grid
    el(
      'line',
      {
        x1: padL,
        x2: padL + plotW,
        y1: padT + plotH / 2,
        y2: padT + plotH / 2,
        stroke: 'rgba(255,255,255,0.06)',
        'stroke-width': 0.75,
      },
      svg
    );

    // Y labels (max, half, 0)
    const yTicks = [
      { val: maxSpent, y: padT + 4 },
      { val: maxSpent / 2, y: padT + plotH / 2 + 3 },
      { val: 0, y: padT + plotH + 2 },
    ];
    for (const tick of yTicks) {
      const t = el(
        'text',
        {
          x: padL - 6,
          y: tick.y,
          'text-anchor': 'end',
          fill: '#7d8799',
          'font-size': 8.5,
          'font-family': 'var(--font-mono)',
        },
        svg
      );
      t.textContent = tick.val === 0 ? '0s' : `${Math.round(tick.val)}s`;
    }

    const barSlotW = plotW / totalPlies;
    const barW = Math.max(1.5, Math.min(10, barSlotW * 0.76));

    for (let i = 0; i < totalPlies; i++) {
      const move = this.game.moves[i];
      const spent = move.timeSpent ?? 0;
      const barH = Math.max(1.5, (spent / maxSpent) * (plotH - 2));
      const bx = padL + i * barSlotW + (barSlotW - barW) / 2;
      const by = padT + plotH - barH;

      let fill = move.color === 'w' ? '#cbd5e1' : '#64748b';
      if (move.panicTag === 'time-trouble') fill = '#ef4444';
      else if (move.panicTag === 'rushed') fill = '#f59e0b';

      el(
        'rect',
        {
          x: bx.toFixed(1),
          y: by.toFixed(1),
          width: barW.toFixed(1),
          height: barH.toFixed(1),
          rx: Math.min(1.5, barW / 2),
          fill,
          opacity: move.panicTag ? '0.98' : '0.82',
        },
        svg
      );
    }

    // Playhead
    const playX =
      this.currentPly === 0
        ? padL
        : padL + ((this.currentPly - 0.5) / totalPlies) * plotW;

    el(
      'line',
      {
        class: 'chart-playhead',
        x1: playX.toFixed(1),
        x2: playX.toFixed(1),
        y1: padT,
        y2: padT + plotH,
        stroke: '#38bdf8',
        'stroke-width': 1.4,
      },
      svg
    );

    // X-axis labels
    const fullMoves = Math.ceil(totalPlies / 2);
    const step = fullMoves <= 20 ? 5 : fullMoves <= 50 ? 10 : 15;
    for (let m = 1; m <= fullMoves; m += m === 1 ? step - 1 : step) {
      const idx = Math.min(totalPlies - 1, (m - 1) * 2);
      const tx = el(
        'text',
        {
          x: (padL + (idx + 0.5) * barSlotW).toFixed(1),
          y: h - 4,
          'text-anchor': 'middle',
          fill: '#647084',
          'font-size': 8.5,
          'font-family': 'var(--font-mono)',
        },
        svg
      );
      tx.textContent = `${m}`;
    }

    const hit = el(
      'rect',
      {
        x: padL,
        y: padT,
        width: plotW,
        height: plotH,
        fill: 'transparent',
        class: 'chart-hit-area',
      },
      svg
    );

    const plyFromClientX = (clientX) => {
      const rect = svg.getBoundingClientRect();
      const relX = ((clientX - rect.left) / rect.width) * w;
      const ratio = Math.max(0, Math.min(0.9999, (relX - padL) / plotW));
      return Math.min(totalPlies, Math.floor(ratio * totalPlies) + 1);
    };

    hit.addEventListener('mousemove', (e) => {
      const ply = plyFromClientX(e.clientX);
      const move = this.game.moves[ply - 1];
      if (!move) return;
      const panicHtml =
        move.panicTag === 'time-trouble'
          ? '<div class="tt-badge" style="color:#ef4444;font-weight:700">⚠ Time Trouble (&lt;15s left)</div>'
          : move.panicTag === 'rushed'
          ? '<div class="tt-badge" style="color:#f59e0b;font-weight:700">⚡ Rushed (&lt;3s with &gt;60s left)</div>'
          : '';
      this._showTooltip(
        e,
        `<div class="tt-title">${move.fullMove}${move.color === 'w' ? '.' : '...'} ${move.san}</div>
         <div class="tt-row"><span>Spent</span><strong>${formatDuration(move.timeSpent)}</strong></div>
         <div class="tt-row"><span>Clock Left</span><strong>${formatClock(move.clockSec)}</strong></div>
         ${panicHtml}`
      );
    });

    hit.addEventListener('mouseleave', this.hideTooltip);
    hit.addEventListener('click', (e) => {
      const ply = plyFromClientX(e.clientX);
      this.onSelectPly(ply);
    });
  }
}
