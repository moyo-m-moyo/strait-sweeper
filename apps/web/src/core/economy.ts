import {
  clamp,
  NM2_PER_CELL,
  PRESETS,
  RANKS,
  round1,
  round2,
  type DiffKey,
  type PlayerStats,
  type RankDef,
} from './types';

export type AchievementCat = 'victory' | 'area' | 'skill' | 'economy';

export type AchievementDef = {
  id: string;
  cat: AchievementCat;
  icon: string;
  name: string;
  desc: string;
  target: number;
  getVal: (s: PlayerStats) => number;
};

export const ACHIEVEMENTS: AchievementDef[] = [
  // 勝利 & 難易度 (7)
  { id: 'win_1',    cat: 'victory', icon: '⚓', name: '初陣の掃海',     desc: '初めて掃海作戦を完遂（1勝）する', target: 1,   getVal: (s) => s.totalClears },
  { id: 'win_10',   cat: 'victory', icon: '🛡️', name: '熟練の掃海士',   desc: '累計10勝を達成する', target: 10,  getVal: (s) => s.totalClears },
  { id: 'win_30',   cat: 'victory', icon: '🎖️', name: '歴戦の司令官',   desc: '累計30勝を達成する', target: 30,  getVal: (s) => s.totalClears },
  { id: 'win_100',  cat: 'victory', icon: '👑', name: '不沈の提督',     desc: '累計100勝を達成する', target: 100, getVal: (s) => s.totalClears },
  { id: 'diff_int', cat: 'victory', icon: '🥈', name: '中級航路制覇',   desc: '中級を1回クリアする', target: 1,   getVal: (s) => s.diff.intermediate.clears },
  { id: 'diff_exp', cat: 'victory', icon: '🥇', name: '上級海峡制覇',   desc: '上級を1回クリアする', target: 1,   getVal: (s) => s.diff.expert.clears },
  { id: 'exp_5',    cat: 'victory', icon: '🏆', name: '上級マスター',   desc: '上級を5回クリアする', target: 5,   getVal: (s) => s.diff.expert.clears },

  // 掃海面積 & 部分啓開 (10)
  { id: 'corridor_50',  cat: 'area', icon: '🛟', name: '暫定回廊の死守', desc: '敗北時に掃海率50%以上を達成し封鎖を阻止する', target: 1, getVal: (s) => (s.flags.corridor50 ? 1 : 0) },
  { id: 'late_grit_75', cat: 'area', icon: '🔥', name: '終盤の意地',     desc: '敗北時に掃海率75%以上を達成し市況を反転改善する', target: 1, getVal: (s) => (s.flags.lateGrit75 ? 1 : 0) },
  { id: 'exp_cov_50',   cat: 'area', icon: '⚔️', name: '血路を拓く者',   desc: '上級で掃海率50%以上を達成する（勝敗不問）', target: 1, getVal: (s) => (s.diff.expert.bestCoverage >= 50 ? 1 : 0) },
  { id: 'exp_cov_80',   cat: 'area', icon: '🧭', name: 'Qルート開拓者',  desc: '上級で掃海率80%以上を達成する（勝敗不問）', target: 1, getVal: (s) => (s.diff.expert.bestCoverage >= 80 ? 1 : 0) },
  { id: 'corridor_5',   cat: 'area', icon: '🚢', name: '不屈の掃海隊',   desc: '暫定回廊確保（敗北時50%以上）を累計5回達成する', target: 5,  getVal: (s) => s.corridorSaves },
  { id: 'corridor_15',  cat: 'area', icon: '⚓', name: '航路維持の要',   desc: '暫定回廊確保（敗北時50%以上）を累計15回達成する', target: 15, getVal: (s) => s.corridorSaves },
  { id: 'area_100',     cat: 'area', icon: '🗺️', name: '広域掃海 I',     desc: '累計掃海面積 100 NM²（最狭部片側レーン相当）', target: 100,  getVal: (s) => Math.floor(s.totalSweptArea) },
  { id: 'area_500',     cat: 'area', icon: '🌊', name: '広域掃海 II',    desc: '累計掃海面積 500 NM²（国際通航分離帯TSS相当）', target: 500,  getVal: (s) => Math.floor(s.totalSweptArea) },
  { id: 'area_1500',    cat: 'area', icon: '🌐', name: '広域掃海 III',   desc: '累計掃海面積 1,500 NM²（ホルムズ〜オマーン湾海域相当）', target: 1500, getVal: (s) => Math.floor(s.totalSweptArea) },
  { id: 'area_3500',    cat: 'area', icon: '💎', name: '蒼海測量師',     desc: '累計掃海面積 3,500 NM²（ペルシャ湾広域海図完成）', target: 3500, getVal: (s) => Math.floor(s.totalSweptArea) },

  // 技術 & スピード (7)
  { id: 'streak_3',  cat: 'skill', icon: '⚡', name: '3連勝',           desc: '3回連続でクリアする', target: 3, getVal: (s) => s.maxStreak },
  { id: 'streak_5',  cat: 'skill', icon: '☄️', name: '5連勝',           desc: '5回連続でクリアする', target: 5, getVal: (s) => s.maxStreak },
  { id: 'no_flag',   cat: 'skill', icon: '🚫', name: 'ノーフラグ勝利',   desc: '旗を1本も立てずにクリアする', target: 1, getVal: (s) => (s.flags.noFlag ? 1 : 0) },
  { id: 'chord_10',  cat: 'skill', icon: '👉', name: '一括開封の達人',   desc: '1戦で右スワイプ一括開封を10回以上実行してクリアする', target: 1, getVal: (s) => (s.flags.chordMaster ? 1 : 0) },
  { id: 'speed_beg', cat: 'skill', icon: '⏱️', name: '迅速掃海・初級',   desc: '初級を45秒以内でクリアする', target: 1, getVal: (s) => (s.flags.speedBeg ? 1 : 0) },
  { id: 'speed_int', cat: 'skill', icon: '🚀', name: '迅速掃海・中級',   desc: '中級を180秒以内でクリアする', target: 1, getVal: (s) => (s.flags.speedInt ? 1 : 0) },
  { id: 'flags_100', cat: 'skill', icon: '🚩', name: '機雷識別官',       desc: '累計100本の旗を設置する', target: 100, getVal: (s) => s.totalFlags },

  // 経済 (4)
  { id: 'econ_calm',   cat: 'economy', icon: '🕊️', name: '穏やかな海峡',     desc: '海峡危機指数15以下を達成する', target: 1, getVal: (s) => (s.economy.minCrisis <= 15 ? 1 : 0) },
  { id: 'econ_break',  cat: 'economy', icon: '🧱', name: '危機の防波堤',     desc: '危機指数75以上の状態から、掃海率75%以上またはクリアで市況を反転させる', target: 1, getVal: (s) => (s.flags.crisisBreakwater ? 1 : 0) },
  { id: 'econ_oil80',  cat: 'economy', icon: '🛢️', name: '原油相場鎮静化',   desc: 'ブレント原油 $80.0/bbl 以下を達成する', target: 1, getVal: (s) => (s.flags.oilUnder80 ? 1 : 0) },
  { id: 'econ_savior', cat: 'economy', icon: '🌍', name: '世界経済の救世主', desc: '危機指数90以上の非常事態を経験した後、危機指数30以下まで回復させる', target: 1, getVal: (s) => (s.flags.worldSavior ? 1 : 0) },
];

export function createDefaultStats(): PlayerStats {
  return {
    totalClears: 0,
    totalPlays: 0,
    currentStreak: 0,
    maxStreak: 0,
    corridorSaves: 0,
    totalOpened: 0,
    totalSweptArea: 0,
    totalChords: 0,
    totalFlags: 0,
    diff: {
      beginner:     { clears: 0, bestTime: null, bestCoverage: 0 },
      intermediate: { clears: 0, bestTime: null, bestCoverage: 0 },
      expert:       { clears: 0, bestTime: null, bestCoverage: 0 },
    },
    flags: {
      corridor50: false, lateGrit75: false, noFlag: false, chordMaster: false,
      speedBeg: false, speedInt: false, speedExp: false,
      crisisBreakwater: false, oilUnder80: false, worldSavior: false,
    },
    economy: {
      crisis: 35,
      lastDeltaCrisis: 0,
      minCrisis: 35,
      maxCrisis: 35,
      experiencedEmergency90: false,
      lastHeadline: 'ホルムズ海峡は通常監視体制。掃海面積の拡大が国際航路の安全を左右します。',
      history: [],
    },
    unlocked: {},
  };
}

export function normalizeStats(raw: unknown): PlayerStats {
  const def = createDefaultStats();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Record<string, any>;
  const opened = Number(r.totalOpened) || 0;
  const sweptArea = typeof r.totalSweptArea === 'number'
    ? round2(r.totalSweptArea)
    : round2(opened * NM2_PER_CELL);
  const ec = (r.economy && typeof r.economy === 'object') ? r.economy : {};
  const crisis = typeof ec.crisis === 'number' ? Math.round(clamp(ec.crisis, 0, 100)) : 35;
  const normDiff = (d: any) => ({
    clears: Number(d?.clears) || 0,
    bestTime: typeof d?.bestTime === 'number' ? d.bestTime : null,
    bestCoverage: Math.round(clamp(Number(d?.bestCoverage) || (Number(d?.clears) > 0 ? 100 : 0), 0, 100)),
  });
  const fl = (r.flags && typeof r.flags === 'object') ? r.flags : {};

  return {
    totalClears: Number(r.totalClears) || 0,
    totalPlays: Number(r.totalPlays) || 0,
    currentStreak: Number(r.currentStreak) || 0,
    maxStreak: Number(r.maxStreak) || 0,
    corridorSaves: Number(r.corridorSaves) || 0,
    totalOpened: opened,
    totalSweptArea: sweptArea,
    totalChords: Number(r.totalChords) || 0,
    totalFlags: Number(r.totalFlags) || 0,
    diff: {
      beginner: normDiff(r.diff?.beginner),
      intermediate: normDiff(r.diff?.intermediate),
      expert: normDiff(r.diff?.expert),
    },
    flags: {
      corridor50: Boolean(fl.corridor50),
      lateGrit75: Boolean(fl.lateGrit75),
      noFlag: Boolean(fl.noFlag),
      chordMaster: Boolean(fl.chordMaster),
      speedBeg: Boolean(fl.speedBeg),
      speedInt: Boolean(fl.speedInt),
      speedExp: Boolean(fl.speedExp),
      crisisBreakwater: Boolean(fl.crisisBreakwater),
      oilUnder80: Boolean(fl.oilUnder80),
      worldSavior: Boolean(fl.worldSavior),
    },
    economy: {
      crisis,
      lastDeltaCrisis: Number(ec.lastDeltaCrisis) || 0,
      minCrisis: typeof ec.minCrisis === 'number' ? Math.min(crisis, ec.minCrisis) : crisis,
      maxCrisis: typeof ec.maxCrisis === 'number' ? Math.max(crisis, ec.maxCrisis) : crisis,
      experiencedEmergency90: Boolean(ec.experiencedEmergency90) || crisis >= 90,
      lastHeadline: typeof ec.lastHeadline === 'string' && ec.lastHeadline ? ec.lastHeadline : def.economy.lastHeadline,
      history: Array.isArray(ec.history) ? ec.history.slice(0, 20) : [],
    },
    unlocked: r.unlocked && typeof r.unlocked === 'object' ? { ...r.unlocked } : {},
  };
}

export function computeMacroIndicators(crisis: number, totalArea: number) {
  const hydroBuffer = Math.min(3.5, (totalArea / 3500) * 3.5);
  const brent = round1(Math.max(64.5, 68 + (crisis / 100) * 127 - hydroBuffer));
  const transit = Math.max(8, Math.round(100 - crisis * 0.92));
  const warRisk = (0.05 + Math.pow(crisis / 100, 1.8) * 6.45).toFixed(2);

  let cpiLabel = '安定 (+1.8%)';
  let statusLabel = '完全安全航行';
  let statusClass = 'lane-safe';
  let pillClass = 'pill-safe';

  if (crisis <= 15) {
    cpiLabel = '安定 (+1.8%)'; statusLabel = '完全安全航行'; statusClass = 'lane-safe'; pillClass = 'pill-safe';
  } else if (crisis <= 35) {
    cpiLabel = '緩やか (+2.4%)'; statusLabel = '通常監視体制'; statusClass = 'lane-safe'; pillClass = 'pill-safe';
  } else if (crisis <= 58) {
    cpiLabel = '警戒 (+3.6%)'; statusLabel = '護送船団・暫定回廊'; statusClass = 'lane-warn'; pillClass = 'pill-warn';
  } else if (crisis <= 79) {
    cpiLabel = 'スタグフレーション懸念 (+5.8%)'; statusLabel = '通航規制・警戒海域'; statusClass = 'lane-warn'; pillClass = 'pill-warn';
  } else {
    cpiLabel = 'エネルギー危機 (+9.4%)'; statusLabel = '封鎖危機・非常事態'; statusClass = 'lane-danger'; pillClass = 'pill-danger';
  }

  return { brent, transit, warRisk, cpiLabel, statusLabel, statusClass, pillClass };
}

export function applySortieEconomy(
  stats: PlayerStats,
  isWin: boolean,
  diffKey: DiffKey,
  sweptCells: number,
  totalSafeCells: number
) {
  const preset = PRESETS[diffKey];
  const W = preset.weight;
  const ec = stats.economy;
  const prevCrisis = ec.crisis;
  const sweptArea = round2(sweptCells * NM2_PER_CELL);
  const ratio = totalSafeCells > 0 ? sweptCells / totalSafeCells : 0;
  const pct = Math.round(ratio * 100);

  let deltaCrisis = 0;
  let ratingLabel = '';
  let bannerType: 'win' | 'corridor' | 'warn' | 'lose' = 'lose';
  let headline = '';

  if (isWin) {
    deltaCrisis = -Math.round(14 * W);
    ratingLabel = '完全啓開';
    bannerType = 'win';
    headline = `【完全啓開】${preset.name}海域（${sweptArea.toFixed(1)} NM² / 100%）の掃海を完遂。国際通航分離帯（TSS）の安全宣言によりタンカー滞留が解消し、ブレント原油とロイズ戦争保険料が大幅低下。`;
    if (prevCrisis >= 75) stats.flags.crisisBreakwater = true;
  } else if (ratio >= 0.75) {
    deltaCrisis = -Math.round((4 + (ratio - 0.75) * 16) * W);
    ratingLabel = '実質啓開';
    bannerType = 'corridor';
    stats.flags.lateGrit75 = true;
    stats.flags.corridor50 = true;
    stats.corridorSaves++;
    if (prevCrisis >= 75) stats.flags.crisisBreakwater = true;
    headline = `【実質啓開】終盤で残存機雷に触雷するも、広域啓開（${sweptArea.toFixed(1)} NM² / ${pct}%）により国際航路の大部分が再開。原油先物は一時急騰後に反落。`;
  } else if (ratio >= 0.5) {
    deltaCrisis = W >= 1.4 || sweptArea >= 45 ? -2 : diffKey === 'intermediate' ? 0 : 2;
    ratingLabel = '暫定回廊確保';
    bannerType = 'corridor';
    stats.flags.corridor50 = true;
    stats.corridorSaves++;
    headline = `【暫定回廊】掃海艇が中盤で触雷・撤収するも、先行確保した暫定安全回廊（Qルート・${sweptArea.toFixed(1)} NM² / ${pct}%）でVLCCの単線交互通航を維持。全面封鎖を阻止。`;
  } else if (ratio >= 0.25) {
    deltaCrisis = Math.round(5 * (1.2 - ratio) * (W === 1.45 ? 0.85 : 1));
    ratingLabel = '限定的掃海';
    bannerType = 'warn';
    headline = `【限定的掃海】一部海域（${sweptArea.toFixed(1)} NM² / ${pct}%）の安全確認に留まり撤収。迂回航行の遅延によりロイズ戦争保険料が小幅上昇。`;
  } else {
    deltaCrisis = Math.round(12 * (W === 1.45 ? 0.85 : 1));
    ratingLabel = '啓開失敗';
    bannerType = 'lose';
    headline = `【啓開失敗】作戦序盤（${sweptArea.toFixed(1)} NM² / ${pct}%）で触雷し艦隊後退。ホルムズ海峡の機雷脅威が再燃し、ブレント原油とアジア向けLNGスポット価格が急騰。`;
  }

  ec.crisis = clamp(prevCrisis + deltaCrisis, 0, 100);
  ec.lastDeltaCrisis = ec.crisis - prevCrisis;
  ec.minCrisis = Math.min(ec.minCrisis, ec.crisis);
  ec.maxCrisis = Math.max(ec.maxCrisis, ec.crisis);
  if (ec.crisis >= 90) ec.experiencedEmergency90 = true;
  if (ec.experiencedEmergency90 && ec.crisis <= 30) stats.flags.worldSavior = true;

  const macro = computeMacroIndicators(ec.crisis, stats.totalSweptArea);
  if (macro.brent <= 80.0) stats.flags.oilUnder80 = true;
  ec.lastHeadline = headline;

  const now = new Date();
  const timeStr = `${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  ec.history.unshift({
    time: timeStr,
    diffName: preset.name,
    ratingLabel,
    sweptArea,
    pct,
    deltaCrisis: ec.lastDeltaCrisis,
    brent: macro.brent,
    headline,
  });
  if (ec.history.length > 20) ec.history.length = 20;

  return { ratingLabel, bannerType, sweptArea, pct, deltaCrisis: ec.lastDeltaCrisis, brent: macro.brent, headline };
}

export function getRankInfo(clears: number, area: number): { current: RankDef; next: RankDef | null } {
  let current = RANKS[0];
  let next: RankDef | null = null;
  for (let i = 0; i < RANKS.length; i++) {
    if (clears >= RANKS[i].wins || area >= RANKS[i].area) {
      current = RANKS[i];
      next = RANKS[i + 1] || null;
    }
  }
  return { current, next };
}

export function checkAchievements(stats: PlayerStats): AchievementDef[] {
  const newlyUnlocked: AchievementDef[] = [];
  const now = new Date().toISOString();
  for (const ach of ACHIEVEMENTS) {
    if (stats.unlocked[ach.id]) continue;
    if (ach.getVal(stats) >= ach.target) {
      stats.unlocked[ach.id] = now;
      newlyUnlocked.push(ach);
    }
  }
  return newlyUnlocked;
}
