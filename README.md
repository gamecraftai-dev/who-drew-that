# Who Drew That?
Online drawing/deduction game (4-6 players, 1 imposter). Server-authoritative Node.js + ws server, single-file web client, Android WebView APK wrapper.

## Run
npm install && npm start  (PORT env, default 8099)
Env: GH_TOKEN + GH_REPO (private repo used as free account store, file accounts.json), ACCTS_FILE (local fallback), TURN_JSON (optional extra ICE servers).

## Parts
- server.js: rooms, phases, bots, public room list (/rooms), username check (/u/:name), ICE list (/ice), WebRTC signalling relay.
- accounts.js: scrypt-hashed accounts, persisted to GitHub repo.
- words.js: AR/EN subject library.
- public/: client (i18n AR/EN with RTL), geo/ (country and city data, dr5hn ODbL).
- test.js: 5-player scripted match. Android project: WebView wrapper, package com.gamecraftai.whodrewthat.

## Credits
City data: dr5hn/countries-states-cities-database (ODbL). Candidate free art: OpenGameArt CC0 pack by stevenburrow.
