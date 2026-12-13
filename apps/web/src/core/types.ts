export type DiffKey = 'beginner' | 'intermediate' | 'expert';

export type PresetConfig = {
  name: string;
  pcCols: number;
  pcRows: number;
  m8Rows: number;
  totalCells: number;
  mines: number;
  weight: number;
};

export const CELL_SIZE = 36;
export const CELL_GAP = 2;
export const CELL_PITCH = CELL_SIZE + CELL_GAP;
export const BOARD_PAD = 6;
export const FLICK_THRESHOLD = 18;
export const NM2_PER_CELL = 0.25;

export const PRESETS: Record<DiffKey, PresetConfig> = {
  beginner:     { name: '初級', pcCols: 9,  pcRows: 9,  m8Rows: 10, totalCells: 80,  mines: 10, weight: 0.7 },
  intermediate: { name: '中級', pcCols: 16, pcRows: 16, m8Rows: 32, totalCells: 256, mines: 40, weight: 1.0 },
  expert:       { name: '上級', pcCols: 24, pcRows: 20, m8Rows: 60, totalCells: 480, mines: 99, weight: 1.45 },
};

export type RankDef = { level: number; wins: number; area: number; title: string };

export const RANKS: RankDef[] = [
  { level: 0, wins: 0,   area: 0,    title: '見習い掃海員' },
  { level: 1, wins: 3,   area: 60,   title: '沿海掃海士' },
  { level: 2, wins: 8,   area: 200,  title: '航路啓開班長' },
  { level: 3, wins: 15,  area: 450,  title: '機雷戦隊司令' },
  { level: 4, wins: 30,  area: 900,  title: 'ホルムズ防衛准将' },
  { level: 5, wins: 60,  area: 1800, title: '国際海峡統合司令官' },
  { level: 6, wins: 100, area: 3500, title: '掃海の極み・海峡の守護神' },
];

export type DiffStats = {
  clears: number;
  bestTime: number | null;
  bestCoverage: number;
};

export type EconomyHistoryItem = {
  time: string;
  diffName: string;
  ratingLabel: string;
  sweptArea: number;
  pct: number;
  deltaCrisis: number;
  brent: number;
  headline: string;
};

export type PlayerStats = {
  totalClears: number;
  totalPlays: number;
  currentStreak: number;
  maxStreak: number;
  corridorSaves: number;
  totalOpened: number;
  totalSweptArea: number;
  totalChords: number;
  totalFlags: number;
  diff: Record<DiffKey, DiffStats>;
  flags: {
    corridor50: boolean;
    lateGrit75: boolean;
    noFlag: boolean;
    chordMaster: boolean;
    speedBeg: boolean;
    speedInt: boolean;
    speedExp: boolean;
    crisisBreakwater: boolean;
    oilUnder80: boolean;
    worldSavior: boolean;
  };
  economy: {
    crisis: number;
    lastDeltaCrisis: number;
    minCrisis: number;
    maxCrisis: number;
    experiencedEmergency90: boolean;
    lastHeadline: string;
    history: EconomyHistoryItem[];
  };
  unlocked: Record<string, string>;
};

export type SolverResult = {
  probs: Float32Array;
  frontierMask: Uint8Array;
  bestMask: Uint8Array;
  safeCount: number;
  mineCount: number;
  minProb: number | null;
  outsideProb: number | null;
  isApprox: boolean;
  elapsedMs: number;
  hasData: boolean;
};

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
