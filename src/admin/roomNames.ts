import type { T } from "../i18n";

const NAMES: Record<string, string> = {
  begin: "Front door",
  "door-loods": "Open door",
  entrance: "Entrance",
  "entrance-further": "Further inside",
  "stairs-entrance-bottom": "Bottom of the entrance stairs",
  "stairs-entrance-middle": "Halfway up the entrance stairs",
  "stairs-entrance-top": "Top of the entrance stairs",
  "stairs-house-bottom": "Bottom of the house stairs",
  "stairs-house-middle": "Halfway up the house stairs",
  "stairs-house-top": "Top of the house stairs",
  "middle-start": "The middle",
  "middle-middle": "Halfway the middle",
  "middle-further": "The end of the middle",
  "black-doors": "Black doors",
  "black-doors-inside": "Behind the black doors",
  recycle: "Recycling",
  tools: "Tools",
  altar: "Altar",
  "stove-start": "To the stove",
  "stove-right": "Right of the stove",
  "stove-middle": "By the stove",
  "stove-left": "Left of the stove",
  "door-gilles": "Door Gilles",
  "door-vamir": "Door Vamir",
  "door-jan": "Door Jan",
  "door-magazine": "Door magazine",
  "hallway-jan": "Hallway Jan",
  "house-further": "Further in the house",
  "square-to-up": "Square, on the way up",
  "up-left": "Upstairs left",
  "up-left-further": "Upstairs further left",
  "up-right": "Upstairs right",
  "up-split-left": "Upstairs split left",
  "up-split-right": "Upstairs split right",
  "stairs-kraai-middle": "Halfway up the crow stairs",
  "stairs-kraai-top": "Top of the crow stairs",
  "kraai-corner": "Crow corner",
  "kraai-entrance": "Crow entrance",
  "kraai-left": "Crow left",
  "jan-kitchen-start": "Kitchen Jan",
  "jan-kitchen-further": "Kitchen Jan, further",
  "flonder-left": "Flonder left",
  "flonder-left-further": "Flonder further left",
  "flonder-right": "Flonder right",
  "flonder-right-further": "Flonder further right",
};

/** 'begin-reverse' → 'Front door, looking back' */
export function roomName(view: string, t: T) {
  const [, room, side] = view.match(/^(.*)-(main|reverse)$/)!;
  const square = room.match(/^square-(left|right)-(\d)$/);
  const name = square ? t(square[1] === "left" ? "Square left {n}" : "Square right {n}", { n: square[2] }) : t(NAMES[room] ?? room);
  return side === "main" ? name : t("{name}, looking back", { name });
}
