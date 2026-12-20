import type { Cubism4InternalModel } from 'pixi-live2d-display-webgal';

interface ParameterRange {
  id: string;
  min: number;
  max: number;
  def: number;
}

interface RetargetMetadata {
  version: number;
  rig: { params: ParameterRange[] };
}

interface MotionCurve {
  Target: string;
  Id: string;
  Segments: number[];
}

interface TaggedMotion {
  _BeifengCompat: RetargetMetadata;
  Meta: { Duration: number };
  Curves?: MotionCurve[];
}

const blendModes = ['Overwrite', 'Add', 'Multiply'] as const;
type Blend = (typeof blendModes)[number];

interface TaggedExpression {
  _BeifengCompat: RetargetMetadata;
  Parameters?: { Id: string; Value: number; Blend?: Blend | number }[];
}

interface ParameterPair {
  source: ParameterRange;
  target: ParameterRange;
}

function matchParameters(source: ParameterRange[], target: ParameterRange[], foreign: boolean) {
  const exact = new Map(target.map((parameter) => [parameter.id, parameter]));
  const folded = new Map<string, ParameterRange | null>();
  for (const parameter of target) {
    const key = parameter.id.toLowerCase();
    folded.set(key, folded.has(key) ? null : parameter);
  }

  const pairs = new Map<string, ParameterPair>();
  for (const parameter of source) {
    // Prepared assets use these IDs for rig-specific controls with no shared meaning.
    if (foreign && /^(?:param(?:eter)?[_-]?\d+|param_import_+\d+)$/i.test(parameter.id)) continue;
    const match = exact.get(parameter.id) ?? folded.get(parameter.id.toLowerCase());
    if (match && match.min < match.max) pairs.set(parameter.id, { source: parameter, target: match });
  }
  return pairs;
}

function mapValue(value: number, { source, target }: ParameterPair, blend: Blend = 'Overwrite') {
  if (blend === 'Multiply') return value;
  const absolute = blend === 'Add' ? source.def + value : value;
  const positive = absolute >= source.def;
  const sourceSpan = positive ? source.max - source.def : source.def - source.min;
  const targetSpan = positive ? target.max - target.def : target.def - target.min;
  const offset = sourceSpan > 1e-8 ? (absolute - source.def) * targetSpan / sourceSpan : 0;
  const result = target.def + offset;
  if (blend === 'Add') return result - target.def;
  return Math.max(target.min, Math.min(target.max, result));
}

function segmentCounts(s: number[]) {
  if (!Array.isArray(s) || s.length < 2 || !s.every(Number.isFinite)) throw new Error('Invalid motion curve');
  let segments = 0;
  let points = 1;
  for (let i = 2; i < s.length;) {
    const size = s[i] === 1 ? 7 : [0, 2, 3].includes(s[i]) ? 3 : 0;
    if (!size || i + size > s.length) throw new Error('Invalid motion segment');
    i += size;
    segments++;
    points += size === 7 ? 3 : 1;
  }
  return { segments, points };
}

function mapSegments(segments: number[], pair: ParameterPair) {
  const s = [...segments];
  s[1] = mapValue(s[1], pair);
  for (let i = 2; i < s.length;) {
    if (s[i] === 1) {
      for (const n of [2, 4, 6]) s[i + n] = mapValue(s[i + n], pair);
      i += 7;
    } else {
      s[i + 2] = mapValue(s[i + 2], pair);
      i += 3;
    }
  }
  return s;
}

function curveValues(s: number[]) {
  const values = [s[1]];
  for (let i = 2; i < s.length;) {
    if (s[i] === 1) {
      values.push(s[i + 2], s[i + 4], s[i + 6]);
      i += 7;
    } else {
      values.push(s[i + 2]);
      i += 3;
    }
  }
  return values;
}

function retargetMotion(motion: TaggedMotion, target: ParameterRange[], foreign = true) {
  const { _BeifengCompat, ...original } = motion;
  const pairs = matchParameters(_BeifengCompat.rig.params, target, foreign);
  const sources = new Map(_BeifengCompat.rig.params.map(p => [p.id, p]));
  const curves: MotionCurve[] = [];
  const mapped = new Set<string>();
  let active = 0, keptActive = 0, removed = 0;
  for (const curve of motion.Curves ?? []) {
    if (curve.Target !== 'Parameter') {
      removed++;
      continue;
    }
    const source = sources.get(curve.Id);
    const isActive = source && curveValues(curve.Segments).some(v => Math.abs(v - source.def) > 1e-6);
    if (isActive) active++;
    const pair = pairs.get(curve.Id);
    if (!pair) {
      removed++;
      continue;
    }
    if (mapped.has(pair.target.id)) continue;
    mapped.add(pair.target.id);
    if (isActive) keptActive++;
    curves.push({ ...curve, Id: pair.target.id, Segments: mapSegments(curve.Segments, pair) });
  }
  if (!keptActive) return null;
  for (const parameter of target) {
    if (!mapped.has(parameter.id) && /^(?:paramarm|hand[_lr]|paramshoulder)/i.test(parameter.id)) {
      curves.push({
        Target: 'Parameter', Id: parameter.id, Segments: [0, parameter.def, 0, motion.Meta.Duration, parameter.def],
      });
    }
  }
  const counts = curves.map(curve => segmentCounts(curve.Segments));
  const data = {
    ...original,
    Curves: curves,
    UserData: [],
    Meta: {
      ...original.Meta,
      CurveCount: curves.length,
      TotalSegmentCount: counts.reduce((total, count) => total + count.segments, 0),
      TotalPointCount: counts.reduce((total, count) => total + count.points, 0),
      UserDataCount: 0,
      TotalUserDataSize: 0,
    },
  };
  return { data, active, keptActive, removed, partial: keptActive < active };
}

function retargetExpression(expression: TaggedExpression, target: ParameterRange[], foreign = true) {
  const { _BeifengCompat, ...original } = expression;
  const normalized = (expression.Parameters ?? []).map(parameter => {
    const blend = typeof parameter.Blend === 'number' ? blendModes[parameter.Blend] : parameter.Blend || 'Add';
    if (!blendModes.includes(blend) || !Number.isFinite(parameter.Value)) {
      throw new Error('Invalid expression parameter: ' + parameter.Id);
    }
    return { ...parameter, Blend: blend };
  });
  const pairs = matchParameters(_BeifengCompat.rig.params, target, foreign);
  const parameters: typeof normalized = [];
  const mapped = new Set<string>();
  let active = 0, keptActive = 0, removed = 0;
  for (const parameter of normalized) {
    const isActive = Math.abs(parameter.Value - (parameter.Blend === 'Multiply' ? 1 : 0)) > 1e-6;
    if (isActive) active++;
    const pair = pairs.get(parameter.Id);
    if (!pair) {
      removed++;
      continue;
    }
    if (mapped.has(pair.target.id)) continue;
    mapped.add(pair.target.id);
    if (isActive) keptActive++;
    parameters.push({ ...parameter, Id: pair.target.id, Value: mapValue(parameter.Value, pair, parameter.Blend) });
  }
  if (!keptActive) return null;
  return { data: { ...original, Parameters: parameters }, active, keptActive, removed, partial: keptActive < active };
}

export function installLive2DRetarget(model: Cubism4InternalModel) {
  // Vary the ranges by target instance. A shared motion file can be loaded for several rigs.
  const target = () => {
    const { ids, minimumValues, maximumValues, defaultValues } = model.coreModel.getModel().parameters;
    return ids.map((id, index) => ({
      id, min: minimumValues[index], max: maximumValues[index], def: defaultValues[index],
    }));
  };
  const manager = model.motionManager;
  const createMotion = manager.createMotion;
  manager.createMotion = function (data, ...args) {
    const tagged = data as TaggedMotion;
    if (tagged?._BeifengCompat?.version !== 1) return createMotion.call(this, data, ...args);
    const result = retargetMotion(tagged, target());
    if (!result) throw new Error('该动作在当前模型上没有可用参数');
    return createMotion.call(this, result.data, ...args);
  };
  const expressions = manager.expressionManager;
  if (expressions) {
    const createExpression = expressions.createExpression;
    expressions.createExpression = function (data, ...args) {
      const tagged = data as TaggedExpression;
      if (tagged?._BeifengCompat?.version !== 1) return createExpression.call(this, data, ...args);
      const result = retargetExpression(tagged, target());
      if (!result) throw new Error('该表情在当前模型上没有可用参数');
      return createExpression.call(this, result.data, ...args);
    };
  }
}
