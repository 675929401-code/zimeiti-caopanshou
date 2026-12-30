"use client";

import { Download, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { JsonValue } from "@/lib/short-drama/contracts";
import type { planScriptRecovery, ScriptPicks } from "./film-script-recovery";
import styles from "./film-studio-project-workbench.module.css";

function difference(text: string, other: string) {
  const limit = Math.min(text.length, other.length);
  let from = 0;
  while (from < limit && text[from] === other[from]) from++;
  if (from > 0 && /[\uD800-\uDBFF]/u.test(text[from - 1])) from--;
  let tail = 0;
  while (tail < limit - from && text[text.length - 1 - tail] === other[other.length - 1 - tail]) tail++;
  if (tail && /[\uDC00-\uDFFF]/u.test(text[text.length - tail])) tail--;
  const end = text.length - tail;
  return <>{text.slice(0, from)}<mark>{text.slice(from, end) || "（此处为空）"}</mark>{text.slice(end)}</>;
}

function jumpToEdit(row: HTMLElement | null) {
  row?.querySelectorAll("pre").forEach((box) => {
    const mark = box.querySelector("mark");
    if (!mark) return;
    const lineHeight = Number.parseFloat(getComputedStyle(box).lineHeight);
    box.scrollTop = Math.max(0, Math.floor(mark.offsetTop / lineHeight) - 2) * lineHeight;
  });
}

export function FilmScriptRecoveryDialog({ plan, prior, revision, onCancel, onUse, onDownload }: {
  plan: ReturnType<typeof planScriptRecovery>;
  prior: number;
  revision: number;
  onCancel: () => void;
  onUse: (next: Record<string, JsonValue>) => void;
  onDownload: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [picks, setPicks] = useState<ScriptPicks>({});
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const blocked = plan.lines.some((line) => line.kind === "locked");
  const unresolved = plan.lines.filter((line) => line.kind === "conflict" && !picks[line.key]).length;
  return (
    <dialog ref={dialog} className={styles.review} aria-labelledby="film-review-title"
      aria-describedby="film-review-help" onCancel={(event) => { event.preventDefault(); onCancel(); }}>
      <div className={styles.reviewHeader}>
        <div>
          <h2 id="film-review-title">核对剧本版本</h2>
          <p id="film-review-help">本页基于版本 {prior}，项目最新版本 {revision}。应用后留在本页，保存时才写入项目。</p>
        </div>
        <button className={styles.closeReview} type="button" aria-label="关闭版本核对" onClick={onCancel}><X size={19} /></button>
      </div>
      <div className={styles.reviewBody}>
        {plan.lines.length === 0 && <p>可编辑的剧本文字相同。应用后将同步最新项目数据。</p>}
        {plan.lines.map((line) => (
          <section key={line.key} className={styles.reviewRow} aria-label={line.label}>
            <h3>{line.label}<span data-kind={line.kind}>{({
              remote: "沿用项目新版", local: "保留本页修改", conflict: "两边均有修改", locked: "无法安全合并",
            })[line.kind]}</span>
              {line.kind === "conflict" && Math.max(line.mine.length, line.latest.length) > 100 && (
                <button type="button" className={styles.jumpEdit}
                  onClick={(e) => jumpToEdit(e.currentTarget.closest("section"))}>定位差异</button>
              )}
            </h3>
            <div className={styles.reviewPair}>
              {(["mine", "latest"] as const).map((side) => {
                const label = side === "mine" ? "本页草稿" : "项目新版";
                const selected = line.kind === "conflict" ? picks[line.key] === side
                  : line.kind === (side === "mine" ? "local" : "remote");
                return (
                  <div key={side} data-chosen={selected}>
                    {line.kind === "conflict" ? (
                      <label><input type="radio" name={"script-" + line.key} checked={selected}
                        onChange={() => setPicks((old) => ({ ...old, [line.key]: side }))} />{label}</label>
                    ) : <strong>{label}</strong>}
                    <pre tabIndex={0} aria-label={line.label + " · " + label}>{line.kind === "conflict"
                      ? difference(line[side], line[side === "mine" ? "latest" : "mine"])
                      : line[side] || "（空）"}</pre>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      <div className={styles.reviewFooter}>
        <span role="status">{notice || (blocked ? "分集顺序、定稿或分镜状态已变化。请先下载草稿，再核对新版。"
          : unresolved ? "还有 " + unresolved + " 项需要选择" : "不会自动覆盖项目")}</span>
        <button className={styles.secondaryButton} type="button" onClick={() => {
          try { onDownload(); setNotice("已请求下载本页剧本"); }
          catch { setNotice("未能下载，请取消并复制全本。"); }
        }}><Download size={15} />下载草稿</button>
        <button className={styles.secondaryButton} type="button" onClick={onCancel}>取消</button>
        <button className={styles.primaryButton} type="button" disabled={blocked || unresolved > 0} onClick={() => {
          const next = plan.resolve(picks);
          if (next) onUse(next);
        }}>应用到本页</button>
      </div>
    </dialog>
  );
}
