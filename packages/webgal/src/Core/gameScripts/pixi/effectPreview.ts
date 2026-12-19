import type { Container, Sprite } from 'pixi.js';
import type PixiController from '@/Core/controller/stage/pixi/PixiController';
import { WebGAL } from '@/Core/WebGAL';
import { call, hasPerform, type ILayerResult, type IResult } from '@/Core/util/pixiPerformManager/pixiPerformManager';
import { placePixiEffect, readPixiEffectOptions, type PixiEffectOptions } from './effectOptions';

interface PreviewContainer extends Container {
  bfResize?: (width: number, height: number, scale: number) => void;
}

type PreviewSprite = Sprite & { bfBaseTint?: number };
type PreviewValues = Record<string, string | number | boolean>;

interface PixiEffectPreview {
  update: (values: PreviewValues) => void;
  close: () => void;
}

declare global {
  interface Window {
    bfPreviewPixi?: (id: string) => PixiEffectPreview | undefined;
  }
}

export function destroyPixiEffectLayer(stage: PixiController | null, layer: ILayerResult | undefined) {
  if (!layer) return;
  stage?.removeAnimation(layer.tickerKey);
  if (!layer.container.destroyed) {
    layer.container.destroy({ children: true, texture: false, baseTexture: false });
  }
  layer.dispose?.();
}

function getSprites(container: PreviewContainer): PreviewSprite[] {
  return (container.bfResize ? (container.children[0] as Container).children : container.children) as PreviewSprite[];
}

let currentPreview: PixiEffectPreview | undefined;

export function closePixiEffectPreview() {
  currentPreview?.close();
}

function beginPixiEffectPreview(id: string): PixiEffectPreview | undefined {
  const stage = WebGAL.gameplay.pixiStage;
  if (!stage?.foregroundEffectsContainer || !hasPerform(id)) return;
  closePixiEffectPreview();

  const active =
    WebGAL.gameplay.performController.performList
      .find((perform) => perform.performName === 'PixiPerform' + id)
      ?.pixiLayers?.() ?? [];
  const hidden = active.filter((layer) => layer?.container.renderable);
  let layers: Array<ILayerResult | undefined> = [];
  let options: PixiEffectOptions | undefined;
  let stamp = performance.now();
  let clock = 0;
  let fade = 0;
  let fadeStart = 0;
  let closed = false;

  const time = () => clock + ((performance.now() - stamp) * (options?.speed ?? 1)) / 1000;
  const alpha = () => {
    if (!options) return 1;
    if (!fade) return options.opacity;
    const elapsed = performance.now() - fadeStart;
    if (fade > 0) return options.opacity * Math.min(1, elapsed / fade);
    return elapsed < -fade + 200 ? options.opacity * Math.max(0, 1 + elapsed / fade) : options.opacity;
  };
  const drop = () => {
    for (const layer of layers) destroyPixiEffectLayer(stage, layer);
    layers = [];
  };

  const preview = {
    update(values: PreviewValues) {
      if (closed) return;
      if (stage !== WebGAL.gameplay.pixiStage) {
        preview.close();
        return;
      }
      const next = readPixiEffectOptions(Object.entries(values).map(([key, value]) => ({ key, value })));
      if (!next) return;
      const rebuild = !options || options.density !== next.density || options.front !== next.front;
      if (options) {
        clock = time();
        stamp = performance.now();
      }
      fade =
        options && options.enter !== next.enter
          ? next.enter ?? 0
          : options && options.exit !== next.exit
          ? -next.exit
          : 0;
      fadeStart = performance.now();

      if (rebuild) {
        const previous = options ? layers : active;
        options = { ...next, preview: true, time, alpha, tint: null };
        const { fg, bg }: IResult = options.density ? call(id, options) : {};
        const replacement = [fg, bg];
        replacement.forEach((layer, index) => {
          const container = layer?.container as PreviewContainer | undefined;
          const prior = previous[index]?.container ?? active[index]?.container;
          if (!container || !prior || prior.destroyed) return;
          if (container.parent && prior.parent === container.parent) {
            container.parent.setChildIndex(container, container.parent.getChildIndex(prior));
          }
          if (!container.bfResize) return;
          const source = (prior.children[0] as Container).children;
          const destination = getSprites(container);
          for (let i = 0; i < Math.min(source.length, destination.length); i++) {
            destination[i].position.copyFrom(source[i].position);
          }
        });
        drop();
        layers = replacement;
        for (const layer of hidden) {
          if (layer && !layer.container.destroyed) layer.container.renderable = false;
        }
      }

      if (!options) return;
      for (const layer of layers) {
        if (!layer) continue;
        const container: PreviewContainer = layer.container;
        if (!rebuild) {
          container.position.x -= options.x;
          container.position.y -= options.y;
          container.skew.set(0, 0);
          if (next.angle !== options.angle || next.size !== options.size) {
            container.angle += next.angle - options.angle;
            const { x, y } = container.position;
            const cos = Math.abs(Math.cos(container.rotation));
            const sin = Math.abs(Math.sin(container.rotation));
            const width = x * cos + y * sin;
            const height = x * sin + y * cos;
            if (container.bfResize) {
              const scaleX = width / container.pivot.x;
              const scaleY = height / container.pivot.y;
              if (scaleX !== 1 || scaleY !== 1) {
                for (const sprite of getSprites(container)) {
                  sprite.x *= scaleX;
                  sprite.y *= scaleY;
                }
              }
              container.bfResize(width * 2, height * 2, next.size / options.size);
            }
            container.pivot.set(width, height);
          }
        }
        if (next.tint !== options.tint) {
          for (const sprite of getSprites(container)) {
            if (!('tint' in sprite)) continue;
            sprite.bfBaseTint ??= container.bfResize ? 0xffffff : sprite.tint;
            sprite.tint = next.tint ?? sprite.bfBaseTint;
          }
        }
        placePixiEffect(container, next);
      }
      Object.assign(options, next, { alpha });
      stage.requestLightingRender();
    },
    close() {
      if (closed) return;
      closed = true;
      drop();
      for (const layer of hidden) {
        if (layer && !layer.container.destroyed) layer.container.renderable = true;
      }
      stage.requestLightingRender();
      if (currentPreview === preview) currentPreview = undefined;
    },
  };
  currentPreview = preview;
  return preview;
}

if (typeof window !== 'undefined' && window.parent !== window) {
  window.bfPreviewPixi = beginPixiEffectPreview;
}
