// 北风猫 WebGAL 1.2 BeifengRenderOptimizer.
import { GodrayFilter } from '@pixi/filter-godray';
import { AdjustmentFilter, AdvancedBloomFilter } from 'pixi-filters';
import { filters } from 'pixi.js';
import { BevelFilter } from '@/Core/controller/stage/pixi/shaders/BevelFilter';
import nativeCatalog from './renderOptimizerCatalog.json';

// Capture the original methods before any instance or prototype overrides.
const nativeApply = {
  adjustment: AdjustmentFilter.prototype.apply,
  bevel: BevelFilter.prototype.apply,
  godray: GodrayFilter.prototype.apply,
  bloom: AdvancedBloomFilter.prototype.apply,
  blur: filters.BlurFilter.prototype.apply,
  alpha: filters.AlphaFilter.prototype.apply,
};

let catalog = nativeCatalog;

const strip = (source) =>
  String(source || '')
    .replace(/^#define SHADER_NAME[^\n]*(?:\n|$)/gm, '')
    .trim();
const rect = (r) => (r ? [r.x, r.y, r.width, r.height] : null);
const properties = [
  'gamma',
  'saturation',
  'contrast',
  'brightness',
  'red',
  'green',
  'blue',
  'alpha',
  'rotation',
  'thickness',
  'softness',
  'angle',
  'parallel',
  'time',
  'center',
  'gain',
  'lacunarity',
  'bloomScale',
  'threshold',
  'blur',
  'blurX',
  'blurY',
  'quality',
  'kernelSize',
  'repeatEdgePixels',
  'pixelSize',
  'kernels',
  '_kernels',
  'strength',
  'passes',
  '_thickness',
  '_angle',
  '_softness',
];
function value(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean' || typeof v === 'string') return v;
  if (Array.isArray(v) || ArrayBuffer.isView(v))
    return Array.from(v, (entry) => (typeof entry === 'number' && Number.isFinite(entry) ? entry : null));
  if (v && typeof v.x === 'number' && typeof v.y === 'number') return [v.x, v.y];
  return undefined;
}
function radiusPlan(uniforms, inputSize, width, height) {
  let radius = Number(uniforms.uRimPixel) * 2.15;
  for (let i = 0; i < 8; i++)
    if (uniforms.uLightShape[i * 4 + 3] > 0.0001)
      radius = Math.max(radius, Math.max(3, uniforms.uLightShape[i * 4] * 0.7) * 1.85);
  const physical = radius * Math.max(width / inputSize[0], height / inputSize[1]) + 2;
  if (!Number.isFinite(physical) || physical <= 0) return null;
  const tile = physical <= 24 ? 8 : physical <= 48 ? 16 : physical <= 96 ? 32 : 0;
  if (!tile) return null;
  return {
    tile,
    dilation: Math.ceil(physical / tile),
    width: Math.ceil(width / tile),
    height: Math.ceil(height / tile),
    margin: [physical / width, physical / height],
  };
}
function optimizeFigureSource(source) {
  let result = strip(source);
  if (!result.includes('float haloAlpha') || !result.includes('vec4 pixel = texture2D(uBaseSampler,vTextureCoord);'))
    return null;
  result = result
    .replace(
      'varying vec2 vTextureCoord;',
      'varying vec2 vTextureCoord; uniform sampler2D uBftSupport; uniform vec2 uBftMargin;',
    )
    .replace(
      'void main() {',
      'void main() { if(texture2D(uBftSupport,vTextureCoord).r<0.5){gl_FragColor=vec4(0.0);return;}',
    );
  // Keep every native expression after the empty-support early rejection.
  // Both falloff reuse and opaque-interior loop elision changed NVIDIA output.
  return result;
}

function configure(input) {
  catalog = input;
}

export function install({ P, stage, app, ownsFigureFilter }) {
  const renderer = app?.renderer,
    system = renderer?.filter,
    gl = renderer?.gl;
  if (!system || !gl || !P?.RenderTexture || P.VERSION !== '6.5.10' || !catalog || catalog.pixiVersion !== P.VERSION)
    return null;
  if (renderer.__bftLosslessOptimizer) return renderer.__bftLosslessOptimizer;
  const oldApply = system.applyFilter,
    oldPop = system.pop,
    backgrounds = new Map(),
    masks = new Map(),
    shaders = new Map(),
    rejectedPrograms = new WeakSet(),
    admission = new WeakMap();
  const stats = {
    cacheHits: 0,
    cacheMisses: 0,
    invalidations: 0,
    maskedDraws: 0,
    maskPasses: 0,
    cacheBytes: 0,
    maskBytes: 0,
    fallbacks: 0,
    lastError: '',
  };
  let enabled = true,
    disposed = false,
    activeBackground = null,
    maskClock = 0;
  const maskBudget = 32 * 1024 * 1024;
  function attached(target) {
    for (let node = target; node; node = node.parent)
      if (node === app.stage || node === stage.mainStageContainer) return true;
    return false;
  }
  function inBackground(target) {
    for (let node = target; node; node = node.parent) if (node === stage.backgroundContainer) return true;
    return false;
  }
  function nativeObject(object, isRoot) {
    const sprite = Object.getPrototypeOf(object) === P.Sprite?.prototype;
    // Native WebGAL backgrounds use its transform/filter bookkeeping subclass
    // of Container. Admit that registered image/video root only when every
    // drawing/bounds method remains the native Container implementation.
    const registeredRoot =
      isRoot &&
      stage.backgroundObjects?.some(
        (row) => row.pixiContainer === object && ['img', 'gif', 'video'].includes(row.sourceType),
      );
    const container =
      Object.getPrototypeOf(object) === P.Container?.prototype || (registeredRoot && object instanceof P.Container);
    if (!sprite && !container) return false;
    const prototype = sprite ? P.Sprite.prototype : P.Container.prototype;
    for (const method of [
      'render',
      'renderAdvanced',
      '_render',
      '_renderWithCulling',
      'calculateBounds',
      '_calculateBounds',
      'calculateVertices',
      'calculateTrimmedVertices',
    ])
      if (object[method] !== prototype[method]) return false;
    return !sprite || object.pluginName === 'batch';
  }
  function snapshotFilter(filter, depth = 0) {
    const data = [
      filter.enabled,
      filter.padding,
      filter.resolution,
      filter.multisample,
      filter.autoFit,
      filter.state?.data,
    ];
    for (const name of properties) {
      const v = value(filter[name]);
      if (v !== undefined) data.push([name, v]);
    }
    for (const [name, v] of Object.entries(filter.uniforms || {})) {
      if (['uSampler', 'globals', 'filterGlobals'].includes(name)) continue;
      const dataValue = value(v);
      if (dataValue !== undefined) data.push([name, dataValue]);
    }
    if (depth < 2)
      for (const key of ['_extractFilter', '_blurFilter', 'blurXFilter', 'blurYFilter'])
        if (filter[key]) data.push([key, snapshotFilter(filter[key], depth + 1)]);
    return data;
  }
  function definition(filter) {
    const program = filter?.program;
    if (!program || typeof filter.apply !== 'function' || filter.apply !== Object.getPrototypeOf(filter)?.apply)
      return null;
    let known = admission.get(program);
    if (!known) {
      known =
        catalog.filters.find(
          (row) => row.vertex === strip(program.vertexSrc) && row.fragment === strip(program.fragmentSrc),
        ) || null;
      admission.set(program, known);
    }
    return known && filter.apply === nativeApply[known.kind] ? known : null;
  }
  function backgroundKey(state) {
    const filters = state?.filters;
    if (!filters?.length || state.multisample > 1) return null;
    let parent = state.target;
    while (parent && parent !== stage.backgroundContainer) parent = parent.parent;
    if (!parent || state.target === parent) return null;
    const known = filters.map(definition);
    if (
      known.some((row) => !row) ||
      known.at(-1).kind !== 'alpha' ||
      !known.some((row) => ['godray', 'bloom', 'blur', 'bevel'].includes(row.kind))
    )
      return null;
    const objects = [];
    let supported = true;
    function visit(object) {
      if (
        object.destroyed ||
        object.mask ||
        !nativeObject(object, object === state.target) ||
        (object !== state.target && (object.filters?.length || object.filterArea))
      ) {
        supported = false;
        return;
      }
      const t = object.texture,
        base = t?.baseTexture,
        source = base?.resource?.source,
        m = object.worldTransform;
      if (!object.children?.length && !t) {
        supported = false;
        return;
      }
      objects.push([
        object.visible,
        object.renderable,
        object.worldAlpha,
        object.tint,
        object.blendMode,
        m?.a,
        m?.b,
        m?.c,
        m?.d,
        m?.tx,
        m?.ty,
        object.anchor?.x,
        object.anchor?.y,
        object._width,
        object._height,
        object.roundPixels,
        object.pluginName,
        value(object.vertexData),
        value(object.vertexTrimmedData),
        value(object.uvs),
        value(object.indices),
        t?._updateID,
        base?.uid,
        base?._updateID,
        rect(t?.frame),
        rect(t?.trim),
        rect(t?.orig),
        t?.rotate,
        value(t?._uvs?.uvsFloat32),
        base?.scaleMode,
        base?.wrapMode,
        base?.alphaMode,
        base?.realWidth,
        base?.realHeight,
        base?.resolution,
        base?.format,
        base?.type,
        typeof source?.currentTime === 'number' ? source.currentTime : null,
      ]);
      for (const child of object.children || []) visit(child);
    }
    visit(state.target);
    if (!supported) return null;
    return JSON.stringify([
      rect(state.sourceFrame),
      rect(state.destinationFrame),
      state.resolution,
      objects,
      filters.map((filter) => snapshotFilter(filter)),
    ]);
  }
  function releaseBackground(entry) {
    if (entry.texture) {
      stats.cacheBytes -= entry.bytes;
      entry.texture.destroy(true);
      entry.texture = null;
    }
    entry.valid = false;
  }
  function releaseMask(entry) {
    entry.raw.destroy(true);
    entry.texture.destroy(true);
    entry.reduce.destroy();
    entry.dilate.destroy();
    stats.maskBytes -= entry.bytes;
  }
  function prune() {
    for (const [target, entry] of backgrounds)
      if (
        target.destroyed ||
        !inBackground(target) ||
        !target.filters?.some((filter) => ['godray', 'bloom', 'blur', 'bevel'].includes(definition(filter)?.kind))
      ) {
        releaseBackground(entry);
        backgrounds.delete(target);
      }
    for (const [target, entry] of masks)
      if (target.destroyed || !attached(target) || !target.filters?.some(ownsFigureFilter)) {
        releaseMask(entry);
        masks.delete(target);
      }
  }
  function cacheInput(entry, input) {
    const base = input.baseTexture,
      w = base.realWidth,
      h = base.realHeight,
      bytes = w * h * 4;
    if (
      base.type !== P.TYPES.UNSIGNED_BYTE ||
      base.format !== P.FORMATS.RGBA ||
      !input.framebuffer ||
      input.framebuffer.multisample > 1 ||
      bytes > 64 * 1024 * 1024
    )
      return false;
    if (
      entry.texture &&
      (entry.texture.baseTexture.realWidth !== w ||
        entry.texture.baseTexture.realHeight !== h ||
        entry.texture.resolution !== input.resolution)
    )
      releaseBackground(entry);
    if (!entry.texture) {
      while (stats.cacheBytes + bytes > 64 * 1024 * 1024) {
        const other = [...backgrounds.values()].find((row) => row !== entry && row.texture);
        if (!other) return false;
        releaseBackground(other);
      }
      entry.texture = P.RenderTexture.create({
        width: input.width,
        height: input.height,
        resolution: input.resolution,
        scaleMode: base.scaleMode,
      });
      entry.bytes = bytes;
      stats.cacheBytes += bytes;
    }
    entry.texture.filterFrame = input.filterFrame;
    renderer.framebuffer.bind(input.framebuffer);
    renderer.texture.bind(entry.texture, 0);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
    entry.valid = true;
    stats.cacheMisses++;
    return true;
  }
  const supportVertex =
    'attribute vec2 aVertexPosition; varying vec2 vTextureCoord; void main(){vTextureCoord=aVertexPosition;gl_Position=vec4(aVertexPosition*2.0-1.0,0.0,1.0);}';
  function support(input, target, u) {
    const base = input.baseTexture;
    if (base.type !== P.TYPES.UNSIGNED_BYTE || base.format !== P.FORMATS.RGBA) return null;
    const w = base.realWidth,
      h = base.realHeight,
      plan = radiusPlan(u, system.globalUniforms.uniforms.inputSize, w, h);
    if (!plan || w % plan.tile || h % plan.tile) return null;
    let entry = masks.get(target);
    if (entry && (entry.width !== w || entry.height !== h || entry.tile !== plan.tile)) {
      releaseMask(entry);
      masks.delete(target);
      entry = null;
    }
    if (!entry) {
      const bytes = plan.width * plan.height * 8;
      if (bytes > maskBudget) return null;
      while (stats.maskBytes + bytes > maskBudget) {
        let oldestTarget, oldest;
        for (const [candidate, row] of masks)
          if (!oldest || row.lastUsed < oldest.lastUsed) {
            oldestTarget = candidate;
            oldest = row;
          }
        if (!oldest) return null;
        releaseMask(oldest);
        masks.delete(oldestTarget);
      }
      const tile = plan.tile;
      const reduce = new P.Filter(
        supportVertex,
        `precision highp float; varying vec2 vTextureCoord; uniform sampler2D uSampler; uniform vec2 uSize; void main(){vec2 start=floor(gl_FragCoord.xy)*${tile}.0;float keep=0.0,full=1.0;for(int y=0;y<${tile};y++)for(int x=0;x<${tile};x++){vec2 uv=(start+vec2(float(x)+0.5,float(y)+0.5))/uSize;float a=texture2D(uSampler,uv).a;keep=max(keep,step(0.0000001,a));full=min(full,step(1.0,a));}gl_FragColor=vec4(keep,full,0.0,1.0);}`,
        { uSize: new Float32Array([w, h]) },
      );
      const dilate = new P.Filter(
        supportVertex,
        'precision highp float; varying vec2 vTextureCoord; uniform sampler2D uSampler; uniform vec2 uSize; uniform float uRadius; void main(){float keep=0.0,full=1.0;for(int y=-4;y<=4;y++)for(int x=-4;x<=4;x++){if(abs(float(x))<=uRadius&&abs(float(y))<=uRadius){vec2 uv=(gl_FragCoord.xy+vec2(float(x),float(y)))/uSize;vec2 s=texture2D(uSampler,uv).rg;keep=max(keep,s.r);full=min(full,s.g);}}gl_FragColor=vec4(keep,full,0.0,1.0);}',
        { uSize: new Float32Array([plan.width, plan.height]), uRadius: plan.dilation },
      );
      reduce.state.blend = false;
      dilate.state.blend = false;
      entry = {
        width: w,
        height: h,
        tile,
        reduce,
        dilate,
        raw: P.RenderTexture.create({ width: plan.width, height: plan.height, scaleMode: P.SCALE_MODES.NEAREST }),
        texture: P.RenderTexture.create({ width: plan.width, height: plan.height, scaleMode: P.SCALE_MODES.NEAREST }),
        bytes,
      };
      masks.set(target, entry);
      stats.maskBytes += entry.bytes;
    }
    entry.lastUsed = ++maskClock;
    entry.dilate.uniforms.uRadius = plan.dilation;
    oldApply.call(system, entry.reduce, input, entry.raw, P.CLEAR_MODES.CLEAR);
    oldApply.call(system, entry.dilate, entry.raw, entry.texture, P.CLEAR_MODES.CLEAR);
    stats.maskPasses += 2;
    return { texture: entry.texture, margin: plan.margin };
  }
  function optimizedApply(filter, input, output, clear) {
    const u = filter.uniforms;
    if (
      !ownsFigureFilter(filter) ||
      u.uFirstPass <= 0.5 ||
      u.uLastPass <= 0.5 ||
      u.uReceiverKind <= 0.5
    )
      return oldApply.apply(system, arguments);
    if (rejectedPrograms.has(filter.program)) return oldApply.apply(system, arguments);
    let optimized = shaders.get(filter.program);
    // Reject unsupported programs before allocating or drawing support masks.
    if (!optimized) {
      const fragment = optimizeFigureSource(filter.program.fragmentSrc);
      if (!fragment) {
        rejectedPrograms.add(filter.program);
        return oldApply.apply(system, arguments);
      }
      optimized = new P.Filter(strip(filter.program.vertexSrc), fragment, u);
      shaders.set(filter.program, optimized);
    }
    const prepared = support(input, system.activeState.target, u);
    if (!prepared) return oldApply.apply(system, arguments);
    u.uBftSupport = prepared.texture;
    if (!u.uBftMargin) u.uBftMargin = new Float32Array(2);
    u.uBftMargin.set(prepared.margin);
    optimized.state = filter.state;
    optimized.uniformGroup = filter.uniformGroup;
    stats.maskedDraws++;
    return oldApply.call(system, optimized, input, output, clear);
  }
  function pop() {
    if (disposed || !enabled) return oldPop.apply(this, arguments);
    prune();
    const state = this.defaultFilterStack.at(-1),
      key = backgroundKey(state),
      previous = activeBackground;
    if (key !== null) {
      let entry = backgrounds.get(state.target);
      if (!entry) {
        entry = { target: state.target, key, valid: false, last: state.filters.at(-1) };
        backgrounds.set(state.target, entry);
      } else if (entry.key !== key) {
        entry.key = key;
        entry.valid = false;
        stats.invalidations++;
      }
      entry.last = state.filters.at(-1);
      activeBackground = entry;
    } else activeBackground = null;
    try {
      return oldPop.apply(this, arguments);
    } finally {
      activeBackground = previous;
    }
  }
  function apply(filter, input, output, clear) {
    if (disposed || !enabled) return oldApply.apply(this, arguments);
    try {
      const entry = activeBackground;
      if (entry && system.activeState.target === entry.target) {
        if (filter === entry.last) {
          if (entry.valid && entry.texture) {
            entry.texture.filterFrame = input.filterFrame;
            stats.cacheHits++;
            return oldApply.call(this, filter, entry.texture, output, clear);
          }
          cacheInput(entry, input);
          return oldApply.apply(this, arguments);
        }
        if (entry.valid) return;
      }
      return optimizedApply.apply(null, arguments);
    } catch (error) {
      stats.lastError = String(error?.message || error);
      stats.fallbacks++;
      enabled = false;
      return oldApply.apply(this, arguments);
    }
  }
  const api = {
    stats,
    prune,
    setEnabled(on) {
      enabled = on === true;
      for (const entry of backgrounds.values()) entry.valid = false;
    },
    get enabled() {
      return enabled && !disposed;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (system.applyFilter === apply) system.applyFilter = oldApply;
      if (system.pop === pop) system.pop = oldPop;
      for (const entry of backgrounds.values()) releaseBackground(entry);
      for (const entry of masks.values()) releaseMask(entry);
      for (const filter of shaders.values()) filter.destroy();
      backgrounds.clear();
      masks.clear();
      shaders.clear();
      if (renderer.__bftLosslessOptimizer === api) delete renderer.__bftLosslessOptimizer;
    },
  };
  system.applyFilter = apply;
  system.pop = pop;
  renderer.__bftLosslessOptimizer = api;
  return api;
}

if (typeof window !== 'undefined') {
  window.BeifengRenderOptimizer = { configure, install, radiusPlan, optimizeFigureSource };
}
