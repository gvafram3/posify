/**
 * offlineSync.js
 *
 * - syncQueue()        : drain all pending items in sale_queue one at a time.
 * - useOfflineSync()   : React hook — returns { online, queue, syncing, sync }.
 *
 * One queue is shared by every component that uses the hook. It syncs when the internet comes back, when the app is
 * opened again, and every 30 seconds while something is waiting (phones do not always report being back online).
 */

import { useEffect, useState } from 'react';
import {
  getAllQueued, markSynced, markFailed, retryQueued, takeOverQueued,
  discardQueued as dbDiscard,
} from './offlineDb.js';
import { getSession } from './session.js';

// Token is read lazily so it always reflects the current login.
function getToken() {
  return localStorage.getItem('pos_token') || '';
}

const BASE = import.meta.env.VITE_API_URL || '/api';

/**
 * POST one queued sale to the server.
 * Returns the created sale on success, throws on failure.
 */
async function postSale(payload) {
  let res;
  try {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 20_000);
    res = await fetch(`${BASE}/sales`, {
      signal: stop.signal,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getToken()}`,
      },
      body: JSON.stringify(payload),
    }).finally(() => clearTimeout(timer));
  } catch {
    // fetch only rejects when the server can't be reached (every browser words it differently).
    throw Object.assign(new Error('Server unreachable'), { network: true });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error || `Server error (${res.status})`), { status: res.status, code: data?.code });
  return data;
}

// A queued sale belongs to whoever made it. Sales queued before that was recorded go with whoever is signed in.
export const isMine = (item, s = getSession()) => !item.owner || (Boolean(s?.user) && item.owner.user === s.user._id);
export const sameShop = (item, s = getSession()) => isMine(item, s) || (item.owner.shop != null && item.owner.shop === s?.shop?.id);

// The sale is fine but cannot go now: no server, signed out, server trouble, or an account/shop that must act first.
const tryLater = (err) => err.network || err.status === 401 || err.status === 429 || err.status >= 500
  || ['SHOP_SUSPENDED', 'PASSWORD_CHANGE_REQUIRED'].includes(err.code);

/**
 * Drain the signed-in person's pending items. Stops on the first network failure (server
 * unreachable) or 401 and leaves the sale pending; continues past real
 * rejections (e.g. 409 oversell) so one bad sale doesn't block the rest.
 *
 * @param {function} onProgress  called after each item with the updated queue
 */
export async function syncQueue(onProgress) {
  const items = await getAllQueued();
  const pending = items.filter((i) => i.status === 'pending' && isMine(i));
  for (const item of pending) {
    if (!getToken() || !isMine(item)) break; // signed out, or someone else signed in, while this was running
    try {
      await postSale(item.payload);
      await markSynced(item.id);
    } catch (err) {
      // Nothing is wrong with the sale itself: leave it pending and stop; it goes through on the next sync.
      // Only real rejections (e.g. out of stock) are marked failed.
      if (tryLater(err)) break;
      await markFailed(item.id, err.message);
    }
    if (onProgress) onProgress(await getAllQueued());
  }
  return getAllQueued();
}

// ── Shared state + React hook ─────────────────────────────────────────────────

let state = { online: navigator.onLine, queue: [], syncing: false };
const listeners = new Set();
const update = (patch) => { state = { ...state, ...patch }; listeners.forEach((l) => l(state)); };
const refreshQueue = async () => update({ queue: await getAllQueued() });

async function sync() {
  if (state.syncing || !navigator.onLine || !getToken()) return;
  if (!state.queue.some((i) => i.status === 'pending' && isMine(i))) return;
  update({ syncing: true });
  const before = state.queue.length;
  try {
    update({ queue: await syncQueue((queue) => update({ queue })) });
  } catch { /* storage unavailable: tried again on the next sync */ } finally {
    update({ syncing: false });
  }
  if (state.queue.length < before) window.dispatchEvent(new Event('pos:synced')); // stock and totals have changed
}

const retry = async (id) => { await retryQueued(id); await refreshQueue(); sync(); };
const takeOver = async (id) => { await takeOverQueued(id); await refreshQueue(); sync(); };
const discard = async (id) => { await dbDiscard(id); await refreshQueue(); };

let started = false;
function start() {
  if (started) return;
  started = true;
  const wake = () => refreshQueue().then(sync).catch(() => {});
  window.addEventListener('online', () => { update({ online: true }); wake(); });
  window.addEventListener('offline', () => update({ online: false }));
  window.addEventListener('pos:queue', () => refreshQueue().catch(() => {}));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  setInterval(() => { if (state.queue.length) sync(); }, 30_000);
}

export function useOfflineSync() {
  const [snap, setSnap] = useState(state);
  useEffect(() => {
    start();
    listeners.add(setSnap);
    refreshQueue().then(sync).catch(() => {}); // also runs when someone signs in: their waiting sales go out
    return () => { listeners.delete(setSnap); };
  }, []);
  return { ...snap, sync, retry, takeOver, discard };
}
