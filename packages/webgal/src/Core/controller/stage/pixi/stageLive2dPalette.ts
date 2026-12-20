import { BaseTexture, type Renderer } from 'pixi.js';
import type { Cubism2InternalModel, Cubism4InternalModel, InternalModel, Live2DModel } from 'pixi-live2d-display-webgal';
import { bfxSignature, paletteMeshes, type PaletteMesh } from './stageLive2dPaletteMeshes';
import { drawWithPaletteShader, fixedGradient, type GradientSample, type PaletteFadeSample } from './stageLive2dPaletteShader';

// Palette behavior adapted from the 北风的猫5306 WebVideo+ 1.2 MyGO runtime.
export interface Live2dColorFade {
  from: string | null;
  coverage: number;
  to: string | null;
  duration: number;
  start: number;
  session: number;
}

export type Live2dColor = string | Live2dColorFade | null;
type PaletteChannel = 'hairColor' | 'irisColor';
type PaletteMetadata = Partial<Record<PaletteChannel, Live2dColor>>;

function colorProgress(fade: Live2dColorFade, now: number) {
  const offline = (globalThis as { __exportCurrentSimulationMs?: number }).__exportCurrentSimulationMs;
  if (fade.session !== performance.timeOrigin && !Number.isFinite(offline)) return 1;
  return Math.min(1, Math.max(0, (now - fade.start) / fade.duration));
}

export function startLive2dColor(previous: Live2dColor | undefined, to: string | null, duration: number, now: number): Live2dColor {
  let from: string | null = typeof previous === 'string' ? previous : null;
  let coverage = from ? 1 : 0;
  if (previous && typeof previous === 'object') {
    const progress = colorProgress(previous, now);
    if (/^grad,|@/.test(previous.from ?? '') || /^grad,|@/.test(previous.to ?? '')) {
      return startLive2dColor(progress < .5 ? previous.from : previous.to, to, duration, now);
    }
    const priorWeight = previous.coverage * (1 - progress);
    const targetWeight = previous.to ? progress : 0;
    coverage = priorWeight + targetWeight;
    if (coverage) {
      const hex = [1, 3, 5].map((index) => {
        const channel = (color: string | null) => color ? parseInt(color.slice(index, index + 2), 16) : 0;
        return Math.round((channel(previous.from) * priorWeight + channel(previous.to) * targetWeight) / coverage)
          .toString(16).padStart(2, '0');
      });
      from = '#' + hex.join('');
    }
  }
  return from === to && (!to || coverage === 1) ? to : { from, coverage, to, duration, start: now, session: performance.timeOrigin };
}

type ColorSample = {
  color: string | null;
  previous?: Pick<Live2dColorFade, 'from' | 'coverage'>;
  previousWeight: number;
};

function sampleColor(value: Live2dColor | undefined, now: number): ColorSample {
  if (!value || typeof value === 'string') return { color: value ?? null, previousWeight: 0 };
  const previousWeight = 1 - colorProgress(value, now);
  return { color: value.to, previousWeight, previous: previousWeight ? { from: value.from, coverage: value.coverage } : undefined };
}

interface PaletteCache {
  key: string;
  context: number;
  atlases: Map<string, BaseTexture>;
  current: Map<Float32Array, WebGLTexture>;
  gradients: NonNullable<GradientSample['current']>[];
  samples: Map<Float32Array, { channel: PaletteChannel; tint?: WebGLTexture; gradient: GradientSample }>;
}

interface ModelPalette {
  dispose?: () => void;
  meshes?: PaletteMesh[];
  colors?: Record<PaletteChannel, ColorSample>;
  cache?: PaletteCache;
  fade?: PaletteFadeSample;
}

type PaletteModel = InternalModel & { bfxPalette?: ModelPalette };

export function refreshLive2dPalette(sprite: unknown, meta: PaletteMetadata | undefined, now: number) {
  if (!sprite || typeof sprite !== 'object') return;
  const inner = (sprite as { internalModel?: PaletteModel }).internalModel;
  const state = inner?.bfxPalette;
  if (!state || (!state.colors && !meta?.hairColor && !meta?.irisColor)) return;
  const hairColor = sampleColor(meta?.hairColor, now);
  const irisColor = sampleColor(meta?.irisColor, now);
  state.colors = hairColor.color || hairColor.previous || irisColor.color || irisColor.previous ? { hairColor, irisColor } : undefined;
  if (!state.colors) {
    state.dispose?.();
    return;
  }
  if (!state.dispose) bindPalette(sprite as Live2DModel, inner as Cubism2InternalModel | Cubism4InternalModel, state);
  for (const dye of state.cache?.gradients ?? []) dye.band = dye.rightBand = undefined;
}

function destroyAtlases(state: ModelPalette) {
  if (!state.cache) return;
  for (const atlas of state.cache.atlases.values()) atlas.destroy();
  state.cache = undefined;
}

function tintAtlas(original: BaseTexture, kind: PaletteMesh['kind'], color: string, coverage: number) {
  const source = (original.resource as { source?: CanvasImageSource }).source;
  if (!source) return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = original.realWidth;
  canvas.height = original.realHeight;
  const context = canvas.getContext('2d')!;
  context.fillStyle = color;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.globalCompositeOperation = 'hard-light';
  context.filter = kind === 'brow' ? 'grayscale(1) contrast(.45)' : 'grayscale(1)';
  context.drawImage(source, 0, 0);
  context.filter = 'none';
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(source, 0, 0);
  if (coverage < 1) {
    // Interrupted fades retain the original-atlas share of the sampled color.
    const mixed = document.createElement('canvas');
    mixed.width = canvas.width;
    mixed.height = canvas.height;
    const paint = mixed.getContext('2d')!;
    paint.globalAlpha = 1 - coverage;
    paint.drawImage(source, 0, 0);
    paint.globalCompositeOperation = 'lighter';
    paint.globalAlpha = coverage;
    paint.drawImage(canvas, 0, 0);
    context.globalCompositeOperation = 'copy';
    context.drawImage(mixed, 0, 0);
  }
  return BaseTexture.from(canvas, { scaleMode: original.scaleMode, mipmap: original.mipmap });
}

function prepareAtlases(state: ModelPalette, sprite: Live2DModel, renderer: Renderer, model: InternalModel) {
  const { colors } = state;
  if (!colors) {
    destroyAtlases(state);
    return;
  }
  state.meshes ??= paletteMeshes(model as Cubism2InternalModel | Cubism4InternalModel, sprite);
  const { hairColor, irisColor } = colors;
  const key = [hairColor.color, irisColor.color, ...[hairColor, irisColor].map(({ previous }) =>
    previous ? (previous.from || 'original') + ':' + previous.coverage : '')].join('|');
  const context = renderer.CONTEXT_UID;
  // Cubism 4 can replace UV views when a second model expands its WASM heap.
  const core = (model as Cubism4InternalModel | Cubism2InternalModel).coreModel;
  const first = state.meshes?.[0];
  if (first && 'getDrawableVertexUvs' in core && first.uv !== core.getDrawableVertexUvs(first.i)) {
    for (const mesh of state.meshes!) mesh.uv = core.getDrawableVertexUvs(mesh.i);
    destroyAtlases(state);
  }
  if (state.cache?.key === key && state.cache.context === context) {
    for (const atlas of state.cache.atlases.values()) atlas.touched = renderer.textureGC.count;
    // Pixi can evict GL textures while the sprite remains hidden. Re-upload
    // before reusing the cached handles when that sprite returns to the stage.
    if ([...state.cache.atlases.values()].every((atlas) => atlas._glTextures[context])) return;
  }
  destroyAtlases(state);
  const cache: PaletteCache = { key, context, atlases: new Map(), current: new Map(), gradients: [], samples: new Map() };
  state.cache = cache;
  const texture = (mesh: PaletteMesh, color: string | null, coverage = 1) => {
    if (!color || color[0] !== '#') return undefined;
    if (color[7] === '@') color = color.slice(0, 7);
    const atlasKey = `${color}:${mesh.slot}:${mesh.kind === 'brow'}:${coverage}`;
    let atlas = cache.atlases.get(atlasKey);
    if (!atlas) {
      const original = sprite.textures[mesh.slot]?.baseTexture;
      if (!original) return undefined;
      atlas = tintAtlas(original, mesh.kind, color, coverage);
      if (!atlas) return undefined;
      cache.atlases.set(atlasKey, atlas);
      renderer.gl.pixelStorei(renderer.gl.UNPACK_FLIP_Y_WEBGL, Number(model.textureFlipY));
      renderer.texture.bind(atlas, 0);
      atlas.touched = renderer.textureGC.count;
    }
    return atlas._glTextures[context].texture;
  };
  const inner = model as (Cubism2InternalModel | Cubism4InternalModel) & { bfxPartIndex?: number };
  const meshes = state.meshes ?? [];
  const regionOf = (value?: string | null) => {
    if (!value?.includes('@')) return null;
    const prefix = (inner.bfxPartIndex ?? 0) + '.' + bfxSignature(inner) + '.';
    const row = value.slice(value.indexOf('@') + 1).split('~').find(v => v.startsWith(prefix));
    return new Set(row ? row.slice(prefix.length).split('.').map(Number) : []);
  };
  const region = regionOf(hairColor.color);
  const fromRegion = regionOf(hairColor.previous?.from);
  const dyes = {
    hairColor: fixedGradient(hairColor.color, region),
    irisColor: fixedGradient(irisColor.color, null),
  };
  const oldDyes = {
    hairColor: fixedGradient(hairColor.previous?.from ?? null, fromRegion),
    irisColor: fixedGradient(irisColor.previous?.from ?? null, null),
  };
  for (const dye of [...Object.values(dyes), ...Object.values(oldDyes)]) if (dye) cache.gradients.push(dye);
  for (const mesh of meshes) {
    const channel = mesh.kind === 'iris' ? 'irisColor' : 'hairColor';
    const { color, previous } = colors[channel];
    const omit = channel === 'hairColor' && region && !region.has(mesh.i);
    const omitFrom = channel === 'hairColor' && fromRegion && !fromRegion.has(mesh.i);
    const tint = !omit && texture(mesh, color);
    if (tint) cache.current.set(mesh.uv, tint);
    if (omit && (!previous || omitFrom || !previous.from)) continue;
    if (previous || dyes[channel]) cache.samples.set(mesh.uv, {
      channel,
      tint: previous && !omitFrom ? texture(mesh, previous.from, previous.coverage) : undefined,
      gradient: { inner, meshes, mesh, current: omit ? undefined : dyes[channel], previous: omitFrom ? undefined : oldDyes[channel] },
    });
  }
}

function drawPaletteMesh(
  state: ModelPalette, textures: Record<number, WebGLTexture>, slot: number, uv: Float32Array, draw: () => void,
) {
  const tint = state.cache?.current.get(uv);
  const previous = state.cache?.samples.get(uv);
  if (!tint && !previous) return draw();
  const original = textures[slot];
  const from = previous?.tint ?? original;
  if (previous && from && state.colors) {
    state.fade = { texture: from, weight: state.colors[previous.channel].previousWeight, gradient: previous.gradient };
  }
  if (tint && original) textures[slot] = tint;
  try {
    draw();
  } finally {
    state.fade = undefined;
    if (tint && original) textures[slot] = original;
  }
}

type LegacyDraw = Cubism2InternalModel['coreModel']['drawParamWebGL'] & {
  textures: Record<number, WebGLTexture>;
  clipBufPre_clipContextMask?: unknown;
  _$Uo(slot: number, count: number, indices: Uint16Array, points: Float32Array, uv: Float32Array,
    alpha: number, blend: number, context: unknown): void;
};

// Cubism shares the compiled program across models, including the first uncolored draw.
export function prepareLive2dPaletteModel(internal: PaletteModel) {
  if (internal.bfxPalette) return;
  const state: ModelPalette = {};
  internal.bfxPalette = state;
  const draw = internal.draw;
  internal.draw = function (gl) {
    const fade = state.cache?.samples.size ? () => state.fade : undefined;
    drawWithPaletteShader(gl, () => draw.call(this, gl), fade);
  };
}

function bindPalette(sprite: Live2DModel, internal: Cubism2InternalModel | Cubism4InternalModel, state: ModelPalette) {
  let restoreMesh: () => void;
  if ('drawParamWebGL' in internal.coreModel) {
    const model = internal as Cubism2InternalModel;
    const drawer = model.coreModel.drawParamWebGL as LegacyDraw;
    const drawMesh = drawer._$Uo;
    drawer._$Uo = function (...args) {
      if (!state.cache || this.clipBufPre_clipContextMask) return drawMesh.apply(this, args);
      return drawPaletteMesh(state, this.textures, args[0], args[4], () => drawMesh.apply(this, args));
    };
    restoreMesh = () => { drawer._$Uo = drawMesh; };
  } else if ('renderer' in internal) {
    const model = internal as Cubism4InternalModel;
    const drawMesh = model.renderer.drawMesh;
    model.renderer.drawMesh = function (...args) {
      if (!state.cache || this.getClippingContextBufferForMask()) return drawMesh.apply(this, args);
      return drawPaletteMesh(state, this.getBindedTextures(), args[0], args[5], () => drawMesh.apply(this, args));
    };
    restoreMesh = () => { model.renderer.drawMesh = drawMesh; };
  } else {
    return;
  }
  // The SDK binds the first valid texture after updating its GL context, before advancing the model.
  const render = sprite._render;
  const bind = internal.bindTexture;
  let renderer: Renderer | undefined;
  internal.bindTexture = function (index, texture) {
    if (renderer) {
      const current = renderer;
      renderer = undefined;
      prepareAtlases(state, sprite, current, internal);
    }
    bind.call(this, index, texture);
  };
  sprite._render = function (current) {
    renderer = current;
    try {
      render.call(this, current);
    } finally {
      renderer = undefined;
    }
  };
  const dispose = () => {
    restoreMesh();
    internal.bindTexture = bind;
    sprite._render = render;
    sprite.off('destroy', dispose);
    state.dispose = undefined;
    destroyAtlases(state);
  };
  state.dispose = dispose;
  sprite.once('destroy', dispose);
}
