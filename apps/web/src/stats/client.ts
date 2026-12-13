const STATS_API_BASE = (import.meta.env.VITE_STATS_API_URL as string | undefined) || 'http://127.0.0.1:8787';

export type StraitStats = {
  day: string;
  operatingRate: number;
  dailyTargetNm2: number;
  daily: { plays: number; clears: number; mines_hit: number; swept_nm2: number };
  global: {
    total_plays: number;
    total_clears: number;
    total_mines_hit: number;
    total_swept_nm2: number;
    updated_at: string;
  };
};

export async function fetchStats(): Promise<StraitStats> {
  const res = await fetch(`${STATS_API_BASE}/api/stats`);
  if (!res.ok) throw new Error(`stats error: ${res.status}`);
  return (await res.json()) as StraitStats;
}

export async function reportPlay(atUri: string): Promise<{ accepted?: boolean; duplicate?: boolean }> {
  const res = await fetch(`${STATS_API_BASE}/api/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ atUri }),
  });
  if (!res.ok) throw new Error(`report error: ${res.status}`);
  return (await res.json()) as { accepted?: boolean; duplicate?: boolean };
}
