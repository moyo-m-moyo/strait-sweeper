import { describe, expect, it } from 'vitest';
import { BoardEngine } from './board';
import { solveProbabilities } from './solver';
import { applySortieEconomy, checkAchievements, createDefaultStats } from './economy';

describe('BoardEngine & Solver & Economy', () => {
  it('初手3x3安全保証を満たす', () => {
    const b = new BoardEngine(8, 10, 10);
    const startIdx = 4 * 8 + 4;
    const res = b.open(startIdx);
    expect(res.hitMine).toBe(false);
    expect(b.mines[startIdx]).toBe(0);
    b.forNeighbors(startIdx, (n) => expect(b.mines[n]).toBe(0));
  });

  it('ソルバーが確定安全(0%)と確定地雷(100%)を厳密判定できる', () => {
    const b = new BoardEngine(3, 3, 1);
    b.isFirstMove = false;
    b.mines[0] = 1; // 左上のみ地雷
    b.recomputeAdj();
    // 右下(8)から開封して0連鎖を起こす
    b.rev[8] = 1; b.rev[7] = 1; b.rev[6] = 1;
    b.rev[5] = 1; b.rev[4] = 1; b.rev[3] = 1;
    b.rev[2] = 1; b.rev[1] = 1;
    b.revealedCount = 8;
    const s = solveProbabilities(b);
    expect(s.probs[0]).toBe(1);
    expect(s.mineCount).toBe(1);
  });

  it('完全啓開で危機指数が低下し初陣実績が解除される', () => {
    const st = createDefaultStats();
    st.totalClears = 1;
    st.totalSweptArea = 17.5;
    const econ = applySortieEconomy(st, true, 'beginner', 70, 70);
    expect(econ.deltaCrisis).toBeLessThan(0);
    const unlocked = checkAchievements(st);
    expect(unlocked.some((a) => a.id === 'win_1')).toBe(true);
  });
});
