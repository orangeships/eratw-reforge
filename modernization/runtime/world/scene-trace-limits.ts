export const DEFAULT_SCENE_TRACE_LIMIT = 10;
// A save may contain more traces than the current preference after a reduction.
export const MAX_SCENE_TRACES = 50;

export function sceneTraceLimits(value?: number) {
  const total = typeof value === "number" && Number.isFinite(value)
    ? Math.min(MAX_SCENE_TRACES, Math.max(1, Math.trunc(value))) : DEFAULT_SCENE_TRACE_LIMIT;
  const perSource = Math.max(1, Math.round(total / 5));
  return { total, perSource, daily: Math.min(total, perSource * 3) };
}
