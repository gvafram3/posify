import { r2 } from './money.js';

/**
 * The wording of the messages sent about credit sales, and which sales a payment clears. Pure, so it is unit tested
 * (test/creditMessages.test.js). Sending is in lib/messenger.js.
 */
// "GHS", not "GH₵": one ₵ switches the whole SMS to a costlier encoding with less than half the room.
export const cedis = (n) => `GHS ${r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); // UTC = Ghana
const qty = (n) => String(Math.round(Number(n) * 1000) / 1000);

// "2 ctn + 3 pcs" / "5 x"
export const quantityText = (it) => (it.packQty
  ? `${qty(it.packQty)} ${it.packLabel || 'pack'}${it.loosePcs ? ` + ${qty(it.loosePcs)} pcs` : ''}`
  : `${qty(it.qty)} x`);

const MAX_SMS = 900; // about 6 SMS parts; only a very long list of items is shortened

export function creditSaleText({ shopName, sale, customerName, totalOwed }) {
  const head = `${shopName}\nDear ${customerName}, you bought on credit.\nReceipt ${sale.receiptNo}, ${day(sale.createdAt)}`;
  const tail = [
    ...(sale.orderDiscount > 0 ? [`Discount: -${cedis(sale.orderDiscount)}`] : []),
    `Total: ${cedis(sale.total)}`,
    `Paid now: ${cedis(sale.amountPaid || 0)}`,
    `Owing on this sale: ${cedis(sale.balance)}`,
    ...(totalOwed != null && r2(totalOwed) > r2(sale.balance) ? [`Total you owe: ${cedis(totalOwed)}`] : []),
    'Thank you.',
  ].join('\n');
  const items = sale.items.map((it) => `- ${quantityText(it)} ${it.name}: ${cedis(it.lineTotal)}`);
  let shown = items.length;
  const build = () => [head, ...items.slice(0, shown), ...(shown < items.length ? [`- and ${items.length - shown} more item(s)`] : []), tail].join('\n');
  while (shown > 1 && build().length > MAX_SMS) shown -= 1;
  return build();
}

export function paymentText({ shopName, customerName, amount, method, at, balance, clearedReceipts = [] }) {
  return [
    shopName,
    `Dear ${customerName}, we received your payment of ${cedis(amount)} (${method}) on ${day(at)}.`,
    ...(clearedReceipts.length ? [`Fully paid: ${clearedReceipts.length > 6 ? `${clearedReceipts.length} receipts` : clearedReceipts.join(', ')}`] : []),
    balance > 0 ? `Balance left: ${cedis(balance)}` : 'You owe nothing now.',
    'Thank you.',
  ].join('\n');
}

/**
 * Credit sales that a payment has just finished paying. Payments are not tied to one sale, so the oldest debt is
 * paid first: whatever is still owed belongs to the newest sales. Returns the cleared sales, oldest first.
 */
export function clearedSales(sales, { before, after }) {
  const newestFirst = [...sales].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const cleared = [];
  let newer = 0; // owed on sales newer than this one
  for (const s of newestFirst) {
    const owed = r2((s.balance || 0) - (s.creditReturned || 0));
    if (s.status === 'voided' || owed <= 0) continue;
    if (before - newer > 0.005 && after - newer <= 0.005) cleared.unshift(s);
    newer = r2(newer + owed);
  }
  return cleared;
}
