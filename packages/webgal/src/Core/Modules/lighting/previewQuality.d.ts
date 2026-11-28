import type { WebgalCore } from '@/Core/webgalCore';
import type { offlineExportHost } from '@/Core/util/offlineExportHost';

export interface PreviewQuality {
  setMode(value: string): { mode: string };
  status(): { mode: string; active: boolean; scale: number; gpu: string };
  lightingScale(): number;
  lightingQuality<T extends string>(authored: T): T | 'low' | 'balanced';
  dispose(): void;
}

export function createPreviewQuality(
  win: Window,
  stage: () => WebgalCore['gameplay']['pixiStage'],
  exportHost: typeof offlineExportHost,
): PreviewQuality;
