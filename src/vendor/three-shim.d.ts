export const REVISION: string;
export const DoubleSide: number;
export const LinearSRGBColorSpace: string | undefined;
export const MOUSE: { readonly ROTATE: number; readonly DOLLY: number; readonly PAN: number; readonly LEFT: number; readonly MIDDLE: number; readonly RIGHT: number };
export const TOUCH: { readonly ROTATE: number; readonly PAN: number; readonly DOLLY_PAN: number; readonly DOLLY_ROTATE: number };

export class Color {
  r: number;
  g: number;
  b: number;
  constructor(color?: Color | string | number);
  setHex(hex: number): this;
  setHSL(h: number, s: number, l: number): this;
  copy(color: Color): this;
  clone(): Color;
  getHexString(): string;
}

export class Vector2 {
  x: number;
  y: number;
  constructor(x?: number, y?: number);
  set(x: number, y: number): this;
  copy(v: Vector2): this;
  subVectors(a: Vector2, b: Vector2): this;
  multiplyScalar(s: number): this;
}

export class Vector3 {
  x: number;
  y: number;
  z: number;
  constructor(x?: number, y?: number, z?: number);
  set(x: number, y: number, z: number): this;
  copy(v: Vector3): this;
  clone(): Vector3;
  add(v: Vector3): this;
  sub(v: Vector3): this;
  addScaledVector(v: Vector3, s: number): this;
  multiplyScalar(s: number): this;
  applyQuaternion(q: Quaternion): this;
  setFromSpherical(s: Spherical): this;
  setFromMatrixColumn(m: Matrix4, index: number): this;
  crossVectors(a: Vector3, b: Vector3): this;
  length(): number;
  distanceTo(v: Vector3): number;
  distanceToSquared(v: Vector3): number;
}

export class Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
  constructor(x?: number, y?: number, z?: number, w?: number);
  setFromUnitVectors(vFrom: Vector3, vTo: Vector3): this;
  clone(): Quaternion;
  copy(q: Quaternion): this;
  invert(): this;
  dot(v: Quaternion): number;
}

export class Spherical {
  radius: number;
  phi: number;
  theta: number;
  constructor(radius?: number, phi?: number, theta?: number);
  setFromVector3(v: Vector3): this;
  makeSafe(): this;
}

export class Matrix4 {
  elements: number[];
}

export class Object3D {
  position: Vector3;
  rotation: { x: number; y: number; z: number };
  quaternion: Quaternion;
  up: Vector3;
  matrix: Matrix4;
  children: Object3D[];
  isMesh?: boolean;
  lookAt(x: number | Vector3, y?: number, z?: number): void;
  add(...object: Object3D[]): this;
  remove(...object: Object3D[]): this;
  updateMatrixWorld(force?: boolean): void;
}

export class Scene extends Object3D {
  background: Color | null;
  constructor();
}

export class Camera extends Object3D {
  zoom: number;
  isPerspectiveCamera?: boolean;
  isOrthographicCamera?: boolean;
  updateProjectionMatrix(): void;
}

export class PerspectiveCamera extends Camera {
  fov: number;
  aspect: number;
  near: number;
  far: number;
  readonly isPerspectiveCamera: true;
  constructor(fov?: number, aspect?: number, near?: number, far?: number);
}

export class AmbientLight extends Object3D {
  constructor(color?: number | string | Color, intensity?: number);
}

export class DirectionalLight extends Object3D {
  constructor(color?: number | string | Color, intensity?: number);
}

export interface BufferAttributeLike {
  array: Float32Array;
  needsUpdate: boolean;
}

export class BufferGeometry {
  type: string;
  attributes: Record<string, BufferAttributeLike>;
  computeVertexNormals(): void;
  dispose(): void;
}

export class PlaneGeometry extends BufferGeometry {
  constructor(width?: number, height?: number, widthSegments?: number, heightSegments?: number);
}

export class SphereGeometry extends BufferGeometry {
  constructor(radius?: number, widthSegments?: number, heightSegments?: number);
}

export class Material {
  transparent: boolean;
  opacity: number;
  visible: boolean;
  wireframe?: boolean;
  depthWrite: boolean;
  depthTest: boolean;
  dispose(): void;
}

export class ShaderMaterial extends Material {
  uniforms: Record<string, { value: any }>;
  wireframe: boolean;
  constructor(parameters?: {
    uniforms?: Record<string, { value: any }>;
    vertexShader?: string;
    fragmentShader?: string;
    transparent?: boolean;
    side?: number;
    wireframe?: boolean;
    depthWrite?: boolean;
    depthTest?: boolean;
  });
}

export class MeshPhongMaterial extends Material {
  color: Color;
  emissive: Color;
  emissiveIntensity: number;
  shininess: number;
  constructor(parameters?: {
    color?: Color | number | string;
    emissive?: Color | number | string;
    emissiveIntensity?: number;
    shininess?: number;
    transparent?: boolean;
    depthWrite?: boolean;
    opacity?: number;
  });
}

export class MeshBasicMaterial extends Material {
  color: Color;
  wireframe: boolean;
  constructor(parameters?: {
    color?: Color | number | string;
    wireframe?: boolean;
    transparent?: boolean;
    opacity?: number;
  });
}

export class Mesh<G extends BufferGeometry = BufferGeometry, M extends Material = Material> extends Object3D {
  geometry: G;
  material: M;
  readonly isMesh: true;
  constructor(geometry?: G, material?: M);
}

export interface Intersection {
  distance: number;
  point: Vector3;
  object: Object3D;
}

export class Raycaster {
  constructor();
  setFromCamera(coords: { x: number; y: number }, camera: Camera): void;
  intersectObject(object: Object3D, recursive?: boolean): Intersection[];
}

export class WebGLRenderer {
  domElement: HTMLCanvasElement;
  outputColorSpace?: string;
  constructor(parameters?: { antialias?: boolean; alpha?: boolean; canvas?: HTMLCanvasElement });
  setPixelRatio(value: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  render(scene: Object3D, camera: Camera): void;
  dispose(): void;
  forceContextLoss(): void;
  getContext(): WebGLRenderingContext | WebGL2RenderingContext | null;
}
