export class BoardEngine {
  readonly cols: number;
  readonly rows: number;
  readonly totalCells: number;
  readonly totalMines: number;

  readonly mines: Uint8Array;
  readonly adj: Uint8Array;
  readonly rev: Uint8Array;
  readonly flag: Uint8Array;

  hitIdx = -1;
  isFirstMove = true;
  isGameOver = false;
  isGameWon = false;
  flagsCount = 0;
  revealedCount = 0;

  constructor(cols: number, rows: number, totalMines: number) {
    this.cols = cols;
    this.rows = rows;
    this.totalCells = cols * rows;
    this.totalMines = totalMines;
    this.mines = new Uint8Array(this.totalCells);
    this.adj = new Uint8Array(this.totalCells);
    this.rev = new Uint8Array(this.totalCells);
    this.flag = new Uint8Array(this.totalCells);
  }

  forNeighbors(idx: number, fn: (nIdx: number) => void): void {
    const r = (idx / this.cols) | 0;
    const c = idx - r * this.cols;
    const rMin = r > 0 ? r - 1 : 0;
    const rMax = r < this.rows - 1 ? r + 1 : this.rows - 1;
    const cMin = c > 0 ? c - 1 : 0;
    const cMax = c < this.cols - 1 ? c + 1 : this.cols - 1;
    for (let nr = rMin; nr <= rMax; nr++) {
      const off = nr * this.cols;
      for (let nc = cMin; nc <= cMax; nc++) {
        const nIdx = off + nc;
        if (nIdx !== idx) fn(nIdx);
      }
    }
  }

  placeMines(safeIdx: number, rng: () => number = Math.random): void {
    const sr = (safeIdx / this.cols) | 0;
    const sc = safeIdx - sr * this.cols;
    const cands: number[] = [];
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (Math.abs(r - sr) <= 1 && Math.abs(c - sc) <= 1) continue;
        cands.push(r * this.cols + c);
      }
    }
    if (cands.length < this.totalMines) {
      cands.length = 0;
      for (let i = 0; i < this.totalCells; i++) {
        if (i !== safeIdx) cands.push(i);
      }
    }
    for (let i = cands.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = cands[i];
      cands[i] = cands[j];
      cands[j] = tmp;
    }
    const limit = Math.min(this.totalMines, cands.length);
    for (let i = 0; i < limit; i++) this.mines[cands[i]] = 1;
    this.recomputeAdj();
  }

  recomputeAdj(): void {
    this.adj.fill(0);
    for (let i = 0; i < this.totalCells; i++) {
      if (this.mines[i] === 1) continue;
      let cnt = 0;
      this.forNeighbors(i, (nIdx) => {
        if (this.mines[nIdx] === 1) cnt++;
      });
      this.adj[i] = cnt;
    }
  }

  open(idx: number, rng: () => number = Math.random): { newlyOpened: number; hitMine: boolean; won: boolean } {
    if (this.isGameOver || this.isGameWon || this.rev[idx] === 1 || this.flag[idx] === 1) {
      return { newlyOpened: 0, hitMine: false, won: false };
    }
    if (this.isFirstMove) {
      this.isFirstMove = false;
      this.placeMines(idx, rng);
    }
    const res = this.revealFlood(idx);
    const won = !this.isGameOver && this.checkWin();
    return { newlyOpened: res.newlyOpened, hitMine: res.hitMine, won };
  }

  toggleFlag(idx: number): 'flagged' | 'unflagged' | 'none' {
    if (this.isGameOver || this.isGameWon || this.rev[idx] === 1) return 'none';
    if (this.flag[idx] === 1) {
      this.flag[idx] = 0;
      this.flagsCount--;
      return 'unflagged';
    }
    this.flag[idx] = 1;
    this.flagsCount++;
    return 'flagged';
  }

  getChordInfo(idx: number): { required: number; flags: number; targets: number[] } {
    const required = this.adj[idx];
    let flags = 0;
    const targets: number[] = [];
    this.forNeighbors(idx, (nIdx) => {
      if (this.flag[nIdx] === 1) flags++;
      else if (this.rev[nIdx] === 0) targets.push(nIdx);
    });
    return { required, flags, targets };
  }

  chord(idx: number): { executed: boolean; newlyOpened: number; hitMine: boolean; won: boolean } {
    if (this.isGameOver || this.isGameWon || this.rev[idx] === 0) {
      return { executed: false, newlyOpened: 0, hitMine: false, won: false };
    }
    const info = this.getChordInfo(idx);
    if (info.flags !== info.required || info.targets.length === 0) {
      return { executed: false, newlyOpened: 0, hitMine: false, won: false };
    }
    let newlyOpened = 0;
    let hitMine = false;
    for (const t of info.targets) {
      if (this.isGameOver) break;
      const r = this.revealFlood(t);
      newlyOpened += r.newlyOpened;
      if (r.hitMine) hitMine = true;
    }
    const won = !this.isGameOver && this.checkWin();
    return { executed: true, newlyOpened, hitMine, won };
  }

  private revealFlood(startIdx: number): { newlyOpened: number; hitMine: boolean } {
    if (this.rev[startIdx] === 1 || this.flag[startIdx] === 1) return { newlyOpened: 0, hitMine: false };
    if (this.mines[startIdx] === 1) {
      this.rev[startIdx] = 1;
      this.hitIdx = startIdx;
      this.isGameOver = true;
      for (let i = 0; i < this.totalCells; i++) {
        if (this.mines[i] === 1 && this.flag[i] === 0) this.rev[i] = 1;
      }
      return { newlyOpened: 0, hitMine: true };
    }

    let newlyOpened = 0;
    const queue = new Int32Array(this.totalCells);
    let head = 0;
    let tail = 0;
    queue[tail++] = startIdx;
    this.rev[startIdx] = 1;

    while (head < tail) {
      const cur = queue[head++];
      this.revealedCount++;
      newlyOpened++;
      if (this.adj[cur] === 0) {
        this.forNeighbors(cur, (nIdx) => {
          if (this.rev[nIdx] === 0 && this.flag[nIdx] === 0 && this.mines[nIdx] === 0) {
            this.rev[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        });
      }
    }
    return { newlyOpened, hitMine: false };
  }

  private checkWin(): boolean {
    if (this.isGameOver || this.isGameWon) return false;
    if (this.revealedCount < this.totalCells - this.totalMines) return false;
    this.isGameWon = true;
    for (let i = 0; i < this.totalCells; i++) {
      if (this.mines[i] === 1 && this.flag[i] === 0) {
        this.flag[i] = 1;
        this.flagsCount++;
      }
    }
    return true;
  }
}
