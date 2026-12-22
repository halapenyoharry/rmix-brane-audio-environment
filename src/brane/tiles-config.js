import { BRANE_TILE_GROUPS } from './controls.js';

export const TILES_CONFIG = {
  "groups": BRANE_TILE_GROUPS,
  "tiles": [
    {
      "id": "mini-membrane",
      "type": "mini-membrane",
      "width": 104,
      "height": 104,
      "resizable": true
    },
    {
      "id": "ball-opacity",
      "type": "slider",
      "width": 104,
      "height": 46,
      "min": 0.0,
      "max": 1.0,
      "default": 0.68,
      "variable": "ballOpacity",
      "color": "#ff3b5c"
    },
    {
      "id": "ball-color",
      "type": "button",
      "width": 36,
      "height": 36,
      "action": "cycleBallColor",
      "color": "#ff3b5c",
      "icon": "ball-swatch"
    },
    {
      "id": "place-corners",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "placeCornerBalls",
      "color": "#ff3b5c",
      "icon": "ball-corners"
    },
    {
      "id": "place-center",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "placeCenterBall",
      "color": "#ff3b5c",
      "icon": "ball-center"
    },
    {
      "id": "remove-balls",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "clearActuators",
      "color": "#ff3b5c",
      "icon": "ball-remove"
    },
    {
      "id": "wireframe",
      "type": "toggle",
      "width": 46,
      "height": 46,
      "action": "toggleWireframe",
      "color": "#00ffaa",
      "icon": "hexagon"
    },
    {
      "id": "grid-size",
      "type": "slider",
      "width": 82,
      "height": 46,
      "min": 20,
      "max": 150,
      "default": 150,
      "variable": "gridResolution",
      "color": "#aa44ff"
    },
    {
      "id": "palette",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "cyclePalette",
      "color": "#38bdf8",
      "icon": "palette-swatch"
    },
    {
      "id": "coupling",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "cycleCoupling",
      "color": "#00e5ff",
      "icon": "coupling-diagram"
    },
    {
      "id": "boundary",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "cycleBoundary",
      "color": "#a78bfa",
      "icon": "boundary-diagram"
    },
    {
      "id": "gain",
      "type": "slider",
      "width": 142,
      "height": 84,
      "min": 0.0,
      "max": 30.0,
      "default": 15.0,
      "variable": "actuatorGain",
      "color": "#44ff44"
    },
    {
      "id": "wave-speed",
      "type": "slider",
      "width": 142,
      "height": 84,
      "min": 0.001,
      "max": 0.45,
      "default": 0.193,
      "curve": 3.0,
      "variable": "waveSpeed",
      "color": "#4444ff"
    },
    {
      "id": "damping",
      "type": "slider",
      "width": 142,
      "height": 84,
      "min": 0,
      "max": 0.05,
      "default": 0.02217,
      "curve": 3.5,
      "variable": "damping",
      "color": "#ff4444"
    },
    {
      "id": "keyboard",
      "type": "keyboard",
      "width": 300,
      "height": 96,
      "action": "toggleKeyboard",
      "color": "#00e5ff"
    },
    {
      "id": "synth-pad",
      "type": "synth-pad",
      "width": 292,
      "height": 166,
      "color": "#f59e0b"
    },
    {
      "id": "tab-capture",
      "type": "toggle",
      "width": 46,
      "height": 46,
      "action": "captureTab",
      "color": "#00ffff",
      "icon": "cast"
    },
    {
      "id": "file-input",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "loadFile",
      "color": "#ff8800",
      "icon": "folder-open"
    },
    {
      "id": "mic-input",
      "type": "toggle",
      "width": 46,
      "height": 46,
      "action": "toggleMic",
      "color": "#ff0088",
      "icon": "mic"
    },
    {
      "id": "demo-sine",
      "type": "toggle",
      "width": 46,
      "height": 46,
      "action": "toggleDemo",
      "color": "#38bdf8",
      "icon": "sine"
    },
    {
      "id": "demo-loops",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "playLoop",
      "color": "#ffff00",
      "icon": "play"
    },
    {
      "id": "clear-all",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "clearAll",
      "color": "#ff5555",
      "icon": "x"
    },
    {
      "id": "camera-view",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "cycleCameraView",
      "color": "#a5f3fc",
      "icon": "scan-eye"
    },
    {
      "id": "calm",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "calmMembrane",
      "color": "#34d399",
      "icon": "minus"
    },
    {
      "id": "freeze",
      "type": "toggle",
      "width": 46,
      "height": 46,
      "action": "toggleFreeze",
      "color": "#00aaff",
      "icon": "pause"
    },
    {
      "id": "camera-move",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "cycleCameraMove",
      "color": "#fbbf24",
      "icon": "video"
    },
    {
      "id": "export-heightmap",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "exportHeightmap",
      "color": "#ffaa00",
      "icon": "camera"
    },
    {
      "id": "take-save",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "saveTake",
      "color": "#a3e635",
      "icon": "save"
    },
    {
      "id": "take-load",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "loadTake",
      "color": "#a3e635",
      "icon": "folder-up"
    },
    {
      "id": "take-record",
      "type": "toggle",
      "width": 46,
      "height": 46,
      "action": "toggleRecord",
      "color": "#ef4444",
      "icon": "record-dot"
    },
    {
      "id": "take-replay",
      "type": "toggle",
      "width": 46,
      "height": 46,
      "action": "toggleReplay",
      "color": "#22d3ee",
      "icon": "rotate-ccw"
    },
    {
      "id": "take-export",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "exportVideo",
      "color": "#f472b6",
      "icon": "clapperboard"
    },
    {
      "id": "labels",
      "type": "toggle",
      "width": 46,
      "height": 46,
      "action": "toggleLabels",
      "color": "#cbd5e1",
      "icon": "tag"
    },
    {
      "id": "fullscreen",
      "type": "button",
      "width": 46,
      "height": 46,
      "action": "toggleFullscreen",
      "color": "#ffffff",
      "icon": "maximize"
    },
    {
      "id": "hide-tools",
      "type": "toggle",
      "width": 34,
      "height": 34,
      "action": "toggleToolsHidden",
      "color": "#94a3b8",
      "icon": "eye"
    }
  ],
  "actuatorProperties": {
    "size": {
      "min": 1.0,
      "max": 5.0,
      "default": 2.0
    },
    "height": {
      "min": 0.0,
      "max": 20.0,
      "default": 2.0
    },
    "transparency": {
      "min": 0.3,
      "max": 1.0,
      "default": 0.7
    }
  },
  "membraneGradient": {
    "range": [
      -10,
      10
    ],
    "colorScale": "interpolateSpectral"
  }
};
