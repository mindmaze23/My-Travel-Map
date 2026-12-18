# הטיולים שלי · My Travel Map

A public GitHub Pages application with a private local photo album and optional encrypted cross-device synchronization. Do not commit family photos, backups, coordinates, PINs, or private pairing links.

## Use
- A pre-existing v1 local album retains its six-digit PIN or password. Unlock once to migrate to remembered-device entry. New browsers open directly without a password-selection screen. A non-extractable CryptoKey is stored in the browser to remember access; anyone with access to an unlocked browser profile can now access that local album.
- Connect by opening the private pairing link on each device once. The fragment is removed from the address bar and the secret is saved in encrypted local preferences. Never share the private link publicly. Sync starts automatically when the application is open and online, and pauses if the browser reports a cellular or data-saving connection. Browsers without connection-type information synchronize when online.
- Capture new photos with browser GPS fallback, import originals or Google Takeout JSON sidecars, or manually assign missing coordinates. Current geolocation is never automatically attached to an older photo.
- View by trip, clustered map, paged album, or slideshow. The default display copy is up to 1920 px, with a thumbnail; optional original retention consumes more space.
- Free cloud synchronization is intentionally capped at 800 MiB total and 12 MiB per encrypted record. Oversized files or photos beyond quota stay local. Full 20,000-image synchronization is not promised within the free plan. Keep originals outside the application.
- Export an encrypted .travelbackup file using the settings panel. Existing albums retain their original recovery password; automatically created vaults display a generated recovery code before export. Restore into an unused, unpaired browser. Backups exclude the cloud pairing key. Never clear browser data without a verified backup.

## Architecture
Vanilla HTML/CSS/JS, Leaflet and exifr. Existing IndexedDB TravelVault-v1 stores encrypted media, thumbnails, metadata and settings. AES-GCM fresh IVs, PBKDF2 SHA-256 600,000 iterations. Cloud sync uses a separately generated 256-bit pairing secret with domain-separated auth and encryption keys. The server stores only the auth-token hash, version, random ID, encrypted size and private ciphertext; cloud access is mediated by a capability-authenticated Edge Function. The private storage bucket and tables are not accessible directly to anon/authenticated roles. Photo and preference records use optimistic version ordering; concurrent edits are last-version-wins. No server-side deletion in the UI. The local map works offline; optional online street tiles disclose map viewport to the provider.

## Deploy
Serve over HTTPS or localhost. GitHub Pages deploys main at root. The service worker caches the static application. Separate Supabase project: apply backend/schema.sql, deploy backend/index.ts as travel-sync with gateway JWT verification disabled (the function checks a high-entropy capability on every non-OPTIONS request). Provision each album with the hash of its derived authorization token; never commit or log the private pairing secret. The public API key is intentionally publishable.
