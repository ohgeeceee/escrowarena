/**
 * Tiny event bus connecting game stages to the canvas FX layer.
 * Coordinates are percentages of the stage (0–100) so effects stay anchored
 * while the stage is resized.
 */

export type FxEvent =
  | {
      type: "burst";
      x: number;
      y: number;
      count?: number;
      colors?: string[];
      /** Base direction in degrees (0 = right, 90 = down). Omit for a full ring. */
      angle?: number;
      /** Angular spread in degrees around `angle`. */
      spread?: number;
      speed?: number;
      gravity?: number;
      size?: number;
      life?: number;
      shape?: "spark" | "shard" | "dot";
    }
  | {
      type: "ring";
      x: number;
      y: number;
      color?: string;
      maxRadius?: number;
      duration?: number;
      lineWidth?: number;
      /** Ellipse squash for ground/coin rings (0..1, 1 = circle). */
      flatten?: number;
    }
  | {
      type: "confetti";
      count?: number;
      colors?: string[];
      x?: number;
      y?: number;
    };

type Listener = (event: FxEvent) => void;
const listeners = new Set<Listener>();

export function onFx(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitFx(...events: FxEvent[]): void {
  for (const event of events) {
    for (const listener of listeners) listener(event);
  }
}

export const FX_COLORS = {
  emerald: "#10B981",
  emeraldBright: "#6EE7B7",
  amber: "#F59E0B",
  amberBright: "#FDE68A",
  crimson: "#EF4444",
  electric: "#FDE047",
  white: "#FFFFFF",
  silver: "#D4D4D8",
  steel: "#71717A",
} as const;
