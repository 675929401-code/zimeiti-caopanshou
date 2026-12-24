"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { highEnergyLooks } from "@/lib/high-energy-outfits";
import type { StoryboardPresetPublic } from "@/lib/storyboard-preset-assets";
import styles from "./high-energy-outfit-picker.module.css";

function WardrobePreviews({ token, value, choose }: {
  token: string; value: string; choose: (id: string) => void;
}) {
  const [previews, setPreviews] = useState<StoryboardPresetPublic[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/storyboard/presets?role=character&limit=100", {
      headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) return;
      const data = await response.json();
      if (!controller.signal.aborted && Array.isArray(data.presets)) setPreviews(data.presets);
    }).catch(() => { /* The complete text catalog works offline, too. */ });
    return () => controller.abort();
  }, [token]);

  return <div className={styles.grid}>
    {highEnergyLooks.filter(look => look.previewId).map(look => {
      const img = previews.find(item => item.presetId === look.previewId &&
        item.role === "character" && item.revision === look.previewRevision);
      return <button key={look.id} type="button" aria-pressed={value === look.id}
        onClick={() => choose(look.id)} title={look.clothing}>
        {/* Existing authenticated gallery URLs can expire. Keep text options usable. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {img?.previewUrl && <img src={img.previewUrl} alt="" referrerPolicy="no-referrer"
          onError={event => { event.currentTarget.hidden = true; }} />}
        <span>{look.id} {look.name}</span>
      </button>;
    })}
  </div>;
}

export function HighEnergyOutfitPicker({ value, choose, token, reference }: {
  value: string; choose: (id: string) => void; token?: string | null; reference: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const selection = highEnergyLooks.find(item => item.id === value);
  return <div className={styles.picker}>
    <div className={styles.line}>
      <label htmlFor="high-energy-outfit">主人穿搭</label>
      <select id="high-energy-outfit" value={value} onChange={event => {
        choose(event.target.value);
        if (event.target.value === "custom") document.getElementById("preset-special_notes")?.focus();
      }}>
        <option value="">按场景自动搭配</option>
        <optgroup label="休闲穿搭">{highEnergyLooks.filter(item => item.previewId).map(look =>
          <option key={look.id} value={look.id}>{look.id} · {look.name}</option>)}</optgroup>
        <optgroup label="男装">{highEnergyLooks.filter(item => !item.previewId).map(look =>
          <option key={look.id} value={look.id}>{look.id} · {look.name}</option>)}</optgroup>
        <option value="custom">在备注中自定义</option>
      </select>
      {token && <button type="button" aria-expanded={expanded} className={styles.toggle}
        onClick={() => setExpanded(open => !open)}>{expanded ? "收起" : "查看八套"}<ChevronDown size={14} aria-hidden /></button>}
    </div>
    {(selection || reference) && <p role="status">{selection?.clothing}{selection && reference && "。"}
      {reference && "选款仅用于初次定妆，分镜以本段采用的角色图为准。"}</p>}
    {expanded && token && <WardrobePreviews token={token} value={value} choose={choose} />}
  </div>;
}
