import type { Container } from 'pixi.js';
import type { ISentence } from '@/Core/controller/scene/sceneInterface';
import { toSafeNumber, toSafeString } from '@/Core/util/toSafeType';

export interface PixiEffectOptions {
  x: number;
  y: number;
  sx: number;
  sy: number;
  speed: number;
  size: number;
  opacity: number;
  angle: number;
  density: number;
  front: number | null;
  tint: number | null;
  enter: number | null;
  exit: number;
  fade: number;
  leaving?: boolean;
  level: number;
  preview?: boolean;
  time?: () => number;
  alpha: (ms: number, usual: number) => number;
}

export function readPixiEffectOptions(args: ISentence['args']): PixiEffectOptions | undefined {
  if (!args.some(({ key }) => key.startsWith('fx'))) return undefined;
  const readNumber = (key: string) => toSafeNumber(args.find((arg) => arg.key === key)?.value ?? null);
  const value = (key: string, fallback: number, min: number, max: number) =>
    Math.max(min, Math.min(max, readNumber('fx' + key) ?? fallback));
  const color = toSafeString(args.find(({ key }) => key === 'fxColor')?.value ?? null);

  return {
    x: value('X', 0, -100000, 100000),
    y: value('Y', 0, -100000, 100000),
    sx: value('ScaleX', 100, 0, 2000) / 100,
    sy: value('ScaleY', 100, 0, 2000) / 100,
    speed: value('Speed', 100, 0, 1000) / 100,
    size: value('Size', 100, 1, 2000) / 100,
    opacity: value('Opacity', 100, 0, 100) / 100,
    angle: value('Angle', 0, -360, 360),
    density: value('Density', 100, 0, 500) / 100,
    front: readNumber('fxFront') === null ? null : value('Front', 50, 0, 100) / 100,
    tint: color && /^#[0-9a-f]{6}$/i.test(color) ? parseInt(color.slice(1), 16) : null,
    enter: readNumber('fxIn') === null ? null : value('In', 0, 0, 60000),
    exit: value('Out', 0, 0, 60000),
    fade: 1,
    level: 1,
    alpha(ms, usual) {
      const duration = this.enter ?? usual;
      if (!this.leaving) this.level = duration ? Math.min(1, ms / duration) : 1;
      return this.opacity * this.fade * this.level;
    },
  };
}

export function placePixiEffect(container: Container, options: PixiEffectOptions) {
  container.position.x += options.x;
  container.position.y += options.y;
  const rotation = container.rotation;
  const { sx, sy } = options;
  if (rotation && sx !== sy) {
    // Scale along screen axes even when the particle field is rotated.
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    container.scale.set(Math.hypot(sx * cos, sy * sin), Math.hypot(sx * sin, sy * cos));
    container.skew.set(rotation - Math.atan2(sx * sin, sy * cos), Math.atan2(sy * sin, sx * cos) - rotation);
  } else {
    container.scale.set(sx, sy);
  }
}
