# LucaScale Desktop (Electron)

Thin Windows shell around the live business app.

- **UI** = `https://lucascale.xyz/business` (updates with website deploys — no re-download)
- **Autostart** = tray + Working heartbeat only (no window)
- **Open** = tray → “Open business”
- **Close (X)** = hide to tray; Working continues
- **Quit** = tray → Quit (status goes Away)

Requires `profiles.desktop_app_access = true` (Bottin + Träbing are seeded).

## Download / build

```powershell
cd desktop-app
npm install
npm run dist
# → dist/LucaScale-Setup.exe
```

Installer creates a **Desktop** + Start Menu shortcut named **LucaScale**, custom title bar, tray Working heartbeat. Build is ~75 MB+ (over Cloudflare’s 25 MB asset limit) — ship via Drive/R2 for now.

1. Run `LucaScale-Setup.exe`
2. Log in with **email + password** in the app window
3. Autostart = tray + heartbeat only (no window)
4. Remove the old PowerShell Startup shortcut if present:

```powershell
Remove-Item "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\LucaScale Desktop.lnk" -ErrorAction SilentlyContinue
```

## Dev

```powershell
cd desktop-app
npm install
npm start
npm start -- --hidden
npm run dist
```
