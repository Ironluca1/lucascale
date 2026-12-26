# LucaScale Desktop (legacy PowerShell)

Prefer the Electron app: **https://lucascale.xyz/downloads/LucaScale-Desktop.exe**  
See [`../desktop-app/README.md`](../desktop-app/README.md).

This PowerShell agent only does Working heartbeats (no business UI). Remove its Startup shortcut after switching to Electron:

```powershell
Remove-Item "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\LucaScale Desktop.lnk" -ErrorAction SilentlyContinue
```
