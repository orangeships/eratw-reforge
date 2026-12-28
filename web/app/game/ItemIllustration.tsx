import type { ReactNode } from "react";
import notes from "./item-notes.json";
import { itemPixels } from "./item-pixels.js";
import "./item-inventory.css";

interface ItemNote {
  icon: string;
  name?: string;
  text?: string;
}

export function itemNote(id: number | "key"): ItemNote {
  return (notes as Record<string, ItemNote>)[id] ?? notes.unknown;
}

/** The guide resolves the explanation against the current player and roster. */
export function ItemIllustration({ id, explanation, children }: {
  id: number | "key";
  explanation?: string;
  children: ReactNode;
}) {
  const note = itemNote(id);
  return <div className="item-illustration">
    <svg className="item-illustration__icon" aria-hidden="true" width="48" height="48"
      viewBox="0 0 16 16" shapeRendering="crispEdges">
      {itemPixels(note.icon).map(({ fill, d }) => <path key={fill} fill={fill} d={d} />)}
    </svg>
    <div className="item-illustration__body">
      {children}
      <div className="item-illustration__note">{explanation ?? note.text ?? notes.unknown.text}</div>
    </div>
  </div>;
}
