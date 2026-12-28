import { useMemo, useRef, useState } from "react";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { ITEM_ID } from "../../../modernization/runtime/state/items.js";
import { usableMasterConsumables } from "../../../modernization/runtime/command/handlers/item-use.js";
import { heldDoorKeys } from "../../../modernization/runtime/world/private-door-state.js";
import { itemGuide } from "./item-guide.js";
import { ItemIllustration, itemNote } from "./ItemIllustration.js";

export interface InventoryPanelProps {
  state: GameState;
  onUseItem?: (itemId: number) => { ok: boolean; message: string };
  morning?: boolean;
}

const PAGE_SIZE = 10;

/** Shared morning and daytime inventory, backed by actual runtime routes. */
export default function InventoryPanel({ state, onUseItem, morning = false }: InventoryPanelProps) {
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("全部");
  const [page, setPage] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  const usableIds = useMemo(() => new Set(usableMasterConsumables(state).map((item) => item.id)), [state]);
  const owned = useMemo(() => Object.entries(state.items ?? {})
    // The original favorite-gift slot stores a gift ID, not inventory quantity.
    .filter(([id, count]) => count > 0 && Number(id) !== ITEM_ID.お気に入り道具)
    .map(([id, count]) => ({ count, guide: itemGuide(state, Number(id)) }))
    .sort((a, b) => a.guide.id - b.guide.id), [state]);
  const keys = heldDoorKeys(state).map(key => ({ ...key,
    name: `${key.doorId.split(":").at(-1)}的备用钥匙`,
    owner: state.charas[key.grantedBy]?.callName ?? "房主",
  }));
  const keyCategory = "房间钥匙";
  const categories = ["全部", ...new Set([...owned.map(({ guide }) => guide.category), ...(keys.length ? [keyCategory] : [])])];
  const activeCategory = categories.includes(category) ? category : "全部";
  const keyword = query.trim().toLocaleLowerCase();
  const visible = owned.filter(({ guide }) =>
    (activeCategory === "全部" || guide.category === activeCategory) &&
    (!keyword || [guide.name, guide.id.toString(), guide.category, guide.explanation, ...guide.purposes].some((value) => value.toLocaleLowerCase().includes(keyword))));
  const visibleKeys = keys.filter(key => (activeCategory === "全部" || activeCategory === keyCategory)
    && (!keyword || [key.name, key.owner, keyCategory, key.doorId, itemNote("key").text ?? ""].some(value => value.toLocaleLowerCase().includes(keyword))));

  const total = visible.length + visibleKeys.length;
  const pages = Math.ceil(total / PAGE_SIZE);
  const current = Math.max(0, Math.min(page, pages - 1));
  const start = current * PAGE_SIZE;
  const end = start + PAGE_SIZE;
  const pager = pages > 1 && <nav className="item-inventory__pager" aria-label="道具翻页">
    <button type="button" disabled={!current} onClick={() => setPage(current - 1)}>上一页</button>
    <select aria-label="跳转到道具页" value={current} onChange={event => setPage(Number(event.target.value))}>
      {Array.from({ length: pages }, (_, i) => <option key={i} value={i}>第 {i + 1} / {pages} 页</option>)}
    </select>
    <button type="button" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>下一页</button>
  </nav>;
  return (
    <div ref={top} className="item-inventory" data-testid={morning ? "morning-inventory" : "daytime-inventory"}>
      {owned.length === 0 && keys.length === 0 ? <p className="item-inventory__empty">当前没有持有道具。</p> : <>
        <div className="item-inventory__filters">
          <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }}
            placeholder="搜索道具、编号、用途或说明" aria-label="搜索道具" />
          <select value={activeCategory} onChange={(event) => { setCategory(event.target.value); setPage(0); }} aria-label="道具分类">
            {categories.map((value) => <option key={value}>{value}</option>)}
          </select>
          {pager}
        </div>
        <div className="item-inventory__list">
          {visible.slice(start, end).map(({ count, guide }) => <article key={guide.id} className="item-inventory__entry" data-item-id={guide.id}>
            <ItemIllustration id={guide.id} explanation={guide.explanation}>
              <header className="item-inventory__heading">
                <strong>{guide.name}</strong>
                <span className="item-inventory__quantity">×{count}</span>
                <span className="item-inventory__category">{guide.category}</span>
                {usableIds.has(guide.id) && onUseItem && <button type="button" className="item-inventory__use"
                  data-testid={morning ? "morning-inventory-use" : "inventory-use"}
                  onClick={() => setMessage(onUseItem(guide.id).message)} aria-label={`给自己使用${guide.name}`}>自用</button>}
              </header>
            </ItemIllustration>
            <dl className="item-inventory__facts">
              <dt>用途</dt>
              <dd>{guide.purposes.map((purpose) => <div key={purpose}>{purpose}</div>)}</dd>
            </dl>
          </article>)}
          {visibleKeys.slice(Math.max(0, start - visible.length), Math.max(0, end - visible.length)).map(key => <article key={key.doorId} className="item-inventory__entry" data-door-key={key.doorId}>
            <ItemIllustration id="key">
              <header className="item-inventory__heading">
                <strong>{key.name}</strong>
                <span className="item-inventory__quantity">×1</span>
                <span className="item-inventory__category">{keyCategory}</span>
              </header>
            </ItemIllustration>
            <dl className="item-inventory__facts">
              <dt>用途</dt><dd>到这间住宅的门前时，可以使用钥匙开锁。</dd>
            </dl>
          </article>)}
          {visible.length === 0 && visibleKeys.length === 0 && <p className="item-inventory__empty">没有符合条件的物品。</p>}
        </div>
        {pages > 1 && <div className="item-inventory__footer">
          <span role="status">{start + 1}–{Math.min(end, total)} / {total} 件</span>
          <button type="button" onClick={() => {
            if (current + 1 < pages) setPage(current + 1);
            top.current?.scrollIntoView?.({ block: "start" });
          }}>{current + 1 < pages ? "查看下一页" : "回到页首"}</button>
        </div>}
      </>}
      {!onUseItem && owned.length > 0 && <p className="item-inventory__note">直接可使用的道具通过行动栏中的「使用道具」指令结算。</p>}
      {message && <p className="item-inventory__message" data-testid={morning ? "morning-inventory-message" : undefined} role="status">{message}</p>}
    </div>
  );
}
