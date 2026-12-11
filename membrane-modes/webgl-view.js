/**
 * Layer 3: Bufferless WebGL2 Full View (220 × 176 field).
 *
 * Uses zero WebGL extensions and zero geometry vertex buffers:
 * - Field uploaded to a 220 × 176 R32F texture with NEAREST filtering and
 *   sampled via texelFetch in the vertex shader (safe on iOS/WebKit without
 *   OES_texture_float_linear).
 * - Grid vertices synthesized from gl_VertexID and gl_InstanceID via
 *   gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * W, H - 1).
 * - Shares the exact 256 × 1 RGBA8 colour LUT with the 2D thumbnail view.
 */

import { FULL_WIDTH, FULL_HEIGHT } from './field-evaluator.js';
import { buildColourLut, computeCameraMatrix } from './colour-map.js';

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

uniform sampler2D uField;
uniform mat4 uMvp;
uniform float uReliefScale;
uniform ivec2 uGridSize;

out float vHeight;
out vec3 vNormal;
out vec2 vUv;

float fetchH(int x, int y) {
  int cx = clamp(x, 0, uGridSize.x - 1);
  int cy = clamp(y, 0, uGridSize.y - 1);
  return texelFetch(uField, ivec2(cx, cy), 0).r;
}

void main() {
  int ix = gl_VertexID >> 1;
  int iy = gl_InstanceID + (gl_VertexID & 1);

  float u = float(ix) / float(uGridSize.x - 1);
  float v = float(iy) / float(uGridSize.y - 1);

  // World coordinates on 1.0 × 0.8 (5:4) rectangle; iy=0 maps to top (+0.4)
  float wx = (u - 0.5) * 1.0;
  float wy = (0.5 - v) * 0.8;

  float h = fetchH(ix, iy);
  float wz = h * uReliefScale;
  vHeight = h;
  vUv = vec2(u, v);

  if (uReliefScale > 0.0001) {
    float dx = 2.0 / float(uGridSize.x - 1);
    float dy = 1.6 / float(uGridSize.y - 1);
    float dhx = (fetchH(ix + 1, iy) - fetchH(ix - 1, iy)) * uReliefScale;
    float dhy = (fetchH(ix, iy - 1) - fetchH(ix, iy + 1)) * uReliefScale;
    vNormal = normalize(vec3(-dhx / dx, -dhy / dy, 1.0));
  } else {
    vNormal = vec3(0.0, 0.0, 1.0);
  }

  gl_Position = uMvp * vec4(wx, wy, wz, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

uniform sampler2D uPalette;
uniform float uSigned;
uniform float uShadeMix;
uniform float uWireframe;

in float vHeight;
in vec3 vNormal;
in vec2 vUv;
out vec4 fragColor;

void main() {
  if (uWireframe > 0.5) {
    vec3 bg = vec3(17.0, 19.0, 21.0) / 255.0;      // spoken-ipod --ipod-bg #111315
    vec3 ink = vec3(229.0, 231.0, 235.0) / 255.0;  // spoken-ipod --ipod-rule #e5e7eb
    vec3 amber = vec3(245.0, 158.0, 11.0) / 255.0; // spoken-ipod --ipod-accent #f59e0b

    float mag = uSigned > 0.5 ? clamp(abs(vHeight), 0.0, 1.0) : clamp(vHeight, 0.0, 1.0);

    // Anti-aliased Chladni elevation contour lines via screen-space derivatives
    float levels = mag * 6.0;
    float cDist = abs(fract(levels - 0.5) - 0.5) / max(fwidth(levels), 1e-4);
    float contour = smoothstep(0.03, 0.08, mag) * (1.0 - smoothstep(0.55, 1.45, cDist));

    // Anti-aliased 25 x 20 3D wireframe lattice emerging smoothly as tilt increases
    vec2 grid = vUv * vec2(25.0, 20.0);
    vec2 gDist = abs(fract(grid - 0.5) - 0.5) / max(fwidth(grid), vec2(1e-4));
    float latticeLine = 1.0 - smoothstep(0.45, 1.35, min(gDist.x, gDist.y));
    float lattice = latticeLine * uShadeMix * (0.20 + 0.72 * smoothstep(0.03, 0.40, mag));

    float lineAlpha = clamp(max(contour, lattice), 0.0, 1.0);
    vec3 lineCol = mix(ink, amber, smoothstep(0.52, 0.88, mag));
    fragColor = vec4(mix(bg, lineCol, lineAlpha), 1.0);
    return;
  }

  float t = uSigned > 0.5 ? clamp((vHeight + 1.0) * 0.5, 0.0, 1.0) : clamp(vHeight, 0.0, 1.0);
  vec3 base = texture(uPalette, vec2(t, 0.5)).rgb;

  if (uShadeMix > 0.001) {
    vec3 lightDir = normalize(vec3(-0.35, 0.45, 0.82));
    float diff = max(dot(normalize(vNormal), lightDir), 0.0);
    float lit = 0.72 + 0.36 * diff;
    base *= mix(1.0, lit, uShadeMix);
  }

  fragColor = vec4(base, 1.0);
}
`;

/**
 * @typedef {object} WebglView
 * @property {(normField: Float32Array | null, opts: { scheme: 'spectral' | 'amber' | 'wireframe', signed: boolean, tiltDeg: number, azimuthDeg: number }) => void} render
 * @property {() => void} dispose
 */

/**
 * @param {WebGL2RenderingContext} gl
 * @param {number} type
 * @param {string} source
 * @returns {WebGLShader}
 */
function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to allocate WebGL2 shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'unknown shader error';
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile error: ${log}`);
  }
  return shader;
}

/**
 * Create a bufferless WebGL2 membrane view.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {{ gridWidth?: number, gridHeight?: number }} [options]
 * @returns {WebglView}
 */
export function createWebglView(canvas, options = {}) {
  const gridWidth = Math.max(2, Math.floor(options.gridWidth ?? FULL_WIDTH));
  const gridHeight = Math.max(2, Math.floor(options.gridHeight ?? FULL_HEIGHT));

  const rawGl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: true,
    depth: true,
    stencil: false,
    powerPreference: 'low-power',
    preserveDrawingBuffer: true,
  });
  if (!rawGl) {
    throw new Error('WebGL2 context unavailable for membrane full view');
  }
  const gl = rawGl;

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('Failed to create WebGL2 program');
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || 'unknown link error';
    gl.deleteProgram(program);
    throw new Error(`WebGL2 program link error: ${log}`);
  }

  const locField = gl.getUniformLocation(program, 'uField');
  const locPalette = gl.getUniformLocation(program, 'uPalette');
  const locMvp = gl.getUniformLocation(program, 'uMvp');
  const locRelief = gl.getUniformLocation(program, 'uReliefScale');
  const locGridSize = gl.getUniformLocation(program, 'uGridSize');
  const locSigned = gl.getUniformLocation(program, 'uSigned');
  const locShadeMix = gl.getUniformLocation(program, 'uShadeMix');
  const locWireframe = gl.getUniformLocation(program, 'uWireframe');

  const vao = gl.createVertexArray();
  const fieldTex = gl.createTexture();
  const paletteTex = gl.createTexture();

  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  // Initialize 220 × 176 R32F texture with NEAREST filtering (core WebGL2, zero extensions)
  const zeroField = new Float32Array(gridWidth * gridHeight);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, fieldTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R32F,
    gridWidth,
    gridHeight,
    0,
    gl.RED,
    gl.FLOAT,
    zeroField,
  );

  // Initialize 256 × 1 RGBA8 palette texture
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, paletteTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  let currentPaletteKey = '';
  let disposed = false;

  /**
   * @param {'spectral' | 'amber' | 'wireframe'} scheme
   * @param {boolean} signed
   */
  function syncPalette(scheme, signed) {
    const key = `${scheme}:${signed ? '1' : '0'}`;
    if (key === currentPaletteKey) return;
    currentPaletteKey = key;
    const lut = buildColourLut(scheme, signed);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, paletteTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
  }

  function syncCanvasSize() {
    const dpr =
      typeof window !== 'undefined' && window.devicePixelRatio > 0
        ? Math.min(2, window.devicePixelRatio)
        : 1;
    const targetW =
      canvas.clientWidth > 0 ? Math.round(canvas.clientWidth * dpr) : canvas.width || gridWidth;
    const targetH =
      canvas.clientHeight > 0 ? Math.round(canvas.clientHeight * dpr) : canvas.height || gridHeight;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
  }

  /**
   * Render the membrane surface. Pass normField === null to re-render existing GPU field
   * with updated camera tilt or colour palette at zero matrix/upload cost.
   *
   * @param {Float32Array | null} normField
   * @param {{ scheme: 'spectral' | 'amber' | 'wireframe', signed: boolean, tiltDeg: number, azimuthDeg: number }} opts
   */
  function render(normField, opts) {
    if (disposed || !gl) return;
    syncCanvasSize();
    syncPalette(opts.scheme, opts.signed);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fieldTex);
    if (normField && normField.length >= gridWidth * gridHeight) {
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        gridWidth,
        gridHeight,
        gl.RED,
        gl.FLOAT,
        normField,
      );
    }

    const aspect = canvas.height > 0 ? canvas.width / canvas.height : gridWidth / gridHeight;
    const cam = computeCameraMatrix({
      tiltDeg: opts.tiltDeg,
      azimuthDeg: opts.azimuthDeg,
      aspect,
    });

    gl.viewport(0, 0, canvas.width, canvas.height);
    if (opts.scheme === 'amber' || opts.scheme === 'wireframe') {
      gl.clearColor(17 / 255, 19 / 255, 21 / 255, 1.0);
    } else {
      gl.clearColor(10 / 255, 14 / 255, 39 / 255, 1.0);
    }
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.useProgram(program);
    gl.uniform1i(locField, 0);
    gl.uniform1i(locPalette, 1);
    gl.uniformMatrix4fv(locMvp, false, cam.mvp);
    gl.uniform1f(locRelief, cam.reliefScale);
    gl.uniform2i(locGridSize, gridWidth, gridHeight);
    gl.uniform1f(locSigned, opts.signed ? 1.0 : 0.0);
    gl.uniform1f(locShadeMix, cam.isFlat ? 0.0 : Math.sin((opts.tiltDeg * Math.PI) / 180));
    gl.uniform1f(locWireframe, opts.scheme === 'wireframe' ? 1.0 : 0.0);

    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * gridWidth, gridHeight - 1);
    gl.bindVertexArray(null);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (!gl) return;
    if (fieldTex) gl.deleteTexture(fieldTex);
    if (paletteTex) gl.deleteTexture(paletteTex);
    if (vao) gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
  }

  return {
    render,
    dispose,
  };
}
