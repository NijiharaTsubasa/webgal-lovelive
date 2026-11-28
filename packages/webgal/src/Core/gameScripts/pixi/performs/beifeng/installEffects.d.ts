import type { Container, Sprite, Texture } from 'pixi.js';
import type { WebgalCore } from '@/Core/webgalCore';
import type { registerPerform } from '@/Core/util/pixiPerformManager/pixiPerformManager';

export function installBeifengEffects(
  api: {
    engine: WebgalCore;
    register: typeof registerPerform;
    Container: typeof Container;
    Sprite: typeof Sprite;
    Texture: typeof Texture;
  },
  catalog: ReadonlyArray<{ id: string; kind: string; count: number; spectacle?: boolean }>,
): void;
