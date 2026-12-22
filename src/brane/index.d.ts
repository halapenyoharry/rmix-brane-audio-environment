import type { MembraneBoundaryType, MembranePhysics, SphereCouplingMode } from './physics.js';

export type BranePaletteId = 'spectrum' | 'bw' | 'updown' | 'heat' | 'ice' | 'viridis';
export type BraneBallColorId = 'ruby' | 'amber' | 'cyan' | 'violet' | 'emerald' | 'pearl' | 'obsidian' | 'auto';
export type BraneCameraViewId = 'front' | 'top' | 'horizon' | 'corner' | 'side';
export type BraneCameraMoveId = 'free' | 'orbit' | 'rise' | 'push' | 'drift' | 'spiral';
export type BraneSynthWave = 'sawtooth' | 'square' | 'triangle' | 'sine';
export type BraneControlValue = number | string | boolean;

export interface BraneChoiceOption {
  value: string;
  label: string;
}

export type BraneControlDescriptor =
  | {
      id: string;
      address: string;
      label: string;
      group: string;
      type: 'range';
      min: number;
      max: number;
      step: number;
      default: number;
      unit?: string;
    }
  | {
      id: string;
      address: string;
      label: string;
      group: string;
      type: 'choice';
      default: string;
      options: BraneChoiceOption[];
    }
  | {
      id: string;
      address: string;
      label: string;
      group: string;
      type: 'toggle';
      default: boolean;
    }
  | {
      id: string;
      address: string;
      label: string;
      group: string;
      type: 'trigger';
    };

export interface BraneTileGroup {
  id: string;
  label: string;
  anchor: string;
  touching: string[];
  companions: string[];
}

export interface BraneActuatorSpec {
  id?: number;
  x: number;
  y: number;
  channel?: 'mono' | 'left' | 'right';
}

export interface BraneControlValues {
  actuatorGain?: number;
  waveSpeed?: number;
  damping?: number;
  wireframe?: boolean;
  gridResolution?: number;
  palette?: BranePaletteId;
  coupling?: SphereCouplingMode;
  boundary?: MembraneBoundaryType;
  ballOpacity?: number;
  ballColor?: BraneBallColorId;
  frozen?: boolean;
  cameraView?: BraneCameraViewId;
  cameraMove?: BraneCameraMoveId;
  demoMode?: boolean;
  'synth.wave'?: BraneSynthWave;
  'synth.note'?: number;
  'synth.cutoff'?: number;
  'synth.resonance'?: number;
  'synth.attack'?: number;
  'synth.decay'?: number;
  'synth.sustain'?: number;
  'synth.release'?: number;
  recording?: boolean;
  replaying?: boolean;
  labelsVisible?: boolean;
  controlsVisible?: boolean;
  actuators?: BraneActuatorSpec[];
  [key: string]: unknown;
}

export interface BraneControlChangeEvent {
  id: string;
  address: string;
  value: BraneControlValue;
}

export interface BraneMountOptions {
  /** Shared host Web Audio context (never closed on dispose). */
  audioContext?: AudioContext;
  /** Host Web Audio node driving the brane's stereo analysers (disconnected safely via targeted disconnect on dispose). */
  input?: AudioNode | null;
  /** Initial control and actuator values. */
  params?: BraneControlValues;
  /** Show or hide the in-canvas floating tile chrome at mount (defaults to true). */
  showControls?: boolean;
  /** Base OSC address prefix for emitted control events and oscAddressSpace() (defaults to '/brane'). */
  oscPrefix?: string;
  /** Fired whenever an interactive UI control changes inside the brane. */
  onControlChange?: (event: BraneControlChangeEvent) => void;
  /** Target for keyboard shortcuts (defaults to the mounted root element; standalone host passes window). */
  keyboardTarget?: EventTarget;
}

/**
 * Mounted brane instance handle.
 * Note: collector AudioNode outputs are intentionally omitted for now while
 * membrane physics stay locked to visual/actuation parity.
 */
export interface BraneHandle {
  readonly controls: ReadonlyArray<BraneControlDescriptor>;
  readonly groups: ReadonlyArray<BraneTileGroup>;
  oscAddressSpace(prefix?: string): BraneControlDescriptor[];
  set(idOrOscAddress: string, value: unknown): void;
  set(values: BraneControlValues): void;
  get(idOrOscAddress: string): BraneControlValue | undefined;
  getValues(): BraneControlValues & { actuators: BraneActuatorSpec[] };
  getParams(): BraneControlValues & { actuators: BraneActuatorSpec[] };
  trigger(idOrOscAddress: string, ...args: unknown[]): unknown;
  setInput(input: AudioNode | null): AudioNode | null;
  setRunning(running: boolean): void;
  isRunning(): boolean;
  resize(width?: number, height?: number): void;
  dispose(): void;
  readonly debug: {
    physics: MembranePhysics;
    params: Record<string, number>;
    actions: Record<string, (...args: any[]) => any>;
    [key: string]: any;
  };
}

export declare const BRANE_CONTROLS: ReadonlyArray<BraneControlDescriptor>;
export declare const BRANE_TILE_GROUPS: ReadonlyArray<BraneTileGroup>;
export declare function mount(element: HTMLElement, options?: BraneMountOptions): BraneHandle;
