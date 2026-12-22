import OutboxMessage from '../models/OutboxMessage.js';
import Sale from '../models/Sale.js';
import Shop from '../models/Shop.js';
import '../models/User.js';
import { config } from '../config.js';
import { audit } from './audit.js';
import { runAsShop } from './tenant.js';
import { r2 } from './money.js';
import { normalizePhone } from './phone.js';
import { clearedSales, creditSaleText, paymentText, cedis } from './creditMessages.js';
import { receiptPdf } from './receiptPdf.js';

/**
 * Credit-sale messages, only for shops the platform admin switched on (Shop.creditMessages):
 *   - credit sale recorded  -> SMS with the details of the sale
 *   - customer pays back    -> SMS confirming it; and when that clears a sale, its official receipt (PDF) on WhatsApp
 * SMS goes through mNotify, WhatsApp through Meta's Cloud API. Nothing here can fail or delay a sale or a payment.
 */
const { sms, whatsapp } = config.messaging;
export const messagingReady = () => ({ sms: sms.enabled, whatsapp: whatsapp.enabled });
const SKIP = { skipTenant: true };
const RETRY_MINUTES = [1, 5, 30];

async function queue(docs) {
  await OutboxMessage.create(docs);
  setImmediate(() => { drainOutbox().catch((err) => console.error('[messages]', err.message)); });
}

// What the till tells the cashier: { status: 'queued' | 'no-phone' | 'bad-phone' | 'not-set-up' | 'error', to? }, or undefined (off).
async function guarded(shop, customer, fn) {
  if (!shop?.creditMessages) return undefined;
  if (!customer?.phone) return { status: 'no-phone' };
  const to = normalizePhone(customer.phone);
  if (!to) return { status: 'bad-phone', to: customer.phone };
  try { return await fn(to); } catch (err) {
    console.error('[messages] could not queue:', err.message);
    return { status: 'error' };
  }
}

export const notifyCreditSale = ({ shop, sale, customer, totalOwed }) => guarded(shop, customer, async (to) => {
  if (!sms.enabled) return { status: 'not-set-up' };
  await queue([{ channel: 'sms', kind: 'credit-sale', to, customer: customer._id, customerName: customer.name,
    text: creditSaleText({ shopName: shop.name, sale, customerName: customer.name, totalOwed }) }]);
  return { status: 'queued', to: customer.phone };
});

export const notifyPayment = ({ shop, customer, payment }) => guarded(shop, customer, async (to) => {
  const open = await Sale.find({ customer: customer._id, balance: { $gt: 0 }, status: { $ne: 'voided' } })
    .select('receiptNo createdAt balance creditReturned status').lean();
  const cleared = clearedSales(open, { before: r2(customer.balance + payment.amount), after: customer.balance });
  const base = { to, customer: customer._id, customerName: customer.name, amount: payment.amount, paidAt: payment.createdAt };
  const docs = [];
  if (sms.enabled) docs.push({ ...base, channel: 'sms', kind: 'payment', text: paymentText({ shopName: shop.name, customerName: customer.name,
    amount: payment.amount, method: payment.method, at: payment.createdAt, balance: customer.balance, clearedReceipts: cleared.map((s) => s.receiptNo) }) });
  if (whatsapp.enabled && cleared.length) docs.push({ ...base, channel: 'whatsapp', kind: 'receipt', sales: cleared.map((s) => s._id) });
  if (!docs.length) return { status: 'not-set-up' };
  await queue(docs);
  return { status: 'queued', to: customer.phone, receipt: docs.some((d) => d.channel === 'whatsapp') };
});

// ── Sending ─────────────────────────────────────────────────────────────────────────────────────
const failure = (message, retry) => Object.assign(new Error(message), { retry });

async function post(url, init) {
  let res;
  try { res = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(20_000), ...init }); } catch (err) {
    // No answer in time: it may have gone through, so sending again could message the customer twice.
    if (err.name === 'TimeoutError') throw failure('The provider did not answer in time. The message may or may not have been sent', false);
    throw failure('Could not reach the provider', true);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.status === 'error') {
    const why = data?.error?.message || data?.message || `HTTP ${res.status}`;
    throw failure(String(why).slice(0, 250), res.status === 429 || res.status >= 500);
  }
  return data;
}

async function sendSms(msg, shop) {
  // mNotify takes the key in the address, so never log this URL. Ghana numbers go in the local form its documentation uses.
  const data = await post(`${sms.url}?key=${encodeURIComponent(sms.apiKey)}`, {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: [msg.to.replace(/^233/, '0')], sender: shop.smsSender || sms.sender, message: msg.text, is_schedule: false, schedule_date: '' }),
  });
  if (data?.status !== 'success') throw failure(String(data?.message || 'mNotify did not accept the message').slice(0, 250), false);
  // Accepted, but the number itself was turned down (e.g. a foreign number on an account without international SMS).
  if (data.summary?.total_sent === 0) throw failure('mNotify did not send to this number', false);
  return data.summary?._id;
}

async function sendReceipt(msg, shop) {
  const sales = await Sale.find({ _id: { $in: msg.sales } }).sort({ createdAt: 1 }).populate('cashier', 'name').lean();
  if (!sales.length) throw failure('The sale no longer exists', false);
  const pdf = await receiptPdf({ shopName: shop.name, sales, paidAt: msg.paidAt });
  const filename = sales.length === 1 ? `Receipt ${sales[0].receiptNo}.pdf` : `Receipts ${sales[0].receiptNo} to ${sales.at(-1).receiptNo}.pdf`;
  const auth = { Authorization: `Bearer ${whatsapp.token}` };
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', 'application/pdf');
  form.append('file', new Blob([pdf], { type: 'application/pdf' }), filename);
  const media = await post(`${whatsapp.url}/${whatsapp.phoneNumberId}/media`, { headers: auth, body: form });
  // WhatsApp only lets a business start a conversation with a template Meta has approved (README, "SMS and WhatsApp").
  const texts = [msg.customerName, sales.length === 1 ? sales[0].receiptNo : `${sales.length} receipts`, cedis(msg.amount), shop.name];
  const data = await post(`${whatsapp.url}/${whatsapp.phoneNumberId}/messages`, {
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', recipient_type: 'individual', to: msg.to, type: 'template',
      template: { name: whatsapp.template, language: { code: whatsapp.templateLang }, components: [
        { type: 'header', parameters: [{ type: 'document', document: { id: media.id, filename } }] },
        { type: 'body', parameters: texts.map((text) => ({ type: 'text', text: String(text).replace(/\s+/g, ' ').trim() })) },
      ] },
    }),
  });
  return data?.messages?.[0]?.id;
}

async function deliver(msg) {
  const shop = await Shop.findById(msg.shop);
  const finish = (set) => OutboxMessage.updateOne({ _id: msg._id }, { $set: set }).setOptions(SKIP);
  const log = (action, extra) => audit({ shop: msg.shop, action, username: 'automatic', target: msg.customerName, targetId: msg.customer,
    detail: { by: msg.channel === 'sms' ? 'SMS' : 'WhatsApp', about: msg.kind, to: msg.to, ...extra } });
  try {
    if (!shop?.active || !shop.creditMessages) throw failure('Messages were switched off for this shop', false);
    const providerId = await runAsShop(msg.shop, () => (msg.channel === 'sms' ? sendSms(msg, shop) : sendReceipt(msg, shop)));
    await finish({ status: 'sent', providerId, error: undefined });
    log('message.sent');
  } catch (err) {
    const wait = err.retry ? RETRY_MINUTES[msg.attempts - 1] : undefined;
    if (wait) return finish({ status: 'pending', error: err.message, nextAttemptAt: new Date(Date.now() + wait * 60_000) });
    await finish({ status: 'failed', error: String(err.message).slice(0, 300) });
    log('message.fail', { error: err.message });
  }
  return undefined;
}

// Send everything that is due. Each message is claimed first, so two server processes never send the same one.
let draining = null;
let again = false;
export function drainOutbox() {
  if (draining) { again = true; return draining; }
  draining = (async () => {
    do {
      again = false;
      for (;;) {
        const msg = await OutboxMessage.findOneAndUpdate(
          { status: 'pending', nextAttemptAt: { $lte: new Date() } },
          { $set: { status: 'sending' }, $inc: { attempts: 1 } },
          { returnDocument: 'after', sort: { createdAt: 1, _id: 1 }, ...SKIP },
        );
        if (!msg) break;
        await deliver(msg);
      }
    } while (again);
  })().finally(() => { draining = null; });
  return draining;
}

// Retries and anything left from before a restart. A message cut off mid-send is not repeated: it may have gone.
export function startMessenger() {
  const tick = async () => {
    await OutboxMessage.updateMany({ status: 'sending', updatedAt: { $lt: new Date(Date.now() - 10 * 60_000) } },
      { $set: { status: 'failed', error: 'The server stopped while sending. The message may or may not have been sent' } }).setOptions(SKIP);
    await drainOutbox();
  };
  const run = () => tick().catch((err) => console.error('[messages]', err.message));
  run();
  setInterval(run, 60_000).unref();
}
