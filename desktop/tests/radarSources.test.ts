import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: true, getPath: () => '/tmp' }, net: {} }))

import { parseWmsCapabilities } from '../src/main/radarService'

describe('WMS capabilities', () => {
  it('reads the frame times and coverage area', () => {
    const xml = `<Layer><Name>conus_bref_qcd</Name>
      <EX_GeographicBoundingBox><westBoundLongitude>-130.0</westBoundLongitude><eastBoundLongitude>-60.0</eastBoundLongitude>
      <southBoundLatitude>20.0</southBoundLatitude><northBoundLatitude>55.0</northBoundLatitude></EX_GeographicBoundingBox>
      <Dimension name="time" default="current" units="ISO8601">2026-12-09T18:18:04.000Z,2026-12-09T18:16:05.000Z,2026-12-09T18:20:03.000Z</Dimension></Layer>`
    const { times, bounds } = parseWmsCapabilities(xml)
    expect(times.map((time) => new Date(time).toISOString())).toEqual([
      '2026-12-09T18:16:05.000Z',
      '2026-12-09T18:18:04.000Z',
      '2026-12-09T18:20:03.000Z'
    ])
    expect(bounds).toEqual([-130, 20, -60, 55])
  })

  it('reports nothing usable for an error document', () => {
    expect(parseWmsCapabilities('<ServiceExceptionReport/>')).toEqual({ times: [], bounds: null })
  })
})
