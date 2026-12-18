interface BootLoaderController {
  setProgress: (pct: number, stage?: string) => void;
  finish: (stage?: string) => void;
}

declare global {
  interface Window {
    __PCT_LOADER__?: BootLoaderController;
  }
}

export function setBootProgress(pct: number, stage?: string): void {
  window.__PCT_LOADER__?.setProgress(pct, stage);
}

export function finishBootLoader(stage?: string): void {
  window.__PCT_LOADER__?.finish(stage);
}
