import React, { useEffect, useRef } from 'react';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import type { RgbVec3 } from '../utils/colorExtractor';

const VERTEX_SHADER = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform float u_time;
uniform float u_bass;
uniform vec2 u_res;
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;

// Smooth 2D value noise for organic Liner fluid domain warping
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.02;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_res.x / max(1.0, u_res.y);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  float t = u_time * 0.16;
  float pulse = 1.0 + u_bass * 0.42;

  vec2 q = vec2(
    fbm(p * 1.4 + vec2(t, -t * 0.7)),
    fbm(p * 1.4 + vec2(-t * 0.8, t * 0.6))
  );

  vec2 r = vec2(
    fbm(p * 1.8 + 1.8 * q + vec2(1.7, 9.2) + 0.18 * t * pulse),
    fbm(p * 1.8 + 1.8 * q + vec2(8.3, 2.8) + 0.14 * t * pulse)
  );

  float f = fbm(p * 1.3 + 2.1 * r);

  vec3 col = mix(u_c0, u_c1, clamp(f * f * 2.2, 0.0, 1.0));
  col = mix(col, u_c2, clamp(length(q), 0.0, 1.0));
  col = mix(col, u_c3, clamp(r.x * 0.85, 0.0, 1.0));

  // Subtle bass-reactive radial bloom & dark vignette for crisp lyric contrast
  float radial = exp(-length(p) * (1.35 - u_bass * 0.28));
  col += (u_c0 * 0.25 + u_c2 * 0.22) * radial * (0.4 + u_bass * 0.95);

  float vig = smoothstep(1.35, 0.2, length(p));
  col *= mix(0.42, 0.92, vig);

  outColor = vec4(col, 1.0);
}
`;

export const WebGLFluidBackground: React.FC<{
  palette: [RgbVec3, RgbVec3, RgbVec3, RgbVec3];
}> = ({ palette }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetPaletteRef = useRef(palette);
  const currentPaletteRef = useRef<[RgbVec3, RgbVec3, RgbVec3, RgbVec3]>([
    [...palette[0]],
    [...palette[1]],
    [...palette[2]],
    [...palette[3]],
  ]);

  useEffect(() => {
    targetPaletteRef.current = palette;
  }, [palette]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (!gl) return;

    const compileShader = (type: number, src: string): WebGLShader | null => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const prog = gl.createProgram();
    const buf = gl.createBuffer();
    const dispose = () => {
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
    if (!vs || !fs || !prog || !buf) {
      dispose();
      return;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      dispose();
      return;
    }

    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const posLoc = gl.getAttribLocation(prog, 'a_pos');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uBass = gl.getUniformLocation(prog, 'u_bass');
    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uC0 = gl.getUniformLocation(prog, 'u_c0');
    const uC1 = gl.getUniformLocation(prog, 'u_c1');
    const uC2 = gl.getUniformLocation(prog, 'u_c2');
    const uC3 = gl.getUniformLocation(prog, 'u_c3');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    let rafId = 0;
    let nextDraw = 0;
    let smoothedBass = 0;
    const startMs = performance.now();
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');

    const resize = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const scale = Math.min(0.55, 960 / width, 540 / height);
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
    };
    resize();
    window.addEventListener('resize', resize);

    const render = (now: number) => {
      rafId = 0;
      if (document.hidden || motionPreference.matches || gl.isContextLost()) return;
      rafId = requestAnimationFrame(render);
      if (now < nextDraw) return;
      const frameInterval = 1000 / 30;
      nextDraw = nextDraw && now - nextDraw < frameInterval ? nextDraw + frameInterval : now + frameInterval;

      // Smoothly interpolate 4 dominant album colors
      const cur = currentPaletteRef.current;
      const tgt = targetPaletteRef.current;
      for (let c = 0; c < 4; c++) {
        for (let k = 0; k < 3; k++) {
          cur[c]![k]! += (tgt[c]![k]! - cur[c]![k]!) * 0.035;
        }
      }

      const rawBass = getGlobalAudioEngine()?.getBassEnergy() ?? 0;
      smoothedBass = smoothedBass * 0.82 + rawBass * 0.18;

      gl.uniform1f(uTime, (now - startMs) / 1000);
      gl.uniform1f(uBass, smoothedBass);
      gl.uniform3fv(uC0, cur[0]);
      gl.uniform3fv(uC1, cur[1]);
      gl.uniform3fv(uC2, cur[2]);
      gl.uniform3fv(uC3, cur[3]);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    const syncAnimation = () => {
      cancelAnimationFrame(rafId);
      rafId = 0;
      if (!document.hidden && !motionPreference.matches && !gl.isContextLost()) {
        nextDraw = 0;
        rafId = requestAnimationFrame(render);
      }
    };
    document.addEventListener('visibilitychange', syncAnimation);
    motionPreference.addEventListener('change', syncAnimation);
    syncAnimation();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', syncAnimation);
      motionPreference.removeEventListener('change', syncAnimation);
      dispose();
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 w-full h-full object-cover motion-reduce:hidden" />;
};
