export type MembraneBoundaryType = 'fixed' | 'free' | 'infinite';
export type MembraneBoundaryShape = 'square' | 'circle';
export type SphereCouplingMode = 'bonded' | 'glue' | 'mallet' | 'force';

export interface GlueState {
  side: number;
  exists: Uint8Array;
  topHeights: Float64Array;
  bottomHeights: Float64Array;
  bottomVelocities: Float64Array;
  restThickness: number;
  stiffness: number;
  damping: number;
  tearThreshold: number;
}

export interface MembranePhysicsOptions {
  gridSize?: number;
  membraneSize?: number;
  waveSpeed?: number;
  damping?: number;
  boundaryType?: MembraneBoundaryType;
  boundaryShape?: MembraneBoundaryShape;
  boundaryStiffness?: number;
  boundaryAbsorption?: number;
}

export declare class MembranePhysics {
  gridSize: number;
  membraneSize: number;
  waveSpeed: number;
  damping: number;
  boundaryType: MembraneBoundaryType;
  boundaryShape: MembraneBoundaryShape;
  boundaryStiffness: number;
  boundaryAbsorption: number;
  frozen: boolean;
  heights: Float64Array[];
  velocities: Float64Array[];
  driven: Uint8Array[];

  constructor(options?: MembranePhysicsOptions);
  initializeArrays(): void;
  setFrozen(frozen: boolean): void;
  clearDriven(): void;
  static createGlueState(maxFootprintSide: number): GlueState;
  strikeMembrane(x: number, y: number, force?: number, radius?: number): void;
  applyForce(x: number, y: number, force: number): void;
  applySphereCoupling(opts: {
    gridX: number;
    gridY: number;
    radiusCells: number;
    displacement: number;
    velocity?: number;
    mode?: SphereCouplingMode;
    waveHeight?: number;
    glueState?: GlueState | null;
  }): GlueState | null;
  updatePhysics(): void;
  applyBoundaryConditions(newHeights: Float64Array[]): void;
  getHeightMap(): Float32Array;
  getHeightAt(gridX: number, gridY: number): number;
  reset(): void;
  setWaveSpeed(speed: number): void;
  setDamping(damping: number): void;
  setBoundaryType(type: MembraneBoundaryType): void;
  setBoundaryShape(shape: MembraneBoundaryShape): void;
  setGridSize(size: number): void;
}
