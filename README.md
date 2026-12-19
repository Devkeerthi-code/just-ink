# JustInk

A smart print queue for college print shops, with **Burn After Print**.

- **Students** upload a PDF, choose settings, pay online and track their place in the queue. No login, no printer driver.
- **The shop owner** sees only paid orders in one dashboard and sends jobs to the printer over Wi-Fi or USB.
- **Burn After Print:** every PDF is encrypted with its own AES-256-GCM key. When the owner confirms the paper came out, or the order expires, the key is destroyed and the file is deleted. A failed print never deletes the file.

```
backend/       Node + Express API, JSON file store, encryption vault, tests
frontend/      React 18 + Vite site: landing, /print, /track, /owner
print-agent/   Python agent for the shop PC (USB via SumatraPDF, Wi-Fi via port 9100)
.env.example   Every backend and agent setting, with a one-line comment each
frontend/.env.example   VITE_API_URL, the backend address the site calls
```

No database to install. Data lives in `backend/.data/store.json`, encrypted files in `backend/.secure_vault/`.

## Setup

You need **Node.js 20 or newer** (built and tested on Node 24) and, for the print agent, **Python 3.10 or newer**.

### Windows (PowerShell)
```powershell
git clone <your copy> justink; cd justink
Copy-Item .env.example .env        # then edit .env (see "Secrets" below)
Copy-Item frontend/.env.example frontend/.env
cd backend;  npm install; cd ..
cd frontend; npm install; cd ..
```

### macOS / Linux
```bash
git clone <your copy> justink && cd justink
cp .env.example .env               # then edit .env (see "Secrets" below)
cp frontend/.env.example frontend/.env
(cd backend && npm install)
(cd frontend && npm install)
```

### Secrets
Before the first start, replace the three `change-me` values in `.env` with long random strings:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Use one for `JWT_SECRET`, one for `AGENT_API_KEY` and one for `SEED_OWNER_PASSWORD`. The owner account (`SEED_OWNER_EMAIL` plus that password) is created on the **first** run and stored as a bcrypt hash. Changing the password in `.env` later does not change an existing account: delete the user from `backend/.data/store.json` while the server is stopped and start it again to re-seed.

Leave the Razorpay values as placeholders to use **sandbox payments**: a clearly labelled "Test payment, no money is charged" dialog. The server refuses to start with `NODE_ENV=production` while in sandbox mode or with any placeholder secret.

## Run it (three commands, three terminals)

```bash
cd backend && npm start            # API on http://localhost:5000
cd frontend && npm run dev         # site on http://localhost:3000
cd print-agent && python agent.py  # on the shop PC (use python3 on macOS/Linux)
```

Then open http://localhost:3000, upload a PDF, pay in sandbox mode, and watch the tracker. The owner dashboard is at http://localhost:3000/owner/login.

For a production build of the site: `cd frontend && npm run build` (output in `frontend/dist/`, any static host works). `VITE_API_URL` is read from `frontend/.env` at build time. (The frontend keeps its own `.env` on purpose: the root one sets `NODE_ENV`, which would make Vite build React in development mode.)

### Tests
```bash
cd backend && npm test                           # 33 tests: every backend rule
cd print-agent && python -m unittest -v           # 7 agent self-checks
```

## Printer setup

The dashboard's **Printer** panel holds the connection mode, printer IP and port, and the auto-print switch. Settings are saved on the server and survive restarts. The agent reads them from the server and falls back to `.env`.

### Wi-Fi mode (raw port 9100)
1. Give the printer a fixed IP on the shop network (in the router's DHCP reservations, or the printer's own menu).
2. In the dashboard, choose **Wi-Fi**, enter the IP and port **9100**, and press **Test connection**.
3. Press **Print via Wi-Fi** on a job.

JustInk sends the PDF wrapped in a PJL header that sets copies, duplex and paper size, then `@PJL ENTER LANGUAGE=PDF`.

> **Important:** raw port 9100 printing only works on printers that **read PDF directly** (many mid-range and office laser printers do, most cheap inkjets do not). If a test job prints pages of gibberish, or nothing at all, use **USB mode** instead.
>
> Grayscale is set with `PJL_GRAYSCALE_COMMAND` (default `@PJL SET RENDERMODE=GRAYSCALE`). Brands differ: HP often uses `@PJL SET RENDERMODE=GRAYSCALE`, some Ricoh and Kyocera models use `@PJL SET COLORMODE=BW` or similar. Check your printer's PJL reference.

Only private LAN addresses (10.x, 172.16 to 31.x, 192.168.x) and ports 9100 and 631 are accepted.

**Backend in the cloud?** A cloud server cannot reach a printer on the shop Wi-Fi. Set `DIRECT_WIFI_ENABLED=false`. "Send via Wi-Fi" then hands the job to the print agent on the shop PC, which sends it over the LAN.

### USB mode (Windows shop PC)
1. Install the printer's normal Windows driver and print a test page.
2. Install [SumatraPDF](https://www.sumatrapdfreader.org/) (the installer, not the portable build, unless you point `SUMATRA_PDF_PATH` at it).
3. In `.env` on the shop PC set:
   - `BACKEND_URL` to the backend address,
   - `AGENT_API_KEY` to the same value as the server,
   - `USB_PRINTER_NAME` to the exact Windows printer name (Settings › Printers), or leave it blank for the default printer,
   - `SUMATRA_PDF_PATH` if SumatraPDF is not in `C:\Program Files\SumatraPDF\`.
4. Run `python agent.py` and keep it running (Task Scheduler "At log on" works well).
5. In the dashboard choose **USB**. **Print** releases a job; the agent picks it up within 5 seconds.

The agent calls SumatraPDF silently with duplex or simplex, colour or monochrome, copies and paper size. Spooled files sit in `print-agent/.agent_spool/` only until the order is confirmed, failed or expired, and are then overwritten and deleted. On startup the agent wipes anything finished, expired or unknown to the server.

**Auto-print:** with it on, the agent also prints new paid orders without waiting for the owner. The owner still confirms each one with **Confirm Printed & Burn**.

## How an order moves

```
AWAITING_PAYMENT → WAITING_IN_QUEUE → READY_TO_PRINT → PRINTING → COMPLETED (file burned)
                                     ↘ PRINTING (Wi-Fi button or auto-print claims directly)
PRINTING → PRINT_FAILED → WAITING_IN_QUEUE (Retry)        any unfinished order → EXPIRED (file burned)
```

All allowed transitions live in one table in `backend/src/orders.js`; anything else returns 409. One atomic claim decides who prints an order, so the agent and the Wi-Fi button can never both print it.

- Unpaid orders expire after 30 minutes, paid ones after 24 hours. Starting a payment always leaves at least 15 minutes.
- A payment that lands after the order was burned is recorded and flagged **Refund needed**, never queued.
- An order still `PRINTING` past its expiry is flagged **Needs confirmation** and burned 24 hours later.
- Cleanup runs every 2 minutes and also retries interrupted burns.

**What "burned" means:** access is revoked, the key, IV and auth tag are nulled in the store, the file is overwritten with random bytes of the same size and deleted, and the filename becomes `[REDACTED_AFTER_PRINT]`. Overwriting does not guarantee the old bytes are unrecoverable on every disk (SSDs remap blocks), but without the key the ciphertext cannot be decrypted.

## Cloud deployment

- **Backend:** any Node host with a **persistent disk** and **exactly one instance**. The JSON store and the vault are files: hosts with temporary storage (most free tiers, serverless functions, containers without a volume) **will lose orders and files on every restart or deploy**, and two instances would each keep their own copy. Mount a volume at `backend/.data` and `backend/.secure_vault` (or set `DATA_DIR` and `VAULT_DIR` to paths on it).
- Set `NODE_ENV=production`, real Razorpay keys, real secrets, `FRONTEND_URL` to your site's URL, `DIRECT_WIFI_ENABLED=false`, and `TRUST_PROXY=1` if the host puts a proxy in front (most do), so rate limits see real client IPs.
- **Frontend:** `npm run build` with `VITE_API_URL` (in `frontend/.env` or the host's build settings) set to the backend URL, then deploy `frontend/dist/` to any static host. Configure the host to serve `index.html` for unknown paths (single-page app routing).
- **Print agent:** runs on the shop PC with `BACKEND_URL` pointing at the cloud backend.
- To move to a real database later, replace `backend/src/store.js`: routes never touch the file directly.

## Real payments (Razorpay)

1. Create a Razorpay account and switch the dashboard to **Test mode**.
2. Settings › API Keys › Generate test key. Put the key id and secret in `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
3. Restart the backend. The log line should say `Razorpay` instead of `sandbox payments`.
4. Upload a PDF and pay with a Razorpay test card or test UPI ID from their docs. The order should appear as paid in the tracker and dashboard.
5. Only switch to live keys after that works, with `NODE_ENV=production`.

The server verifies Razorpay's HMAC-SHA256 signature in constant time and applies exactly the settings and amount saved when the payment was created.

## Security notes

- Tracking tokens are sent in the `x-tracking-token` header and kept in the student's browser, never in a URL. The server stores only their SHA-256 hash. Without the token, tracking shows only status, queue position and timestamps.
- Owner logins are 12-hour JWTs. Login and upload are rate limited strictly; tracking (a whole college can share one IP and every tracker polls every 5 seconds), owner and agent traffic have their own, more generous limits.
- `.env`, `.data/`, `.secure_vault/`, `.agent_spool/`, `node_modules/` and `dist/` are git-ignored.
