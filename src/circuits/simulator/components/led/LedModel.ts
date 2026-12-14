
/**
 * LED Electrical & Thermal Model
 *
 * Stores the electrical characteristics and
 * thermal simulation parameters used by LedRuntime.
 */

export interface LedModel {
  // Electrical characteristics
  forwardVoltage: number;
  maxCurrentMa: number;

  // Thermal simulation thresholds (0 - 100)
  overheatThreshold: number;
  burnThreshold: number;

  // Simplified thermal simulation rates
  heatingRate: number;
  coolingRate: number;
}

/**
 * Default model for a typical red LED.
 *
 * Note:
 * These are simplified simulation values,
 * not a complete physical thermal model.
 */
export const DEFAULT_LED_MODEL: LedModel = {
  forwardVoltage: 2,
  maxCurrentMa: 20,

  overheatThreshold: 80,
  burnThreshold: 100,

  heatingRate: 0.08,
  coolingRate: 0.025,
};

/**
 * Validate LED model configuration.
 */
export function validateLedModel(
  model: LedModel,
): void {
  const positiveValues = [
    model.forwardVoltage,
    model.maxCurrentMa,
  ];

  if (
    positiveValues.some(
      (value) =>
        !Number.isFinite(value) || value <= 0,
    )
  ) {
    throw new Error(
      "LED forwardVoltage and maxCurrentMa must be greater than 0.",
    );
  }

  const thresholds = [
    model.overheatThreshold,
    model.burnThreshold,
  ];

  if (
    thresholds.some(
      (value) =>
        !Number.isFinite(value) ||
        value < 0 ||
        value > 100,
    )
  ) {
    throw new Error(
      "LED thermal thresholds must be between 0 and 100.",
    );
  }

  if (
    model.burnThreshold <=
    model.overheatThreshold
  ) {
    throw new Error(
      "LED burnThreshold must be greater than overheatThreshold.",
    );
  }

  const thermalRates = [
    model.heatingRate,
    model.coolingRate,
  ];

  if (
    thermalRates.some(
      (value) =>
        !Number.isFinite(value) || value < 0,
    )
  ) {
    throw new Error(
      "LED heatingRate and coolingRate must be non-negative finite numbers.",
    );
  }
}

/**
 * Calculate normalized LED brightness.
 *
 * Returns a value between 0 and 1.
 * This is a simplified visual model,
 * not a photometric calculation.
 */
export function calculateLedBrightness(
  currentMa: number,
  maxCurrentMa: number,
): number {
  if (
    !Number.isFinite(currentMa) ||
    !Number.isFinite(maxCurrentMa) ||
    currentMa <= 0 ||
    maxCurrentMa <= 0
  ) {
    return 0;
  }

  return Math.min(
    1,
    Math.max(0, currentMa / maxCurrentMa),
  );
}
