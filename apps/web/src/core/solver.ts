import type { BoardEngine } from './board';
import { clamp, type SolverResult } from './types';

type NumMap = Map<number, number>;
type Con = { vars: number[]; need: number };
type CompResult = {
  vars: number[];
  countByM: NumMap;
  cellByM: NumMap[] | null;
  approxProbs: Float32Array | null;
};

const LOG_FACT = new Float64Array(600);
for (let i = 1; i < 600; i++) LOG_FACT[i] = LOG_FACT[i - 1] + Math.log(i);

function logComb(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return LOG_FACT[n] - LOG_FACT[k] - LOG_FACT[n - k];
}

function logAddExp(a: number, b: number): number {
  if (a === -Infinity) return b;
  if (b === -Infinity) return a;
  const m = a > b ? a : b;
  return m + Math.log(Math.exp(a - m) + Math.exp(b - m));
}

export function solveProbabilities(board: BoardEngine): SolverResult {
  const t0 = performance.now();
  const { totalCells, totalMines, rev, adj, revealedCount } = board;
  const probs = new Float32Array(totalCells).fill(-1);
  const frontierMask = new Uint8Array(totalCells);
  const bestMask = new Uint8Array(totalCells);

  const totalHidden = totalCells - revealedCount;
  if (totalHidden <= 0 || board.isGameOver || board.isGameWon) {
    return {
      probs, frontierMask, bestMask,
      safeCount: 0, mineCount: 0, minProb: null, outsideProb: null,
      isApprox: false, elapsedMs: 0, hasData: false,
    };
  }

  if (revealedCount === 0) {
    const p0 = totalMines / totalHidden;
    probs.fill(p0);
    return {
      probs, frontierMask, bestMask,
      safeCount: 0, mineCount: 0, minProb: p0, outsideProb: p0,
      isApprox: false, elapsedMs: performance.now() - t0, hasData: true,
    };
  }

  let constraints: Con[] = [];
  for (let i = 0; i < totalCells; i++) {
    if (rev[i] === 0 || adj[i] === 0) continue;
    const vars: number[] = [];
    board.forNeighbors(i, (nIdx) => {
      if (rev[nIdx] === 0) {
        vars.push(nIdx);
        frontierMask[nIdx] = 1;
      }
    });
    if (vars.length > 0) constraints.push({ vars, need: adj[i] });
  }

  const known = new Int8Array(totalCells).fill(-1);
  let knownMines = 0;

  let changed = true;
  while (changed) {
    changed = false;
    const nextCons: Con[] = [];
    for (const con of constraints) {
      let need = con.need;
      const rem: number[] = [];
      for (const v of con.vars) {
        if (known[v] !== -1) need -= known[v];
        else rem.push(v);
      }
      if (rem.length === 0) continue;
      if (need <= 0) {
        for (const v of rem) {
          if (known[v] === -1) { known[v] = 0; probs[v] = 0; changed = true; }
        }
      } else if (need >= rem.length) {
        for (const v of rem) {
          if (known[v] === -1) { known[v] = 1; probs[v] = 1; knownMines++; changed = true; }
        }
      } else {
        nextCons.push({ vars: rem, need });
      }
    }
    constraints = nextCons;
    if (changed) continue;

    for (let i = 0; i < constraints.length; i++) {
      const a = constraints[i];
      for (let j = i + 1; j < constraints.length; j++) {
        const b = constraints[j];
        const aOnly = a.vars.filter((v) => !b.vars.includes(v));
        const bOnly = b.vars.filter((v) => !a.vars.includes(v));
        if (aOnly.length === 0 && bOnly.length === 0) continue;

        if (a.need - b.need === aOnly.length) {
          for (const v of aOnly) if (known[v] === -1) { known[v] = 1; probs[v] = 1; knownMines++; changed = true; }
          for (const v of bOnly) if (known[v] === -1) { known[v] = 0; probs[v] = 0; changed = true; }
        } else if (b.need - a.need === bOnly.length) {
          for (const v of bOnly) if (known[v] === -1) { known[v] = 1; probs[v] = 1; knownMines++; changed = true; }
          for (const v of aOnly) if (known[v] === -1) { known[v] = 0; probs[v] = 0; changed = true; }
        }
      }
    }
  }

  const remFrontier: number[] = [];
  const outsideVars: number[] = [];
  for (let i = 0; i < totalCells; i++) {
    if (rev[i] === 1) continue;
    if (frontierMask[i] === 1) {
      if (known[i] === -1) remFrontier.push(i);
    } else {
      outsideVars.push(i);
    }
  }

  const U = outsideVars.length;
  const M_rem = Math.max(0, totalMines - knownMines);

  const varToCons = new Map<number, number[]>();
  for (const v of remFrontier) varToCons.set(v, []);
  constraints.forEach((con, ci) => {
    for (const v of con.vars) varToCons.get(v)?.push(ci);
  });

  const visited = new Uint8Array(totalCells);
  const components: Array<{ vars: number[]; cons: Con[] }> = [];
  for (const sv of remFrontier) {
    if (visited[sv]) continue;
    const compVars: number[] = [];
    const compConSet = new Set<number>();
    const q = [sv];
    visited[sv] = 1;
    while (q.length > 0) {
      const cur = q.pop()!;
      compVars.push(cur);
      for (const ci of varToCons.get(cur) ?? []) {
        if (!compConSet.has(ci)) {
          compConSet.add(ci);
          for (const v of constraints[ci].vars) {
            if (!visited[v]) { visited[v] = 1; q.push(v); }
          }
        }
      }
    }
    components.push({ vars: compVars, cons: Array.from(compConSet).map((ci) => constraints[ci]) });
  }

  const TIME_BUDGET_MS = 25;
  const NODE_LIMIT = 30000;
  let isApprox = false;
  const compResults: CompResult[] = [];

  for (const comp of components) {
    const k = comp.vars.length;
    comp.vars.sort((a, b) => (varToCons.get(b)?.length ?? 0) - (varToCons.get(a)?.length ?? 0));
    const localIdx: NumMap = new Map();
    comp.vars.forEach((v, i) => localIdx.set(v, i));

    const cCons = comp.cons.map((con) => ({
      vars: con.vars.map((v) => localIdx.get(v)!),
      need: con.need,
    }));
    const varCons: number[][] = Array.from({ length: k }, () => []);
    cCons.forEach((c, ci) => c.vars.forEach((vi) => varCons[vi].push(ci)));

    const remNeed = new Int16Array(cCons.length);
    const remUn = new Int16Array(cCons.length);
    cCons.forEach((c, ci) => { remNeed[ci] = c.need; remUn[ci] = c.vars.length; });

    const assign = new Int8Array(k);
    const countByM: NumMap = new Map();
    const cellByM: NumMap[] = Array.from({ length: k }, () => new Map());

    let nodes = 0;
    let aborted = performance.now() - t0 > TIME_BUDGET_MS;

    const dfs = (pos: number, minesSoFar: number) => {
      if (aborted) return;
      nodes++;
      if (nodes > NODE_LIMIT || ((nodes & 255) === 0 && performance.now() - t0 > TIME_BUDGET_MS)) {
        aborted = true;
        return;
      }
      if (minesSoFar > M_rem) return;
      if (pos === k) {
        countByM.set(minesSoFar, (countByM.get(minesSoFar) || 0) + 1);
        for (let i = 0; i < k; i++) {
          if (assign[i] === 1) cellByM[i].set(minesSoFar, (cellByM[i].get(minesSoFar) || 0) + 1);
        }
        return;
      }
      const rel = varCons[pos];
      for (let val = 0; val <= 1; val++) {
        let ok = true;
        for (const ci of rel) {
          const nN = remNeed[ci] - val;
          const nU = remUn[ci] - 1;
          if (nN < 0 || nN > nU) { ok = false; break; }
        }
        if (!ok) continue;
        assign[pos] = val;
        for (const ci of rel) { remNeed[ci] -= val; remUn[ci] -= 1; }
        dfs(pos + 1, minesSoFar + val);
        for (const ci of rel) { remNeed[ci] += val; remUn[ci] += 1; }
      }
    };

    if (!aborted) dfs(0, 0);

    if (!aborted && countByM.size > 0) {
      compResults.push({ vars: comp.vars, countByM, cellByM, approxProbs: null });
    } else {
      isApprox = true;
      const p = new Float32Array(k).fill(clamp(M_rem / Math.max(1, remFrontier.length + U), 0.05, 0.95));
      for (let iter = 0; iter < 20; iter++) {
        for (const c of cCons) {
          let sum = 0;
          for (const vi of c.vars) sum += p[vi];
          if (sum > 1e-6) {
            const sc = c.need / sum;
            for (const vi of c.vars) p[vi] = clamp(p[vi] * (0.5 + 0.5 * sc), 0.001, 0.999);
          }
        }
      }
      let est = 0;
      for (let i = 0; i < k; i++) est += p[i];
      compResults.push({
        vars: comp.vars,
        countByM: new Map([[clamp(Math.round(est), 0, Math.min(k, M_rem)), 1]]),
        cellByM: null,
        approxProbs: p,
      });
    }
  }

  const C = compResults.length;
  const prefix: NumMap[] = new Array(C + 1);
  prefix[0] = new Map([[0, 0]]);
  for (let i = 0; i < C; i++) {
    const next: NumMap = new Map();
    prefix[i].forEach((lw1, m1) => {
      compResults[i].countByM.forEach((cnt, m2) => {
        const nm = m1 + m2;
        if (nm > M_rem) return;
        const lw = lw1 + Math.log(cnt);
        next.set(nm, next.has(nm) ? logAddExp(next.get(nm)!, lw) : lw);
      });
    });
    prefix[i + 1] = next;
  }

  const suffix: NumMap[] = new Array(C + 1);
  suffix[C] = new Map([[0, 0]]);
  for (let i = C - 1; i >= 0; i--) {
    const next: NumMap = new Map();
    suffix[i + 1].forEach((lw1, m1) => {
      compResults[i].countByM.forEach((cnt, m2) => {
        const nm = m1 + m2;
        if (nm > M_rem) return;
        const lw = lw1 + Math.log(cnt);
        next.set(nm, next.has(nm) ? logAddExp(next.get(nm)!, lw) : lw);
      });
    });
    suffix[i] = next;
  }

  let logZ = -Infinity;
  let logOutNum = -Infinity;
  prefix[C].forEach((lwF, mF) => {
    const mU = M_rem - mF;
    if (mU < 0 || mU > U) return;
    const lwT = lwF + logComb(U, mU);
    logZ = logAddExp(logZ, lwT);
    if (U > 0 && mU > 0) logOutNum = logAddExp(logOutNum, lwT + Math.log(mU / U));
  });

  let outsideProb: number | null = null;
  if (U > 0) {
    outsideProb = logZ === -Infinity
      ? clamp(M_rem / Math.max(1, U), 0, 1)
      : (logOutNum === -Infinity ? 0 : Math.exp(logOutNum - logZ));
    for (const v of outsideVars) probs[v] = outsideProb;
  }

  for (let i = 0; i < C; i++) {
    const comp = compResults[i];
    if (comp.approxProbs || !comp.cellByM) {
      if (comp.approxProbs) {
        comp.vars.forEach((v, vi) => { probs[v] = comp.approxProbs![vi]; });
      }
      continue;
    }
    const otherMap: NumMap = new Map();
    prefix[i].forEach((lw1, m1) => {
      suffix[i + 1].forEach((lw2, m2) => {
        const nm = m1 + m2;
        if (nm > M_rem) return;
        const lw = lw1 + lw2;
        otherMap.set(nm, otherMap.has(nm) ? logAddExp(otherMap.get(nm)!, lw) : lw);
      });
    });

    const logWeightByMi: NumMap = new Map();
    comp.countByM.forEach((_, m_i) => {
      let lwSum = -Infinity;
      otherMap.forEach((lwOther, mOther) => {
        const mU = M_rem - m_i - mOther;
        if (mU < 0 || mU > U) return;
        lwSum = logAddExp(lwSum, lwOther + logComb(U, mU));
      });
      if (lwSum > -Infinity) logWeightByMi.set(m_i, lwSum);
    });

    comp.vars.forEach((v, vi) => {
      let logNum = -Infinity;
      comp.cellByM![vi].forEach((kCnt, m_i) => {
        const lwW = logWeightByMi.get(m_i);
        if (lwW !== undefined) logNum = logAddExp(logNum, Math.log(kCnt) + lwW);
      });
      probs[v] = (logZ === -Infinity || logNum === -Infinity) ? 0 : clamp(Math.exp(logNum - logZ), 0, 1);
    });
  }

  let safeCount = 0;
  let mineCount = 0;
  let minProb: number | null = 2;
  for (let i = 0; i < totalCells; i++) {
    if (rev[i] === 1) continue;
    const p = probs[i];
    if (p < 0) continue;
    if (p <= 1e-5) safeCount++;
    else if (p >= 1 - 1e-5) mineCount++;
    if (p < minProb) minProb = p;
  }
  if (minProb > 1) minProb = null;

  if (safeCount === 0 && minProb !== null) {
    for (let i = 0; i < totalCells; i++) {
      if (rev[i] === 0 && probs[i] >= 0 && Math.abs(probs[i] - minProb) <= 1e-4) bestMask[i] = 1;
    }
  }

  return {
    probs, frontierMask, bestMask,
    safeCount, mineCount, minProb, outsideProb,
    isApprox, elapsedMs: performance.now() - t0, hasData: true,
  };
}
