/**
 * offlineDb.js — thin IndexedDB wrapper.
 *
 * Object stores
 *   sale_queue  : queued sales waiting to sync
 *     { id (autoIncrement PK), queuedAt, owner: { user, name, shop } (who made it), payload, status:'pending'|'error', error? }
 *   product_cache : last-known product and customer lists
 *     { id: 'all' | 'customers', data: [], cachedAt }
 */

import { getSession } from './session.js';

const DB_NAME = 'pos_offline';
const DB_VERSION = 1;

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('sale_queue')) {
        const qs = db.createObjectStore('sale_queue', { keyPath: 'id', autoIncrement: true });
        qs.createIndex('status', 'status', { unique: false });
      }
      if (!db.objectStoreNames.contains('product_cache')) {
        db.createObjectStore('product_cache', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Promisify a single IDBRequest.
function req(idbRequest) {
  return new Promise((resolve, reject) => {
    idbRequest.onsuccess = () => resolve(idbRequest.result);
    idbRequest.onerror = () => reject(idbRequest.error);
  });
}

// ── Sale queue ────────────────────────────────────────────────────────────────

// Tells every part of the app showing the queue that it changed.
const changed = () => window.dispatchEvent(new Event('pos:queue'));
const ownerNow = () => { const s = getSession(); return s?.user ? { user: s.user._id, name: s.user.name, shop: s.shop?.id ?? null } : null; };

export async function enqueueSale(payload) {
  const db = await open();
  const tx = db.transaction('sale_queue', 'readwrite');
  const id = await req(tx.objectStore('sale_queue').add({
    queuedAt: new Date().toISOString(),
    owner: ownerNow(), // only sent while this person is signed in, so it is recorded under the right name and shop
    payload,
    status: 'pending',
    error: null,
  }));
  changed();
  return id;
}

export async function getAllQueued() {
  const db = await open();
  return req(db.transaction('sale_queue', 'readonly').objectStore('sale_queue').getAll());
}

export async function markSynced(id) {
  const db = await open();
  return req(db.transaction('sale_queue', 'readwrite').objectStore('sale_queue').delete(id));
}

export async function markFailed(id, errorMessage) {
  const db = await open();
  const store = db.transaction('sale_queue', 'readwrite').objectStore('sale_queue');
  const item = await req(store.get(id));
  if (!item) return;
  item.status = 'error';
  item.error = errorMessage;
  return req(store.put(item));
}

export async function discardQueued(id) {
  const db = await open();
  return req(db.transaction('sale_queue', 'readwrite').objectStore('sale_queue').delete(id));
}

export async function retryQueued(id) {
  const db = await open();
  const store = db.transaction('sale_queue', 'readwrite').objectStore('sale_queue');
  const item = await req(store.get(id));
  if (!item) return;
  item.status = 'pending';
  item.error = null;
  return req(store.put(item));
}

// The owner sends a sale made by someone else in the shop (e.g. a cashier who has left). It is recorded under the
// owner's name, with a note of who made it.
export async function takeOverQueued(id) {
  const db = await open();
  const store = db.transaction('sale_queue', 'readwrite').objectStore('sale_queue');
  const item = await req(store.get(id));
  if (!item) return;
  if (item.owner?.name) item.payload = { ...item.payload, note: `Sold offline by ${item.owner.name}` };
  item.owner = ownerNow();
  item.status = 'pending';
  item.error = null;
  return req(store.put(item));
}

// ── Product cache ─────────────────────────────────────────────────────────────

export async function cacheProducts(products) {
  const db = await open();
  return req(
    db.transaction('product_cache', 'readwrite')
      .objectStore('product_cache')
      .put({ id: 'all', data: products, cachedAt: new Date().toISOString() }),
  );
}

export async function cacheCustomers(customers) {
  const db = await open();
  return req(db.transaction('product_cache', 'readwrite').objectStore('product_cache')
    .put({ id: 'customers', data: customers, cachedAt: new Date().toISOString() }));
}
export async function getCachedCustomers() {
  const db = await open();
  return (await req(db.transaction('product_cache', 'readonly').objectStore('product_cache').get('customers'))) ?? null;
}

export async function getCachedProducts() {
  const db = await open();
  const row = await req(
    db.transaction('product_cache', 'readonly').objectStore('product_cache').get('all'),
  );
  return row ?? null; // { data, cachedAt } or null
}

// The offline product list can include cost prices (owner), so it is wiped on sign-out.
export async function clearProductCache() {
  const db = await open();
  return req(db.transaction('product_cache', 'readwrite').objectStore('product_cache').clear());
}
