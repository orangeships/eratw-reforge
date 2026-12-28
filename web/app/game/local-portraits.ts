import { useEffect } from "react";
import { create } from "zustand";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { portraitKindOf, type PortraitKind } from "../../../modernization/runtime/state/portrait-kind.js";
import { effectivePortraitCharaNum } from "../../../modernization/runtime/state/portrait-variant.js";
import type { SpriteCropSource } from "./SpriteCrop.js";

// Local presentation preferences, shared across saves. Never key transient NPCs
// by a slot number that can be reassigned to someone else.
export function portraitOwner(state: GameState, charaNum: number): string | undefined {
  const id = effectivePortraitCharaNum(state, charaNum);
  if (id <= 0 || !state.charas[id]) return;
  const meta = state.dynamicCharacters?.[id];
  if (meta?.origin === "generated") return;
  return meta ? `role:${meta.role}` : String(id);
}

export interface LocalImage {
  blob: Blob;
  width: number;
  height: number;
}

interface StoredPortrait extends LocalImage {
  key: string;
  enabled: boolean;
}

interface LocalPortrait extends StoredPortrait {
  source: SpriteCropSource;
}

type Library = Record<string, LocalPortrait | undefined>;

export function activeLocalPortrait(
  library: Library, state: GameState, charaNum: number, kind: PortraitKind = portraitKindOf(state),
) {
  const owner = portraitOwner(state, charaNum);
  const entry = owner && library[`${owner}:${kind}`];
  return entry && entry.enabled ? entry.source : undefined;
}

// Decode a local raster and persist just one resized frame, without metadata,
// external references or animation. Do not accept SVG disguised as a PNG.
export async function preparePortrait(file: File): Promise<LocalImage> {
  if (file.size > 10 * 1024 * 1024) throw new Error("图片超过 10 MB，请压缩后重试。");
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  if (!header.startsWith("\x89PNG\r\n\x1a\n") && !header.startsWith("\xff\xd8\xff") &&
      !(header.startsWith("RIFF") && header.slice(8) === "WEBP")) {
    throw new Error("请选择 PNG、JPG 或 WebP 图片。");
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("图片无法解码，请换一张图片。");
  });
  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(1, 1536 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法处理图片。");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", 0.94));
  if (!blob) throw new Error("图片转换失败。");
  return { blob, width: canvas.width, height: canvas.height };
}

function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open("eratw-local-portraits", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("images", { keyPath: "key" });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("images", mode);
        const request = run(tx.objectStore("images"));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

function materialize(record: StoredPortrait): LocalPortrait {
  const { key, width, height, blob } = record;
  return { ...record, source: {
    sprite: `local:${key}`, src: URL.createObjectURL(blob), rect: [0, 0, width, height],
  } };
}

const useLibrary = create<{ images: Library; status: "loading" | "ready" | "error" }>(() => ({
  images: {}, status: "loading",
}));

let loading: Promise<void> | undefined;

export function useLocalPortraits() {
  useEffect(() => {
    loading ??= transaction<StoredPortrait[]>("readonly", store => store.getAll())
      .then(rows => {
        const images: Library = {};
        for (const row of rows) images[row.key] = materialize(row);
        useLibrary.setState({ images, status: "ready" });
      })
      .catch(() => useLibrary.setState({ status: "error" }));
  }, []);
  return useLibrary();
}

/** Publish only committed changes. A failed write leaves the previous art active. */
export async function saveLocalPortrait(key: string, image: LocalImage | undefined, enabled = true) {
  if (useLibrary.getState().status !== "ready") throw new Error("本地图库不可用。");
  const record = image && { key, enabled, blob: image.blob, width: image.width, height: image.height };
  if (record) await transaction("readwrite", store => store.put(record));
  else await transaction("readwrite", store => store.delete(key));
  const { images } = useLibrary.getState();
  const previous = images[key];
  useLibrary.setState({ images: { ...images, [key]: record && materialize(record) } });
  if (previous) URL.revokeObjectURL(previous.source.src);
}
