import type { Container, DisplayObject } from 'pixi.js';
import type { CharacterWind, CharacterWindSampler } from 'webgal-lovelive-gltf-renderer';
import type { Live2DModel } from 'pixi-live2d-display-webgal';
import { stageStateManager } from '@/Core/Modules/stage/stageStateManager';
import type PixiStage from './PixiController';
import { bindLive2DWind, type Live2DWindBinding } from './stageWindLive2D';

export { installWindPhysicsLabels } from './stageWindLive2D';

const windKey = '__BFX_setWind';
export const windDefaults = {
  enabled: true, strength: 38, direction: 1, gust: 40, period: 4,
  hair: 100, lift: 0, cloth: 75, accessory: 65, flat: 22, target: '', fade: 750,
};
type Wind = typeof windDefaults;
export type WindSample = Wind & { phase: number; targetMix?: [string, number][] };
interface WindState {
  previous: Wind & { targetMix?: [string, number][] };
  to: Wind;
  start: number;
  phase: number;
  session?: number;
}
const numericKeys = ['strength', 'direction', 'gust', 'period', 'hair', 'lift', 'cloth', 'accessory', 'flat', 'fade'] as const;

function exportTime() {
  const value = (globalThis as typeof globalThis & { __exportCurrentSimulationMs?: number }).__exportCurrentSimulationMs;
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function motionTime() {
  return exportTime() ?? performance.now();
}

function windObject(input: unknown): Record<string, unknown> {
  const value = typeof input === 'string' ? JSON.parse(input) : input;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('需要 JSON 对象');
  return value;
}

export function readWind(input: unknown): Wind {
  const value = windObject(input);
  const out = { ...windDefaults, enabled: value.enabled !== false, target: String(value.target ?? '').trim() };
  for (const key of numericKeys) {
    if (key === 'direction') {
      out.direction = Number(value.direction) < 0 ? -1 : 1;
      continue;
    }
    const number = Number(value[key] ?? windDefaults[key]);
    const max = key === 'period' ? 180 : key === 'fade' ? 50000 : 1000;
    if (Number.isFinite(number)) out[key] = Math.max(key === 'period' ? .5 : 0, Math.min(max, number));
  }
  return out;
}

export function sampleWind(state: WindState, now: number): WindSample {
  const dt = Math.max(0, now - state.start);
  const u = state.to.fade ? Math.min(1, dt / state.to.fade) : 1;
  const mix = u * u * (3 - 2 * u);
  const out: WindSample = { ...state.to, phase: state.phase + dt / 1000 / state.to.period * 2 * Math.PI };
  for (const key of numericKeys) {
    out[key] = state.previous[key] + (out[key] - state.previous[key]) * mix;
  }

  const previous = state.previous;
  // Keep the outgoing targets in the fade, including an interrupted target handover.
  if (u < 1 && (previous.target !== out.target || previous.targetMix)) {
    const strengths = new Map<string, number>();
    for (const [ids, strength] of previous.targetMix ?? [[previous.target, previous.strength]]) {
      if (strength) strengths.set(ids, strength * (1 - mix));
    }
    strengths.set(out.target, (strengths.get(out.target) || 0) + state.to.strength * mix);
    out.targetMix = [...strengths];
  }
  return out;
}

export function windAmount(wind: WindSample, offset: number, strength = wind.strength) {
  return windAtPhase(wind, offset, strength, wind.phase);
}

function windAtPhase(wind: WindSample, offset: number, strength: number, phase: number) {
  const gust = wind.gust / 100;
  const wave = .57 * Math.sin(phase + offset) + .28 * Math.sin(.611 * phase + 1.9 * offset)
    + .15 * Math.sin(1.463 * phase - .7 * offset);
  const crest = .5 + .5 * wave;
  return wind.direction * strength / 100 * (1 / (1 + .7 * gust) + 1.45 * gust * crest * crest);
}

// Sample the free end of a garment. Its gust arrives later than the wind on hair.
export function clothWind(wind: WindSample, seed: number, strength: number, force: number, response: number) {
  const gust = wind.gust / 100;
  const mean = wind.direction * strength / 100 * (1 / (1 + .7 * gust) + .44 * gust);
  const delayed = windAtPhase(wind, seed, strength, wind.phase - .72);
  return wind.cloth / 100 * (mean + (force * .36 + delayed * .64 - mean) * response);
}

export function clothTipMotion(phase: number, response: number) {
  return .95 + response * (.16 * Math.sin(phase - 1.05) + .045 * Math.sin(phase * 1.67 - .8));
}

export function accessoryWind(wind: WindSample, phase: number, force: number) {
  return force * wind.accessory / 100 * (1 + .19 * Math.sin(phase + 2.2) + .07 * Math.sin(phase * 2.1 + 2.2));
}

export function windTargetStrength(wind: WindSample, key: string) {
  const includes = (ids: string) => !ids || ids.split(/[,，]/).some((id) => id.trim() === key);
  if (!wind.targetMix) return includes(wind.target) ? wind.strength : 0;
  let strength = 0;
  for (const [ids, value] of wind.targetMix) {
    if (includes(ids)) strength += value;
  }
  return strength;
}

export function windSeed(key: string) {
  let hash = 0;
  for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return (hash % 997) / 159;
}

function inMotion(state: WindState | undefined, now: number): state is WindState {
  return Boolean(state && (state.to.strength > 0 || now < state.start + state.to.fade));
}

function sway(sprite: Container, entry: FlatWind, angle: number) {
  const baseSkew = sprite.skew.x - entry.angle;
  const baseX = sprite.x - entry.dx;
  const baseY = sprite.y - entry.dy;
  const axis = sprite.rotation - baseSkew;
  const length = entry.foot * sprite.scale.y;
  entry.dx = (Math.sin(axis - angle) - Math.sin(axis)) * length;
  entry.dy = (Math.cos(axis) - Math.cos(axis - angle)) * length;
  entry.angle = angle;
  sprite.skew.x = baseSkew + angle;
  sprite.position.set(baseX + entry.dx, baseY + entry.dy);
}

type FlatWind = { key: string; foot: number; angle: number; dx: number; dy: number };

export class StageWind {
  private readonly flat = new Map<Container, FlatWind>();
  private readonly live2d = new WeakMap<Live2DModel, Live2DWindBinding>();
  private saved?: { raw: string; state: WindState };
  private draft?: { owner: unknown; state: WindState };

  public constructor(private readonly stage: PixiStage, layer: Container) {
    // Lift may extend outside the model's filter frame. Use the temporary frame only during rendering.
    const render = layer.render;
    layer.render = (renderer) => this.withLiftBounds(() => render.call(layer, renderer));
  }

  private state(withPreview = true) {
    if (withPreview && this.draft) return this.draft.state;
    const raw = stageStateManager.getCalculationStageState().GameVar[windKey];
    if (typeof raw !== 'string' || !raw) return undefined;
    if (this.saved?.raw !== raw) {
      const state = JSON.parse(raw) as WindState;
      state.to.lift ??= 0;
      state.previous.lift ??= 0;
      if (state.session !== performance.timeOrigin && exportTime() === undefined) {
        state.start = performance.now() - state.to.fade;
        state.previous = state.to;
      }
      this.saved = { raw, state };
    }
    return this.saved.state;
  }

  private transition(to: Wind, now: number): WindState {
    const prior = this.state(false);
    const previous = prior && sampleWind(prior, now);
    if (!to.enabled) to = { ...(prior?.to ?? to), enabled: false, strength: 0, fade: to.fade };
    return { previous: previous ?? { ...to, strength: 0 }, to, start: now, phase: previous?.phase || 0 };
  }

  public setWind(input: unknown, historical: boolean) {
    const value = windObject(input);
    const to = readWind(value);
    const offline = exportTime();
    const now = offline !== undefined && typeof value.__at === 'number' && Number.isFinite(value.__at)
      ? value.__at : offline ?? performance.now();
    const state = this.transition(to, now);
    if (historical && offline === undefined) state.start -= to.fade;
    stageStateManager.setStageVar({ key: windKey, value: JSON.stringify({ ...state, session: performance.timeOrigin }) });
    this.stage.requestLightingRender();
  }

  public set(owner: unknown, input: unknown, replay = false) {
    const now = motionTime();
    const state = this.transition(readWind(input), now);
    if (!replay) {
      state.previous = state.to;
      if (this.draft && this.draft.owner === owner) state.phase = sampleWind(this.draft.state, now).phase;
    }
    this.draft = { owner, state };
    this.stage.requestLightingRender();
  }

  public clear(owner: unknown) {
    return this.draft?.owner === owner && this.clearDraft();
  }

  public clearDraft() {
    const changed = Boolean(this.draft);
    this.draft = undefined;
    return changed;
  }

  public hasAnimation(now = motionTime()) {
    return inMotion(this.state(), now);
  }

  private sample(now = motionTime()) {
    const state = this.state();
    return inMotion(state, now) ? sampleWind(state, now) : undefined;
  }

  public bindCharacter(key: string, sprite: Container) {
    const offset = windSeed(key);
    const position = sprite.toGlobal(sprite.pivot);
    const result: CharacterWind = { rightX: 1, rightY: 0, upX: 0, upY: 1, hair: 0, cloth: 0, accessory: 0, lift: 0 };
    let state: WindState | undefined;
    let frameEnd = 0;
    let millisecondsPerSecond = 1000;
    const sample: CharacterWindSampler = remaining => {
      const now = frameEnd - remaining * millisecondsPerSecond;
      if (!inMotion(state, now)) return null;
      const wind = sampleWind(state, now);
      const strength = windTargetStrength(wind, key);
      if (!strength) return null;
      const force = windAmount(wind, offset, strength);
      const phase = wind.phase + offset;
      const response = wind.period / (wind.period + .72);
      result.hair = force / 100 * wind.hair;
      result.cloth = wind.cloth && clothWind(wind, offset, strength, force, response) * clothTipMotion(phase, response);
      result.accessory = wind.accessory && accessoryWind(wind, phase, force);
      result.lift = strength * wind.lift / 10000;
      return result;
    };
    return (delta: number, speed: number) => {
      state = this.state();
      if (!state) return undefined;
      frameEnd = motionTime();
      millisecondsPerSecond = speed > 0 ? 1000 / speed : 1000;
      if (!inMotion(state, frameEnd - (Math.max(0, delta) + 1 / 60) * millisecondsPerSecond)) return undefined;
      // Update ancestor and sprite transforms even on offline frames that skip the Pixi render.
      sprite.toGlobal(sprite.pivot, position);
      const { a, b, c, d } = sprite.worldTransform;
      const sign = Math.sign(a * d - b * c);
      if (!sign) return undefined;
      // Invert the linear Pixi transform and convert its downward Y axis to camera-up.
      const right = sign / Math.hypot(d, b), up = sign / Math.hypot(c, a);
      result.rightX = d * right;
      result.rightY = b * right;
      result.upX = c * up;
      result.upY = a * up;
      return sample;
    };
  }

  // Pose and wind share one pair of SDK hooks so draw-time changes unwind in reverse order.
  public live2dBinding(child: DisplayObject, key: string, enableWind: boolean, create = true) {
    const sprite = child as Live2DModel;
    if (!sprite.internalModel || sprite.destroyed) return;
    let binding = this.live2d.get(sprite);
    if (!binding && create) {
      binding = bindLive2DWind(sprite, key, () => enableWind ? this.sample() : undefined);
      if (binding) this.live2d.set(sprite, binding);
    }
    return binding;
  }

  public refresh(now = motionTime()) {
    const wind = this.sample(now);
    const figures = this.stage.figureObjects;
    if (wind) {
      for (const figure of figures) {
        const container = figure.pixiContainer;
        if (!container) continue;
        if (figure.sourceType === 'live2d' && figure.sourceExt === 'json') {
          for (const child of container.children) this.live2dBinding(child, figure.key, true);
          continue;
        }
        if ((figure.sourceType !== 'img' && figure.sourceType !== 'gif') || figure.sourceExt === 'json') continue;
        const strength = windTargetStrength(wind, figure.key);
        const sprite = container.children[0] as Container | undefined;
        if (!strength || !sprite || sprite.destroyed) continue;
        const angle = .023 * wind.flat / 100 * windAmount(wind, windSeed(figure.key), strength);
        let entry = this.flat.get(sprite);
        if (!entry) {
          if (!angle) continue;
          const bounds = sprite.getLocalBounds();
          if (!bounds.height) continue;
          entry = { key: figure.key, foot: bounds.y + bounds.height - sprite.pivot.y, angle: 0, dx: 0, dy: 0 };
          this.flat.set(sprite, entry);
        }
        sway(sprite, entry, angle);
      }
    }
    for (const [sprite, entry] of this.flat) {
      if (wind && !sprite.destroyed && sprite.parent && windTargetStrength(wind, entry.key)) continue;
      if (!sprite.destroyed) sway(sprite, entry, 0);
      this.flat.delete(sprite);
    }
  }

  private withLiftBounds(render: () => void) {
    const state = this.state();
    const now = motionTime();
    if (!(state?.to.lift || state?.previous.lift) || !inMotion(state, now)) return render();
    const wind = sampleWind(state, now);
    const changed: [Live2DModel, Live2DModel['overrideBounds']][] = [];
    function setBounds(sprite: Live2DModel, value: Live2DModel['overrideBounds']) {
      sprite.overrideBounds = value;
      for (let object: Container | null = sprite; object; object = object.parent) {
        // Pixi v6 caches computed bounds on each ancestor.
        const display = object as unknown as { _boundsID: number };
        display._boundsID++;
      }
    }
    try {
      for (const figure of this.stage.figureObjects) {
        const sprite = figure.pixiContainer?.children[0] as Live2DModel | undefined;
        const reach = sprite && this.live2d.get(sprite)?.liftReachPixels;
        if (!sprite || !reach) continue;
        const pad = reach * wind.lift * windTargetStrength(wind, figure.key) / 10000;
        if (!pad) continue;
        const base = sprite.overrideBounds;
        changed.push([sprite, base]);
        setBounds(sprite, {
          x0: base.x0 - (wind.direction < 0 ? pad : 0), x1: base.x1 + (wind.direction > 0 ? pad : 0),
          y0: base.y0 - pad, y1: base.y1,
        });
      }
      return render();
    } finally {
      for (const [sprite, base] of changed) setBounds(sprite, base);
    }
  }
}
