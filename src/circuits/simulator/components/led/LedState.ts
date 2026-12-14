
export type LedStatus =
  | "normal"
  | "overheated"
  | "burned"; 

export interface LedState {
  id: string;

  status: LedStatus;

  isOn: boolean;

  brightness: number;

  currentMa: number;

  temperature: number;

  color?: string;
}

export function createInitialLedState(
  id: string,
  color?: string,
): LedState {
  return {
    id,
    status: "normal",
    isOn: false,
    brightness: 0,
    currentMa: 0,
    temperature: 0,
    color,
  };
}