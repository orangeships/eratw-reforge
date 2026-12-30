import { useEffect } from "react";
import { create } from "zustand";

// Preview preferences belong to this renderer session, never to a game save.
const useView = create(() => ({
  enabled: import.meta.env.MODE === "development" && new URLSearchParams(location.search).get("ui") !== "original",
  soft: true,
  corners: false,
}));

let listeners = 0;
function key(event: KeyboardEvent) {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  if (event.key === "F8") useView.setState(s => ({ enabled: !s.enabled }));
  else if (event.key === "F9") useView.setState(s => ({ soft: !s.soft }));
  else if (event.key === "F7") useView.setState(s => ({ corners: !s.corners }));
  else return;
  event.preventDefault();
}

export function useSpringView() {
  const view = useView();
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    if (++listeners === 1) window.addEventListener("keydown", key);
    return () => {
      if (--listeners === 0) window.removeEventListener("keydown", key);
    };
  }, []);
  return view;
}
