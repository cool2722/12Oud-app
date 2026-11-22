# 12Oud Qatar - Management System

Sales, purchases, inventory, expenses, customers, suppliers, cash & bank, and Profit & Loss - in a simple
web app that runs on **your own Windows PC**. Open it from the PC, your phone or any laptop on the same Wi-Fi.

No installing, no accounts, no technical knowledge needed.

## Start it (3 steps)

1. Get this folder onto the PC (`git clone <repo-url>`, or download the ZIP).
   *If you downloaded a ZIP:* right-click the ZIP > **Properties** > tick **Unblock** > OK, **then** unzip it.
2. Put your data file in the `data` folder: `data\12oud.db`. (No file? The app starts empty and you can add everything yourself.)
3. Double-click **`START HERE.bat`**.

That is all. It gets what it needs by itself (a one-time ~30 MB download, internet required), puts a **12Oud icon on the
Desktop**, double-clicks it for you and opens the dashboard. Next time just double-click the Desktop icon.

> If Windows asks about the firewall, click **Allow**.

## Use it on your phone

In the app open **Phone & Setup** (left menu) and scan the QR code with your phone camera (same Wi-Fi as the PC).
Or type **`12oud.local`** in the phone browser (works on iPhone, Mac, Windows; some Android phones need the QR code).

Phone cannot connect? On **Phone & Setup** click **Fix phone connection** and answer **Yes**.
Want it to open by itself when the PC starts? Same page: **Start 12Oud automatically**.

## Your data

* Everything lives in one file: `data/12oud.db`. It is **not** in git (see `.gitignore`).
* A backup is made every day into `backups/` (last 30 kept). **Backup & Help** page: back up now / download a backup.
* To move to another PC: copy `data/12oud.db` there.
* To restore: close the app, copy a backup over `data/12oud.db` (rename it to `12oud.db`), start the app.

## Settings

Defaults are in `config.json`. To change something privately create **`config.local.json`** (ignored by git), e.g.:

```json
{ "company": "12Oud Qatar", "currency": "QAR", "hostname": "12oud", "password": "" }
```

| setting | meaning | default |
|---|---|---|
| `port` / `fallbackPort` | web port (80 = no `:8080` needed in the address) | 80 / 8080 |
| `hostname` | the friendly name: `<hostname>.local` | `12oud` |
| `currency` | currency that reports add up (each record also stores its own currency) | `QAR` |
| `password` | optional password for every device (security work is planned) | empty |

## Folders

| path | what |
|---|---|
| `START HERE.bat` | one-click setup + launch |
| `Stop 12Oud.bat` | stop the app (or use **Phone & Setup > Close 12Oud**) |
| `app/` | the program (server + web pages) |
| `data/`, `backups/` | your database and daily backups (not in git) |
| `runtime/` | the engine downloaded by setup (not in git) |
| `tools/` | setup script, Excel import, advanced auto-start |

## How the numbers work

* Stock = opening stock + purchases - sales (cancelled/returned sales are not counted).
* Each sale stores its own unit cost, so later cost changes never rewrite old profits.
* Money is stored as an amount plus a currency column.
* Customer outstanding = opening balance + credit sales - receipts.
  Supplier outstanding = opening balance + credit/unpaid purchases - payments.
* Initial (start-up) expenses are kept separate from the monthly P&L.

## Troubleshooting

* **Windows blocks a file (Smart App Control):** unblock the ZIP before unzipping (step 1), or use `git clone`
  (files cloned with git are not marked as downloaded).
* **"Port busy":** another program uses port 80 and 8080 - set other numbers in `config.local.json`.
* **Setup says it could not get the engine:** the PC needs internet once. Or install Node.js 24+ from nodejs.org and run START HERE again.
* **Rebuild from the original Excel data** (erases current data): `runtime\node\node.exe tools\import.js` (needs `tools/seed.json`).

## For developers

Zero dependencies: Node 22.13+ built-in `node:sqlite`, plain HTML/JS front end (`qrcode-generator` is vendored, MIT).
`npm start` or `node --no-warnings app/server.js --open`. One definition in `app/schema.js` drives the database,
the API and every screen. `app/mdns.js` is a small mDNS responder for `12oud.local`.
