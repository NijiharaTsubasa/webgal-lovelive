import type { Cubism2InternalModel, Cubism4InternalModel } from 'pixi-live2d-display-webgal';
import type { PaletteMesh } from './stageLive2dPaletteMeshes';

interface GradientUniforms {
  flow: WebGLUniformLocation | null;
  axis: WebGLUniformLocation | null;
  stops: WebGLUniformLocation | null;
}

interface Gradient {
  stops: Float32Array;
  x: number;
  y: number;
  region: Set<number> | null;
  band?: [number, number];
  rightBand?: [number, number];
}

export function fixedGradient(value: string | null, region: Set<number> | null): Gradient | undefined {
  if (!value?.startsWith('grad,')) return;
  const [, ...args] = value.split('@')[0].split(',');
  const angle = (args[0][0] === '#' ? 180 : Number(args.shift())) * Math.PI / 180;
  return {
    x: Math.sin(angle), y: -Math.cos(angle), region,
    stops: new Float32Array(args.flatMap(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255))),
  };
}

export interface GradientSample {
  inner: Cubism2InternalModel | Cubism4InternalModel;
  meshes: PaletteMesh[];
  mesh: PaletteMesh;
  current?: Gradient;
  previous?: Gradient;
}

// 北风 1.2 fixed gradient. Project the selected vertices into the current draw viewport.
// The two eyes use separate bands. A selected hair region can include eyebrows.
function bindGradient(gl: WebGLRenderingContext, uniform: GradientUniforms, sample: GradientSample, dye?: Gradient) {
  if (!dye) {
    gl.uniform3f(uniform.flow, 0, 0, 0);
    return;
  }
  const { mesh, inner, meshes } = sample;
  const mat = inner.drawingMatrix;
  const x = dye.x, y = dye.y * (mat.d < 0 ? -1 : 1);
  const band = mesh.right ? 'rightBand' : 'band';
  if (!dye[band]) {
    const m = inner.coreModel, view = inner.viewport, w = view[2] * .5, h = view[3] * .5;
    const a = x * w * mat.a + y * h * mat.b;
    const b = (x * w * mat.c + y * h * mat.d) * ('getModelContext' in m ? 1 : -1);
    let lo = Infinity, hi = -Infinity;
    const channel = mesh.kind === 'brow' ? 'hair' : mesh.kind;
    for (const q of meshes) {
      if (dye.region ? !dye.region.has(q.i) || q.kind === 'iris' : q.kind !== channel || q.right !== mesh.right) continue;
      const v = 'getModelContext' in m ? m.getTransformedPoints(q.i) : m.getDrawableVertices(q.i);
      for (let i = 0; i < v.length; i += 2) {
        const t = a * v[i] + b * v[i + 1];
        lo = Math.min(lo, t);
        hi = Math.max(hi, t);
      }
    }
    dye[band] = [x * (view[0] + (1 + mat.tx) * w) + y * (view[1] + (1 + mat.ty) * h) + lo, 1 / Math.max(1, hi - lo)];
  }
  const [start, scale] = dye[band]!;
  gl.uniform3f(uniform.flow, start, mesh.kind === 'brow' ? .55 : 1, scale);
  gl.uniform3f(uniform.axis, x, y, dye.stops.length / 3 - 1);
  gl.uniform3fv(uniform.stops, dye.stops);
}

interface FadeUniforms {
  current: GradientUniforms;
  from: GradientUniforms;
  previous: WebGLUniformLocation;
  weight: WebGLUniformLocation;
}

const fadeUniforms = new WeakMap<WebGLProgram, FadeUniforms | null>();

// Sample and mix the two atlas colors before the stock shader applies opacity
// and clipping. Mask generation keeps its original alpha-only sample.
function fadeFragment(source: string): string {
  const sample = /texture2D\(s_texture0\s*,\s*v_texCoord\)\s*\*\s*u_baseColor/g;
  if (!sample.test(source)) return source;
  return source.replace(sample, 'bfxSampleUV(v_texCoord) * u_baseColor').replace('void main()', `
    uniform sampler2D bfxPrevious;
    uniform float bfxPreviousWeight;
    uniform vec3 bfxFlow,bfxAxis,bfxStops[5],bfxPrevFlow,bfxPrevAxis,bfxPrevStops[5];
    vec4 bfxDye(vec4 c,vec3 flow,vec3 axis,vec3 stops[5]){
      if(flow.y>0.0&&c.a>0.001){
        vec3 base=clamp(c.rgb/c.a,0.0,1.0);float l=dot(base,vec3(.26,.62,.12));
        vec3 tint;float shine=0.0;
        if(axis.z>0.0){
          float k=clamp((dot(gl_FragCoord.xy,axis.xy)-flow.x)*flow.z,0.0,1.0)*axis.z;
          tint=stops[0];for(int i=1;i<5;i++)tint=mix(tint,stops[i],clamp(k-float(i-1),0.0,1.0));
        }
        vec3 silk=mix(2.0*l*tint,1.0-2.0*(1.0-l)*(1.0-tint),step(.5,l));
        c.rgb=mix(base,mix(silk,vec3(1.0),shine*4.0*l*(1.0-l)),flow.y)*c.a;
      }
      return c;
    }
    vec4 bfxSampleUV(vec2 uv){
      vec4 sample0=texture2D(s_texture0,uv);
      vec4 c=bfxDye(sample0,bfxFlow,bfxAxis,bfxStops);
      if(bfxPreviousWeight>0.0)c=mix(c,bfxDye(texture2D(bfxPrevious,uv),bfxPrevFlow,bfxPrevAxis,bfxPrevStops),bfxPreviousWeight);
      return c;
    }
    void main()`);
}

export interface PaletteFadeSample {
  texture: WebGLTexture;
  weight: number;
  gradient: GradientSample;
}

// The installed Cubism package owns shader compilation and draw submission.
// Scope the adapter to its synchronous draw and restore the GL entry points.
export function drawWithPaletteShader(
  gl: WebGLRenderingContext,
  draw: () => void,
  fade?: () => PaletteFadeSample | undefined,
) {
  const { shaderSource, useProgram, activeTexture, drawElements } = gl;
  gl.shaderSource = function (shader, source) {
    shaderSource.call(this, shader, fadeFragment(source));
  };
  if (fade) {
    let program: WebGLProgram | null = null;
    let textureUnit: number | undefined;
    gl.useProgram = function (next) {
      useProgram.call(this, next);
      program = next;
    };
    gl.activeTexture = function (next) {
      activeTexture.call(this, next);
      textureUnit = next;
    };
    gl.drawElements = function (...args) {
      const from = fade();
      if (!from || !program) return drawElements.apply(this, args);
      let uniforms = fadeUniforms.get(program);
      if (uniforms === undefined) {
        const previous = this.getUniformLocation(program, 'bfxPrevious');
        const weight = this.getUniformLocation(program, 'bfxPreviousWeight');
        const target = program;
        const locate = (prefix: string) => ({
          flow: this.getUniformLocation(target, prefix + 'Flow'),
          axis: this.getUniformLocation(target, prefix + 'Axis'),
          stops: this.getUniformLocation(target, prefix + 'Stops[0]'),
        });
        uniforms = previous && weight ? { previous, weight, current: locate('bfx'), from: locate('bfxPrev') } : null;
        fadeUniforms.set(program, uniforms);
      }
      if (!uniforms) return drawElements.apply(this, args);
      if (from.gradient.current) bindGradient(this, uniforms.current, from.gradient, from.gradient.current);
      if (from.weight) bindGradient(this, uniforms.from, from.gradient, from.gradient.previous);
      const restoreUnit = textureUnit ?? this.getParameter(this.ACTIVE_TEXTURE);
      activeTexture.call(this, this.TEXTURE3);
      this.bindTexture(this.TEXTURE_2D, from.texture);
      activeTexture.call(this, restoreUnit);
      this.uniform1i(uniforms.previous, 3);
      this.uniform1f(uniforms.weight, from.weight);
      try {
        return drawElements.apply(this, args);
      } finally {
        if (from.gradient.current) this.uniform3f(uniforms.current.flow, 0, 0, 0);
        this.uniform1f(uniforms.weight, 0);
      }
    };
  }
  try {
    draw();
  } finally {
    gl.shaderSource = shaderSource;
    if (fade) {
      gl.useProgram = useProgram;
      gl.activeTexture = activeTexture;
      gl.drawElements = drawElements;
    }
  }
}
