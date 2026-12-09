// The contract between the renderer and the main process, exposed as `window.csw` by the preload.

import type { GraphicScene, MercatorBoundingBox, PixelSize, RadarComposite } from './models'
import type { SchoolMatch } from './geocode'
import type { UpdateStatus } from './updates'
import type {
  NWSAlertsResponse,
  NWSForecastResponse,
  NWSObservationResponse,
  NWSPointsResponse
} from './weather'

/** Service failures cross IPC as values so the operator sees the real message, not an IPC wrapper. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

export interface DisplayInfo {
  id: number
  name: string
  width: number
  height: number
  isPrimary: boolean
}

export interface ExportItem {
  fileName: string
  scene: GraphicScene
}

export interface PackageResult {
  folder: string
  fileNames: string[]
}

type Unsubscribe = () => void

export interface CswApi {
  app: {
    version(): Promise<string>
  }
  updates: {
    status(): Promise<UpdateStatus>
    onChanged(listener: (status: UpdateStatus) => void): Unsubscribe
    /** Opens the latest release in the browser, for platforms that can't self-install. */
    openDownloadPage(): Promise<void>
  }
  geocode: {
    /** Looks up US schools/places by name for first-run setup. */
    search(query: string): Promise<Result<SchoolMatch[]>>
  }
  weather: {
    points(latitude: number, longitude: number): Promise<Result<NWSPointsResponse>>
    forecast(url: string): Promise<Result<NWSForecastResponse>>
    latestObservation(stationsUrl: string): Promise<Result<NWSObservationResponse>>
    activeAlerts(latitude: number, longitude: number): Promise<Result<NWSAlertsResponse>>
    /** Best-effort; resolves to null instead of failing so a missing icon never blocks a graphic. */
    icon(url: string): Promise<string | null>
  }
  radar: {
    /** Data time of NOAA's newest radar frame, or null if it can't be determined. */
    latestFrameTime(): Promise<number | null>
    /**
     * Real timestamps of the frames covering the extent, oldest to newest. Empty when NOAA has
     * no radar there; null if discovery failed.
     */
    recentFrameTimes(bbox: MercatorBoundingBox): Promise<number[] | null>
    /** Reflectivity PNG (data URL) for the extent. `cache` reuses/stores timestamped frames on disk. */
    frame(bbox: MercatorBoundingBox, size: PixelSize, time: number | null, cache: boolean): Promise<Result<string>>
    latestMosaic(bbox: MercatorBoundingBox, size: PixelSize): Promise<Result<string>>
    pruneFrames(keepTimes: number[], olderThan: number): Promise<void>
    mapTile(z: number, x: number, y: number): Promise<Uint8Array | null>
    loadComposite(): Promise<RadarComposite | null>
    saveComposite(composite: RadarComposite): Promise<void>
  }
  displays: {
    list(): Promise<DisplayInfo[]>
    onChanged(listener: () => void): Unsubscribe
  }
  output: {
    /** Moves the output window onto the display (0 = main display) and shows it; false if unavailable. */
    place(displayId: number): Promise<boolean>
    enterFullscreen(displayId: number): Promise<boolean>
    exitFullscreen(): Promise<void>
    currentDisplayId(): Promise<number | null>
    onClosed(listener: () => void): Unsubscribe
    onFullscreenChanged(listener: (isFullscreen: boolean) => void): Unsubscribe
  }
  exporter: {
    /** Save-dialog export of one graphic; true if a 1920x1080 PNG was written. */
    single(item: ExportItem): Promise<boolean>
    /** Folder-dialog export; resolves to the number of graphics written. */
    all(items: ExportItem[]): Promise<number>
    /** Exports into a dated subfolder of a user-chosen destination; null if cancelled or nothing was written. */
    newscastPackage(items: ExportItem[]): Promise<PackageResult | null>
    openLastPackageFolder(): Promise<void>
  }
  /** Used only by the hidden export renderer. */
  render: {
    onScene(listener: (id: number, scene: GraphicScene) => void): Unsubscribe
    hello(): void
    ready(id: number): void
  }
}

export const OUTPUT_WINDOW_NAME = 'csw-output'
