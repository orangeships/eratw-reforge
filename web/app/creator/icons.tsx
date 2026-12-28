import type { CSSProperties } from "react";
export type IconName = "spark" | "book" | "message" | "text" | "branch" | "choice" | "random" | "image" | "note" | "end" | "entry" | "plus" | "chevron" | "search" | "undo" | "redo" | "download" | "upload" | "check" | "close" | "settings" | "layout" | "hand" | "pointer" | "copy" | "trash" | "expand" | "arrow" | "folder";
const paths: Record<IconName, string> = {
  spark: "m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3ZM20 2v4M18 4h4",
  book: "M4 4h6a3 3 0 0 1 3 3v14a4 4 0 0 0-4-2H4V4Zm16 0h-4a3 3 0 0 0-3 3m7-3v15h-3a4 4 0 0 0-4 2",
  message: "M4 4h16v12H9l-5 4V4ZM8 8h8M8 12h5", text: "M5 5h14M12 5v15M8 20h8",
  branch: "M12 3v5M12 8l-7 5v7M12 8l7 5v7M2 17l3 3 3-3M16 17l3 3 3-3", choice: "M4 6h2M10 6h10M4 12h2M10 12h10M4 18h2M10 18h10",
  random: "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM8 8h.1M16 8h.1M12 12h.1M8 16h.1M16 16h.1",
  image: "M3 4h18v16H3V4Zm0 12 6-6 6 6 3-3 3 3M16 8h.1", note: "M4 3h16v12l-5 6H4V3Zm11 18v-6h5M8 7h8M8 11h5",
  end: "M6 6h12v12H6V6Z", entry: "M4 12h15m-6-6 6 6-6 6", plus: "M12 5v14M5 12h14", chevron: "m9 5 7 7-7 7", search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-1 5 6 6",
  undo: "M4 10h9a6 6 0 0 1 0 12M4 10l5-5M4 10l5 5", redo: "M20 10h-9a6 6 0 0 0 0 12M20 10l-5-5M20 10l-5 5",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5", upload: "M12 16V4m-5 5 5-5 5 5M4 17v4h16v-4", check: "m5 12 4 4L20 5",
  close: "m6 6 12 12M18 6 6 18", settings: "M4 7h16M4 17h16M8 4v6M16 14v6", layout: "M3 3h18v18H3V3ZM8 3v18M16 3v18",
  hand: "M8 12V5a2 2 0 0 1 4 0v7-8a2 2 0 0 1 4 0v8-6a2 2 0 0 1 4 0v9c0 4-3 6-7 6-3 0-5-2-7-5l-3-4c-1-2 2-3 3-1l2 2",
  pointer: "M5 3v17l5-5 4 7 4-2-4-7 7-1L5 3Z", copy: "M8 8h13v13H8V8ZM16 8V3H3v13h5", trash: "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7",
  expand: "M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5", arrow: "M4 12h16m-6-6 6 6-6 6", folder: "M3 5h7l2 3h9v12H3V5Z",
};
export function Icon({ name, size = 18, style }: { name: IconName; size?: number; style?: CSSProperties }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={style}><path d={paths[name]} /></svg>;
}
