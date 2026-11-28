import * as PIXI from 'pixi.js';
import type { WebgalCore } from '@/Core/webgalCore';
import { offlineExportHost } from '@/Core/util/offlineExportHost';
import { createHermesLighting, type HermesLightingRuntime } from './hermesLightingRuntime';
import { createPreviewQuality, type PreviewQuality } from './previewQuality';

export let lightingRuntime: HermesLightingRuntime | undefined;
let previewQuality: PreviewQuality | undefined;

export function installLightingRuntime(engine: WebgalCore) {
  previewQuality?.dispose();
  lightingRuntime?.dispose();
  previewQuality = createPreviewQuality(window, () => engine.gameplay.pixiStage, offlineExportHost);
  lightingRuntime = createHermesLighting(engine, PIXI, offlineExportHost);
  Object.assign(window, { HermesLighting: lightingRuntime, BeifengPreviewQuality: previewQuality });
}
