import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone } from '../src/lib/phone.js';
import { clearedSales, creditSaleText, paymentText } from '../src/lib/creditMessages.js';
import { receiptPdf } from '../src/lib/receiptPdf.js';

test('phone numbers become country code + digits, and wrong ones are refused', () => {
  for (const p of ['0244123456', '024 412 3456', '+233244123456', '233244123456', '00233244123456', '+233 (0)24 412 3456', '244123456']) assert.equal(normalizePhone(p), '233244123456', p);
  assert.equal(normalizePhone('+447911123456'), '447911123456');
  for (const p of ['', null, '12345', '02441234', '23324412345', 'call Ama 0244123456', '09999999999']) assert.equal(normalizePhone(p), null, String(p));
});

const sale = {
  receiptNo: 'R-000012', createdAt: '2026-12-22T10:00:00Z', total: 1296, subtotal: 1296, amountPaid: 100, balance: 1196, orderDiscount: 0, status: 'completed',
  payments: [{ method: 'Cash', amount: 100 }], customerName: 'Ama Ɔbɛng', customerPhone: '0244123456',
  items: [{ name: 'Frytol Oil', qty: 27, packQty: 2, loosePcs: 3, packLabel: 'ctn', lineTotal: 296 }, { name: 'Rice', qty: 5, lineTotal: 1000 }],
};

test('the credit sale SMS has every item and what is owed', () => {
  const t = creditSaleText({ shopName: 'Kofi Traders', sale, customerName: 'Ama', totalOwed: 1500 });
  for (const s of ['Kofi Traders', 'R-000012', '22 Dec 2026', '2 ctn + 3 pcs Frytol Oil: GHS 296.00', '5 x Rice: GHS 1,000.00', 'Total: GHS 1,296.00', 'Paid now: GHS 100.00', 'Owing on this sale: GHS 1,196.00', 'Total you owe: GHS 1,500.00']) assert.ok(t.includes(s), s);
  assert.ok(!t.includes('₵'));
  assert.ok(!creditSaleText({ shopName: 'K', sale, customerName: 'Ama', totalOwed: 1196 }).includes('Total you owe'));
});

test('a very long list is shortened, never the money owed', () => {
  const items = Array.from({ length: 80 }, (_, i) => ({ name: `Product number ${i}`, qty: 1, lineTotal: 5 }));
  const t = creditSaleText({ shopName: 'K', sale: { ...sale, items }, customerName: 'Ama' });
  assert.ok(t.length <= 900); assert.match(t, /and \d+ more item/); assert.ok(t.includes('Owing on this sale'));
});

test('the payment SMS says what is left', () => {
  const p = { shopName: 'K', customerName: 'Ama', amount: 50, method: 'MoMo', at: '2026-12-22' };
  assert.match(paymentText({ ...p, balance: 20 }), /GHS 50\.00 \(MoMo\)[\s\S]*Balance left: GHS 20\.00/);
  assert.match(paymentText({ ...p, balance: 0, clearedReceipts: ['R-1'] }), /Fully paid: R-1\nYou owe nothing now/);
});

test('payments clear the oldest credit sale first', () => {
  const s = (receiptNo, d, balance, more = {}) => ({ receiptNo, createdAt: `2026-12-0${d}`, balance, status: 'completed', ...more });
  const list = [s('A', 1, 100), s('B', 2, 50), s('C', 3, 30)];
  const got = (before, after, l = list) => clearedSales(l, { before, after }).map((x) => x.receiptNo);
  assert.deepEqual(got(180, 130), []);           // half of A
  assert.deepEqual(got(130, 80), ['A']);         // the rest of A
  assert.deepEqual(got(180, 0), ['A', 'B', 'C']); // everything at once
  assert.deepEqual(got(80, 10), ['B']);
  assert.deepEqual(got(30, 0), ['C']);           // A and B are not sent again
  assert.deepEqual(got(80, 0, [s('A', 1, 100, { creditReturned: 100 }), s('V', 2, 40, { status: 'voided' }), s('B', 2, 50), s('C', 3, 30)]), ['B', 'C']);
});

test('the receipt is a PDF', async () => {
  const pdf = await receiptPdf({ shopName: 'Kofi Traders', sales: [sale, sale], paidAt: '2026-12-24' });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
});
