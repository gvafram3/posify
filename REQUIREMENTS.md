# Shop POS: Requirements and Status

Agreed scope for the retail and wholesale POS (React, Node.js, MongoDB, Cloudinary).
Update the boxes as you test and deliver.

**Legend**
- `[x]` Built and verified (unit test or automated check run)
- `[~]` Built, but not yet run against a live MongoDB, a browser, or real hardware
- `[ ]` Not built (out of the agreed scope, or phase 2)

## 1. Sales and checkout
- [~] Search products by name or SKU; barcode scanner (types code + Enter) adds to cart
- [x] Price follows how the customer buys: single pieces at the piece (retail) price, a full carton/box at the pack (wholesale) price; no pack price = pieces x piece price
- [~] Switching a cart line between carton and pieces reprices it
- [~] Quantity per line and a discount on a line or on the whole sale
- [x] Discounts are clamped; zero or negative totals and bad quantities are rejected
- [~] Cashiers limited to a maximum discount % (`MAX_CASHIER_DISCOUNT_PCT`); owner can exceed it
- [x] Cashier selects how the customer paid (Cash / MoMo / Card / Transfer), including split payments
- [x] Cash overpayment becomes change; overpaying with MoMo/card/transfer is rejected
- [x] Unpaid amount is recorded as a balance owed
- [~] Credit sale requires a customer and respects their credit limit
- [~] Stock is decremented atomically and rolled back if any step fails (no overselling)
- [~] Printable receipt (browser print, 80mm layout) and reprint from Sales page
- [~] Void a sale (owner only, reason required): restores stock and customer balance, cannot be voided twice
- [x] Hold and resume a sale
- [~] Partial returns and refunds: owner only, owed credit is cancelled first and the rest refunded; void works after a partial return; refunds come out of shift and daily totals
- [~] Safe to repeat: each sale carries a key, so a lost reply or offline replay never charges twice

## 2. Products and stock
- [~] Add, edit and hide products: name, SKU, barcode, category, cost, price per piece, price per pack, reorder level
- [~] Cashiers never receive cost prices (removed on the server)
- [~] Opening stock on product creation
- [~] Stock changes only through recorded movements (sale, void, receipt, adjustment)
- [~] Receive stock; cost price updates to a running average
- [~] Adjust stock up or down with a mandatory reason
- [~] Low-stock and out-of-stock indicators
- [~] Product images on Cloudinary (optional; needs keys in `server/.env`)
- [~] Sell by carton and by piece (unit conversion)
- [~] Carton/box and piece prices: enter the cost and the selling price per piece, per carton, or both; an empty one is worked out from the other; the carton price is the wholesale price (products saved before keep their old wholesale carton price until edited)
- [~] Bulk product import from CSV: template, loose column matching, per-row check before saving, skip or update existing SKUs, opening stock movements
- [~] Optional product size label (Small, 500ml, ...) shown after the name everywhere and searchable; 'Add another size' copies a product's details; Size column in the import
- [~] Stock take (physical count with variance report)
- [~] Suppliers and purchase orders

## 3. Customers
- [~] Add and edit customers (name, phone, credit limit set by owner)
- [~] Track what each customer owes
- [~] Record a payment from a customer; cashier picks how they paid; cannot overpay the balance
- [x] Customer statements
- [~] SMS on credit sales and repayments, and the official receipt on WhatsApp once paid, for shops switched on in /admin (tested against stand-ins, not yet with real mNotify / Meta accounts)

## 4. Users and security
- [~] Sign in with username and password (bcrypt, JWT, login rate limit)
- [x] Every API route except login and health rejects requests without a valid token
- [x] MongoDB operator injection in body and query is blocked
- [~] Two roles: Owner (everything) and Cashier (sell, own sales, customers)
- [~] Owner can add users, change roles, reset passwords, disable accounts
- [~] Passwords: change your own; an owner's reset gives a temporary password the user must replace; a change signs out other sessions; owner self-service reset from the sign-in page with one-time recovery codes; last-resort recovery via `RESET_OWNER_PASSWORD` or `npm run reset-owner`
- [x] CSV exports neutralise spreadsheet formula injection
- [~] Shift open/close cash-up (opening float, closing cash count, variance, per-method summary)
- [~] General audit log (stock movements, void records, login events, price edits, user changes)

## Multi-shop
- [~] One deployment, many shops: every record carries a shop id, added to every query automatically (fails closed)
- [~] Platform admin at /admin: create shops with an owner and a temporary password shown until the owner changes it, rename, suspend / reactivate, reset owner password
- [~] Sign-in finds the shop from the username (unique across shops); tokens carry the shop id; suspended shops are signed out
- [~] Existing single-shop data becomes the first shop on upgrade; receipt numbers continue

## 5. Reports
- [~] Daily summary: sales count, total, profit, discounts, credit given, debts collected, money received per payment method
- [~] Sales by product over a date range (quantity, revenue, profit)
- [~] Stock list with value at cost; download as CSV for Excel
- [~] Reports overview with charts (MUI X Charts): revenue and profit by day, busiest hours, weekdays, money by payment method, best sellers and most profitable products, categories, single pieces vs full packs, cashiers, stock that did not sell; preset or custom period, compared with the previous period

## 6. Platform
- [x] React client builds for production
- [~] Installable web app (PWA manifest, service worker caches the app shell)
- [~] Server serves the built client (one deployment for site and API)
- [~] Desktop app wrapper (Electron) with retry page when the server is unreachable
- [~] Offline selling with later sync (the app shell opens offline, sales queue in IndexedDB and sync on reconnect)
- [~] Automatic backups (`server/scripts/backup.sh` — `mongodump` with retention; `backup.cron` for scheduling)
- [~] Desktop auto-update

## Manual test script (run before handing over)
1. Seed the owner, sign in, add 3 products (one sold in cartons with a carton price, one with reorder level above its stock).
2. Sell a carton and some single pieces of a pack product; check the carton price and the piece price are used.
3. Pay with split Cash + MoMo; pay with cash above the total and check change; try MoMo above the total (should be refused).
4. Sell on credit to a customer; check balance, credit limit refusal, then record a payment.
5. Try to sell more than the stock (should be refused). Open two browser tabs and sell the last unit in both (only one should succeed).
6. Void a sale; check stock and customer balance return.
7. Create a cashier; confirm they cannot see cost prices, Products, Stock, Reports or Users pages, and cannot call those API routes.
8. Check the daily summary matches the till by payment method.
9. Print a receipt on the real thermal printer; scan a real barcode.
10. Build the desktop installer and run it on the client's machine.
