import { useEffect, useRef, useState, type ReactNode } from "react";
import aliases from "./spring/room-names.json";

const seals = import.meta.glob<string>("./spring/seals/*.png", { eager: true, import: "default" });
const roomNames: Record<string, string> = aliases;

export function MorningPlace({ location }: { location: string }) {
  const [area, ...parts] = location.split(" - ");
  const room = parts.join(" - ");
  const name = roomNames[room] ?? room;
  const seal = seals[`./spring/seals/${name}.png`];
  return (
    <div className="spring-place" data-long={area.length > 6 || undefined}>
      <div className="spring-title">
        <strong>{area}</strong>
        {seal && <img width="24" height="45" alt={room} src={seal} />}
      </div>
      <div className="spring-poem">
        <span>睡意渐渐散去<i>，</i></span>
        <span>眼睛还闭着<i>。</i></span>
      </div>
    </div>
  );
}

const command = "button[data-command-code]:enabled";
function destination(buttons: HTMLButtonElement[], current: HTMLElement | null, key: string) {
  const i = buttons.findIndex(b => b === current);
  if (i < 0) return buttons[0];
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const step = key === "ArrowLeft" ? -1 : 1;
    return buttons[(i + step + buttons.length) % buttons.length];
  }
  const here = buttons[i].getBoundingClientRect();
  const dir = key === "ArrowUp" ? -1 : 1;
  return buttons.map(button => ({ button, rect: button.getBoundingClientRect() }))
    .filter(({ rect }) => (rect.top - here.top) * dir > 4)
    .sort((a, b) => (a.rect.top - b.rect.top) * dir ||
      Math.abs(a.rect.left - here.left) - Math.abs(b.rect.left - here.left))[0]?.button;
}

export function MorningActions({ children, blocked }: { children: ReactNode; blocked: boolean }) {
  const menu = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLButtonElement | null>(null);
  const [input, setInput] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!input && !error) return;
    const id = window.setTimeout(() => { setInput(""); setError(""); }, 2000);
    return () => window.clearTimeout(id);
  }, [input, error]);

  useEffect(() => {
    if (blocked) {
      setInput("");
      setError("");
      return;
    }
    if (previous.current && !previous.current.disabled) previous.current.focus({ preventScroll: true });
  }, [blocked]);

  useEffect(() => {
    if (blocked) return;
    function navigate(event: KeyboardEvent) {
      const root = menu.current;
      const active = document.activeElement;
      if (!root || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
        (active !== document.body && !root.contains(active)) || document.querySelector('[aria-modal="true"],dialog[open]')) return;
      const key = event.key;
      if (!key.startsWith("Arrow") && !/^[0-9]$/.test(key) && !["Backspace", "Escape", "Enter", " "].includes(key)) return;
      if (key === "Enter" || key === " ") {
        if (event.repeat || input || error) event.preventDefault();
        return;
      }
      event.preventDefault();
      setError("");
      const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>(command));
      let next: HTMLButtonElement | undefined;
      if (key === "Escape") {
        setInput("");
        if (!input && !error) (active as HTMLElement | null)?.blur();
        return;
      }
      if (key.startsWith("Arrow")) {
        next = destination(buttons, active as HTMLElement | null, key);
      } else {
        if (event.repeat || (key === "Backspace" && !input)) return;
        const digits = key === "Backspace" ? input.slice(0, -1) : input + key;
        const match = root.querySelector<HTMLButtonElement>(`button[data-command-code="${digits}"]`);
        if (match?.disabled) setError(match.title || "该指令未启用");
        else if (match) next = match;
        else if (buttons.some(b => b.dataset.commandCode?.startsWith(digits))) {
          setInput(digits);
          return;
        } else setError("没有对应的指令");
      }
      setInput("");
      if (next) {
        next.focus({ preventScroll: true });
        next.scrollIntoView?.({ block: "nearest" });
      }
    }
    window.addEventListener("keydown", navigate);
    return () => window.removeEventListener("keydown", navigate);
  }, [blocked, input, error]);

  return (
    <div className="spring-actions" ref={menu} data-away={!!code && code !== "100" || undefined}
      onFocus={event => {
        const b = event.target.closest<HTMLButtonElement>(command);
        if (b) {
          previous.current = b;
          setCode(b.dataset.commandCode ?? "");
          setInput("");
          setError("");
        }
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setCode("");
      }}>
      {children}
      <footer>
        <span role="status">{error || (input ? "继续输入编号，退格修正" : code === "410" ?
          "有些素材不在特定季节或特定地点就无法采集到。" : "方向键或编号定位，回车执行")}</span>
        <span>编号 <kbd>[{input || code || "＿"}]</kbd></span>
      </footer>
    </div>
  );
}
