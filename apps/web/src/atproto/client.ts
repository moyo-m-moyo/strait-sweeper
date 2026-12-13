import { Agent } from '@atproto/api';
import { BrowserOAuthClient, type OAuthSession } from '@atproto/oauth-client-browser';
import type { PlayerStats } from '../core/types';

export const PLAY_COLLECTION = 'io.github.moyo-m-moyo.straitsweeper.play';
export const PROFILE_COLLECTION = 'io.github.moyo-m-moyo.straitsweeper.profile';
const PROD_CLIENT_ID = 'https://moyo-m-moyo.github.io/strait-sweeper/client-metadata.json';

export type PlayPayload = {
  mode: 'normal' | 'training';
  difficulty: string;
  cols: number;
  rows: number;
  mines: number;
  cleared: boolean;
  sweptNm2: number; // 0.01 NM2 integer
  elapsedMs: number;
  chords?: number;
  flags?: number;
  seed?: string;
};

let oauthClient: BrowserOAuthClient | null = null;
let currentSession: OAuthSession | null = null;

async function getOAuthClient(): Promise<BrowserOAuthClient> {
  if (oauthClient) return oauthClient;
  const isLoopback =
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '[::1]';

  oauthClient = isLoopback
    ? new BrowserOAuthClient({ handleResolver: 'https://bsky.social', clientMetadata: undefined })
    : await BrowserOAuthClient.load({ clientId: PROD_CLIENT_ID, handleResolver: 'https://bsky.social' });
  return oauthClient;
}

export async function initAuth(): Promise<OAuthSession | null> {
  const client = await getOAuthClient();
  const result = await client.init();
  currentSession = result?.session ?? null;
  return currentSession;
}

export async function signIn(handle: string): Promise<void> {
  const client = await getOAuthClient();
  await client.signIn(handle.trim().replace(/^@/, ''));
}

export async function signOut(): Promise<void> {
  if (!currentSession) return;
  const client = await getOAuthClient();
  await client.revoke(currentSession.did);
  currentSession = null;
}

export function getSession(): OAuthSession | null {
  return currentSession;
}

export async function savePlayRecord(payload: PlayPayload): Promise<string> {
  if (!currentSession) throw new Error('Not signed in');
  const agent = new Agent(currentSession);
  const res = await agent.com.atproto.repo.createRecord({
    repo: currentSession.did,
    collection: PLAY_COLLECTION,
    record: {
      $type: PLAY_COLLECTION,
      ...payload,
      createdAt: new Date().toISOString(),
    },
  });
  return res.data.uri;
}

export async function saveProfileRecord(stats: PlayerStats): Promise<void> {
  if (!currentSession) return;
  const agent = new Agent(currentSession);
  await agent.com.atproto.repo.putRecord({
    repo: currentSession.did,
    collection: PROFILE_COLLECTION,
    rkey: 'self',
    record: {
      $type: PROFILE_COLLECTION,
      achievements: Object.keys(stats.unlocked),
      totalPlays: stats.totalPlays,
      totalClears: stats.totalClears,
      totalSweptNm2: Math.round(stats.totalSweptArea * 100),
      updatedAt: new Date().toISOString(),
    },
  });
}

export async function loadProfileRecord(): Promise<{
  achievements: string[];
  totalPlays: number;
  totalClears: number;
  totalSweptNm2: number;
} | null> {
  if (!currentSession) return null;
  const agent = new Agent(currentSession);
  try {
    const res = await agent.com.atproto.repo.getRecord({
      repo: currentSession.did,
      collection: PROFILE_COLLECTION,
      rkey: 'self',
    });
    const v = res.data.value as Record<string, unknown>;
    return {
      achievements: Array.isArray(v.achievements) ? v.achievements.filter((x): x is string => typeof x === 'string') : [],
      totalPlays: typeof v.totalPlays === 'number' ? v.totalPlays : 0,
      totalClears: typeof v.totalClears === 'number' ? v.totalClears : 0,
      totalSweptNm2: typeof v.totalSweptNm2 === 'number' ? v.totalSweptNm2 : 0,
    };
  } catch {
    return null;
  }
}

export async function postShareToBluesky(text: string): Promise<string> {
  if (!currentSession) throw new Error('Not signed in');
  const agent = new Agent(currentSession);
  const res = await agent.post({ text, createdAt: new Date().toISOString() });
  return res.uri;
}
