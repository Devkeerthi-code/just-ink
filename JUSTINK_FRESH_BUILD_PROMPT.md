# Build task: JustInk, a smart print queue with burn-after-print

Build JustInk from scratch in this empty folder. There is no existing code: do not clone or copy any earlier version. Everything you need is in this file.

**Done means:** on a clean machine with no database installed, I can start the backend and frontend, upload a PDF, pay in sandbox mode, watch the order in the live tracker, log in as the shop owner, print it, confirm it, and see the encrypted file gone from disk. All of it in the design described below, on phone and laptop.

## 1. How to work

- Create one app at the root of this folder: `backend/`, `frontend/`, `print-agent/`, `.env.example`, `.gitignore`, `README.md`.
- Run `git init` and commit after each phase in section 9. Do not add a remote, push or deploy.
- Create a local `.env` for development with freshly generated random secrets and a random owner password. Tell me where to find the password; do not print it.
- Make ordinary decisions yourself and list them at the end. Stop and ask only if you need a real secret or something would delete my files.
- Never commit a real secret.

## 2. The product

College print shops get crowded at peak hours. Students send files over WhatsApp or USB, explain settings out loud, and leave private PDFs on the shop's computer. JustInk replaces that:

1. **Students** upload a PDF, choose settings, pay online and track their place in the queue. No login and no printer driver.
2. **The shop owner** sees only paid orders, in one dashboard that sends jobs to the printer over Wi-Fi or USB.
3. **Burn After Print:** every PDF is encrypted with its own key. Once the owner confirms the paper came out, or the order expires, the key is destroyed and the file deleted.

## 3. Stack

- **Frontend:** React 18, React Router v6, Axios, Lucide, Vite, `framer-motion`, `@fontsource/nunito-sans`. Run the dev server on port 3000. No UI kit.
- **Backend:** Node, Express, Helmet, CORS, express-rate-limit, multer (memory storage), pdf-lib, bcryptjs, jsonwebtoken, node-cron, razorpay. Use Node's built-in `net` and `crypto`.
- **Print agent:** Python on Windows, SumatraPDF for USB, raw TCP port 9100 for Wi-Fi.
- **Data:** a JSON file store. No database to install.

## 4. Backend

### Zero-DB store
- Store users, pricing, orders, payments, document lifecycles and printer settings in `backend/.data/store.json`.
- Put it behind a small data-access module so a real database can replace it later. Routes never touch the file directly.
- Run writes through one queue. Write to a temp file, then rename, so a crash cannot corrupt the store.
- Claiming a job, verifying a payment and changing an order's status must each be a single atomic read-check-write.
- Create folders, default pricing and the owner account on first run. Default rates per printed side: B&W single 1, B&W double 1, colour single 5, colour double 5 (INR). Sizes: A4, A3, Letter.

### API
| Endpoint | Purpose |
|---|---|
| `GET /api/health`, `GET /api/pricing` | Public |
| `POST /api/upload` | PDF up to 25 MB. Check the `%PDF-` header, reject corrupt or password-protected files, count pages, encrypt |
| `POST /api/orders/calculate-price` | Save settings and return the server's price. Copies 1 to 500 |
| `POST /api/payments/create`, `/verify` | Razorpay test mode, or sandbox when keys are placeholders |
| `GET /api/orders/:orderId` | Tracking |
| `POST /api/employee/login`, `GET /api/employee/orders` | Owner, 12-hour JWT |
| `POST /api/employee/orders/:orderId/` + `start-print`, `wifi-print`, `complete`, `fail`, `retry` | Owner actions |
| `GET /api/employee/orders/:orderId/document` | Fallback PDF, inline, `no-store` |
| `POST /api/employee/printer/ping-wifi` | Connection test |
| `GET` and `PUT /api/admin/pricing` | Admin only to change |
| `POST /api/agent/claim-next`, `GET /api/agent/jobs/:orderId/payload`, `GET` and `POST /api/agent/jobs/:orderId/status` | `x-agent-key` header |

Add an owner-only `GET` and `PUT /api/employee/printer/settings` for connection mode (`WIFI` or `USB`), printer IP, port, and auto-print on or off. Settings must survive a refresh and a restart.

### Document lifecycle
`TEMPORARILY_STORED` → `READY_FOR_PRINTING` → `PRINTING` → `PRINT_COMPLETED` → `BURNING_DOCUMENT` → `BURN_AFTER_PRINT_COMPLETED`, plus `EXPIRED` and `DELETION_FAILED_RETRY_REQUIRED`.

- Encrypt with AES-256-GCM, a random 32-byte key and 12-byte IV per document, into `backend/.secure_vault/<documentId>.enc`.
- Burn order: revoke access, null the key, IV and auth tag, overwrite the file with random bytes of the same size, unlink it, set the filename to `[REDACTED_AFTER_PRINT]`.
- Unpaid orders expire after 30 minutes, paid ones after 24 hours. Cleanup runs every 2 minutes.
- **A failed print never deletes the file.** Only owner confirmation or expiry does.

## 5. Rules that must hold (write a test for each backend one)

**Payments**
1. `/payments/verify` checks the Razorpay HMAC-SHA256 signature in constant time. A sandbox approval is accepted only when the server itself is in sandbox mode, never because the browser asks. Sandbox refuses to run when `NODE_ENV=production`.
2. Changing settings, creating a payment and verifying it all require the order's `trackingToken`.
3. Students get exactly what they paid for. Save the settings and amount with each payment, and apply those on verification, even if the order was edited in between.
4. Creating a payment leaves at least 15 minutes on the expiry timer. If a payment still arrives for a burned order, record it, never queue it, and show "Refund needed" in the dashboard.

**Printing**
5. Paid orders start as `WAITING_IN_QUEUE`. When the owner clicks Print in USB mode, the order becomes `READY_TO_PRINT` for the agent to claim. It becomes `PRINTING` only once claimed or sent. With auto-print on, the agent also claims waiting orders. With it off, it claims only released ones.
6. One atomic claim decides who prints an order, so the agent and the Wi-Fi button can never both print it.
7. Wi-Fi printing respects copies, sides and paper size. Wrap the PDF in a PJL header that sets them, then `@PJL ENTER LANGUAGE=PDF`. Grayscale commands differ by brand, so make that line configurable. Raw port 9100 works only on printers that read PDF directly: say so in the README and the dashboard, and point to USB mode as the alternative.
8. A cloud backend cannot reach a printer on the shop's Wi-Fi. Add `DIRECT_WIFI_ENABLED` (true for local use). When false, "Send via Wi-Fi" releases the job to the agent, which prints it over the LAN. The agent takes mode and IP from the server's settings and falls back to `.env`.
9. The agent polls every 5 seconds. If anything fails after a claim, including the download, it reports the job as failed so it never sticks in `PRINTING`.
10. The agent keeps a job's file in `.agent_spool/` only until the order is confirmed, failed or expired, then overwrites and deletes it. On startup it checks the folder against the server and wipes anything finished, expired or unknown.
11. USB mode calls SumatraPDF silently with duplex or simplex, colour or monochrome, copies and paper size.

**State and cleanup**
12. Expired paid orders leave the queue, cannot be claimed, and show "Expired, refund at counter".
13. Cleanup also retries burns that were interrupted. For an order still `PRINTING` past its expiry, flag it "Needs confirmation" in the dashboard and burn it 24 hours later.
14. Define allowed status transitions in one place and return 409 for anything else. A finished order can never be failed, retried or restarted.

**Access**
15. A whole college may share one IP address and each tracker polls every 5 seconds. Set separate rate limits: strict on login and upload, generous on tracking, separate for owner and agent.
16. Without the tracking token, the tracking endpoint returns only status, queue position and timestamps, not filename or price. Order IDs look like `JIK-...` with a long random part. Send the token in a header and keep it in the student's browser, never in a URL.
17. `ping-wifi` and `wifi-print` accept only private LAN addresses and printer ports (9100, 631).
18. The backend refuses to start in production with a missing or placeholder `JWT_SECRET`, `AGENT_API_KEY` or owner password. Passwords are stored as bcrypt hashes. No default password appears in the code, README or login page.

`.gitignore` covers `.env`, `.data/`, `.secure_vault/`, `.agent_spool/`, `node_modules/` and `dist/`.

## 6. Design direction

The layout, rhythm and motion are inspired by https://princity.com/en. Open it if you can; everything you need is described here. **Make an original design in that spirit.** Do not copy its logo, robot mascot, illustrations, photos, icons, text, customer logos or code.

**Feel:** calm, confident, generous white space, very large type, soft oversized corners, white sections alternating with near-black ones, one burst of colour at a time.

**Tokens** (CSS variables in one file)
- White `#FFFFFF`, card grey `#F3F3F3`, text `#1F1B2E`, muted text `#625D73`
- Dark bands `#090612`, raised dark surface `#17122A`
- JustInk violet `#7B61FF`. For text on dark use `#A594FF`; for small text on white use `#5B3FE0`
- Ink gradient: `#4C9BE8` → `#7B61FF` → `#FF3D9A` → `#FFB020`. Use it on one hero phrase, one full-width band and small accents only
- Success, warning and danger colours, each always paired with an icon and a word
- Font: Nunito Sans, self-hosted. Hero `clamp(2.5rem, 5.5vw, 4.5rem)` at weight 500, section titles around 3rem at 700, body 1.0625rem
- Radius: cards 30px, large panels 36px, buttons and nav fully round. Flat surfaces; shadows only on floating things

**Navigation:** at the top of the page, a wide bar with logo left, links centre, black pill button right. After scrolling it shrinks into a small floating near-black pill in the centre. On phones, a full-screen menu.

**Motion:** gentle fade and rise as sections enter, nav links with a letter-by-letter hover, slow marquee, notification cards drifting in. Animate transform and opacity only. Respect `prefers-reduced-motion`. Content must be visible if an animation never runs.

**Logo:** draw a simple original SVG mark for JustInk, such as an ink drop over a sheet of paper.

## 7. Pages

### `/` Landing
1. **Hero (white, nearly full height).** Huge left headline: "Skip the print queue. Your file burns after *it prints.*" with the last words in the ink gradient. On the right, a narrow column: small label, two-line explanation, "Print a document" button and "Track an order" link.
2. **Product band (near-black).** Centred large statement with key words in light violet, and a realistic dashboard preview below it, built in HTML rather than an image, with a soft violet glow behind.
3. **Gradient band.** "Any PDF. Any phone. No driver." with two marquee rows of white pills showing real options: A4, A3, Letter, B&W, Colour, Single-sided, Double-sided, up to 500 copies, up to 25 MB.
4. **The problem (white).** Five numbered grey cards, 01 to 05, each with a line icon: crowded counter, files over WhatsApp, settings explained out loud, PDFs left on the shop PC, no idea when it is ready.
5. **How it works.** An original top-down CSS or SVG printer in the centre with thin rings around it and four steps: upload, choose, pay, collect.
6. **Live updates.** "Know the moment it's ready." Small floating status cards at different depths: Payment verified, 3 orders ahead, Printing now, Document burned.
7. **Privacy (near-black).** Folder-style tabs (Encrypt, Print, Burn), each opening a large coloured panel that explains the stage in plain words.
8. **Facts row.** Only true ones: 25 MB maximum upload, AES-256 encryption, 30-minute expiry if unpaid, 0 drivers to install.
9. **For shop owners,** then a **large rounded dark footer** with links and a closing line.

Do not invent customers, testimonials, ratings or usage numbers.

### `/print` Order flow
Three clear steps on one page: upload, settings, pay. Large drag-and-drop area, with upload progress, filename and page count. Settings are big tappable cards, not dropdowns. A sticky summary shows sides, sheets and total, always from the server. Show the time left before the unpaid file is deleted. Refreshing must not lose the order. Sandbox payment is a well-designed dialog clearly labelled "Test payment, no money is charged".

### `/track` and `/track/:orderId`
Large order ID with a copy button, a progress line, orders ahead and estimated wait, updating every 5 seconds and pausing when the tab is hidden. When finished, a short burn animation and the time the file was deleted. Failed prints say what happened and that the file is safe and will be retried.

### `/owner/login`
Simple split screen. No credentials shown.

### `/owner/dashboard`
Same design language but denser: this is used all day, so speed beats decoration.
- Stat cards: Paid, Waiting, Printing, Burned, Failed, Revenue
- Filter tabs, search by order ID, oldest paid first
- Each job shows order ID, pages, copies, colour, sides, paper, status and burn badge
- **One obvious main button per job, set by its status:** Print, then Confirm Printed & Burn, or Retry. Put Report Fail and Fallback PDF beside it as secondary actions
- Confirm Printed & Burn asks first, because it cannot be undone. Report Fail offers Paper jam, Out of paper, Out of toner and Other
- Printer panel: Wi-Fi or USB switch, IP and port, Test Connection, auto-print switch, agent online or offline with last seen time
- Pricing editor for admins
- Toasts and dialogs, never `alert()`
- Notify on a new paid order, with an optional sound

### Everywhere
Loading, empty, error and offline states. Plain, friendly wording. Keyboard access, visible focus, labelled inputs, 44px touch targets, WCAG AA contrast, no sideways scroll from 360px up. Prices in ₹. Do not claim the overwrite makes disk recovery impossible; say the key is destroyed and the file is deleted.

## 8. Configuration

`.env` sits at the repo root and is read by the backend and the agent. `.env.example` needs placeholders and a one-line comment for each:
`PORT=5000`, `NODE_ENV`, `FRONTEND_URL=http://localhost:3000`, `JWT_SECRET`, `AGENT_API_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `SEED_OWNER_EMAIL`, `SEED_OWNER_PASSWORD`, `UNPAID_EXPIRY_MINUTES=30`, `PAID_ABANDONED_EXPIRY_MINUTES=1440`, `DIRECT_WIFI_ENABLED=true`, `BACKEND_URL=http://localhost:5000`, `CONNECTION_MODE`, `WIFI_PRINTER_IP`, `WIFI_PRINTER_PORT=9100`, `USB_PRINTER_NAME`, `SUMATRA_PDF_PATH`.
The frontend uses `VITE_API_URL`.

## 9. Phases

1. Project setup, config files, data store, encryption vault.
2. Full backend API and the section 5 rules, with tests.
3. Design tokens, shared components, navigation and footer.
4. Landing page.
5. Order flow and tracking.
6. Owner login and dashboard.
7. Print agent.
8. Full check and README.

## 10. Check it for real

Run these, do not assume:
- Backend tests pass and the frontend production build has no errors or warnings.
- Full journey in a browser: upload, configure, sandbox pay, track, owner login, print, confirm, burned. Check that the `.enc` file is gone and its key is null in `store.json`.
- A failed print keeps the file, and Retry works.
- Wi-Fi printing: write a small fake printer that listens on port 9100 and saves what it receives. Confirm the PJL settings match the order and the PDF arrives intact.
- Two simultaneous claims on one order: exactly one wins.
- An expired unpaid order is burned by cleanup.
- Wrong file type, corrupt PDF, password-protected PDF and a file over 25 MB each give a clear message.
- Screenshot every page at 390px and 1440px, look at them, and fix what looks off.

USB printing and real Razorpay need my hardware and keys. Say plainly that they are untested and give me exact steps to test them.

The README should cover setup on Windows, macOS and Linux, the three run commands, printer setup for both modes, and cloud deployment. Note that the JSON store and vault need a persistent disk and a single server instance, so hosts with temporary storage will lose orders.

Finish with a short summary: what works, what you could not test, the decisions you made, and what I need to do next.

Start with a short plan, then go straight into phase 1.
