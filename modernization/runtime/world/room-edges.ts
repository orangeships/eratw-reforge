import { ROOM_EDGES } from "./room-edges.generated.js";

export function isRoomExit(from: string, to: string, commandNo?: number): boolean {
  return (Object.hasOwn(ROOM_EDGES, from) ? ROOM_EDGES[from]! : []).some(([command, destination]) => destination === to
    && (commandNo === undefined || command === commandNo));
}

export function roomExitLocation(from: string, commandNo: number): string | undefined {
  return Object.hasOwn(ROOM_EDGES, from) ? ROOM_EDGES[from]!.find(([command]) => command === commandNo)?.[1] : undefined;
}
