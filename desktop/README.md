# Campus Weather

Broadcast weather graphics for college newscasts, for macOS and Windows: a live Broadcast
Output window for the switcher, plus 1920×1080 PNG export. On first launch a short setup asks
for the school, graphics branding, broadcast display, and presenters.

Free for any U.S. school. Originally built for Chattanooga State Community College.

Built with Electron, React, and TypeScript.

## Requirements

- Node.js 24 or newer (npm 11)

## Develop

```sh
npm install
npm run dev        # run the app from source with hot reload
npm test           # unit tests
npm run typecheck
```

### Changing dependencies

`package-lock.json` must list the optional packages for every platform, or `npm ci` fails in
the Release workflow. Running `npm install <package>` on one machine can drop the other
platforms' entries. After adding or updating a dependency, regenerate the lockfile from
scratch and commit it:

```sh
rm -rf node_modules package-lock.json
npm install
```

## Build installers

```sh
npm run dist:mac   # dist/*.dmg  (run on a Mac)
npm run dist:win   # dist/*.exe  (run on Windows)
```

Build each installer on its own platform. Installers are unsigned unless code-signing
credentials are configured for electron-builder; unsigned builds trigger Gatekeeper /
SmartScreen warnings on first launch.

## Releasing an update

Installed copies update themselves from this repository's GitHub Releases
(`FlovereX/CampusWeather`; set in `electron-builder.yml` and `src/shared/updates.ts`).

1. Bump `version` in `package.json` and commit.
2. Push a matching tag: `git tag v1.0.1 && git push origin v1.0.1`.

The `Release` workflow builds both installers and publishes the release. The repository must
be public for installed apps to see it.

- **Windows:** the update downloads in the background and installs when the app is closed.
- **macOS:** the app shows that a new version is available with a download link. Silent
  installs need an Apple Developer ID-signed build.

## License

GPL-3.0-or-later; see [LICENSE](../LICENSE) in the repository root.

## Layout

| Path | Purpose |
| --- | --- |
| `src/shared/` | Models and pure logic (NWS parsing, alert condensing, map projection) shared by all processes |
| `src/main/` | Electron main process: network access (NWS, NOAA radar, map tiles, school search), disk caches, display handling, PNG export |
| `src/preload/` | The `window.csw` bridge between the UI and the main process |
| `src/renderer/` | Operator UI and the broadcast graphics |
| `tests/` | Unit tests |

## Data sources

Weather, alerts, and radar refresh automatically every 10 minutes while the app is open.

- Forecasts, observations, alerts: National Weather Service (`api.weather.gov`)
- Radar: NOAA MRMS base reflectivity, from NOAA's GeoServer (`opengeo.ncep.noaa.gov`, continental
  U.S.) or its ArcGIS service (`mapservices.weather.noaa.gov`), whichever has newer frames
- School search in setup: OpenStreetMap Nominatim
- Radar base map: OpenStreetMap tiles — the "Map © OpenStreetMap contributors" credit on the
  radar graphic is a licence requirement and must stay. The tile server is set by
  `MAP_TILE_URL` in `src/main/radarService.ts`.
