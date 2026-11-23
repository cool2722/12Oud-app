# 12Oud Qatar - Management System

Sales, purchases, inventory, expenses, customers, suppliers, cash & bank, and Profit & Loss - in a simple
web app that runs on **your own Windows PC**. Use it from that PC, your phone or any laptop on the same Wi-Fi.

No installing, no accounts, no technical knowledge needed.

## Quick read

**1. Start it (first time only)**

**Needs Git.** Not installed yet? [Click here to install it](tools/Install%20Git.bat) (on the page that opens, click the download icon, then double-click the file; or get it from [git-scm.com](https://git-scm.com/download/win)). After installing, open a **new** Command Prompt.

Open **Command Prompt** where you want the folder and run this one line:

```
git clone <repo-url> 12Oud-app && "12Oud-app\START HERE.bat"
```

(Or clone as usual and double-click **`START HERE.bat`**.)

Expect the `START HERE` to run for about a minute. It does everything by itself: gets what the app needs,
puts a **12Oud icon on your Desktop**, starts the app and opens the dashboard.
If Windows asks about the firewall, click **Allow**.

**2. Next time**

Double-click the **12Oud icon on your Desktop**. Keep the small black window open (you can minimise it) - closing it stops the app.

**3. Use it on your phone**

1. Your phone and this PC must be on the **same Wi-Fi / internet connection**.
2. In the app, open **Phone & Setup** (left menu).
3. Scan the QR code with your phone camera. Or type **`12oud.local`** in the phone's browser.

**4. Something not working?**

See [Troubleshooting](#troubleshooting) near the end.

## Your data

* Everything lives in one file: `data/12oud.db`. It is **not** in git (see `.gitignore`).
* To start with your existing data, put that file in the `data` folder **before** the first start. No file = the app starts empty.
* **Changed or grew your Excel file?** Open **Import from Excel**, choose the `.xlsx`, press **Check file** (nothing changes yet), then **Import now**. More rows, more years, new products, customers and suppliers all work. Run it as often as you like: "Add new records only" never duplicates. A backup is made first.
* **Extra columns** in your sheets become your own fields, shown as extra columns and in the edit form. You can also add one yourself with **+ Add your own field**.
* Sheets the app does not know (a brand-new kind of table) are listed as "skipped"; a developer must add them to `app/schema.js`.
* A backup is made every two weeks and before every Excel import, into `backups/` (the last 5 automatic ones are kept; the file name shows the exact date and time). **Backup & Help** page: back up now / download a backup. A backup is a full copy of everything, used to go back to an earlier state or to move to another PC.
* To move to another PC: copy `data/12oud.db` there.
* To restore: close the app, copy a backup over `data/12oud.db` (rename it to `12oud.db`), start the app.

## Settings

Defaults are in `config.json`. To change something privately create **`config.local.json`** (ignored by git), e.g.:

```json
{ "company": "12Oud Qatar", "currency": "QAR", "hostname": "12oud" }
```

| setting | meaning | default |
|---|---|---|
| `port` / `fallbackPort` | web port (80 = no `:8080` needed in the address) | 80 / 8080 |
| `hostname` | the friendly name: `<hostname>.local` | `12oud` |
| `currency` | currency that reports add up (each record also stores its own currency) | `QAR` |

## Folders

| path | what |
|---|---|
| `START HERE.bat` | one-click setup + launch |
| `Stop 12Oud.bat` | stop the app (or use **Phone & Setup > Close 12Oud**) |
| `app/` | the program (server + web pages) |
| `data/`, `backups/` | your database and backups (not in git) |
| `runtime/` | the engine downloaded by setup, if the PC had none (not in git) |
| `tools/` | setup script, Git installer, first-time seed import, advanced auto-start |

## How the numbers work

* Stock = opening stock + purchases - sales (cancelled/returned sales are not counted).
* Each sale stores its own unit cost, so later cost changes never rewrite old profits.
* Money is stored as an amount plus a currency column.
* Customer outstanding = opening balance + credit sales - receipts.
  Supplier outstanding = opening balance + credit/unpaid purchases - payments.
* Initial (start-up) expenses are kept separate from the monthly P&L.

## Troubleshooting

**Setup says it could not get the engine**
The PC needs internet once. `START HERE` uses the Node.js already on the PC; if there is none, it downloads the
latest LTS version (about 30 MB) and keeps only `node.exe` in `runtime/`. Nothing is installed. If the download
keeps failing, install Node.js LTS from nodejs.org and run `START HERE` again.

**Windows blocks a file ("Smart App Control" / "Windows protected your PC")**
This happens with files from a downloaded ZIP, because Windows marks them as untrusted. `git clone` does not have this problem.
If you use a ZIP: right-click the ZIP > Properties > tick **Unblock** > OK, and only then unzip it.
`START HERE` clears the mark on all the other files by itself.

**The Desktop icon stopped working**
Run `START HERE.bat` again - it repairs the icon. (This can happen after Node.js is updated or the folder is moved.)

**My phone cannot open the app**
* Check the phone is on the **same Wi-Fi** as the PC, and the PC is switched on with the app running.
* In the app open **Phone & Setup**, click **Fix phone connection** and answer **Yes** when Windows asks.
* Some Android phones cannot use names like `12oud.local` - scan the QR code instead.

**The address needs `:8080`**
Another program on the PC already uses port 80, so 12Oud switched to 8080. The **Phone & Setup** page always shows the right address.
To use other numbers, set `port` / `fallbackPort` in `config.local.json`.

**Start the app automatically**
* Easy way: **Phone & Setup > Start 12Oud automatically** (opens when you sign in to Windows).
* Always-on PC, even before anyone signs in: run the files in `tools/advanced/` (right-click > Run as administrator).

**Stop the app**
Close the black window, or **Phone & Setup > Close 12Oud**, or run `Stop 12Oud.bat`.

**Rebuild from the original seed data (erases current data)** - for normal Excel updates use the **Import from Excel** page instead.
`runtime\node\node.exe tools\import.js` (needs `tools/seed.json`).

## For developers

Zero dependencies: Node 22.13+ built-in `node:sqlite`, plain HTML/JS front end (`qrcode-generator` is vendored, MIT).
`npm start` or `node --no-warnings app/server.js --open`. One definition in `app/schema.js` drives the database,
the API and every screen. New columns added there are added to existing databases automatically on start. `app/xlsx.js` reads Excel files and `app/importer.js` maps sheets and columns to tables. `app/mdns.js` is a small mDNS responder for `12oud.local`.