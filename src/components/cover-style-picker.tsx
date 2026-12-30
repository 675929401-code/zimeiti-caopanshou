"use client";

import { useState } from "react";
import { Check, Search } from "lucide-react";
import type { CoverStylePublic } from "@/lib/cover-style-catalog";
import styles from "./cover-workbench.module.css";

export type CoverStyleChoice = Pick<CoverStylePublic, "styleKey" | "displayName" | "description">;

export function CoverStylePicker({ choices, value, disabled, loading, error, onChange, onReload, renderSample }: {
  choices: CoverStyleChoice[]; value: string; disabled: boolean; loading: boolean; error: string;
  onChange: (value: string) => void; onReload: () => void;
  renderSample?: (key: string) => React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  const searchable = choices.length > 6;
  const filtered = choices.filter(item => !searchable || (item.displayName + item.description).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <div id="cover-workbench-style" role="group" aria-label="画面风格" aria-busy={loading}>
    {searchable && <label className={styles.styleSearch}><Search size={16} /><input aria-label="搜索画面风格" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索风格" /></label>}
    <div className={styles.styleOptions}>
      {filtered.map(item => <button type="button" key={item.styleKey} data-style-choice={item.styleKey} data-workbench-control="choice"
        disabled={disabled || loading} aria-pressed={item.styleKey === value} onClick={() => onChange(item.styleKey)}>
        {renderSample?.(item.styleKey)}
        <span><strong>{item.displayName}</strong><small>{item.description}</small></span>{item.styleKey === value && <Check size={15} />}
      </button>)}
    </div>
    {!filtered.length && <p className={styles.help}>{loading ? "正在读取风格…" : choices.length ? "没有匹配的风格" : "暂无可选风格"}</p>}
    {error && <p className={styles.inlineError}>{error} <button type="button" className={styles.textButton} onClick={onReload}>重新读取</button></p>}
  </div>;
}
