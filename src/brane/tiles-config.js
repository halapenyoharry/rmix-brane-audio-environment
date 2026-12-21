export const TILES_CONFIG = {
  "tiles": [
    {
      "id": "tab-capture",
      "type": "toggle",
      "width": 60,
      "height": 60,
      "action": "captureTab",
      "color": "#00ffff",
      "icon": "🎵"
    },
    {
      "id": "mic-input",
      "type": "toggle",
      "width": 60,
      "height": 60,
      "action": "toggleMic",
      "color": "#ff0088",
      "icon": "🎤"
    },
    {
      "id": "demo-loops",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "playLoop",
      "color": "#ffff00",
      "icon": "▶"
    },
    {
      "id": "demo-sine",
      "type": "toggle",
      "width": 60,
      "height": 60,
      "action": "toggleDemo",
      "color": "#38bdf8",
      "icon": "∿"
    },
    {
      "id": "file-input",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "loadFile",
      "color": "#ff8800",
      "icon": "📁"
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
      "id": "grid-size",
      "type": "slider",
      "width": 142,
      "height": 84,
      "min": 20,
      "max": 150,
      "default": 150,
      "variable": "gridResolution",
      "color": "#aa44ff"
    },
    {
      "id": "ball-color",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "cycleBallColor",
      "color": "#ff3b5c",
      "icon": ""
    },
    {
      "id": "ball-opacity",
      "type": "slider",
      "width": 142,
      "height": 84,
      "min": 0.0,
      "max": 1.0,
      "default": 0.68,
      "variable": "ballOpacity",
      "color": "#f472b6"
    },
    {
      "id": "palette",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "cyclePalette",
      "color": "#ffffff",
      "icon": ""
    },
    {
      "id": "coupling",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "cycleCoupling",
      "color": "#00e5ff",
      "icon": "BND"
    },
    {
      "id": "boundary",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "cycleBoundary",
      "color": "#a78bfa",
      "icon": "FIX"
    },
    {
      "id": "freeze",
      "type": "toggle",
      "width": 60,
      "height": 60,
      "action": "toggleFreeze",
      "color": "#00aaff",
      "icon": "⏸"
    },
    {
      "id": "export-heightmap",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "exportHeightmap",
      "color": "#ffaa00",
      "icon": "📷"
    },
    {
      "id": "calm",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "calmMembrane",
      "color": "#34d399",
      "icon": "⎯"
    },
    {
      "id": "clear-all",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "clearAll",
      "color": "#ff5555",
      "icon": "×"
    },
    {
      "id": "wireframe",
      "type": "toggle",
      "width": 60,
      "height": 60,
      "action": "toggleWireframe",
      "color": "#00ffaa",
      "icon": "⬡"
    },
    {
      "id": "labels",
      "type": "toggle",
      "width": 60,
      "height": 60,
      "action": "toggleLabels",
      "color": "#cbd5e1",
      "icon": "LBL"
    },
    {
      "id": "fullscreen",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "toggleFullscreen",
      "color": "#ffffff",
      "icon": "⛶"
    },
    {
      "id": "mini-membrane",
      "type": "mini-membrane",
      "width": 116,
      "height": 116,
      "resizable": true
    },
    {
      "id": "place-center",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "placeCenterBall",
      "color": "#ff3b5c",
      "icon": "◉"
    },
    {
      "id": "place-corners",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "placeCornerBalls",
      "color": "#ff3b5c",
      "icon": "∷"
    },
    {
      "id": "camera-view",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "cycleCameraView",
      "color": "#a5f3fc",
      "icon": "◎"
    },
    {
      "id": "synth-pad",
      "type": "synth-pad",
      "width": 300,
      "height": 170,
      "color": "#f59e0b"
    },
    {
      "id": "take-record",
      "type": "toggle",
      "width": 60,
      "height": 60,
      "action": "toggleRecord",
      "color": "#ef4444",
      "icon": "●"
    },
    {
      "id": "take-replay",
      "type": "toggle",
      "width": 60,
      "height": 60,
      "action": "toggleReplay",
      "color": "#22d3ee",
      "icon": "↺"
    },
    {
      "id": "camera-move",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "cycleCameraMove",
      "color": "#fbbf24",
      "icon": "🎥"
    },
    {
      "id": "take-save",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "saveTake",
      "color": "#a3e635",
      "icon": "💾"
    },
    {
      "id": "take-load",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "loadTake",
      "color": "#a3e635",
      "icon": "📂"
    },
    {
      "id": "take-export",
      "type": "button",
      "width": 60,
      "height": 60,
      "action": "exportVideo",
      "color": "#f472b6",
      "icon": "🎬"
    },
    {
      "id": "keyboard",
      "type": "keyboard",
      "width": 320,
      "height": 100,
      "action": "toggleKeyboard",
      "color": "#00e5ff"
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
