# Shop POS

Small retail and wholesale POS with stock management. React (Vite) client, Node/Express API,
MongoDB, optional Cloudinary product images, installable as a PWA, and wrapped as a desktop app with Electron.

```
server/    Express + Mongoose API (also serves client/dist when built)
client/    React app (PWA)
desktop/   Electron wrapper that opens the hosted app
REQUIREMENTS.md   Feature checklist with status
```

## Run it locally

You need Node 20.19+ and a MongoDB (local, or a free MongoDB Atlas cluster).

```bash
# 1. API
cd server
cp .env.example .env        # fill in MONGODB_URI and JWT_SECRET (32+ chars)
npm install
# set SEED_OWNER_PASSWORD in .env, then:
npm run seed                # creates the first owner account; delete the password from .env afterwards
npm run dev                 # http://localhost:4000

# 2. Client (second terminal)
cd client
npm install
npm run dev                 # http://localhost:5173 (proxies /api to :4000)
```

Optional client env (`client/.env`): `VITE_SHOP_NAME="Kofi Traders"` prints on receipts and the sidebar.

## Deploy (web)

```bash
cd client && npm run build   # creates client/dist
cd ../server && NODE_ENV=production npm start
```
The server serves the built client, so one Node process serves both the site and the API.
Put it behind HTTPS (Render, Railway, a VPS with Caddy/Nginx). Set `CLIENT_ORIGIN` to the site URL.

## Multiple shops (clients) and the admin side

One deployment serves many shops. Every record carries its shop's id, and the server adds the signed-in user's shop
to every database query automatically (`server/src/lib/tenant.js`); anything that runs without a shop is refused
rather than allowed to touch every shop's data.

- **Admin side:** `https://<your site>/admin`. Create the first admin by setting `ADMIN_USERNAME` and `ADMIN_PASSWORD`
  on the server and redeploying; sign in, then remove `ADMIN_PASSWORD`.
- **New client:** *New shop* → shop name, owner's name and username. The owner gets a temporary password, shown on the
  admin side until the owner signs in and chooses their own (then it is deleted). *Reset owner password* makes a new one.
- **Suspend / reactivate:** a suspended shop's staff cannot sign in or use the till; nothing is deleted.
- **Sign-in is automatic:** usernames are unique across all shops, so the username identifies the shop. Each shop's
  owner creates their own staff as before.
- **Upgrading an existing single-shop install:** on the first start, all existing data becomes the first shop
  (named `SHOP_NAME`, default "My shop"; rename it in /admin). Users keep their passwords and receipt numbers continue.
  Take a database backup first (`server/scripts/backup.sh`).

## Importing products in bulk

Products page, then **Import**. Download the template, fill it in (one product per row), save it as **CSV** and choose it.
- Column titles are matched loosely: `Cost per carton`, `cost_per_ctn` and `Carton cost` all work. Unknown columns are listed and ignored.
- Prices follow the product form: a price per piece (retail) and/or per pack (wholesale); an empty one is worked out from the other (needs `pieces per pack`). Older "wholesale" columns are read as the pack price.
- Nothing is saved until you press Import: first every row is checked and you see what will be added, updated, skipped or needs fixing.
- Same SKU already in the shop: skip it, or update its details and prices (stock is never changed by an update). No SKU: one is made from the barcode or the name.
- Opening stock (in pieces or in packs) is recorded as an opening stock movement. Up to 2000 rows per file.
- No barcode: Posify makes one (13 digits starting with 2, the range kept for a shop's own codes, so it never clashes with a maker's barcode). The same happens when a product is added or its barcode is cleared, and **Make barcodes** on the Products page fills in any older products without one.

**Loading a file for a client from the server** (no need to sign in as them), same rules as the Import screen:

```bash
npm run import-products -- --shop "Client shop name" --file products.csv           # check only
npm run import-products -- --shop "Client shop name" --file products.csv --apply   # import
```
Add `--update` to update products whose SKU already exists instead of skipping them. On cPanel, run it inside the app's virtual environment from the app folder.

## Categories

A product has one category, chosen from the ones in use or typed in with *Add another category*. A category exists only
while a product is in it: when its last product moves away, it is gone. **Products > Categories** lists them; deleting one
moves its products to another. All sizes and colours of a product share its category.

## SMS and WhatsApp (credit sales)

Only for the shops you switch on: `/admin` > the shop's *Edit* > **SMS and WhatsApp for credit sales**. The customer needs a phone number.

| When | Customer gets |
|---|---|
| A credit sale is recorded | SMS: items, total, paid now, what is owed |
| They pay (part or all) | SMS: amount received, balance left |
| That payment finishes paying a sale | the official receipt (PDF) on WhatsApp |

Payments are not tied to one sale, so they clear the oldest credit sale first. Messages are sent in the background: a
provider problem never blocks a sale. Temporary failures are tried again after 1, 5 and 30 minutes. Every message sent
or refused is in the shop's Audit log. Messages are deleted after 90 days.

**SMS (mNotify):** in your mNotify (BMS) account, keep SMS credit topped up, register a sender name and wait for its
approval, create an API key, then set `MNOTIFY_API_KEY` and `SMS_SENDER` on the server and restart. A shop can have its own registered sender name, set in `/admin`.

**WhatsApp (Meta Cloud API):** in Meta Business, add WhatsApp to an app and register a phone number for it. All shops
send from this one number; the message names the shop. Then:
1. Create a message template: category *Utility*, header *Document*, body with 4 variables, for example:
   `Hello {{1}}, your official receipt ({{2}}) is attached. We received {{3}}. Thank you for shopping at {{4}}.`
   ({{1}} customer, {{2}} receipt number, {{3}} amount paid, {{4}} shop.) Wait for Meta to approve it.
2. Set `WHATSAPP_TOKEN` (a permanent system-user token), `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE` (its name) and
   `WHATSAPP_TEMPLATE_LANG` (its language code, e.g. `en`), then restart.

Either service works without the other; one with no keys is simply not used.

## Passwords

- **Change your own:** profile menu (top right), then *Change password*. Every other device you were signed in on is signed out.
- **Reset someone else's:** owner opens Users, then *Edit*, and types a temporary password. That person is signed out everywhere and must choose their own at their next sign-in.
- **Owner recovery codes (do this once, today):** profile menu, then *Recovery codes*, enter your password and make a set of 8. Save them somewhere private (password manager, or print the sheet). If you forget your password, click *Forgot your password?* on the sign-in page, enter your username, one code and a new password. Each code works once, and making a new set cancels the old one. The reset signs out every device. A red dot in the profile menu reminds you when none are set up or 2 or fewer are left.
  - Staff (cashiers) have no codes: the owner resets their password from Users.
- **Forgot the owner password and have no codes left:** only someone who controls the server can recover it.
  - **Render:**
    1. Dashboard, open the web service, then *Environment*.
    2. Add `RESET_OWNER_PASSWORD` with a temporary password (8+ characters) and save. Render restarts the service.
    3. Open *Logs* and look for `[reset] Password of owner "…" was reset`. It names the account.
    4. Sign in with that username and the temporary password. You are asked to choose your own.
    5. Delete `RESET_OWNER_PASSWORD` from the environment. (Leaving it in is harmless: the same value is applied only once.)
    - If there is more than one owner, also set `RESET_OWNER_USERNAME`.
  - **Any machine with a terminal (Render paid Shell, a VPS, your laptop):** `RESET_OWNER_PASSWORD='temporary' npm run reset-owner` in `server/`, or run `npm run reset-owner` and type it when asked.
  - Either way the account is re-activated if it was disabled, all its sessions are signed out, and the reset is written to the audit log.

## Desktop app

`desktop/` is the Posify app for Windows, Mac and Linux: a window around your Posify website (Electron). Updates to the
website show up in the app straight away; the app itself updates from GitHub Releases.

- **First start:** it asks for the shop's Posify web address (once) and remembers it. Change it later from the
  Posify menu (press Alt on Windows) > Change shop address. If the server cannot be reached it shows a Try again page.
- **Build the installers on GitHub:** Actions > *Desktop app* > Run workflow. Optionally enter the web address so the
  app opens it without asking. When it finishes, download the installers from the run's *Artifacts*
  (Windows `Posify-Setup-x.y.z.exe`, Mac `.dmg`, Linux `.AppImage` / `.deb`).
- **Release with auto-update:** raise `version` in `desktop/package.json`, then push a tag `desktop-vX.Y.Z`. The
  installers are published as a GitHub Release, and installed apps offer the update.
- **Locally:** `cd desktop && npm install`, then `POS_URL=https://your-posify-site npm start` to try it, or
  `npm run dist:linux` / `dist:win` (Windows, or Linux with Wine) / `dist:mac` (on a Mac) to build.

The apps are not code-signed yet: Windows shows "Windows protected your PC" (More info > Run anyway) and Mac needs
right-click > Open the first time.

## Cloudinary (optional)
Add `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` to `server/.env`.
Without them the app works normally and the image upload button shows a "not set up" message.

## Design notes
- **Stock is a ledger.** `product.stock` is the running total; every change also writes a `StockMovement` row (sale, void, receipt, adjustment).
- **No oversell.** Stock is decremented with an atomic conditional update; if any line fails, earlier lines are put back.
  Standalone MongoDB has no transactions, so this is compensation-based. On Atlas/replica sets you could switch to transactions.
- **Payments are recorded, not processed.** The cashier picks Cash / MoMo / Card / Transfer. Nothing is verified with a provider.
- **Cashiers never receive cost prices** (stripped on the server, not just hidden in the UI).
- **Dates use UTC days** (Ghana is GMT year-round). Change `dayRange` in `server/src/lib/validate.js` if the shop is elsewhere.
- Tests: `cd server && npm test` (pricing and payment logic).

## Deploy on cPanel

Needs a cPanel host with **Setup Node.js App** (CloudLinux / Passenger) and Node 20.19 or newer. The database stays on
MongoDB Atlas: ask the host to allow outgoing connections to port 27017 if the server cannot connect.

Use two addresses: the website on `yourdomain.com` and the server on `api.yourdomain.com` (a subdomain).

**Server (api.yourdomain.com)**
1. cPanel > Domains: create the subdomain `api.yourdomain.com`; turn on SSL (AutoSSL).
2. cPanel > Git Version Control > Create: clone `https://github.com/agyinjohn/posify.git` into e.g. `/home/USER/posify`
   (a private repo needs a deploy key or token).
3. cPanel > Setup Node.js App > Create Application: Node 20.19+, mode Production, Application root `posify/server`,
   Application URL `api.yourdomain.com`, Application startup file `app.cjs`.
4. Add the environment variables (`MONGODB_URI`, `JWT_SECRET`, `CLIENT_ORIGIN=https://yourdomain.com`, `TRUST_PROXY=1`,
   and the optional ones from `server/.env.example`), Save, then "Run NPM Install", then Restart.
5. Check `https://api.yourdomain.com/api/health` shows `{"ok":true}`.

**Website (yourdomain.com)**
1. On your computer: `cd client && npm install`, then build with the server address:
   `VITE_API_URL=https://api.yourdomain.com/api npm run build` (Windows PowerShell: `$env:VITE_API_URL="https://api.yourdomain.com/api"; npm run build`).
2. Upload everything inside `client/dist` (including the hidden `.htaccess`) to `public_html` with File Manager or FTP.

**Updating:** Git Version Control > Manage > Update from Remote, then Setup Node.js App > Restart for the server;
rebuild and re-upload `client/dist` for the website.
