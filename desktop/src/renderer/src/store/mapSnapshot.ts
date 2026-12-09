import type { MercatorBoundingBox, PixelSize } from '../../../shared/models'
import { planTiles } from '../../../shared/projection'

/** Must stay on the radar graphic whenever the base map is shown (OpenStreetMap licence terms). */
export const MAP_ATTRIBUTION = 'Map © OpenStreetMap contributors'

/**
 * Stitches base-map tiles into one still image covering exactly `bbox`, so it can sit
 * underneath the NOAA radar layer and be reused for every frame of a loop. Fails as a whole
 * (never returns a map with holes) if any tile can't be obtained.
 */
export async function buildMapSnapshot(bbox: MercatorBoundingBox, size: PixelSize): Promise<string> {
  const plan = planTiles(bbox, size)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The base map could not be drawn.')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'

  await Promise.all(
    plan.tiles.map(async (tile) => {
      const bytes = await window.csw.radar.mapTile(tile.z, tile.x, tile.y)
      if (!bytes) throw new Error('The base map is temporarily unavailable.')
      const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/png' }))
      context.drawImage(bitmap, tile.dx, tile.dy, tile.dw, tile.dh)
      bitmap.close()
    })
  )
  return canvas.toDataURL('image/png')
}
