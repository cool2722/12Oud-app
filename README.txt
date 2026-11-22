12OUD QATAR - MANAGEMENT SYSTEM
===============================

REQUIREMENTS
Windows 10/11 and the free "Node.js LTS" (version 24 or newer) from https://nodejs.org
(install once with the default options). Nothing else.

FIRST TIME SETUP
1. BEFORE unzipping: right-click the zip > Properties > tick "Unblock" > OK.
   (Windows marks downloaded files as untrusted; Smart App Control then blocks the scripts.)
2. Unzip it to a permanent folder, for example  C:\12Oud
3. Double-click "Create Desktop Icon.bat" - a 12Oud icon appears on your Desktop.
4. Double-click the 12Oud icon. A black window opens (keep it open, minimise it) and the app opens
   in your browser. If Windows Firewall asks, choose Allow for private networks.

IF WINDOWS STILL BLOCKS THE .BAT FILES - make the icon by hand (no script needed):
 Right-click the Desktop > New > Shortcut, and paste this as the location (fix the folder to
 where you unzipped):
   "C:\Program Files\nodejs\node.exe" --no-warnings "C:\12Oud\app\server.js" --open
 Name it 12Oud. (Optional: Properties > Change Icon > browse to app\public\12oud.ico.)
 Double-click it. That runs only the signed Node.js program.

DAILY USE
Double-click the icon. If it is already running it just opens the browser again.
To stop: close the black window.

RUN BY ITSELF ON THE ALWAYS-ON PC (optional)
Right-click "Install Auto-Start (Run as administrator).bat" > Run as administrator.
The app then starts with Windows, restarts itself if it stops, the firewall is opened for your
private network and the PC no longer sleeps. Undo: "Remove Auto-Start (Run as administrator).bat".

USING IT FROM OTHER DEVICES
Same Wi-Fi: open  http://<PC-address>:8080  (addresses are shown in the black window and on the
"Backup & Help" page).
From anywhere (coffee shop, mobile data): install the free "Tailscale" app on the always-on PC and
on your phone/laptop, sign in to the same account, then open  http://<pc-name>:8080
NEVER forward port 8080 on your router to the internet.

OPTIONAL PASSWORD
Open config.json in Notepad and put a password between the quotes: "password": "your-password"
Save and restart the app. Every device will ask for it (user name can be anything).

BACKUPS
- A backup is made automatically every day into the  backups  folder (last 30 kept).
- "Backup & Help" page: "Back up now" / "Download a backup file".
- Also copy the backups folder (or data\12oud.db) to a USB drive or cloud drive regularly.
- Restore: stop the app, copy a backup over  data\12oud.db  (rename it 12oud.db), start the app.

FILES THE APP CREATES (nothing else is written)
 data\12oud.db      your database            backups\*.db   daily backups (last 30)
 data\server.log    only in Auto-Start mode, overwritten on each start - safe to delete

HOW IT CALCULATES
- Stock = Opening stock + Purchases - Sales (Cancelled/Returned sales not counted).
- Each sale stores its own unit cost when entered.
- Money = amount + Currency column (default QAR). Reports add up only the currency set in config.json.
- Supplier outstanding = Credit/unpaid purchases - Supplier Payments (+ opening balance).
- Customer outstanding = opening balance + Credit sales - Customer Receipts.
- Initial Expenses are kept separate and are not in the monthly P&L.

CONFIG (config.json): "port", "company", "currency", "password". If you change the port, re-run
the Auto-Start installer so the firewall rule matches.

PROBLEMS?
- Black window says Node.js not found: install Node.js LTS, then sign out/in or restart the PC.
- Closes instantly / port busy: change "port" in config.json.
- Rebuild from the original Excel data (ERASES current data): node tools\import.js
