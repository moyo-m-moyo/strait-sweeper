import { initAuth, signIn, signOut, savePlayRecord } from './atproto/client';
import { fetchStats, reportPlay } from './stats/client';

const app = document.querySelector<HTMLDivElement>('#app')!;

async function render() {
  const session = await initAuth().catch((e) => {
    console.error(e);
    return null;
  });

  app.innerHTML = `
    <main style="font-family:sans-serif;max-width:420px;margin:16px auto;padding:0 12px;">
      <h1>Strait Sweeper (縦貫テスト)</h1>
      <section id="stats-box">統計読込中...</section>
      <hr />
      ${
        session
          ? `<p>ログイン中: <code>${session.did}</code></p>
             <button id="btn-dummy">ダミー掃海(3.50 NM²)をPDS保存＋統計反映</button>
             <button id="btn-logout">ログアウト</button>`
          : `<input id="handle" placeholder="yourname.bsky.social" style="width:70%;padding:6px;" />
             <button id="btn-login">Blueskyでログイン</button>`
      }
      <pre id="log" style="background:#111;color:#0f0;padding:8px;overflow:auto;min-height:80px;"></pre>
    </main>
  `;

  const logEl = document.querySelector<HTMLPreElement>('#log')!;
  const log = (msg: string) => {
    logEl.textContent += `${msg}\n`;
  };

  async function refreshStats() {
    const box = document.querySelector<HTMLElement>('#stats-box')!;
    try {
      const s = await fetchStats();
      box.textContent = `ホルムズ海峡航路稼働率(${s.day}): ${s.operatingRate}% / 本日掃海: ${s.daily.swept_nm2.toFixed(2)} NM² / 累計出撃: ${s.global.total_plays}`;
    } catch (e) {
      box.textContent = `統計取得失敗: ${String(e)}`;
    }
  }

  await refreshStats();

  document.querySelector('#btn-login')?.addEventListener('click', async () => {
    const handle = document.querySelector<HTMLInputElement>('#handle')?.value ?? '';
    if (!handle) return;
    log(`OAuth開始: ${handle}`);
    await signIn(handle);
  });

  document.querySelector('#btn-logout')?.addEventListener('click', async () => {
    await signOut();
    location.reload();
  });

  document.querySelector('#btn-dummy')?.addEventListener('click', async () => {
    try {
      log('PDSへレコード書き込み中...');
      const uri = await savePlayRecord({
        mode: 'normal',
        difficulty: 'standard',
        cols: 8,
        rows: 12,
        mines: 15,
        cleared: true,
        sweptNm2: 350,
        elapsedMs: 42000,
      });
      log(`PDS保存完了: ${uri}`);
      const res = await reportPlay(uri);
      log(`Worker検証・集計結果: ${JSON.stringify(res)}`);
      await refreshStats();
    } catch (e) {
      log(`エラー: ${String(e)}`);
    }
  });
}

render();
