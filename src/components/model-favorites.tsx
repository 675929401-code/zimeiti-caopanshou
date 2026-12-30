"use client";

import { useMemo, useRef, useState } from "react";
import { Search, Star, X } from "lucide-react";
import { toast } from "sonner";
import { useLocalIdList } from "@/hooks/use-local-id-list";
import "./model-favorites.css";

export function useModelFavorites(kind: "image" | "video", userId: string, models: readonly { id: string }[]) {
  const { ids, update } = useLocalIdList("workbench:favorite-models:v1:" + kind, userId);
  const [only, setOnly] = useState(false);
  const saved = useMemo(() => new Set(ids), [ids]);
  return useMemo(() => {
    const count = models.filter(model => saved.has(model.id)).length;
    function toggle(id: string) {
      const ok = update(list => list.includes(id) ? list.filter(item => item !== id) : [id, ...list]);
      if (!ok) toast.error("未能保存收藏，请检查浏览器的本地存储设置");
    }
    return { saved, toggle, only, setOnly, count, filter: only ? saved : null };
  }, [models, only, saved, update]);
}

type Favorites = ReturnType<typeof useModelFavorites>;

export function ModelStar({ favorites, id, name }: { favorites: Favorites; id: string; name: string }) {
  const active = favorites.saved.has(id);
  const label = active ? "取消收藏" : "收藏模型";
  return <span className="model-star-slot">
    <button type="button" data-model-star={id} aria-label={label + "：" + name} aria-pressed={active}
      title={label + " · " + name} onClick={event => {
        // The last storyboard favorite restores all rows. Its star stays mounted, while the filter goes away.
        if (favorites.only && active && event.detail === 0
          && !(favorites.count === 1 && event.currentTarget.closest(".sbw-model-section"))) {
          event.currentTarget.closest(".sbw-model-section, [data-video-model-list]")
            ?.querySelector<HTMLButtonElement>("[data-model-favorites]")?.focus({ preventScroll: true });
        }
        favorites.toggle(id);
      }}>
      <Star size={15} strokeWidth={1.8} fill={active ? "currentColor" : "none"} aria-hidden="true"/>
    </button>
  </span>;
}

export function ModelFavoriteFilter({ favorites, scope }: { favorites: Favorites; scope?: "生图" | "视频" }) {
  if (scope && !favorites.count) return <small className="sbi-star-hint">点星标收藏{scope}模型</small>;
  return <button type="button" data-model-favorites="" aria-pressed={favorites.only}
    aria-label={"只看收藏，已收藏 " + favorites.count + " 个" + (scope || "") + "模型"}
    title={favorites.only ? "显示全部模型" : "只看收藏的模型"}
    onClick={() => favorites.setOnly(!favorites.only)}>
    <Star size={13} strokeWidth={1.8} aria-hidden="true" fill={favorites.only ? "currentColor" : "none"}/>
    {scope ? scope + "收藏" : "只看收藏"}{favorites.count > 0 && <b>{favorites.count}</b>}
  </button>;
}

export function ModelSearch({ label, placeholder, value, onChange }: {
  label: string; placeholder: string; value: string; onChange: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return <div className="model-search-field">
    <Search size={15} aria-hidden="true"/>
    <input ref={input} type="search" aria-label={label} placeholder={placeholder}
      value={value} onChange={event => onChange(event.currentTarget.value)}/>
    {value && <button type="button" aria-label="清空模型搜索" onClick={() => {
      onChange("");
      input.current?.focus({ preventScroll: true });
    }}><X size={11} strokeWidth={2.5} aria-hidden="true"/></button>}
  </div>;
}

export function ModelEmpty({ favorites, reset }: { favorites: Favorites; reset: () => void }) {
  const empty = favorites.only && !favorites.count;
  return <div role="status" className="model-filter-empty">
    <strong>{empty ? "还没有收藏的模型" : "没有匹配的模型"}</strong>
    {empty && <span>点亮模型右侧的星标，即可在这里找到它</span>}
    <button type="button" onClick={reset}>{empty ? "查看全部模型" : "清除筛选"}</button>
  </div>;
}
