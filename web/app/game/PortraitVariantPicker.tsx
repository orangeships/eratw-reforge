import { useEffect, useRef, useState } from "react";
import { portraitOwner, preparePortrait, saveLocalPortrait, useLocalPortraits, type LocalImage } from "./local-portraits.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { portraitKindOf, type PortraitKind } from "../../../modernization/runtime/state/portrait-kind.js";
import { effectivePortraitCharaNum, portraitVariantOf, renderedPortraitVariant } from "../../../modernization/runtime/state/portrait-variant.js";
import portraits from "./portraits.bundle.json";
import SpriteCrop from "./SpriteCrop.js";
import LayeredSprite from "./LayeredSprite.js";
import { eaglovPortraitForState } from "./eaglov-portraits.js";
import { portraitVariantIds, portraitSourceForState, type PortraitSource } from "./portrait-expression.js";
import { resolveClassicPortrait } from "./portrait-display.js";

const PORTRAITS = portraits as unknown as Record<string, PortraitSource>;

export interface PortraitVariantPickerProps {
  state: GameState;
  charaNum: number;
  onSelect: (variantId: number) => void;
  compact?: boolean;
}

const labels = { standing: "立绘", face: "颜绘" };
const expressions = {
  normal: "通常", smile: "微笑", angry: "生气", sleep: "睡眠",
  lust: "发情", aroused: "兴奋", climax: "高潮",
};

function ImportPreview({ image }: { image: LocalImage }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(image.blob);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [image]);
  return <img ref={ref} alt="导入预览" />;
}

/** Remount pending edits on target changes, including transformations. */
export default function PortraitVariantPicker(props: PortraitVariantPickerProps) {
  const owner = portraitOwner(props.state, props.charaNum);
  return <PortraitEditor key={`${props.charaNum}:${owner}`} {...props} owner={owner} />;
}

function PortraitEditor({
  state, charaNum, onSelect, compact = false, owner,
}: PortraitVariantPickerProps & { owner?: string }) {
  const { images, status } = useLocalPortraits();
  const kind = portraitKindOf(state);
  const effective = effectivePortraitCharaNum(state, charaNum);
  const name = state.charas[effective]?.callName ?? state.charas[effective]?.name ?? `角色${effective}`;
  const source = portraitSourceForState(state, charaNum, PORTRAITS);
  const saved = portraitVariantOf(state, charaNum);
  const ids = source ? portraitVariantIds(source, kind) : eaglovPortraitForState(state, charaNum, 0) ? [0] : [];
  const current = renderedPortraitVariant(state, charaNum, kind, source?.variantCount, ids);
  const { expression } = resolveClassicPortrait(state, charaNum, kind, current);
  const active = images[`${owner}:${kind}`]?.enabled;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<{ kind: PortraitKind; image?: LocalImage }>();

  async function change(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch {
      setError("本地保存失败，请检查可用空间或浏览器存储权限。");
    } finally {
      setBusy(false);
    }
  }

  async function preview(target: PortraitKind, file: File) {
    setBusy(true);
    setError("");
    try {
      setDraft({ kind: target, image: await preparePortrait(file) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "无法读取图片。");
    } finally {
      setBusy(false);
    }
  }

  function selectPack(id: number) {
    if (!active) return onSelect(id);
    const key = `${owner}:${kind}`;
    void change(async () => {
      await saveLocalPortrait(key, images[key], false);
      onSelect(id);
    });
  }

  return (
    <div
      className={`portrait-variant-picker${compact ? " portrait-variant-picker--compact" : ""}`}
      data-testid="portrait-variant-picker"
      data-chara={charaNum}
      data-kind={kind}
    >
      <div className="portrait-variant-picker__heading">
        <strong>{name}{effective !== charaNum ? "（变身形象）" : ""} · {labels[kind]}</strong>
        <span className="portrait-variant-picker__current">
          当前：{active ? "自定义" : !ids.length ? "无内置图" : current === 0 ? "初始" : `包 ${current}`}
        </span>
      </div>
      {owner ? (
        <div className="portrait-library">
          <div className="portrait-library__imports">
            {(["standing", "face"] as const).map(target => {
              const key = `${owner}:${target}`;
              const entry = images[key];
              const label = labels[target];
              const disabled = busy || !!draft || status !== "ready";
              return (
                <div className="portrait-library__row" key={target}>
                  {entry && <img src={entry.source.src} alt={`自定义${label}`} />}
                  {entry && <span>{label} · {entry.enabled ? "已启用" : "已停用"}</span>}
                  <label className="portrait-library__file" aria-disabled={disabled}>
                    {entry ? "替换" : "导入"}{label}
                    <input type="file" aria-label={`导入${label}`} accept="image/png,image/jpeg,image/webp"
                      disabled={disabled} onChange={event => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = "";
                        if (file) void preview(target, file);
                      }} />
                  </label>
                  {entry && <>
                    <button type="button" disabled={disabled} onClick={() => void change(() => saveLocalPortrait(key, entry, !entry.enabled))}>
                      {entry.enabled ? "恢复内置" : "启用"}{label}
                    </button>
                    <button type="button" disabled={disabled} onClick={() => setDraft({ kind: target })}>删除{label}</button>
                  </>}
                </div>
              );
            })}
          </div>
          {draft && (
            <div className="portrait-library__row portrait-library__draft">
              {draft.image && <ImportPreview image={draft.image} />}
              <span>{draft.image
                ? `${name} · ${labels[draft.kind]} · ${draft.image.width} × ${draft.image.height}${images[`${owner}:${draft.kind}`] ? "（将替换原图）" : ""}`
                : `删除${name}的自定义${labels[draft.kind]}？`}</span>
              <button type="button" disabled={busy} onClick={() => void change(async () => {
                await saveLocalPortrait(`${owner}:${draft.kind}`, draft.image);
                setDraft(undefined);
              })}>{draft.image ? `应用${labels[draft.kind]}` : "确认删除"}</button>
              <button type="button" disabled={busy} onClick={() => { setDraft(undefined); setError(""); }}>取消</button>
            </div>
          )}
          <p className="portrait-variant-picker__note" role="status">
            {error || (busy ? "处理中…" : status === "error" ? "无法访问本地图库，仍可选择内置包。" :
              "PNG / JPG / WebP，单张 ≤ 10 MB。静态图不随表情或服装变化，仅本机保存，所有存档共用。")}
          </p>
        </div>
      ) : <p className="portrait-variant-picker__note">临时角色使用游戏生成的形象。</p>}
      <div className="portrait-variant-picker__options" role="group" aria-label="内置立绘包">
        {ids.map((id) => {
          const { crop: preview } = resolveClassicPortrait(state, charaNum, kind, id);
          // 猫包（EagloV）在这个包号下会接管立绘：预览必须画分层图，否则
          // 「初始」会显示经典包图，和游戏里实际看到的对不上。
          const eaglov = eaglovPortraitForState(state, charaNum, id);
          return (
            <button
              type="button"
              key={id}
              className={`portrait-variant-picker__option${!active && current === id ? " portrait-variant-picker__option--active" : ""}`}
              data-testid="portrait-variant-option"
              data-variant={id}
              data-eaglov={eaglov ? "1" : undefined}
              aria-pressed={!active && current === id}
              title={`切换到立绘包 ${id}`}
              disabled={busy || !!draft}
              onClick={() => selectPack(id)}
            >
              {eaglov ? (
                <LayeredSprite
                  className="portrait-variant-picker__preview"
                  canvas={eaglov.canvas}
                  viewRect={eaglov.viewRect}
                  layers={eaglov.layers}
                  alt={`${name} 立绘包 ${id}（猫包）`}
                  frameWidth={compact ? 56 : 76}
                  frameHeight={compact ? 76 : 100}
                  cropTestId="portrait-variant-preview-crop"
                />
              ) : preview ? (
                <SpriteCrop
                  className="portrait-variant-picker__preview"
                  source={preview}
                  fit="contain"
                  alt={`${name} 立绘包 ${id}`}
                  frameWidth={compact ? 56 : 76}
                  frameHeight={compact ? 76 : 100}
                  cropTestId="portrait-variant-preview-crop"
                />
              ) : (
                <span className="portrait-variant-picker__preview portrait-variant-picker__preview--empty" />
              )}
              <span>
                {id === 0 ? "初始" : `包 ${id}`}
                {eaglov ? "（猫包）" : ""}
              </span>
            </button>
          );
        })}
      </div>
      <p className="portrait-variant-picker__note">
        {!ids.length ? "此类型暂无内置立绘包。" : active ? "选择上方内置包可停用当前自定义图。" : current !== saved
          ? `存档选择为 ${saved}，此显示类型下没有这套资源，已按最近可用包 ${current} 显示。`
          : `当前表情：${expressions[expression]}`}
      </p>
    </div>
  );
}
