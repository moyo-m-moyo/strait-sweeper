import './ui/styles.css';
import { BoardEngine } from './core/board';
import { solveProbabilities } from './core/solver';
import {
  ACHIEVEMENTS, applySortieEconomy, checkAchievements,
  computeMacroIndicators, createDefaultStats, getRankInfo, normalizeStats,
} from './core/economy';
import {
  BOARD_PAD, CELL_GAP, CELL_PITCH, CELL_SIZE, clamp,
  FLICK_THRESHOLD, NM2_PER_CELL, PRESETS, round1, round2,
  type DiffKey, type PlayerStats, type SolverResult,
} from './core/types';
import { CanvasRenderer, type GestureVisual } from './ui/canvasRenderer';
import {
  getSession, initAuth, loadProfileRecord, postShareToBluesky,
  savePlayRecord, saveProfileRecord, signIn, signOut,
} from './atproto/client';
import { fetchStats, reportPlay, type StraitStats } from './stats/client';

const STORAGE_KEY = 'hormuz_minesweeper_v4';
const APP_URL = 'https://moyo-m-moyo.github.io/strait-sweeper/';

const byId = (id: string): HTMLElement => document.getElementById(id)!;
const safeVibrate = (ms: number) => { try { navigator.vibrate?.(ms); } catch {} };

function loadLocalStats(): PlayerStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeStats(JSON.parse(raw)) : createDefaultStats();
  } catch { return createDefaultStats(); }
}
function saveLocalStats(s: PlayerStats) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch {}
}

function computeGridDimensions(diffKey: DiffKey) {
  const preset = PRESETS[diffKey];
  const vw = window.innerWidth || 360;
  if (vw < 600) {
    if (vw >= 336) return { cols: 8, rows: preset.m8Rows, mines: preset.mines };
    const fit = Math.max(6, Math.floor((vw - 36 + CELL_GAP) / CELL_PITCH));
    return { cols: fit, rows: Math.round(preset.totalCells / fit), mines: preset.mines };
  }
  const maxFit = Math.max(8, Math.floor((vw - 56 + CELL_GAP) / CELL_PITCH));
  const c = Math.min(preset.pcCols, maxFit);
  return { cols: c, rows: c === preset.pcCols ? preset.pcRows : Math.round(preset.totalCells / c), mines: preset.mines };
}

let stats: PlayerStats = loadLocalStats();
let globalStats: StraitStats | null = null;
let currentDiff: DiffKey = 'beginner';
let board = new BoardEngine(8, 10, 10);
let solverResult: SolverResult | null = null;
let isTrainingMode = false;
let usedTrainingInGame = false;
let showOutsideProb = true;
let interactionMode: 'flick' | 'scroll' = 'flick';
let currentAchFilter = 'all';

let playRecorded = false;
let gameUsedFlag = false;
let gameChordsCount = 0;
let timerId: number | null = null;
let elapsedSeconds = 0;
let solveGen = 0;
let solveTimer: number | null = null;

type ActiveGesture = GestureVisual & { pointerId: number; startX: number; startY: number; crossed: boolean };
const activePointers = new Map<number, { x: number; y: number }>();
let twoFingerLastAvgY: number | null = null;
let gesture: ActiveGesture | null = null;
let railDragId: number | null = null;

const canvas = byId('board-canvas') as HTMLCanvasElement;
const boardViewport = byId('board-viewport');
const scrollRail = byId('scroll-rail');
const scrollThumb = byId('scroll-thumb');
const flickIndicator = byId('flick-indicator');
const toastContainer = byId('toast-container');
const statusBanner = byId('status-banner');
const modal = byId('achievements-modal');

const renderer = new CanvasRenderer(canvas, () => ({
  board, solver: solverResult, isTrainingMode, showOutsideProb, gesture,
}));
function showToast(msg: string) {
  const el = document.createElement('div');
  el.className = 'toast-item';
  el.textContent = msg;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}
function stopTimer() { if (timerId !== null) { clearInterval(timerId); timerId = null; } }
function startTimer() {
  stopTimer();
  timerId = window.setInterval(() => {
    elapsedSeconds = Math.min(999, elapsedSeconds + 1);
    byId('timer').textContent = String(elapsedSeconds).padStart(3, '0');
  }, 1000);
}
function updateHeaderUI() {
  const rem = board.totalMines - board.flagsCount;
  byId('mines-left').textContent = rem < 0
    ? '-' + String(Math.min(99, Math.abs(rem))).padStart(2, '0')
    : String(Math.min(999, rem)).padStart(3, '0');
  byId('timer').textContent = String(elapsedSeconds).padStart(3, '0');
  byId('status-icon').textContent = board.isGameWon ? '😎' : board.isGameOver ? '😵' : '🙂';
  byId('btn-atproto').classList.toggle('atp-on', Boolean(getSession()));
}
function updateHeaderAchBadge() {
  const label = `${Object.keys(stats.unlocked).length}/${ACHIEVEMENTS.length}`;
  byId('header-ach-count').textContent = label;
  byId('tab-ach-count').textContent = label;
}
function updateLiveSweptUI() {
  const totalSafe = Math.max(1, board.totalCells - board.totalMines);
  const pct = Math.round((board.revealedCount / totalSafe) * 100);
  byId('ticker-swept').textContent = `掃海 ${pct}% (${(board.revealedCount * NM2_PER_CELL).toFixed(1)} NM²)`;
}
function updateTickerUI() {
  const ec = stats.economy;
  const macro = computeMacroIndicators(ec.crisis, stats.totalSweptArea);
  byId('ticker-brent').textContent = macro.brent.toFixed(1);
  const pill = byId('ticker-crisis-pill');
  pill.textContent = `危機${ec.crisis}`;
  pill.className = `crisis-pill ${macro.pillClass}`;
  const arrow = byId('ticker-arrow');
  if (ec.lastDeltaCrisis > 0) { arrow.textContent = '▲'; arrow.className = 'delta-up'; }
  else if (ec.lastDeltaCrisis < 0) { arrow.textContent = '▼'; arrow.className = 'delta-down'; }
  else { arrow.textContent = '→'; arrow.className = 'delta-flat'; }
  byId('ticker-global-rate').textContent = globalStats ? `国際航路 ${globalStats.operatingRate}%` : '国際航路 --%';
  updateLiveSweptUI();
}
async function refreshGlobalStats() {
  try { globalStats = await fetchStats(); updateTickerUI(); } catch {}
}
function updateScrollRailUI() {
  const maxScroll = boardViewport.scrollHeight - boardViewport.clientHeight;
  if (maxScroll <= 4) { scrollRail.classList.add('hidden'); return; }
  scrollRail.classList.remove('hidden');
  const railH = scrollRail.clientHeight || 200;
  const usableH = Math.max(20, railH - 6);
  const thumbH = Math.max(34, Math.round(usableH * (boardViewport.clientHeight / boardViewport.scrollHeight)));
  const thumbTop = 3 + Math.round((usableH - thumbH) * (boardViewport.scrollTop / maxScroll));
  scrollThumb.style.height = `${thumbH}px`;
  scrollThumb.style.top = `${thumbTop}px`;
}
function updateTrainingBarUI() {
  byId('btn-training').classList.toggle('train-on', isTrainingMode);
  const bar = byId('training-bar');
  if (!isTrainingMode) { bar.classList.add('hidden'); requestAnimationFrame(updateScrollRailUI); return; }
  bar.classList.remove('hidden');
  byId('btn-toggle-outside').textContent = showOutsideProb ? '遠方:ON' : '遠方:OFF';
  if (!solverResult || !solverResult.hasData) {
    byId('tr-safe').textContent = '安全:0'; byId('tr-mine').textContent = '確雷:0';
    byId('tr-min').textContent = '最小:--%'; byId('tr-out').textContent = '遠方:--%'; byId('tr-mode').textContent = '計算中...';
  } else {
    byId('tr-safe').textContent = `安全:${solverResult.safeCount}`;
    byId('tr-mine').textContent = `確雷:${solverResult.mineCount}`;
    byId('tr-min').textContent = solverResult.minProb !== null ? `最小:${Math.round(solverResult.minProb * 100)}%` : '最小:--%';
    byId('tr-out').textContent = solverResult.outsideProb !== null ? `遠方:${Math.round(solverResult.outsideProb * 100)}%` : '遠方:--%';
    byId('tr-mode').textContent = `${solverResult.isApprox ? '近似' : '厳密'}(${solverResult.elapsedMs.toFixed(1)}ms)`;
  }
  requestAnimationFrame(updateScrollRailUI);
}
function scheduleSolver() {
  if (!isTrainingMode) return;
  const gen = ++solveGen;
  if (solveTimer !== null) clearTimeout(solveTimer);
  solveTimer = window.setTimeout(() => {
    solveTimer = null;
    if (gen !== solveGen || !isTrainingMode) return;
    solverResult = solveProbabilities(board);
    updateTrainingBarUI();
    renderer.markDirty();
  }, 0);
}
function cancelGesture() {
  if (!gesture) return;
  gesture = null;
  flickIndicator.className = 'flick-indicator hidden';
  renderer.markDirty();
}
function initGame(diffKey: DiffKey) {
  currentDiff = diffKey;
  const dims = computeGridDimensions(diffKey);
  board = new BoardEngine(dims.cols, dims.rows, dims.mines);
  solverResult = null; playRecorded = false; gameUsedFlag = false; gameChordsCount = 0;
  usedTrainingInGame = isTrainingMode;
  solveGen++; if (solveTimer !== null) { clearTimeout(solveTimer); solveTimer = null; }
  stopTimer(); elapsedSeconds = 0; cancelGesture(); activePointers.clear(); twoFingerLastAvgY = null;
  byId('grid-size-badge').textContent = `${board.cols}×${board.rows}`;
  document.querySelectorAll('.diff-btn').forEach((el) => {
    const b = el as HTMLButtonElement;
    b.classList.toggle('active', b.dataset.diff === currentDiff);
  });
  statusBanner.className = 'status-banner hidden';
  updateHeaderUI(); updateTickerUI(); updateHeaderAchBadge();
  renderer.resize(board.cols, board.rows);
  boardViewport.scrollTop = 0;
  if (isTrainingMode) scheduleSolver(); else updateTrainingBarUI();
  requestAnimationFrame(updateScrollRailUI);
}

async function syncSortieToAtProto(cleared: boolean, sweptCells: number) {
  if (!getSession() || usedTrainingInGame) return;
  try {
    const uri = await savePlayRecord({
      mode: 'normal', difficulty: currentDiff, cols: board.cols, rows: board.rows, mines: board.totalMines,
      cleared, sweptNm2: Math.round(sweptCells * NM2_PER_CELL * 100), elapsedMs: elapsedSeconds * 1000,
      chords: gameChordsCount, flags: board.flagsCount,
    });
    await reportPlay(uri);
    await saveProfileRecord(stats);
    await refreshGlobalStats();
    showToast('🦋 PDS保存＆国際航路稼働率へ反映しました');
  } catch (e) { console.error('ATProto sync failed:', e); }
}

function handleAfterReveal(newlyOpened: number, hitMine: boolean, won: boolean) {
  if (newlyOpened > 0 && !usedTrainingInGame) {
    const prevRank = getRankInfo(stats.totalClears, stats.totalSweptArea).current.level;
    stats.totalOpened += newlyOpened;
    stats.totalSweptArea = round2(stats.totalSweptArea + newlyOpened * NM2_PER_CELL);
    const nextRank = getRankInfo(stats.totalClears, stats.totalSweptArea).current;
    if (nextRank.level > prevRank) showToast(`🎖️ 昇進！ ${nextRank.title}`);
    const unlocked = checkAchievements(stats);
    saveLocalStats(stats);
    if (unlocked.length > 0) { updateHeaderAchBadge(); unlocked.forEach((a) => showToast(`🏆 実績解除: ${a.icon} ${a.name}`)); }
  }
  updateLiveSweptUI();
  if (won || hitMine) {
    stopTimer();
    const totalSafe = board.totalCells - board.totalMines;
    if (usedTrainingInGame) {
      updateHeaderUI();
      const area = round2(board.revealedCount * NM2_PER_CELL);
      const pct = Math.round((board.revealedCount / Math.max(1, totalSafe)) * 100);
      statusBanner.innerHTML = `<div class="banner-top"><span class="rating-tag">🎓 演習海域</span><span>${won ? '演習クリア' : '演習終了'}｜${area.toFixed(1)} NM² (${pct}%) ${elapsedSeconds}秒</span></div><div class="banner-sub">演習海域：戦績・国際統計の対象外</div>`;
      statusBanner.className = `status-banner ${won ? 'corridor' : 'warn'}`;
      renderer.markDirty(); requestAnimationFrame(updateScrollRailUI); return;
    }
    const prevRank = getRankInfo(stats.totalClears, stats.totalSweptArea).current.level;
    if (won) {
      stats.totalClears++; stats.currentStreak++;
      if (stats.currentStreak > stats.maxStreak) stats.maxStreak = stats.currentStreak;
      const d = stats.diff[currentDiff]; d.clears++; d.bestCoverage = 100;
      if (d.bestTime === null || elapsedSeconds < d.bestTime) d.bestTime = elapsedSeconds;
      if (currentDiff === 'beginner' && elapsedSeconds <= 45) stats.flags.speedBeg = true;
      if (currentDiff === 'intermediate' && elapsedSeconds <= 180) stats.flags.speedInt = true;
      if (currentDiff === 'expert' && elapsedSeconds <= 420) stats.flags.speedExp = true;
      if (!gameUsedFlag) stats.flags.noFlag = true;
      if (gameChordsCount >= 10) stats.flags.chordMaster = true;
    } else {
      stats.currentStreak = 0;
      const pct = Math.round((board.revealedCount / Math.max(1, totalSafe)) * 100);
      if (pct > stats.diff[currentDiff].bestCoverage) stats.diff[currentDiff].bestCoverage = pct;
    }
    const econ = applySortieEconomy(stats, won, currentDiff, board.revealedCount, totalSafe);
    const unlocked = checkAchievements(stats);
    saveLocalStats(stats);
    const rank = getRankInfo(stats.totalClears, stats.totalSweptArea);
    if (rank.current.level > prevRank) showToast(`🎖️ 昇進！ ${rank.current.title}`);
    if (unlocked.length > 0) { updateHeaderAchBadge(); unlocked.forEach((a) => showToast(`🏆 実績解除: ${a.icon} ${a.name}`)); }
    updateHeaderUI(); updateTickerUI();
    const sign = econ.deltaCrisis > 0 ? '+' : '';
    const shareHtml = getSession() ? `<button type="button" id="btn-share-bsky" class="share-btn">🦋 戦果をシェア</button>` : '';
    statusBanner.innerHTML = `<div class="banner-top"><div><span class="rating-tag">${econ.ratingLabel}</span> ${econ.sweptArea.toFixed(1)} NM² (${econ.pct}%)｜危機${sign}${econ.deltaCrisis} / $${econ.brent.toFixed(1)}</div>${shareHtml}</div><div class="banner-sub">${econ.headline}</div>`;
    statusBanner.className = `status-banner ${econ.bannerType}`;
    document.getElementById('btn-share-bsky')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget as HTMLButtonElement; btn.disabled = true;
      try {
        const rateStr = globalStats ? `国際航路稼働率 ${globalStats.operatingRate}%` : '';
        await postShareToBluesky(`【Strait Sweeper】${PRESETS[currentDiff].name}海域 ${econ.ratingLabel}（${econ.sweptArea.toFixed(1)} NM² / ${econ.pct}% / ${elapsedSeconds}秒）\n${rateStr}\n${APP_URL}`);
        btn.textContent = '✓ 投稿済み'; showToast('🦋 Blueskyに戦果を投稿しました');
      } catch { btn.disabled = false; showToast('投稿に失敗しました'); }
    });
    void syncSortieToAtProto(won, board.revealedCount);
    requestAnimationFrame(updateScrollRailUI);
  } else if (isTrainingMode) { scheduleSolver(); }
  renderer.markDirty();
}

function executeOpen(idx: number) {
  if (board.isGameOver || board.isGameWon || board.rev[idx] === 1 || board.flag[idx] === 1) return;
  if (board.isFirstMove) { startTimer(); if (!playRecorded && !usedTrainingInGame) { playRecorded = true; stats.totalPlays++; saveLocalStats(stats); } }
  const res = board.open(idx); handleAfterReveal(res.newlyOpened, res.hitMine, res.won);
}
function executeFlag(idx: number) {
  if (board.toggleFlag(idx) === 'flagged') {
    gameUsedFlag = true;
    if (!usedTrainingInGame) {
      stats.totalFlags++; const u = checkAchievements(stats); saveLocalStats(stats);
      if (u.length > 0) { updateHeaderAchBadge(); u.forEach((a) => showToast(`🏆 実績解除: ${a.icon} ${a.name}`)); }
    }
  }
  updateHeaderUI(); renderer.markDirty();
}
function executeChord(idx: number) {
  const res = board.chord(idx); if (!res.executed) return;
  gameChordsCount++; if (!usedTrainingInGame) { stats.totalChords++; saveLocalStats(stats); }
  handleAfterReveal(res.newlyOpened, res.hitMine, res.won);
}
function clientToCellIdx(clientX: number, clientY: number): number {
  const rect = canvas.getBoundingClientRect();
  const x = clientX - rect.left - BOARD_PAD, y = clientY - rect.top - BOARD_PAD;
  if (x < 0 || y < 0) return -1;
  const c = Math.floor(x / CELL_PITCH), r = Math.floor(y / CELL_PITCH);
  return (c < 0 || c >= board.cols || r < 0 || r >= board.rows) ? -1 : r * board.cols + c;
}
function showFlickIndicator(idx: number, text: string, cls: string) {
  const rect = canvas.getBoundingClientRect();
  const r = (idx / board.cols) | 0, c = idx - r * board.cols;
  flickIndicator.textContent = text; flickIndicator.className = `flick-indicator ${cls}`;
  flickIndicator.style.left = `${clamp(rect.left + BOARD_PAD + c * CELL_PITCH + CELL_SIZE / 2, 60, window.innerWidth - 60)}px`;
  flickIndicator.style.top = `${Math.max(36, rect.top + BOARD_PAD + r * CELL_PITCH - 8)}px`;
}
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size >= 2) {
    cancelGesture(); let sumY = 0; activePointers.forEach((p) => { sumY += p.y; });
    twoFingerLastAvgY = sumY / activePointers.size; return;
  }
  if (interactionMode === 'scroll' || board.isGameOver || board.isGameWon) return;
  const idx = clientToCellIdx(e.clientX, e.clientY);
  if (idx < 0 || (board.rev[idx] === 1 && board.adj[idx] === 0)) return;
  gesture = { pointerId: e.pointerId, idx, startX: e.clientX, startY: e.clientY, intent: null, crossed: false, previewIndices: [] };
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  renderer.markDirty();
});
window.addEventListener('pointermove', (e) => {
  if (activePointers.has(e.pointerId)) activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size >= 2) {
    let sumY = 0; activePointers.forEach((p) => { sumY += p.y; });
    const avgY = sumY / activePointers.size;
    if (twoFingerLastAvgY !== null) boardViewport.scrollTop += twoFingerLastAvgY - avgY;
    twoFingerLastAvgY = avgY; return;
  }
  if (!gesture || gesture.pointerId !== e.pointerId) return;
  const dx = e.clientX - gesture.startX, dy = e.clientY - gesture.startY;
  const absX = Math.abs(dx), absY = Math.abs(dy), idx = gesture.idx;
  let nextIntent: GestureVisual['intent'] = null; let nextPreview: number[] = [];
  if (board.rev[idx] === 0) {
    if (board.flag[idx] === 0 && dy <= -FLICK_THRESHOLD && absY >= absX) { nextIntent = 'open'; showFlickIndicator(idx, '↑ 開封', 'ind-open'); }
    else if (dx <= -FLICK_THRESHOLD && absX > absY) { nextIntent = board.flag[idx] === 1 ? 'unflag' : 'flag'; showFlickIndicator(idx, nextIntent === 'unflag' ? '← 旗解除' : '← 🚩 旗', nextIntent === 'unflag' ? 'ind-unflag' : 'ind-flag'); }
    else flickIndicator.className = 'flick-indicator hidden';
  } else if (board.adj[idx] > 0) {
    if (dx >= FLICK_THRESHOLD && absX > absY) {
      const info = board.getChordInfo(idx);
      if (info.flags === info.required && info.targets.length > 0) { nextIntent = 'chord'; nextPreview = info.targets; showFlickIndicator(idx, '→ 一括開封', 'ind-chord'); }
      else { nextIntent = 'chord-disabled'; showFlickIndicator(idx, info.flags !== info.required ? `→ 旗 ${info.flags}/${info.required}` : '→ 対象なし', 'ind-muted'); }
    } else flickIndicator.className = 'flick-indicator hidden';
  }
  const valid = nextIntent === 'open' || nextIntent === 'flag' || nextIntent === 'unflag' || nextIntent === 'chord';
  if (valid && !gesture.crossed) { safeVibrate(12); gesture.crossed = true; } else if (!valid) gesture.crossed = false;
  if (gesture.intent !== nextIntent || gesture.previewIndices.length !== nextPreview.length) { gesture.intent = nextIntent; gesture.previewIndices = nextPreview; renderer.markDirty(); }
});
function onPointerEnd(e: PointerEvent, exec: boolean) {
  activePointers.delete(e.pointerId); if (activePointers.size < 2) twoFingerLastAvgY = null;
  if (!gesture || gesture.pointerId !== e.pointerId) return;
  const { idx, intent } = gesture;
  try { if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId); } catch {}
  cancelGesture(); if (!exec || !intent) return;
  if (intent === 'open') { safeVibrate(12); executeOpen(idx); }
  else if (intent === 'flag' || intent === 'unflag') { safeVibrate(12); executeFlag(idx); }
  else if (intent === 'chord') { safeVibrate(12); executeChord(idx); }
}
window.addEventListener('pointerup', (e) => onPointerEnd(e, true));
window.addEventListener('pointercancel', (e) => onPointerEnd(e, false));
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
boardViewport.addEventListener('scroll', updateScrollRailUI, { passive: true });
function scrollFromRailY(y: number) {
  const rect = scrollRail.getBoundingClientRect(), maxS = boardViewport.scrollHeight - boardViewport.clientHeight;
  if (maxS > 0 && rect.height > 0) boardViewport.scrollTop = clamp((y - rect.top) / rect.height, 0, 1) * maxS;
}
scrollRail.addEventListener('pointerdown', (e) => { e.preventDefault(); cancelGesture(); railDragId = e.pointerId; scrollRail.classList.add('dragging'); try { scrollRail.setPointerCapture(e.pointerId); } catch {} scrollFromRailY(e.clientY); });
scrollRail.addEventListener('pointermove', (e) => { if (railDragId === e.pointerId) { e.preventDefault(); scrollFromRailY(e.clientY); } });
const endRail = (e: PointerEvent) => { if (railDragId !== e.pointerId) return; railDragId = null; scrollRail.classList.remove('dragging'); try { if (scrollRail.hasPointerCapture(e.pointerId)) scrollRail.releasePointerCapture(e.pointerId); } catch {} };
scrollRail.addEventListener('pointerup', endRail); scrollRail.addEventListener('pointercancel', endRail);

function renderAuthArea() {
  const area = byId('atp-auth-area'), s = getSession();
  if (s) {
    area.innerHTML = `<div class="btn-row" style="align-items:center;"><span class="mono" style="font-size:10.5px;word-break:break-all;flex:1;">接続中: ${s.did}</span><button type="button" id="btn-atp-logout" class="action-btn ghost" style="flex:0;">ログアウト</button></div>`;
    byId('btn-atp-logout').addEventListener('click', async () => { await signOut(); updateHeaderUI(); renderAuthArea(); showToast('ログアウトしました'); });
  } else {
    area.innerHTML = `<div class="btn-row"><input id="atp-handle-input" class="handle-input" placeholder="yourname.bsky.social" /><button type="button" id="btn-atp-login" class="action-btn primary" style="flex:0;">ログイン</button></div>`;
    byId('btn-atp-login').addEventListener('click', async () => { const h = (byId('atp-handle-input') as HTMLInputElement).value.trim(); if (h) await signIn(h); });
  }
}
function renderAchievementsList() {
  byId('modal-ach-summary').textContent = `${Object.keys(stats.unlocked).length} / ${ACHIEVEMENTS.length}`;
  const list = byId('achievements-list'); list.innerHTML = '';
  const items = currentAchFilter === 'all' ? ACHIEVEMENTS : ACHIEVEMENTS.filter((a) => a.cat === currentAchFilter);
  for (const a of items) {
    const u = stats.unlocked[a.id], val = Math.min(a.target, a.getVal(stats)), pct = Math.round((val / a.target) * 100);
    const badge = u ? new Date(u).toLocaleDateString('ja-JP', { month: '2-digit', day: '2-digit' }) : `${val}/${a.target}`;
    const el = document.createElement('div'); el.className = `ach-item ${u ? 'unlocked' : ''}`;
    el.innerHTML = `<div class="ach-icon">${a.icon}</div><div class="ach-info"><div class="ach-head"><span class="ach-name">${a.name}</span><span class="ach-badge">${badge}</span></div><div class="ach-desc">${a.desc}</div>${u ? '' : `<div class="ach-bar"><div class="ach-bar-fill" style="width:${pct}%"></div></div>`}</div>`;
    list.appendChild(el);
  }
}
function renderModal() {
  if (globalStats) {
    byId('global-rate-badge').textContent = `${globalStats.operatingRate}%`;
    byId('global-rate-bar').style.width = `${globalStats.operatingRate}%`;
    byId('global-rate-desc').textContent = `本日(${globalStats.day}) 掃海: ${globalStats.daily.swept_nm2.toFixed(1)} / ${globalStats.dailyTargetNm2} NM²（出撃${globalStats.daily.plays}・触雷${globalStats.daily.mines_hit}）｜累計: ${globalStats.global.total_swept_nm2.toFixed(1)} NM²`;
  }
  const ec = stats.economy, macro = computeMacroIndicators(ec.crisis, stats.totalSweptArea);
  const badge = byId('econ-lane-badge'); badge.textContent = macro.statusLabel; badge.className = `lane-badge ${macro.statusClass}`;
  byId('econ-headline').textContent = ec.lastHeadline; byId('econ-crisis-val').textContent = `${ec.crisis} / 100`;
  const bar = byId('econ-crisis-bar'); bar.style.width = `${ec.crisis}%`; bar.className = `progress-fill ${ec.crisis <= 35 ? 'green' : ec.crisis <= 75 ? 'amber' : 'red'}`;
  byId('econ-brent').textContent = `$${macro.brent.toFixed(1)}`; byId('econ-transit').textContent = `${macro.transit}%`;
  byId('econ-warrisk').textContent = `${macro.warRisk}%`; byId('econ-cpi').textContent = macro.cpiLabel;
  byId('econ-history-list').innerHTML = ec.history.length === 0 ? '<div class="history-item" style="color:var(--text-muted);">まだ作戦履歴がありません。</div>' : ec.history.map((h) => `<div class="history-item"><div class="history-meta"><span>${h.time}｜${h.diffName}・${h.ratingLabel} (${h.sweptArea.toFixed(1)} NM² / ${h.pct}%)</span><span class="${h.deltaCrisis > 0 ? 'text-red' : h.deltaCrisis < 0 ? 'text-green' : ''}">危機${h.deltaCrisis > 0 ? '+' : ''}${h.deltaCrisis} / $${h.brent.toFixed(1)}</span></div><div>${h.headline}</div></div>`).join('');
  renderAchievementsList();
  const rank = getRankInfo(stats.totalClears, stats.totalSweptArea);
  byId('modal-rank-level').textContent = `Rank ${rank.current.level}`; byId('modal-rank-title').textContent = rank.current.title;
  if (rank.next) {
    const wp = Math.min(100, Math.round((stats.totalClears / rank.next.wins) * 100)), ap = Math.min(100, Math.round((stats.totalSweptArea / rank.next.area) * 100));
    byId('rank-wins-text').textContent = `${stats.totalClears} / ${rank.next.wins} 勝 (${wp}%)`; byId('rank-wins-bar').style.width = `${wp}%`;
    byId('rank-area-text').textContent = `${stats.totalSweptArea.toFixed(1)} / ${rank.next.area} NM² (${ap}%)`; byId('rank-area-bar').style.width = `${ap}%`;
    byId('modal-rank-next').textContent = `次階級「${rank.next.title}」まで：あと${Math.max(0, rank.next.wins - stats.totalClears)}勝 または ${Math.max(0, round1(rank.next.area - stats.totalSweptArea))} NM²`;
  } else {
    byId('rank-wins-text').textContent = `${stats.totalClears} 勝 (MAX)`; byId('rank-wins-bar').style.width = '100%';
    byId('rank-area-text').textContent = `${stats.totalSweptArea.toFixed(1)} NM² (MAX)`; byId('rank-area-bar').style.width = '100%';
    byId('modal-rank-next').textContent = '最高階級に到達しました！';
  }
  const wr = stats.totalPlays > 0 ? ((stats.totalClears / stats.totalPlays) * 100).toFixed(1) : '0.0';
  byId('stat-clears-plays').textContent = `${stats.totalClears} / ${stats.totalPlays}`;
  byId('stat-win-corridor').textContent = `${wr}% / ${stats.corridorSaves}回`;
  byId('stat-streaks').textContent = `${stats.currentStreak} / ${stats.maxStreak}`;
  byId('stat-total-area').textContent = `${stats.totalSweptArea.toFixed(1)} NM²`;
  byId('stat-total-opened').textContent = stats.totalOpened.toLocaleString();
  byId('stat-flags-chords').textContent = `${stats.totalFlags} / ${stats.totalChords}`;
  const fmt = (d: PlayerStats['diff']['beginner']) => `${d.clears}勝 / ${d.bestTime !== null ? d.bestTime + '秒' : '--秒'} / 最高${d.bestCoverage}%`;
  byId('stat-diff-beginner').textContent = fmt(stats.diff.beginner); byId('stat-diff-intermediate').textContent = fmt(stats.diff.intermediate); byId('stat-diff-expert').textContent = fmt(stats.diff.expert);
  renderAuthArea();
}
function switchModalTab(tab: string) {
  document.querySelectorAll('.modal-tab-btn').forEach((el) => { const b = el as HTMLButtonElement; b.classList.toggle('active', b.dataset.tab === tab); });
  ['economy', 'achievements', 'stats', 'data'].forEach((t) => byId(`tab-panel-${t}`).classList.toggle('hidden', t !== tab));
}
function renderResetConfirm(step: number) {
  const area = byId('reset-confirm-area'); area.innerHTML = '';
  if (step === 0) { const b = document.createElement('button'); b.className = 'action-btn ghost'; b.textContent = 'ローカルデータを初期化する...'; b.addEventListener('click', () => renderResetConfirm(1)); area.appendChild(b); }
  else {
    const y = document.createElement('button'); y.className = 'action-btn danger'; y.textContent = '本当に初期化する';
    y.addEventListener('click', () => { stats = createDefaultStats(); saveLocalStats(stats); updateHeaderAchBadge(); updateTickerUI(); renderModal(); renderResetConfirm(0); });
    const n = document.createElement('button'); n.className = 'action-btn ghost'; n.textContent = 'キャンセル'; n.addEventListener('click', () => renderResetConfirm(0));
    area.append(y, n);
  }
}
function openModal(tab: string) { cancelGesture(); renderModal(); renderResetConfirm(0); byId('data-feedback').className = 'feedback-box hidden'; switchModalTab(tab); modal.classList.remove('hidden'); }
document.querySelectorAll('.diff-btn').forEach((el) => el.addEventListener('click', () => initGame((el as HTMLButtonElement).dataset.diff as DiffKey)));
byId('btn-reset').addEventListener('click', () => initGame(currentDiff));
byId('btn-mode').addEventListener('click', () => {
  cancelGesture(); interactionMode = interactionMode === 'flick' ? 'scroll' : 'flick';
  const s = interactionMode === 'scroll'; canvas.classList.toggle('scroll-mode', s);
  byId('btn-mode').className = `ctrl-btn ${s ? 'mode-scroll' : 'mode-flick'}`; byId('mode-icon').textContent = s ? '↕️' : '👆'; byId('mode-label').textContent = s ? 'スクロール' : 'フリック';
});
byId('btn-training').addEventListener('click', () => { isTrainingMode = !isTrainingMode; if (isTrainingMode) { usedTrainingInGame = true; scheduleSolver(); } else { solveGen++; if (solveTimer !== null) clearTimeout(solveTimer); solverResult = null; updateTrainingBarUI(); renderer.markDirty(); } });
byId('btn-toggle-outside').addEventListener('click', () => { showOutsideProb = !showOutsideProb; updateTrainingBarUI(); renderer.markDirty(); });
byId('btn-achievements').addEventListener('click', () => openModal('achievements'));
byId('ticker-bar').addEventListener('click', () => openModal('economy'));
byId('btn-atproto').addEventListener('click', () => openModal('data'));
byId('btn-close-modal').addEventListener('click', () => modal.classList.add('hidden'));
modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.add('hidden'); });
document.querySelectorAll('.modal-tab-btn').forEach((el) => el.addEventListener('click', () => switchModalTab((el as HTMLButtonElement).dataset.tab!)));
byId('ach-filter-row').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('.ach-filter-btn') as HTMLButtonElement | null; if (!btn) return;
  currentAchFilter = btn.dataset.cat || 'all';
  byId('ach-filter-row').querySelectorAll('.ach-filter-btn').forEach((b) => b.classList.toggle('active', b === btn));
  renderAchievementsList();
});
byId('btn-export-copy').addEventListener('click', () => { const ta = byId('data-json-textarea') as HTMLTextAreaElement; ta.value = JSON.stringify(stats, null, 2); navigator.clipboard?.writeText(ta.value); });
byId('btn-export-download').addEventListener('click', () => { const url = URL.createObjectURL(new Blob([JSON.stringify(stats, null, 2)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = 'strait-sweeper-stats.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); });
byId('btn-import-json').addEventListener('click', () => { try { stats = normalizeStats(JSON.parse((byId('data-json-textarea') as HTMLTextAreaElement).value.trim())); saveLocalStats(stats); updateHeaderAchBadge(); updateTickerUI(); renderModal(); } catch {} });
let resizeTimer: number | null = null;
window.addEventListener('resize', () => { if (resizeTimer !== null) clearTimeout(resizeTimer); resizeTimer = window.setTimeout(() => { if (board.isFirstMove && !board.isGameOver && !board.isGameWon) initGame(currentDiff); else updateScrollRailUI(); }, 120); });

async function bootstrap() {
  initGame('beginner'); void refreshGlobalStats();
  try {
    const session = await initAuth(); updateHeaderUI();
    if (session) {
      const remote = await loadProfileRecord();
      if (remote) {
        const now = new Date().toISOString();
        for (const id of remote.achievements) if (!stats.unlocked[id]) stats.unlocked[id] = now;
        stats.totalPlays = Math.max(stats.totalPlays, remote.totalPlays);
        stats.totalClears = Math.max(stats.totalClears, remote.totalClears);
        stats.totalSweptArea = Math.max(stats.totalSweptArea, remote.totalSweptNm2 / 100);
        saveLocalStats(stats); updateHeaderAchBadge(); updateTickerUI();
      }
    }
  } catch (e) { console.error('initAuth failed:', e); }
}
void bootstrap();
