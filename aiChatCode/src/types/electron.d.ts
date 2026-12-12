import type { ErjCodeAPI } from '../../electron/preload'

declare global {
  interface Window {
    erjCodeAPI?: ErjCodeAPI
  }
}

export {}
