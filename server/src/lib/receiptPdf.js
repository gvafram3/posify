import path from 'node:path';
import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';
import { r2 } from './money.js';
import { netSale } from './returns.js';
import { cedis, day, quantityText } from './creditMessages.js';

// The official receipt as a PDF (A5, one page per sale), sent on WhatsApp once a credit sale is fully paid.
// DejaVu is embedded because the built-in PDF fonts have no Ɛ / Ɔ, which many names need.
const fonts = path.join(path.dirname(createRequire(import.meta.url).resolve('dejavu-fonts-ttf/package.json')), 'ttf');
const INK = '#17212B'; const MUTED = '#5B6773'; const LINE = '#D5DAE0'; const GREEN = '#1E7B50';

export function receiptPdf({ shopName, sales, paidAt }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 36, autoFirstPage: false, info: { Title: `Receipt ${sales.map((s) => s.receiptNo).join(', ')}`, Author: shopName } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont('body', path.join(fonts, 'DejaVuSans.ttf'));
    doc.registerFont('bold', path.join(fonts, 'DejaVuSans-Bold.ttf'));
    try { for (const s of sales) drawReceipt(doc, { shopName, sale: s, paidAt }); doc.end(); } catch (err) { reject(err); }
  });
}

function drawReceipt(doc, { shopName, sale, paidAt }) {
  doc.addPage();
  const left = doc.page.margins.left; const width = doc.page.width - left * 2; const amountW = 95;
  const rule = () => { doc.moveDown(0.4); doc.moveTo(left, doc.y).lineTo(left + width, doc.y).strokeColor(LINE).lineWidth(0.8).stroke(); doc.moveDown(0.5); };
  const row = (label, value, { font = 'body', size = 9.5, color = INK } = {}) => {
    doc.font(font).fontSize(size);
    const h = doc.heightOfString(label, { width: width - amountW });
    if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const y = doc.y;
    doc.fillColor(color).text(label, left, y, { width: width - amountW });
    doc.text(value, left + width - amountW, y, { width: amountW, align: 'right', lineBreak: false });
    doc.x = left; doc.y = y + h + 3;
  };
  const centre = (t, font, size, color) => doc.font(font).fontSize(size).fillColor(color).text(t, left, doc.y, { width, align: 'center' });

  centre(shopName, 'bold', 16, INK);
  centre('OFFICIAL RECEIPT', 'bold', 9, MUTED);
  doc.moveDown(0.4);
  centre(`${sale.receiptNo} · ${day(sale.createdAt)}`, 'body', 9.5, INK);
  if (sale.customerName) centre(`Customer: ${sale.customerName}${sale.customerPhone ? ` · ${sale.customerPhone}` : ''}`, 'body', 9.5, INK);
  if (sale.cashier?.name) centre(`Served by ${sale.cashier.name}`, 'body', 9.5, MUTED);
  rule();
  for (const it of sale.items) {
    row(`${quantityText(it)} ${it.name}${it.discount > 0 ? ` (discount ${cedis(it.discount)})` : ''}`, cedis(it.lineTotal));
    if (it.returnedQty > 0) row(`   returned: ${it.returnedQty} pcs`, '', { size: 8, color: MUTED });
  }
  rule();
  const returned = r2(sale.total - netSale(sale).net);
  if (sale.orderDiscount > 0) row('Discount', `-${cedis(sale.orderDiscount)}`);
  row('Total', cedis(sale.total), { font: 'bold', size: 12 });
  if (returned > 0) row('Returned goods', `-${cedis(returned)}`);
  for (const p of sale.payments || []) row(`Paid at the sale (${p.method})`, cedis(p.amount));
  row('Paid later (was on credit)', cedis((sale.balance || 0) - (sale.creditReturned || 0)));
  rule();
  centre(`PAID IN FULL · ${day(paidAt)}`, 'bold', 13, GREEN);
  doc.moveDown(0.6);
  centre('Thank you for shopping with us.', 'body', 9, MUTED);
}
