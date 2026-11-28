export const LIGHTING_STAGE_KEY = '__HERMES_LIGHTING';

const MAX_LIGHTS = 32;
const MAX_ACTIVE_EFFECTS = 16;
const SAVED_STATE_VERSION = 3;

interface LightingAnimation {
  mode: 'off' | 'once' | 'loop' | 'pingpong';
  duration?: number;
  loopTransition?: number;
  frames?: { at: number; lights: unknown[] }[];
}

interface LightingTransition {
  enabled?: boolean;
  duration?: number;
}

export interface LightingEffect {
  id: string;
  version?: number;
  enabled?: boolean;
  enter?: LightingTransition;
  exit?: LightingTransition;
  transition?: number;
  lights?: unknown[];
  animation?: LightingAnimation;
  [key: string]: unknown;
}

export interface LightingState {
  version: typeof SAVED_STATE_VERSION;
  effects: LightingEffect[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function normalizeEffectId(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 100) : '';
}

function validateAnimation(value: unknown) {
  if (value === undefined) return;
  if (!isObject(value) || !['off', 'once', 'loop', 'pingpong'].includes(value.mode as string)) {
    throw new Error('无效的灯光动画模式');
  }
  const { loopTransition } = value;
  if (loopTransition !== undefined && (
    typeof loopTransition !== 'number' || !Number.isFinite(loopTransition) || loopTransition < 0 || loopTransition > 3600000
  )) {
    throw new Error('灯光循环过渡时长应在 0 至 3600000 毫秒之间');
  }
  const frames = value.frames || [];
  if (!Array.isArray(frames) || frames.length > 64 || (value.mode !== 'off' && frames.length < 2)) {
    throw new Error('灯光动画需要 2 至 64 个关键帧');
  }
  let previous = -1;
  for (const frame of frames) {
    if (!isObject(frame) || typeof frame.at !== 'number' || !Number.isFinite(frame.at) || frame.at < 0 || frame.at > 1 || frame.at <= previous) {
      throw new Error('灯光关键帧的时间应在 0 至 1 之间并严格递增');
    }
    if (!Array.isArray(frame.lights) || frame.lights.length > MAX_LIGHTS) {
      throw new Error('每个关键帧最多支持 32 个光源');
    }
    previous = frame.at;
  }
}

export function parseLightingEffect(content: string): LightingEffect {
  let config: unknown = JSON.parse(content);
  if (typeof config === 'string') config = JSON.parse(config);
  if (!isObject(config) || config.version === SAVED_STATE_VERSION) {
    throw new Error('setLighting 需要一个灯光组 JSON 对象');
  }
  validateAnimation(config.animation);
  if (config.lights !== undefined && (!Array.isArray(config.lights) || config.lights.length > MAX_LIGHTS)) {
    throw new Error('每个灯光组最多支持 32 个光源');
  }
  return { ...config, id: normalizeEffectId(config.id) };
}

function readSavedEffects(value: unknown): unknown[] {
  if (typeof value === 'string' && value.startsWith('HLS1_')) {
    const hex = value.slice(5);
    const pairs = hex.match(/[a-f\d]{2}/gi);
    if (!pairs || hex.length > 16000 || pairs.length * 2 !== hex.length) {
      throw new Error('灯光存档编码无效');
    }
    const bytes = Uint8Array.from(pairs, (pair) => parseInt(pair, 16));
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } else if (typeof value === 'string' && value !== '') {
    value = JSON.parse(value);
  }
  if (typeof value === 'string' && value !== '') value = JSON.parse(value);
  if (value === undefined || value === null || value === '') return [];
  if (!isObject(value)) throw new Error('灯光存档无效');
  if (value.version !== SAVED_STATE_VERSION) return [{ ...value, id: '' }];
  if (!Array.isArray(value.effects)) throw new Error('灯光存档缺少灯光组');
  return value.effects;
}

export function mergeLightingEffect(saved: unknown, incoming: LightingEffect): LightingState {
  const effects: LightingEffect[] = [];
  const seen = new Set([incoming.id]);
  for (const effect of readSavedEffects(saved)) {
    if (!isObject(effect)) throw new Error('存档中的灯光组无效');
    validateAnimation(effect.animation);
    const id = normalizeEffectId(effect.id);
    if (effect.enabled === false || seen.has(id)) continue;
    if (effect.lights !== undefined && (!Array.isArray(effect.lights) || effect.lights.length > MAX_LIGHTS)) {
      throw new Error('存档中的灯光组超过 32 个光源');
    }
    effects.push(effect as LightingEffect);
    seen.add(id);
  }
  effects.push(incoming);
  if (effects.filter((effect) => effect.enabled !== false).length > MAX_ACTIVE_EFFECTS) {
    throw new Error('最多同时启用 16 个灯光组');
  }
  return { version: SAVED_STATE_VERSION, effects };
}

export function lightingDuration(config: LightingEffect): number {
  const enabled = config.enabled !== false;
  const phase = enabled ? config.enter : config.exit;
  const legacy = Number(config.transition);
  const fallback = enabled && Number.isFinite(legacy) ? Math.max(0, Math.min(600000, legacy)) : enabled ? 800 : 500;
  const explicit = phase && typeof phase === 'object' ? Number(phase.duration) : NaN;
  const fade = phase?.enabled === false ? 0 : Number.isFinite(explicit) ? Math.max(0, Math.min(600000, explicit)) : fallback;
  const animation = config.animation;
  const motion = enabled && animation?.mode === 'once' && (animation.frames?.length ?? 0) >= 2
    ? Math.max(100, Math.min(3600000, Number(animation.duration) || 6000))
    : 0;
  return fade + motion;
}
