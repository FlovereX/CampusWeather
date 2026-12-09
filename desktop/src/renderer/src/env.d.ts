/// <reference types="vite/client" />
import type { CswApi } from '../../shared/ipc'

declare global {
  interface Window {
    csw: CswApi
  }
}
