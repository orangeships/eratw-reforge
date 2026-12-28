import { useEffect, useMemo, useRef, useState } from "react";
import { createOpenAiCompatibleProvider } from "./provider.js";
import { buildAiRadioCompletion, cleanAiRadioScript, stations } from "./radio-runtime.js";
import { useAiStore } from "./store.js";
import type { Narration } from "../../../modernization/schemas/types.js";

export interface RadioBroadcastProps {
  rawBroadcast: string;
  edition?: Narration["radio"];
  /** A low-education protagonist hears signal noise, not forecast facts. */
  canUnderstand?: boolean;
}

export const RADIO_UNREADABLE_SCRIPT = "滋……喀啦……$#@%……";

type Channel = keyof typeof stations;

interface BroadcastFacts {
  weather: string | null;
  temperature: string | null;
  warning: string | null;
  tendency: string | null;
  extra: string[];
}

export function parseRadioBroadcast(rawBroadcast: string): BroadcastFacts {
  const lines = rawBroadcast.split("\n").map((line) => line.trim()).filter(Boolean);
  const facts = lines.filter((line) => !line.includes("天气播报"));
  const take = (matcher: RegExp) => facts.find((line) => matcher.test(line)) ?? null;
  const claimed = new Set<string>();
  const weather = take(/^现在.*天气/);
  const temperature = take(/^(气温|温度)/);
  const warning = take(/(气象警报|当前发布)/);
  const tendency = take(/^天候倾向/);
  for (const line of [weather, temperature, warning, tendency]) if (line) claimed.add(line);
  return { weather, temperature, warning, tendency, extra: facts.filter((line) => !claimed.has(line)) };
}

export default function RadioBroadcast({ rawBroadcast, edition, canUnderstand = true }: RadioBroadcastProps) {
  const readable = canUnderstand && edition !== null;
  const [channel, tune] = useState<Channel>("weather");
  const program = readable ? edition?.programs.find(p => p.channel === channel) : undefined;
  const shift = readable ? edition?.schedule?.find(s => s.channel === channel) : undefined;
  const selected = shift?.channel ?? program?.channel ?? "weather";
  const silent = selected !== "weather" && !program;
  const station = stations[selected];
  const intro = edition?.weatherIntro ?? "短波信号稳定，以下为幻想乡气象台定时播报。";
  const settings = useAiStore((state) => state.settings);
  const [scripts, setScripts] = useState<Partial<Record<Channel, string>>>({});
  const requests = useRef(new Map<Channel, AbortController>());
  const facts = useMemo(() => parseRadioBroadcast(rawBroadcast), [rawBroadcast]);
  const enabled = readable && !silent && settings.enabled && settings.radioEnabled && !!settings.baseUrl.trim()
    && !!settings.model.trim() && !!(program ? program.brief : rawBroadcast.trim());

  // InteractionBox keys this receiver by dialogue session. Keep pending requests
  // alive across tuning, and cancel the whole set on close or settings changes.
  useEffect(() => {
    const current = requests.current;
    setScripts({});
    return () => {
      for (const controller of current.values()) controller.abort();
      current.clear();
    };
  }, [readable, rawBroadcast, settings, edition?.airDate]);

  useEffect(() => {
    if (!enabled || requests.current.has(selected)) return;
    const controller = new AbortController();
    requests.current.set(selected, controller);
    const publish = (text: string) => {
      if (!controller.signal.aborted) setScripts(current => ({ ...current, [selected]: text }));
    };
    const timer = window.setTimeout(() => {
      publish("");
      controller.abort();
    }, 20000);
    controller.signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
    const request = buildAiRadioCompletion(rawBroadcast, settings, program, edition?.airDate);
    // StrictMode may dispose the first mount before it ever reaches the air.
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      void createOpenAiCompatibleProvider(settings).complete(request, controller.signal)
        .then(response => publish(cleanAiRadioScript(response, !!program)))
        .catch(() => publish(""))
        .finally(() => window.clearTimeout(timer));
    });
  }, [enabled, selected, program, rawBroadcast, settings, edition?.airDate, readable]);

  const generated = enabled ? scripts[selected] : undefined;
  const script = !readable ? RADIO_UNREADABLE_SCRIPT : generated || program?.script || intro;

  return (
    <section className="radio-broadcast" data-channel={selected} data-silent={silent} data-testid="radio-broadcast" aria-label="收音机节目">
      {readable && edition && (
        <div className="radio-broadcast__stations" role="group" aria-label="选择电台">
          {(Object.keys(stations) as Channel[]).map(id => {
            const live = edition.programs.find(p => p.channel === id);
            return <button type="button" key={id} aria-pressed={selected === id} onClick={() => tune(id)}>
              <span>{selected === id ? "▶" : "·"} {stations[id].frequency}</span>
              <span>{stations[id].name}</span>
              <small data-off={id !== "weather" && !live}>{id === "weather" ? "全天" : live ? live.highlight ?? "播出中" : "休播"}</small>
            </button>;
          })}
        </div>
      )}
      <div className="radio-broadcast__header">
        <span className="radio-broadcast__lamp" aria-hidden="true" />
        <span>{!readable ? "信号不明" : silent ? `${station.host} · 休播` : `主持 · ${station.host}`}</span>
        {enabled && <small role="status">{generated === undefined ? "撰稿中…" : generated ? "AI 播报" : "本地稿"}</small>}
        <span className="radio-broadcast__dial" aria-hidden="true">
          {Array.from({ length: 18 }, (_, index) => <i key={index} style={{ height: `${20 + (index % 5) * 12}%` }} />)}
        </span>
        <span className="radio-broadcast__frequency">FM {station.frequency}</span>
      </div>
      {silent ? (
        <div className="radio-broadcast__story" role="status">
          <strong>沙……沙……</strong>
          <p className="radio-broadcast__lead">{shift?.nextStart ? `下次开播 · ${shift.nextStart}` : "当前没有节目"}</p>
        </div>
      ) : program ? (
        <div className="radio-broadcast__story" aria-live="polite">
          <strong>{program.title}</strong>
          <p className="radio-broadcast__script">{script}</p>
          <p className="radio-broadcast__lead">{program.lead}</p>
        </div>
      ) : (
        <p className="radio-broadcast__script">
          {script}
        </p>
      )}
      {!readable && <p className="radio-broadcast__lead">听不懂广播里的词，得提升一下教养才行。</p>}
      {readable && selected === "weather" && (
        <div className="radio-broadcast__facts">
          {facts.weather && <p className="radio-broadcast__fact radio-broadcast__fact--weather">{facts.weather}</p>}
          {facts.temperature && <p className="radio-broadcast__fact radio-broadcast__fact--temperature">{facts.temperature}</p>}
          {facts.warning && <p className={`radio-broadcast__fact ${facts.warning.includes("没有") ? "radio-broadcast__fact--clear" : "radio-broadcast__fact--warning"}`}>{facts.warning}</p>}
          {facts.tendency && <p className="radio-broadcast__fact radio-broadcast__fact--tendency">{facts.tendency}</p>}
          {facts.extra.map((line) => <p className="radio-broadcast__fact radio-broadcast__fact--extra" key={line}>{line}</p>)}
        </div>
      )}
      {readable && edition?.airDate && <small className="radio-broadcast__hours">
        {edition.airDate} 收听　{shift ? `每日 ${shift.hours}` : "全天播报"}
      </small>}
    </section>
  );
}
