import { Hono } from 'hono';
import { cors } from 'hono/cors';

type Bindings = {
  DB: D1Database;
};

type PlayRecord = {
  mode: 'normal' | 'training';
  cleared: boolean;
  sweptNm2: number; // 0.01 NM2 units
  elapsedMs: number;
  createdAt: string;
};

type DidDoc = {
  service?: Array<{ id?: string; type?: string; serviceEndpoint?: string }>;
};

const PLAY_COLLECTION = 'io.github.moyo-m-moyo.straitsweeper.play';
const DAILY_TARGET_NM2 = 100.0;
const MINE_PENALTY_NM2 = 2.0;

const app = new Hono<{ Bindings: Bindings }>();
app.use('/api/*', cors());

function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function calcOperatingRate(sweptNm2: number, minesHit: number): number {
  const effective = Math.max(0, sweptNm2 - minesHit * MINE_PENALTY_NM2);
  return Math.min(100, Math.round((effective / DAILY_TARGET_NM2) * 1000) / 10);
}

async function resolvePdsEndpoint(did: string): Promise<string | null> {
  let docUrl: string;
  if (did.startsWith('did:plc:')) {
    docUrl = `https://plc.directory/${encodeURIComponent(did)}`;
  } else if (did.startsWith('did:web:')) {
    docUrl = `https://${did.slice('did:web:'.length)}/.well-known/did.json`;
  } else {
    return null;
  }

  const res = await fetch(docUrl, { headers: { Accept: 'application/json' } });
  if (!res.ok) return null;
  const doc = (await res.json()) as DidDoc;
  const svc = doc.service?.find(
    (s) => s.id === '#atproto_pds' || s.type === 'AtprotoPersonalDataServer'
  );
  return svc?.serviceEndpoint ?? null;
}

app.get('/api/stats', async (c) => {
  const today = utcDay();
  const [globalRow, dailyRow] = await Promise.all([
    c.env.DB.prepare(
      'SELECT total_plays, total_clears, total_mines_hit, total_swept_nm2, updated_at FROM global_stats WHERE id = 1'
    ).first<{
      total_plays: number;
      total_clears: number;
      total_mines_hit: number;
      total_swept_nm2: number;
      updated_at: string;
    }>(),
    c.env.DB.prepare(
      'SELECT plays, clears, mines_hit, swept_nm2 FROM daily_stats WHERE day = ?'
    )
      .bind(today)
      .first<{
        plays: number;
        clears: number;
        mines_hit: number;
        swept_nm2: number;
      }>(),
  ]);

  const daily = dailyRow ?? { plays: 0, clears: 0, mines_hit: 0, swept_nm2: 0 };
  const operatingRate = calcOperatingRate(daily.swept_nm2, daily.mines_hit);

  c.header('Cache-Control', 'public, max-age=30');
  return c.json({
    day: today,
    operatingRate,
    dailyTargetNm2: DAILY_TARGET_NM2,
    daily,
    global: globalRow ?? {
      total_plays: 0,
      total_clears: 0,
      total_mines_hit: 0,
      total_swept_nm2: 0,
      updated_at: '',
    },
  });
});

app.post('/api/report', async (c) => {
  const body = await c.req.json<{ atUri?: string }>().catch(() => null);
  const atUri = body?.atUri;
  if (!atUri || typeof atUri !== 'string') {
    return c.json({ error: 'missing atUri' }, 400);
  }

  const m = atUri.match(/^at:\/\/(did:[a-z0-9:._-]+)\/([^/]+)\/([a-zA-Z0-9._-]+)$/);
  if (!m) {
    return c.json({ error: 'invalid atUri format' }, 400);
  }
  const [, did, collection, rkey] = m;
  if (collection !== PLAY_COLLECTION) {
    return c.json({ error: 'unexpected collection' }, 400);
  }

  const pds = await resolvePdsEndpoint(did);
  if (!pds) {
    return c.json({ error: 'failed to resolve PDS' }, 422);
  }

  const recordUrl = `${pds.replace(/\/$/, '')}/xrpc/com.atproto.repo.getRecord?repo=${encodeURIComponent(did)}&collection=${encodeURIComponent(collection)}&rkey=${encodeURIComponent(rkey)}`;
  const recRes = await fetch(recordUrl, { headers: { Accept: 'application/json' } });
  if (!recRes.ok) {
    return c.json({ error: 'record not found on PDS' }, 404);
  }

  const recJson = (await recRes.json()) as { value?: Partial<PlayRecord> };
  const v = recJson.value;
  if (
    !v ||
    v.mode !== 'normal' ||
    typeof v.cleared !== 'boolean' ||
    typeof v.sweptNm2 !== 'number' ||
    !Number.isInteger(v.sweptNm2) ||
    v.sweptNm2 < 0 ||
    v.sweptNm2 > 100000 ||
    typeof v.elapsedMs !== 'number' ||
    !Number.isInteger(v.elapsedMs) ||
    v.elapsedMs < 0
  ) {
    return c.json({ ignored: true, reason: 'not eligible normal play record' }, 200);
  }

  const sweptNm2Real = v.sweptNm2 / 100;
  const clearedInt = v.cleared ? 1 : 0;
  const mineHitInt = v.cleared ? 0 : 1;
  const nowIso = new Date().toISOString();
  const today = utcDay();

  const ins = await c.env.DB.prepare(
    'INSERT OR IGNORE INTO reports (at_uri, did, cleared, swept_nm2, elapsed_ms, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(atUri, did, clearedInt, sweptNm2Real, v.elapsedMs, nowIso)
    .run();

  if ((ins.meta.changes ?? 0) === 0) {
    return c.json({ accepted: false, duplicate: true }, 200);
  }

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE global_stats
       SET total_plays = total_plays + 1,
           total_clears = total_clears + ?,
           total_mines_hit = total_mines_hit + ?,
           total_swept_nm2 = total_swept_nm2 + ?,
           updated_at = ?
       WHERE id = 1`
    ).bind(clearedInt, mineHitInt, sweptNm2Real, nowIso),
    c.env.DB.prepare(
      `INSERT INTO daily_stats (day, plays, clears, mines_hit, swept_nm2)
       VALUES (?, 1, ?, ?, ?)
       ON CONFLICT(day) DO UPDATE SET
         plays = plays + 1,
         clears = clears + excluded.clears,
         mines_hit = mines_hit + excluded.mines_hit,
         swept_nm2 = swept_nm2 + excluded.swept_nm2`
    ).bind(today, clearedInt, mineHitInt, sweptNm2Real),
  ]);

  return c.json({ accepted: true }, 201);
});

export default app;
