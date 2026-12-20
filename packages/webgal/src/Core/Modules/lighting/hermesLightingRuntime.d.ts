import type { WebgalCore } from '@/Core/webgalCore';
import type { offlineExportHost } from '@/Core/util/offlineExportHost';
import type * as PIXI from 'pixi.js';
import type { LightingEffect, LightingState } from './lightingState';

export interface HermesLightingRuntime {
  ready: Promise<void>;
  status(): unknown;
  normalize(config: LightingEffect): LightingEffect;
  normalizeState(state: LightingState): LightingState;
  observeNative(config: LightingEffect, options: { state: LightingState; historical?: boolean; restart?: boolean }): void;
  getTransitionToken(id: string): number | null;
  settle(id: string, token: number): boolean;
  freeze(id: string, token: number): boolean;
  clearPreview(): void;
  resetForReplay(): void;
  refresh(force?: boolean): void;
  needsTicker(stage: WebgalCore['gameplay']['pixiStage']): boolean;
  dispose(): void;
}

export function createHermesLighting(
  engine: WebgalCore,
  pixi: typeof PIXI,
  offlineHost: typeof offlineExportHost,
): HermesLightingRuntime;
