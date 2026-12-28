import { useState } from "react";
import { useReducedMotion } from "./AsciiEffects.js";
import { authoredSceneArtwork } from "./authored-scene-art.js";
import AsciiSceneMotion from "./AsciiSceneMotion.js";
import type { SceneWeather } from "./scene-motion.js";

// Shared by the portrait dissolve only; scene backgrounds never load/convert photos.
const imageCache = new Map<string, Promise<HTMLImageElement>>();
export function loadAsciiImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src);
  if (cached) return cached;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => { imageCache.delete(src); reject(new Error("Image unavailable")); };
    img.src = src;
  });
  if (imageCache.size >= 16) imageCache.delete(imageCache.keys().next().value!);
  imageCache.set(src, promise);
  return promise;
}

/** Display the approved glyph artwork immediately. Legacy TXT and photo-to-ASCII
 * backdrops are retired until a new scene presentation is designed. */
export default function AsciiBackdrop({ sceneId, stopped = false, weather, banquetArt, mapArrival }: {
  sceneId: string; stopped?: boolean; weather?: SceneWeather; banquetArt?: string;
  mapArrival?: { fromSceneId?: string };
}) {
  const reduced = useReducedMotion();
  const [failedPlate, setFailedPlate] = useState<string>();
  const plate = banquetArt !== failedPlate ? banquetArt : undefined;
  const sourceArtwork = plate ?? authoredSceneArtwork(sceneId, !reduced);
  const [failedArtwork, setFailedArtwork] = useState<string>();
  const artwork = sourceArtwork !== failedArtwork ? sourceArtwork : undefined;
  const departure = !reduced && mapArrival?.fromSceneId
    ? authoredSceneArtwork(mapArrival.fromSceneId, true) : undefined;
  return (
    <div className={`ascii-backdrop${stopped ? " ascii-backdrop--stopped" : ""}${mapArrival && !reduced ? " ascii-backdrop--map-arriving" : ""}`} data-testid="ascii-backdrop" data-scene-id={sceneId} data-resource-state={plate ? "banquet" : artwork ? "authored-artwork" : "empty"} aria-hidden="true">
      {artwork && <img className="ascii-backdrop__artwork" src={artwork} alt="" draggable={false}
        onError={() => plate ? setFailedPlate(plate) : setFailedArtwork(artwork)} />}
      {artwork && !plate && <AsciiSceneMotion key={sceneId} sceneId={sceneId} weather={weather} stopped={stopped} fitArtwork nativeArtwork={!reduced} />}
      {departure && <img className="ascii-backdrop__departure" data-testid="map-departure-artwork"
        src={departure} alt="" draggable={false} />}
    </div>
  );
}
