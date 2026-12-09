// Spherical Web Mercator (EPSG:3857) helpers. The NOAA radar request and the base map are
// both generated for the exact same Mercator rectangle and pixel size, so they overlay
// without any stretching or drift.

import type { GeoBoundingBox, MercatorBoundingBox, PixelSize, Point } from './models'

const EARTH_RADIUS = 6378137 // meters; WGS84 semi-major axis, per EPSG:3857
const MAX_LATITUDE = 85.05112878
const WORLD_HALF = Math.PI * EARTH_RADIUS
const DEG = Math.PI / 180

export function project(latitude: number, longitude: number): Point {
  const clamped = Math.min(Math.max(latitude, -MAX_LATITUDE), MAX_LATITUDE)
  return {
    x: EARTH_RADIUS * longitude * DEG,
    y: EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + (clamped * DEG) / 2))
  }
}

export function unproject(x: number, y: number): { latitude: number; longitude: number } {
  return {
    latitude: (2 * Math.atan(Math.exp(y / EARTH_RADIUS)) - Math.PI / 2) / DEG,
    longitude: x / EARTH_RADIUS / DEG
  }
}

export interface RadarExtent {
  mercator: MercatorBoundingBox
  geo: GeoBoundingBox
}

/**
 * Builds the extent centered on a coordinate whose on-the-ground width is roughly
 * `spanMiles`, with exactly the aspect ratio of the target image.
 */
export function radarExtent(
  centerLatitude: number,
  centerLongitude: number,
  spanMiles: number,
  aspectRatio: number
): RadarExtent {
  const center = project(centerLatitude, centerLongitude)
  // Mercator stretches distances by 1/cos(latitude); guard against blow-up near the poles.
  const scale = 1 / Math.max(Math.cos(centerLatitude * DEG), 0.01)
  const halfWidth = (spanMiles * 1609.344 * scale) / 2
  const halfHeight = halfWidth / aspectRatio

  const mercator = {
    minX: center.x - halfWidth,
    minY: center.y - halfHeight,
    maxX: center.x + halfWidth,
    maxY: center.y + halfHeight
  }
  const southWest = unproject(mercator.minX, mercator.minY)
  const northEast = unproject(mercator.maxX, mercator.maxY)
  return {
    mercator,
    geo: {
      west: southWest.longitude,
      south: southWest.latitude,
      east: northEast.longitude,
      north: northEast.latitude
    }
  }
}

export function projectToMercator(box: GeoBoundingBox): MercatorBoundingBox {
  const southWest = project(box.south, box.west)
  const northEast = project(box.north, box.east)
  return { minX: southWest.x, minY: southWest.y, maxX: northEast.x, maxY: northEast.y }
}

/** Pixel location of a coordinate inside an image covering `bbox`. */
export function pixelForCoordinate(
  latitude: number,
  longitude: number,
  bbox: MercatorBoundingBox,
  size: PixelSize
): Point {
  const p = project(latitude, longitude)
  return {
    x: ((p.x - bbox.minX) / (bbox.maxX - bbox.minX)) * size.width,
    y: ((bbox.maxY - p.y) / (bbox.maxY - bbox.minY)) * size.height
  }
}

export interface TilePlacement {
  z: number
  x: number
  y: number
  /** Destination rectangle in output-image pixels (integers, so adjacent tiles never leave seams). */
  dx: number
  dy: number
  dw: number
  dh: number
}

export interface TilePlan {
  zoom: number
  tiles: TilePlacement[]
}

/**
 * Chooses the slippy-map zoom whose native resolution is closest to the output image and
 * lists every tile needed to cover `bbox`, with where each one lands in the output.
 */
export function planTiles(bbox: MercatorBoundingBox, size: PixelSize, maxZoom = 18, tileSize = 256): TilePlan {
  const metersPerPixel = (bbox.maxX - bbox.minX) / size.width
  const zoomExact = Math.log2((2 * WORLD_HALF) / (tileSize * metersPerPixel))
  const zoom = Math.min(Math.max(Math.round(zoomExact), 0), maxZoom)

  const tileCount = 2 ** zoom
  const worldPixels = tileSize * tileCount
  const left = ((bbox.minX + WORLD_HALF) / (2 * WORLD_HALF)) * worldPixels
  const right = ((bbox.maxX + WORLD_HALF) / (2 * WORLD_HALF)) * worldPixels
  const top = ((WORLD_HALF - bbox.maxY) / (2 * WORLD_HALF)) * worldPixels
  const bottom = ((WORLD_HALF - bbox.minY) / (2 * WORLD_HALF)) * worldPixels
  const scaleX = size.width / (right - left)
  const scaleY = size.height / (bottom - top)

  const tiles: TilePlacement[] = []
  for (let ty = Math.floor(top / tileSize); ty * tileSize < bottom; ty++) {
    if (ty < 0 || ty >= tileCount) continue
    for (let tx = Math.floor(left / tileSize); tx * tileSize < right; tx++) {
      const x0 = Math.round((tx * tileSize - left) * scaleX)
      const x1 = Math.round(((tx + 1) * tileSize - left) * scaleX)
      const y0 = Math.round((ty * tileSize - top) * scaleY)
      const y1 = Math.round(((ty + 1) * tileSize - top) * scaleY)
      tiles.push({
        z: zoom,
        x: ((tx % tileCount) + tileCount) % tileCount,
        y: ty,
        dx: x0,
        dy: y0,
        dw: x1 - x0,
        dh: y1 - y0
      })
    }
  }
  return { zoom, tiles }
}
