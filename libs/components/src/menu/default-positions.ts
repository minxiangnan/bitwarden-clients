import { ConnectedPosition } from "@angular/cdk/overlay";

const TRIGGER_GAP_PX = 4;

export type MenuPositionIdentifier =
  "below-start" | "below-end" | "above-start" | "above-end" | "after-start" | "before-start";

export interface DefaultMenuPosition extends ConnectedPosition {
  id: MenuPositionIdentifier;
}

/**
 * Order matters: CDK uses the first position that fits within the viewport.
 * Today's default is below-start; consumers can opt into any of the others
 * via `[menuPosition]` on `bitMenuTriggerFor`.
 */
export const defaultPositions: DefaultMenuPosition[] = [
  {
    id: "below-start",
    offsetY: TRIGGER_GAP_PX,
    originX: "start",
    originY: "bottom",
    overlayX: "start",
    overlayY: "top",
  },
  {
    id: "below-end",
    offsetY: TRIGGER_GAP_PX,
    originX: "end",
    originY: "bottom",
    overlayX: "end",
    overlayY: "top",
  },
  {
    id: "above-start",
    offsetY: -TRIGGER_GAP_PX,
    originX: "start",
    originY: "top",
    overlayX: "start",
    overlayY: "bottom",
  },
  {
    id: "above-end",
    offsetY: -TRIGGER_GAP_PX,
    originX: "end",
    originY: "top",
    overlayX: "end",
    overlayY: "bottom",
  },
  {
    id: "after-start",
    offsetX: TRIGGER_GAP_PX,
    originX: "end",
    originY: "top",
    overlayX: "start",
    overlayY: "top",
  },
  {
    id: "before-start",
    offsetX: -TRIGGER_GAP_PX,
    originX: "start",
    originY: "top",
    overlayX: "end",
    overlayY: "top",
  },
];

const sidePositions = ["after-start", "before-start"] as const;

/** Preferred position first. A side menu tries the other side before it flips above or below. */
export function orderedMenuPositions(preferred?: MenuPositionIdentifier): DefaultMenuPosition[] {
  if (preferred === "after-start" || preferred === "before-start") {
    const side = preferred === "after-start" ? sidePositions : [...sidePositions].reverse();
    const byId = new Map(defaultPositions.map((position) => [position.id, position]));
    return [
      ...side.map((id) => byId.get(id)!),
      ...defaultPositions.filter(
        (position) => !sidePositions.includes(position.id as (typeof sidePositions)[number]),
      ),
    ];
  }
  if (preferred == null) {
    return defaultPositions;
  }
  const match = defaultPositions.find((position) => position.id === preferred);
  return match
    ? [match, ...defaultPositions.filter((position) => position !== match)]
    : defaultPositions;
}
