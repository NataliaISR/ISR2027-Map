# ISR 2027 stand map

A static web page. It has no login, no server, no database, no keys and no cookies.

**Everything in this folder is public.** Never add passwords, keys, contact details, presenter names or travel logistics.

## Everyday edits

Edit the team's Google Sheet (its "How to edit" tab explains each column). Photos go in the `images` folder here; put the file name in the Sheet's `photo` column.

Stand dates, filter categories and pairings come from `stands.csv`. To edit them in the Sheet instead, add columns named `stand_date` (June 6, 1944), `service` (Army; Airborne), `rank` (Commander or Troops) and `pairs_with` (names separated by ;). Blank cells keep the value from `stands.csv`.

Add `?check=1` to the map's address to list any rows that have problems.

## Files

| File | Purpose |
|---|---|
| `config.js` | The one setting: the published Sheet link |
| `stands.csv` | Backup data, used if the Sheet can't be reached |
| `places.csv` | The place cards: 1944 photo, caption and credit for each site. `site` must match the site name in the Sheet |
| `front.json` | Approximate Allied front lines by date, with the map each one was traced from |
| `days.csv` | A real 1944 front-page headline for each day (day, headline, paper, date) |
| `routes.json` | Road shapes for the route lines. A place that moves gets a straight line until this file is updated |
| `images/` | Photos (`place-…` are the 1944 place photos) |
| `map-style.json` | Map colors |
| `index.html`, `style.css`, `app.js` | The page |
| `vendor/` | MapLibre GL JS 5.24.2 (BSD-3-Clause) and the Old Standard TT font (SIL Open Font License) |

## Security design

- The map only reads the Sheet's published, read-only copy. It has no access to any Google account.
- Sheet text is always inserted as plain text, so a row can't run code.
- A Content Security Policy in `index.html` blocks scripts, images and connections from anywhere except this site, the map tiles (OpenFreeMap) and the published Sheet.
- Don't replace the published link with a Google Apps Script, API key or service account.

Map data and road routes © OpenStreetMap contributors, © OpenMapTiles, served by OpenFreeMap.
