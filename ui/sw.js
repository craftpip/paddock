/* Paddock's service worker. It does nothing: pages register it to learn whether this browser trusts the address, as browsers refuse one where they don't. */
self.addEventListener('install', () => self.skipWaiting());
