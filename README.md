# הטיולים שלי · My Travel Map
Private, browser-local photo archive with a public GitHub Pages application.

## Use
Open the HTTPS GitHub Pages URL. Choose a six-digit PIN or a password (8+ characters) on first use. A six-digit PIN is less resistant to guessing than a longer password, especially if encrypted browser data or a backup is copied. This unlocks the encrypted local archive on that browser; it is not a server account. Data is not synced. Never commit photos, backups, passwords or personal coordinates. Keep original photos outside the app.

- **Capture now:** take a new photo, explicitly confirm that it was taken at the present location, and allow browser geolocation if its EXIF is unavailable.
- **Import old trips:** choose original files, or a folder containing photos plus extracted Google Takeout JSON sidecars. When the browser receives GPS-free files (notably on Android), use originals transferred to a PC, Google Takeout, or assign a location manually. Current geolocation is never automatically used on an old file.
- **Storage:** photos are saved as compressed display copies up to 1920 px by default (original optional), with separate thumbnails and encrypted capture metadata. Unsupported image types are retained but may require conversion for viewing. Deduplication is per trip by SHA-256. Map markers are grouped, albums paginated, and imports processed one photo at a time. There is no guarantee that a particular device can fit 20,000 photos; the browser quota and available disk space govern capacity.
- **Backup:** export the encrypted .travelbackup file. For large archives use a browser supporting the File System Access API on desktop (Chrome or Edge). Restore is available on a new browser before creating an album. Keep the archive password; it is not recoverable. Never clear browser data without a verified backup.
- **Map:** included Natural Earth world overview is offline. Optional OpenStreetMap tile layer is internet-based and discloses viewport tile requests to the tile provider. Place names can be assigned manually.

## Architecture
Vanilla HTML/CSS/JS, Leaflet, exifr; IndexedDB; Web Crypto AES-256-GCM with fresh random IV per record, PBKDF2 SHA-256 (600,000 iterations) with random 16-byte vault salt. Photo blobs, thumbnails, metadata, playlist preferences and verification record are encrypted. The key is non-extractable and retained in memory while unlocked. The public website source is unencrypted: it provides the client, not network authentication. Protect the device and browser account from malicious software/extensions. No remote storage, tracking, or external calls other than optional map tiles and static app requests.

## Run
Serve these files from an HTTPS origin, or from localhost for desktop development. GitHub Pages: deploy main branch at root. Service worker caches the static app for later offline use on supported browsers.

## Status
Initial browser QA: import of synthetic EXIF and Google Takeout metadata, missing metadata and manual assignment, lock, wrong password rejection, re-unlock and saved slideshow. Real Android/iPhone capture, HEIC rendering, large-scale archives and backup restore still require device/scale testing.
