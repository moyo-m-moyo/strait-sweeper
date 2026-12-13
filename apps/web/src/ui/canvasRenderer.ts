import type { BoardEngine } from '../core/board';
import { BOARD_PAD, CELL_GAP, CELL_PITCH, CELL_SIZE, type SolverResult } from '../core/types';

export type GestureVisual = {
  idx: number;
  intent: 'open' | 'flag' | 'unflag' | 'chord' | 'chord-disabled' | null;
  previewIndices: number[];
};

const NUM_COLORS = [
  '', '#2563eb', '#16a34a', '#dc2626', '#4f46e5',
  '#9f1239', '#0d9488', '#1e293b', '#64748b',
];

function fillRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fill();
}

function strokeRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.stroke();
}

function probToVisual(p: number, isOutside: boolean) {
  if (p <= 1e-5) return { bg: '#10b981', fg: '#ffffff', text: '0%' };
  if (p >= 1 - 1e-5) return { bg: '#991b1b', fg: '#ffffff', text: '100' };
  const pct = Math.round(p * 100);
  const label = pct === 0 ? '<1' : pct === 100 ? '99' : String(pct);
  if (isOutside) return { bg: '#e0f2fe', fg: '#0369a1', text: `${label}%` };
  const hue = Math.round(195 * Math.pow(1 - p, 1.15));
  const sat = p > 0.7 ? 82 : 78;
  const light = p > 0.72 ? 46 : p > 0.35 ? 62 : 74;
  return { bg: `hsl(${hue},${sat}%,${light}%)`, fg: light < 56 ? '#ffffff' : '#0f172a', text: label };
}

export class CanvasRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null = null;
  private cssW = 0;
  private cssH = 0;
  private dpr = 1;
  private dirty = false;
  private getState: () => {
    board: BoardEngine;
    solver: SolverResult | null;
    isTrainingMode: boolean;
    showOutsideProb: boolean;
    gesture: GestureVisual | null;
  };

  constructor(canvas: HTMLCanvasElement, getState: CanvasRenderer['getState']) {
    this.canvas = canvas;
    this.getState = getState;
  }

  resize(cols: number, rows: number) {
    this.cssW = BOARD_PAD * 2 + cols * CELL_SIZE + (cols - 1) * CELL_GAP;
    this.cssH = BOARD_PAD * 2 + rows * CELL_SIZE + (rows - 1) * CELL_GAP;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.style.width = `${this.cssW}px`;
    this.canvas.style.height = `${this.cssH}px`;
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.markDirty();
  }

  markDirty() {
    if (this.dirty) return;
    this.dirty = true;
    requestAnimationFrame(() => this.render());
  }

  private render() {
    this.dirty = false;
    const ctx = this.ctx;
    if (!ctx) return;

    const { board, solver, isTrainingMode, showOutsideProb, gesture } = this.getState();
    const { cols, rows, mines, adj, rev, flag, hitIdx, isGameOver, isGameWon } = board;
    const showProb = Boolean(isTrainingMode && !isGameOver && !isGameWon && solver && solver.hasData);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let r = 0; r < rows; r++) {
      const y = BOARD_PAD + r * CELL_PITCH;
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const idx = rowOff + c;
        const x = BOARD_PAD + c * CELL_PITCH;
        const isRev = rev[idx] === 1;
        const isFlag = flag[idx] === 1;
        const isMine = mines[idx] === 1;

        if (isRev) {
          if (isMine) {
            ctx.fillStyle = idx === hitIdx ? '#ef4444' : '#fee2e2';
            fillRoundRect(ctx, x, y, CELL_SIZE, CELL_SIZE, 5);
            ctx.font = '18px sans-serif';
            ctx.fillStyle = '#0f172a';
            ctx.fillText('💣', x + 18, y + 19);
          } else {
            ctx.fillStyle = '#f8fafc';
            fillRoundRect(ctx, x, y, CELL_SIZE, CELL_SIZE, 5);
            const n = adj[idx];
            if (n > 0) {
              ctx.font = '800 19px -apple-system, BlinkMacSystemFont, sans-serif';
              ctx.fillStyle = NUM_COLORS[n];
              ctx.fillText(String(n), x + 18, y + 19);
            }
          }
        } else {
          let bg = '#e2e8f0';
          let fg = '#0f172a';
          let probText = '';
          let isOut = false;
          let wrongFlag = false;
          const p = showProb && solver ? solver.probs[idx] : -1;

          if (isFlag) {
            if (isGameOver && !isMine) bg = '#fecaca';
            else if (showProb && p >= 0 && p <= 1e-5) { bg = '#fee2e2'; wrongFlag = true; }
          } else if (showProb && solver && p >= 0) {
            isOut = solver.frontierMask[idx] === 0;
            if (!isOut || showOutsideProb) {
              const vis = probToVisual(p, isOut);
              bg = vis.bg; fg = vis.fg; probText = vis.text;
            }
          }

          ctx.fillStyle = '#cbd5e1';
          fillRoundRect(ctx, x, y + 2, CELL_SIZE, CELL_SIZE - 2, 5);
          ctx.fillStyle = bg;
          fillRoundRect(ctx, x, y, CELL_SIZE, CELL_SIZE - 2, 5);

          if (isFlag) {
            if (isGameOver && !isMine) {
              ctx.font = '16px sans-serif';
              ctx.fillText('❌', x + 18, y + 18);
            } else {
              ctx.font = '17px sans-serif';
              ctx.fillText('🚩', x + 18, y + 18);
              if (showProb && solver && p >= 0 && (solver.frontierMask[idx] === 1 || showOutsideProb)) {
                const vis = probToVisual(p, solver.frontierMask[idx] === 0);
                ctx.fillStyle = vis.bg;
                fillRoundRect(ctx, x + 14, y + 22, 20, 12, 3);
                ctx.font = '800 8.5px ui-monospace, Menlo, monospace';
                ctx.fillStyle = vis.fg;
                ctx.fillText(vis.text, x + 24, y + 28.5);
              }
              if (wrongFlag) {
                ctx.save();
                ctx.setLineDash([4, 2]);
                ctx.lineWidth = 2;
                ctx.strokeStyle = '#dc2626';
                strokeRoundRect(ctx, x + 1.5, y + 1.5, CELL_SIZE - 3, CELL_SIZE - 3, 4);
                ctx.restore();
              }
            }
          } else if (probText && solver) {
            ctx.font = isOut ? '700 9.5px ui-monospace, Menlo, monospace' : '800 11px ui-monospace, Menlo, monospace';
            ctx.fillStyle = fg;
            ctx.fillText(probText, x + 18, y + 18);
            if (solver.bestMask[idx] === 1) {
              ctx.lineWidth = 2.5;
              ctx.strokeStyle = '#f59e0b';
              strokeRoundRect(ctx, x + 1.5, y + 1.5, CELL_SIZE - 3, CELL_SIZE - 3, 4);
            }
          }
        }

        if (gesture && gesture.idx === idx) {
          ctx.lineWidth = 2.5;
          const colorMap: Record<string, [string, string]> = {
            open: ['rgba(2, 132, 199, 0.22)', '#0284c7'],
            flag: ['rgba(217, 119, 6, 0.24)', '#d97706'],
            unflag: ['rgba(225, 29, 72, 0.22)', '#e11d48'],
            chord: ['rgba(5, 150, 105, 0.22)', '#059669'],
          };
          if (gesture.intent && colorMap[gesture.intent]) {
            const [fill, stroke] = colorMap[gesture.intent];
            ctx.fillStyle = fill;
            fillRoundRect(ctx, x, y, CELL_SIZE, CELL_SIZE, 5);
            ctx.strokeStyle = stroke;
            strokeRoundRect(ctx, x + 1.25, y + 1.25, CELL_SIZE - 2.5, CELL_SIZE - 2.5, 4);
          } else if (gesture.intent === 'chord-disabled') {
            ctx.strokeStyle = '#64748b';
            strokeRoundRect(ctx, x + 1.25, y + 1.25, CELL_SIZE - 2.5, CELL_SIZE - 2.5, 4);
          } else {
            ctx.fillStyle = 'rgba(15, 23, 42, 0.10)';
            fillRoundRect(ctx, x, y, CELL_SIZE, CELL_SIZE, 5);
          }
        }
      }
    }

    if (gesture && gesture.previewIndices.length > 0) {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.32)';
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 2;
      for (const pIdx of gesture.previewIndices) {
        const pr = (pIdx / cols) | 0;
        const pc = pIdx - pr * cols;
        const px = BOARD_PAD + pc * CELL_PITCH;
        const py = BOARD_PAD + pr * CELL_PITCH;
        fillRoundRect(ctx, px, py, CELL_SIZE, CELL_SIZE, 5);
        strokeRoundRect(ctx, px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2, 4);
      }
    }

    ctx.restore();
  }
}
