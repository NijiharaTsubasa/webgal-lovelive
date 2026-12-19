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

function matchParameters(source: ParameterRange[], target: ParameterRange[]) {
  const exact = new Map(target.map((parameter) => [parameter.id, parameter]));
  const folded = new Map<string, ParameterRange | null>();
  for (const parameter of target) {
    const key = parameter.id.toLowerCase();
    folded.set(key, folded.has(key) ? null : parameter);
  }

  const pairs = new Map<string, ParameterPair>();
  for (const parameter of source) {
    // Prepared assets use these IDs for rig-specific controls with no shared meaning.
    if (/^(?:param(?:eter)?[_-]?\d+|param_import_+\d+)$/i.test(parameter.id)) continue;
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

function curveLayout(segments: number[]) {
  const valueIndices = [1];
  let segmentCount = 0;
  for (let i = 2; i < segments.length;) {
    switch (segments[i]) {
      case 1:
        valueIndices.push(i + 2, i + 4, i + 6);
        i += 7;
        break;
      case 0:
      case 2:
      case 3:
        valueIndices.push(i + 2);
        i += 3;
        break;
      default:
        throw new Error('Invalid motion segment');
    }
    if (i > segments.length) throw new Error('Incomplete motion segment');
    segmentCount++;
  }
  return { valueIndices, segmentCount };
}

// 北风猫 prepared Cubism assets retarget parameter curves before the SDK parses them.
function retargetMotion(motion: TaggedMotion, target: ParameterRange[]) {
  const { _BeifengCompat, ...original } = motion;
  const pairs = matchParameters(_BeifengCompat.rig.params, target);
  const curves: MotionCurve[] = [];
  const mapped = new Set<string>();
  let keptActive = false;
  let segmentCount = 0;
  let pointCount = 0;
  for (const curve of motion.Curves ?? []) {
    if (curve.Target !== 'Parameter') continue;
    const pair = pairs.get(curve.Id);
    if (!pair || mapped.has(pair.target.id)) continue;
    const segments = [...curve.Segments];
    const layout = curveLayout(segments);
    for (const index of layout.valueIndices) {
      keptActive ||= Math.abs(segments[index] - pair.source.def) > 1e-6;
      segments[index] = mapValue(segments[index], pair);
    }
    mapped.add(pair.target.id);
    curves.push({ ...curve, Id: pair.target.id, Segments: segments });
    segmentCount += layout.segmentCount;
    pointCount += layout.valueIndices.length;
  }

  if (!keptActive) throw new Error('该动作在当前模型上没有可用参数');
  for (const parameter of target) {
    if (!mapped.has(parameter.id) && /^(?:paramarm|hand[_lr]|paramshoulder)/i.test(parameter.id)) {
      curves.push({
        Target: 'Parameter', Id: parameter.id, Segments: [0, parameter.def, 0, motion.Meta.Duration, parameter.def],
      });
      segmentCount++;
      pointCount += 2;
    }
  }
  if (curves.some(curve => curve.Segments.length < 2 || !curve.Segments.every(Number.isFinite))) {
    throw new Error('Invalid motion curve');
  }
  return {
    ...original,
    Curves: curves,
    UserData: [],
    Meta: {
      ...original.Meta,
      CurveCount: curves.length,
      TotalSegmentCount: segmentCount,
      TotalPointCount: pointCount,
      UserDataCount: 0,
      TotalUserDataSize: 0,
    },
  };
}

function retargetExpression(expression: TaggedExpression, target: ParameterRange[]) {
  const { _BeifengCompat, ...original } = expression;
  const pairs = matchParameters(_BeifengCompat.rig.params, target);
  const parameters: { Id: string; Value: number; Blend: Blend }[] = [];
  const mapped = new Set<string>();
  let keptActive = false;
  for (const parameter of expression.Parameters ?? []) {
    const blend = typeof parameter.Blend === 'number' ? blendModes[parameter.Blend] : parameter.Blend || 'Add';
    if (!blendModes.includes(blend) || !Number.isFinite(parameter.Value)) {
      throw new Error('Invalid expression parameter: ' + parameter.Id);
    }
    const pair = pairs.get(parameter.Id);
    if (!pair || mapped.has(pair.target.id)) continue;
    keptActive ||= Math.abs(parameter.Value - (blend === 'Multiply' ? 1 : 0)) > 1e-6;
    mapped.add(pair.target.id);
    parameters.push({ ...parameter, Id: pair.target.id, Blend: blend, Value: mapValue(parameter.Value, pair, blend) });
  }
  if (!keptActive) throw new Error('该表情在当前模型上没有可用参数');
  return { ...original, Parameters: parameters };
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
    return createMotion.call(this, tagged?._BeifengCompat?.version === 1 ? retargetMotion(tagged, target()) : data, ...args);
  };
  const expressions = manager.expressionManager;
  if (expressions) {
    const createExpression = expressions.createExpression;
    expressions.createExpression = function (data, ...args) {
      const tagged = data as TaggedExpression;
      const result = tagged?._BeifengCompat?.version === 1 ? retargetExpression(tagged, target()) : data;
      return createExpression.call(this, result, ...args);
    };
  }
}
