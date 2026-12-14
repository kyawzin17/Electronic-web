
import type { PinLevel } from "../../types/simulator.types";

import {
  DEFAULT_LED_MODEL,
  calculateLedBrightness,
  validateLedModel,
  type LedModel,
} from "./LedModel";

import {
  createInitialLedState,
  type LedState,
} from "./LedState";

export interface LedRuntimeConfig {
  id: string;
  anodePinId?: string;
  cathodePinId?: string;
  color?: string;
  model?: Partial<LedModel>;
}

export interface LedRuntimeInput {
  anodeLevel: PinLevel;
  cathodeLevel: PinLevel;

  currentMa?: number;

  deltaTimeMs?: number;
  voltageDrop?: number;
  brightness?: number;
  externallyPowered?: boolean;
  status?: string;
}

export class LedRuntime {
  private readonly config: LedRuntimeConfig;

  private readonly model: LedModel;

  private state: LedState;

  constructor(config: LedRuntimeConfig) {
    this.config = config;

    this.model = {
      ...DEFAULT_LED_MODEL,
      ...config.model,
    };

    validateLedModel(this.model);

    this.state = createInitialLedState(
      config.id,
      config.color,
    );
  }

 
update(input: LedRuntimeInput): void {
  // 1. LED burned ဖြစ်ပြီးသားဆိုရင် ဆက်မတွက်တော့ဘူး
  if (this.state.status === "burned") {
    this.state.isOn = false;
    this.state.brightness = 0;
    return;
  }

  // 2. LED ရဲ့ Anode / Cathode ကိုစစ်မယ်
  const forwardBiased =
    input.anodeLevel === 1 &&
    input.cathodeLevel === 0;

  // 3. Current ရှိမရှိစစ်မယ်
  const hasCurrent =
    typeof input.currentMa === "number" &&
    Number.isFinite(input.currentMa);

  const currentMa = Math.max(
    0,
    hasCurrent ? input.currentMa! : 0,
  );

  // 4. Simulation အချိန်သတ်မှတ်မယ်
  const deltaTimeMs = Math.max(
    0,
    input.deltaTimeMs ?? 16,
  );

  this.state.currentMa = currentMa;

  // 5. Current ကျော်ရင် Temperature တိုးမယ်
  if (
    hasCurrent &&
    currentMa > this.model.maxCurrentMa
  ) {
    const overloadRatio =
      currentMa / this.model.maxCurrentMa - 1;

    this.state.temperature +=
      overloadRatio *
      this.model.heatingRate *
      deltaTimeMs;
  } else {
    // Current ပုံမှန်ဆို Temperature လျော့မယ်
    this.state.temperature -=
      this.model.coolingRate *
      deltaTimeMs;
  }

  // 6. Temperature ကို 0 - 100 အတွင်းထားမယ်
  this.state.temperature = Math.max(
    0,
    Math.min(100, this.state.temperature),
  );

  // 7. Temperature အလိုက် LED Status သတ်မှတ်မယ်
  if (
    this.state.temperature >=
    this.model.burnThreshold
  ) {
    this.state.status = "burned";
  } else if (
    this.state.temperature >=
    this.model.overheatThreshold
  ) {
    this.state.status = "overheated";
  } else {
    this.state.status = "normal";
  }

  // 8. Burned ဖြစ်ရင် LED ပိတ်မယ်
  if (this.state.status === "burned") {
    this.state.isOn = false;
    this.state.brightness = 0;
    this.state.status = "burned";
    return;
  }

  // 9. LED လင်းနေခြင်း ရှိမရှိစစ်မယ်
  const isPowered =
    forwardBiased ||
    input.externallyPowered === true;

  this.state.isOn =
    isPowered &&
    (!hasCurrent || currentMa > 0);

  // 10. Brightness တွက်မယ်
  if (!this.state.isOn) {
    this.state.brightness = 0;
  } else if (this.state.status === "overheated") {
    this.state.brightness = 0.3;
  } else if (hasCurrent) {
    this.state.brightness =
      calculateLedBrightness(
        currentMa,
        this.model.maxCurrentMa,
      );
  } else {
    this.state.brightness = 1;
  }
}


  getState(): LedState {
    return { ...this.state };
  }

  reset(): void {
    this.state = createInitialLedState(
      this.config.id,
      this.config.color,
    );
  }
}
