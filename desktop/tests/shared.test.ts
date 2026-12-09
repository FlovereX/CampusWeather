import { describe, expect, it } from 'vitest'
import {
  alertExportFileName,
  broadcastAreas,
  broadcastUntilLabel,
  parseAlert,
  whatToDo,
  whatToExpect
} from '../src/shared/alertFormatter'
import { broadcastLabel } from '../src/shared/conditionNormalizer'
import { celsiusToFahrenheit, compassDirection } from '../src/shared/formatting'
import { schoolMatchFromNominatim } from '../src/shared/geocode'
import { coalesced } from '../src/shared/serial'
import { isNewerVersion } from '../src/shared/updates'
import { fontStack, liveRadarMode, selectLoopFrameTimes, type RadarLoop } from '../src/shared/models'
import { ov } from '../src/shared/overridable'
import { pixelForCoordinate, planTiles, radarExtent } from '../src/shared/projection'
import {
  buildAlerts,
  buildSevenDay,
  buildTodayForecast,
  hasAnyOverride,
  mergeSevenDay,
  mergeTodayForecast,
  PLACEHOLDER_CURRENT,
  PLACEHOLDER_TODAY,
  usableSavedOverrides,
  type SavedOverrides,
  type NWSAlertsResponse,
  type NWSForecastPeriod
} from '../src/shared/weather'

const CAMPUS = { latitude: 35.0836, longitude: -85.2438 }

describe('alert formatting', () => {
  const description = [
    '* WHAT...Heat index values up to 105 expected, peaking',
    'around 108 in urban areas.',
    '',
    '* WHERE...Portions of southeast Tennessee.',
    '',
    '* IMPACTS...Hot temperatures may cause heat illnesses.'
  ].join('\n')

  it('parses NWS bullet sections across wrapped lines', () => {
    const parsed = parseAlert(description, 'Drink plenty of fluids, stay in an air-conditioned room, and check up on relatives. Take extra precautions.')
    expect(parsed.what).toBe('Heat index values up to 105 expected, peaking around 108 in urban areas.')
    expect(parsed.whereText).toBe('Portions of southeast Tennessee.')
    expect(whatToExpect(parsed)).toBe('Heat index values around 105–108°')
    expect(whatToDo(parsed)).toBe('Drink plenty of fluids • Stay in an air-conditioned room • Check up on relatives')
  })

  it('falls back to IMPACTS and truncates on a word boundary without inventing text', () => {
    const impacts = 'Gusty winds will blow around unsecured objects and tree limbs could be blown down and a few power outages may result'
    const parsed = parseAlert(`* IMPACTS...${impacts}`, null)
    const result = whatToExpect(parsed)
    expect(result.endsWith('…')).toBe(true)
    expect(result.length).toBeLessThanOrEqual(91)
    expect(impacts.startsWith(result.slice(0, -1))).toBe(true)
    expect(whatToDo(parsed)).toBe('')
  })

  it('orders affected counties nearest-first and caps the list', () => {
    expect(broadcastAreas('Sequatchie; Polk; Hamilton; Bradley; Marion', CAMPUS.latitude, CAMPUS.longitude)).toBe(
      'Hamilton • Bradley • Marion • Sequatchie + 1 additional county'
    )
    expect(broadcastAreas('Marion, TN; Hamilton, TN', CAMPUS.latitude, CAMPUS.longitude)).toBe('Hamilton, TN • Marion, TN')
    // Unknown counties keep their official order after the known ones.
    expect(broadcastAreas('Zeta; Hamilton; Alpha', CAMPUS.latitude, CAMPUS.longitude)).toBe('Hamilton • Zeta • Alpha')
    // A same-named county in another part of the country is not ranked at all.
    expect(broadcastAreas('Clay; Jackson; Hamilton', 39.1, -94.58)).toBe('Clay • Jackson • Hamilton')
  })

  it('prefers the hazard end time and never fabricates one', () => {
    expect(broadcastUntilLabel('2026-09-05T15:00:00', '2026-09-06T09:30:00')).toBe('3:00 PM SATURDAY')
    expect(broadcastUntilLabel(null, '2026-09-06T00:05:00')).toBe('12:05 AM SUNDAY')
    expect(broadcastUntilLabel(null, 'not a date')).toBe('UNTIL FURTHER NOTICE')
  })

  it('builds safe export file names', () => {
    expect(alertExportFileName('Heat Advisory')).toBe('06_HEAT_ADVISORY.png')
    expect(alertExportFileName('../..')).toBe('06_ALERT.png')
  })

  it('puts alerts whose polygon contains the location first', () => {
    const square = (west: number): number[][][] => [
      [[west, 35], [west + 1, 35], [west + 1, 36], [west, 36], [west, 35]]
    ]
    const feature = (id: string, geometry: NWSAlertsResponse['features'][number]['geometry']) => ({
      id,
      geometry,
      properties: { event: 'Flood Watch', severity: 'Moderate', areaDesc: 'Hamilton' }
    })
    const alerts = buildAlerts(
      {
        features: [
          feature('zone-only', null),
          feature('elsewhere', { type: 'Polygon', coordinates: square(-80) }),
          feature('here', { type: 'MultiPolygon', coordinates: [square(-80), square(-85.5)] })
        ]
      },
      CAMPUS.latitude,
      CAMPUS.longitude
    )
    expect(alerts.map((a) => [a.id, a.relevance])).toEqual([
      ['here', 'affectsLocation'],
      ['zone-only', 'unknown'],
      ['elsewhere', 'nearby']
    ])
    expect(alerts[0].content.untilText.automatic).toBe('UNTIL FURTHER NOTICE')
  })
})

describe('live radar mode', () => {
  const MIN = 60_000
  const now = 1_800_000_000_000
  const loop = (newestAgeMin: number, mosaic: { ageMin: number; image?: string } | null): RadarLoop => ({
    frames: [
      { radarImage: 'a', frameTime: now - (newestAgeMin + 7) * MIN },
      { radarImage: 'b', frameTime: now - newestAgeMin * MIN }
    ],
    latestMosaic: mosaic && { radarImage: mosaic.image ?? 'latest', fetchedAt: now - mosaic.ageMin * MIN },
    mapImage: 'map',
    boundingBox: { west: 0, south: 0, east: 1, north: 1 },
    coverage: 'local',
    pixelSize: { width: 1600, height: 900 },
    markerPoint: null,
    builtAt: now
  })
  const mode = (l: RadarLoop): string => liveRadarMode(l, now, 30 * MIN)

  it('plays the loop only while its timestamped frames are recent', () => {
    expect(mode(loop(12, { ageMin: 1 }))).toBe('loop')
    expect(mode(loop(12, null))).toBe('loop')
  })

  it('falls back to the latest image when the timestamped frames are stale', () => {
    // A freshly downloaded latest image must not make six-hour-old frames look current.
    expect(mode(loop(360, { ageMin: 1 }))).toBe('latestOnly')
  })

  it('warns when nothing recent is available', () => {
    expect(mode(loop(360, null))).toBe('outdated')
    expect(mode(loop(360, { ageMin: 45 }))).toBe('outdated')
    // A "latest" image identical to the stale newest frame is just as stale.
    expect(mode(loop(360, { ageMin: 1, image: 'b' }))).toBe('outdated')
  })
})

describe('loop frame selection', () => {
  const MIN = 60_000
  const base = Math.floor(1_800_000_000_000 / (5 * MIN)) * 5 * MIN

  it('spreads a two-minute feed across the last hour and always includes the newest frame', () => {
    const times = Array.from({ length: 60 }, (_, i) => base + i * 2 * MIN) // two hours of frames
    const chosen = selectLoopFrameTimes(times)
    const newest = times[times.length - 1]
    expect(chosen.at(-1)).toBe(newest)
    expect(chosen.length).toBeGreaterThanOrEqual(12)
    expect(chosen.length).toBeLessThanOrEqual(14)
    expect(newest - chosen[0]).toBeGreaterThanOrEqual(50 * MIN)
    expect(newest - chosen[0]).toBeLessThanOrEqual(60 * MIN)
    // Earlier picks don't change when one more frame arrives, so they are never re-downloaded.
    const next = selectLoopFrameTimes([...times, newest + 2 * MIN])
    expect(chosen.slice(2, -1).every((time) => next.includes(time))).toBe(true)
  })

  it('keeps every frame of a sparse feed', () => {
    const times = [0, 7, 14, 21].map((m) => base + m * MIN)
    expect(selectLoopFrameTimes(times)).toEqual(times)
    expect(selectLoopFrameTimes([])).toEqual([])
  })
})

describe('graphic fonts', () => {
  it('builds a safe CSS font stack that falls back to the default font', () => {
    expect(fontStack('Oswald Variable')).toBe('"Oswald Variable", "Nunito Variable", system-ui, sans-serif')
    expect(fontStack('Bad"; } body { color: red')).toBe('"Bad  body  color: red", "Nunito Variable", system-ui, sans-serif')
    expect(fontStack('  ')).toBe('"Nunito Variable", "Nunito Variable", system-ui, sans-serif')
  })
})

describe('coalesced refresh', () => {
  it('never overlaps runs and folds calls made mid-run into one forced follow-up', async () => {
    const runs: boolean[] = []
    let active = 0
    let release = (): void => undefined
    const refresh = coalesced(async (force) => {
      expect(++active).toBe(1)
      runs.push(force)
      await new Promise<void>((resolve) => (release = resolve))
      active--
    })

    const first = refresh()
    const second = refresh()
    const third = refresh(true)
    expect(third).toBe(second)
    release()
    await first
    await Promise.resolve()
    release()
    await second
    expect(runs).toEqual([false, true])

    const later = refresh()
    release()
    await later
    expect(runs).toEqual([false, true, false])
  })
})

describe('school search results', () => {
  it('builds a short location line and skips unusable results', () => {
    expect(
      schoolMatchFromNominatim({
        name: 'Chattanooga State Community College',
        display_name: 'Chattanooga State Community College, 4501, Amnicola Highway, Chattanooga, Tennessee',
        lat: '35.0991503',
        lon: '-85.2391824',
        address: { city: 'Chattanooga', county: 'Hamilton County', state: 'Tennessee', 'ISO3166-2-lvl4': 'US-TN' }
      })
    ).toMatchObject({
      name: 'Chattanooga State Community College',
      locationLabel: 'Chattanooga State Community College, Chattanooga, TN',
      latitude: 35.0991503,
      longitude: -85.2391824
    })
    // No name field: falls back to the first part of the address; no city: uses the county.
    expect(
      schoolMatchFromNominatim({ display_name: 'Some College, Rural Road', lat: '40', lon: '-100', address: { county: 'Clay County', state: 'Kansas' } })?.locationLabel
    ).toBe('Some College, Clay County, Kansas')
    expect(schoolMatchFromNominatim({ name: 'No Position' })).toBeNull()
    expect(schoolMatchFromNominatim(null)).toBeNull()
  })
})

describe('update versions', () => {
  it('only treats a strictly newer x.y.z release as an update', () => {
    expect(isNewerVersion('v1.0.1', '1.0.0')).toBe(true)
    expect(isNewerVersion('1.10.0', '1.9.3')).toBe(true)
    expect(isNewerVersion('v1.0.0', '1.0.0')).toBe(false)
    expect(isNewerVersion('v0.9.9', '1.0.0')).toBe(false)
    expect(isNewerVersion('nightly', '1.0.0')).toBe(false)
  })
})

describe('condition labels', () => {
  it.each([
    ['Chance Showers And Thunderstorms', 'STORMS POSSIBLE'],
    ['Showers And Thunderstorms', 'STORMS'],
    ['Mostly Sunny then Chance Showers And Thunderstorms', 'PM STORMS'],
    ['Partly Sunny then Slight Chance Rain Showers', 'PARTLY CLOUDY'],
    ['Slight Chance Rain Showers', 'SLIGHT CHANCE'],
    ['Mostly Clear', 'MOSTLY CLEAR'],
    ['Patchy Fog', 'FOGGY'],
    ['Rain Likely', 'SHOWERS']
  ])('%s -> %s', (raw, expected) => {
    expect(broadcastLabel(raw)).toBe(expected)
  })
})

describe('unit formatting', () => {
  it('rounds half away from zero like the original app', () => {
    expect(celsiusToFahrenheit(-17.5)).toBe(1) // 0.5°F
    expect(celsiusToFahrenheit(-40)).toBe(-40)
    expect(celsiusToFahrenheit(37)).toBe(99) // 98.6°F
    expect(compassDirection(350)).toBe('N')
    expect(compassDirection(225)).toBe('SW')
  })
})

describe('seven-day forecast', () => {
  const period = (number: number, isDaytime: boolean, temperature: number, startTime: string): NWSForecastPeriod => ({
    number,
    name: isDaytime ? 'Day' : 'Night',
    startTime,
    isDaytime,
    temperature,
    windSpeed: '5 mph',
    windDirection: 'S',
    icon: `https://api.weather.gov/icons/${number}`,
    shortForecast: 'Sunny',
    detailedForecast: ''
  })

  it('starts with a lone night period, then pairs each day with its night', () => {
    const days = buildSevenDay([
      period(1, false, 60, '2026-09-01T18:00:00'),
      period(2, true, 85, '2026-09-02T06:00:00'),
      period(3, false, 62, '2026-09-02T18:00:00'),
      period(4, true, 88, '2026-09-03T06:00:00')
    ])
    expect(days.map((d) => [d.dayName, d.high.automatic, d.low.automatic])).toEqual([
      ['TUE', 'N/A', '60°'],
      ['WED', '85°', '62°'],
      ['THU', '88°', 'N/A']
    ])
  })

  it('describes tonight, with tomorrow\'s high, once the daytime period has ended', () => {
    const evening = buildTodayForecast([
      { ...period(1, false, 40, '2026-09-01T18:00:00'), shortForecast: 'Mostly Cloudy' },
      { ...period(2, true, 54, '2026-09-02T06:00:00'), shortForecast: 'Sunny' }
    ])
    expect(evening).toMatchObject({ isNight: true, condition: { automatic: 'Mostly Cloudy' }, high: { automatic: '54°' }, low: { automatic: '40°' } })

    const day = buildTodayForecast([period(1, true, 85, '2026-09-02T06:00:00'), period(2, false, 62, '2026-09-02T18:00:00')])
    expect(day).toMatchObject({ isNight: false, high: { automatic: '85°' }, low: { automatic: '62°' } })
    // A daytime override is not carried into the tonight forecast.
    expect(mergeTodayForecast({ ...day, high: ov('85°', '99°') }, evening).high.manualOverride).toBeNull()
  })

  it('only reuses saved edits for the same location and day, and only if intact', () => {
    const saved: SavedOverrides = {
      locationKey: '35,-85',
      date: '2026-09-02',
      current: { ...PLACEHOLDER_CURRENT, temperature: ov('70°', '72°') },
      today: PLACEHOLDER_TODAY,
      sevenDay: buildSevenDay([period(1, true, 85, '2026-09-02T06:00:00')]),
      alerts: []
    }
    const stored: unknown = JSON.parse(JSON.stringify(saved))
    expect(hasAnyOverride(saved)).toBe(true)
    expect(hasAnyOverride({ ...saved, current: PLACEHOLDER_CURRENT })).toBe(false)
    expect(usableSavedOverrides(stored, '35,-85', '2026-09-02')?.current.temperature.manualOverride).toBe('72°')
    expect(usableSavedOverrides(stored, '36,-85', '2026-09-02')).toBeNull()
    expect(usableSavedOverrides(stored, '35,-85', '2026-09-03')).toBeNull()
    expect(usableSavedOverrides({ ...saved, today: { high: 5 } }, '35,-85', '2026-09-02')).toBeNull()
    expect(usableSavedOverrides(null, '35,-85', '2026-09-02')).toBeNull()
  })

  it('keeps a manual override when fresh data arrives', () => {
    const previous = buildSevenDay([period(1, true, 85, '2026-09-02T06:00:00')])
    previous[0].high = ov('85°', '90°')
    const merged = mergeSevenDay(previous, buildSevenDay([period(1, true, 87, '2026-09-02T06:00:00')]))
    expect(merged[0].high).toEqual({ automatic: '87°', manualOverride: '90°' })
    // The next day's forecast takes over slot 0: the old day's override must not follow it.
    const nextDay = mergeSevenDay(merged, buildSevenDay([period(1, true, 70, '2026-09-03T06:00:00')]))
    expect(nextDay[0].high).toEqual({ automatic: '70°', manualOverride: null })
  })
})

describe('radar projection', () => {
  const size = { width: 1600, height: 900 }
  const extent = radarExtent(CAMPUS.latitude, CAMPUS.longitude, 100, 16 / 9)

  it('builds an exact 16:9 extent centered on the location', () => {
    const { minX, minY, maxX, maxY } = extent.mercator
    expect((maxX - minX) / (maxY - minY)).toBeCloseTo(16 / 9, 9)
    const marker = pixelForCoordinate(CAMPUS.latitude, CAMPUS.longitude, extent.mercator, size)
    expect(marker.x).toBeCloseTo(800, 6)
    expect(marker.y).toBeCloseTo(450, 6)
    // ~100 miles of ground at this latitude is ~1.76 degrees of longitude.
    expect(extent.geo.east - extent.geo.west).toBeCloseTo(1.767, 2)
    expect(extent.geo.north).toBeGreaterThan(CAMPUS.latitude)
  })

  it('plans tiles that cover the whole image with no gaps or overlaps', () => {
    const plan = planTiles(extent.mercator, size)
    expect(plan.zoom).toBe(10)
    const covered = new Uint8Array(size.width * size.height)
    for (const tile of plan.tiles) {
      for (let y = Math.max(0, tile.dy); y < Math.min(size.height, tile.dy + tile.dh); y++) {
        for (let x = Math.max(0, tile.dx); x < Math.min(size.width, tile.dx + tile.dw); x++) {
          covered[y * size.width + x]++
        }
      }
    }
    expect(covered.every((count) => count === 1)).toBe(true)
    // The tile containing the campus at zoom 10.
    expect(plan.tiles.some((t) => t.x === 269 && t.y === 403)).toBe(true)
  })
})
