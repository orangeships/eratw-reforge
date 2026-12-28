/**
 * Phase 7.2 — `COMF305 膝枕してもらう` settlement tail.
 *
 * TARGET's lap pillow. Light-touch via template; time +10.
 */

import { allowOriginalEffects } from "../../state/original-effects.js";
import { comf305HandlerEntry } from "../comf/defs/comf305.js";
import type { HandlerEntry } from "../types.js";
import { makeSimpleComfHandler } from "./_template.js";

const shortVersion = makeSimpleComfHandler({
  commandNo: 305,
  timeDelta: 10,
  narrationLabel: "%CALLNAME:MASTER%枕在了%CALLNAME:TARGET%的膝上。",
});

export const lapPillowReceiveHandlerEntry: HandlerEntry = {
  ...shortVersion,
  handler: ctx => allowOriginalEffects(ctx.state)
    ? comf305HandlerEntry.handler(ctx)
    : shortVersion.handler(ctx),
};
