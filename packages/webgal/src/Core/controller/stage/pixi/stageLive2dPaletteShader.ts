interface FadeUniforms {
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
    vec4 bfxSampleUV(vec2 uv) {
      vec4 color = texture2D(s_texture0, uv);
      if (bfxPreviousWeight > 0.0) {
        color = mix(color, texture2D(bfxPrevious, uv), bfxPreviousWeight);
      }
      return color;
    }
    void main()`);
}

export interface PaletteFadeSample {
  texture: WebGLTexture;
  weight: number;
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
        uniforms = previous && weight ? { previous, weight } : null;
        fadeUniforms.set(program, uniforms);
      }
      if (!uniforms) return drawElements.apply(this, args);
      const restoreUnit = textureUnit ?? this.getParameter(this.ACTIVE_TEXTURE);
      activeTexture.call(this, this.TEXTURE3);
      this.bindTexture(this.TEXTURE_2D, from.texture);
      activeTexture.call(this, restoreUnit);
      this.uniform1i(uniforms.previous, 3);
      this.uniform1f(uniforms.weight, from.weight);
      try {
        return drawElements.apply(this, args);
      } finally {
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
