/**
 * Default actuator size-to-frequency and frequency-to-color mapping curves
 * from default-session.json so mounted panels never rely on relative fetch().
 */

export const DEFAULT_MAPPING_CURVES = {
  actuator_size_to_frequency: {
    curve: {
      exponent: -2,
      size_min_mm: 2,
      size_max_mm: 50,
      freq_min_hz: 20,
      freq_max_hz: 20000,
    },
  },
  frequency_to_color: {
    curve: {
      freq_min_hz: 20,
      freq_max_hz: 20000,
    },
  },
};

/**
 * @param {typeof DEFAULT_MAPPING_CURVES} [curves]
 */
export function createMappingCurveEngine(curves = DEFAULT_MAPPING_CURVES) {
  return {
    /**
     * @param {number} sizeMm
     * @returns {number}
     */
    sizeToFrequency(sizeMm) {
      const entry = curves?.actuator_size_to_frequency;
      if (!entry) return 1000;
      const c = entry.curve;
      const ratio = sizeMm / c.size_max_mm;
      const freq = c.freq_max_hz * Math.pow(ratio, c.exponent);
      return Math.max(c.freq_min_hz, Math.min(c.freq_max_hz, freq));
    },

    /**
     * @param {number} freqHz
     * @returns {number}
     */
    frequencyToColor(freqHz) {
      const entry = curves?.frequency_to_color;
      if (!entry) return 200;
      const c = entry.curve;
      const logRatio = Math.log10(freqHz) / Math.log10(c.freq_max_hz);
      const hue = 240 - logRatio * 240;
      return Math.max(0, Math.min(360, hue));
    },
  };
}
