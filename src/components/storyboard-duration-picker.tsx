"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import styles from "./storyboard-model-rail-restoration.module.css";

type Props = {
  automatic: boolean;
  seconds: number;
  choices: number[];
  disabled: boolean;
  title: string;
  onSelect: (value: number | "auto") => void;
};

export function StoryboardDurationPicker({ automatic, seconds, choices, disabled, title, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const fixed = choices.length < 2 || disabled;
  const choose = (value: number | "auto") => {
    if (fixed || (value !== "auto" && !choices.includes(value))) return;
    setOpen(false);
    onSelect(value);
  };
  const label = automatic && choices.length > 1 ? "自动" : seconds + " 秒";
  return <Popover open={open && !fixed} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <button type="button" aria-label="视频时长" aria-description={label + " · " + title} disabled={fixed} title={title}
        className={"sbw-resolution-select " + styles.timeTrigger}>{label}</button>
    </PopoverTrigger>
    <PopoverContent align="end" sideOffset={6} collisionPadding={12} aria-label="选择视频时长" className={styles.timePanel}>
      <button type="button" aria-pressed={automatic} className={styles.autoTime} onClick={() => choose("auto")}>
        <span>跟随提示词</span>{automatic && <Check size={16} aria-hidden="true" />}
      </button>
      <p>每段单独识别，未写时间时用 {seconds} 秒。</p>
      <div className={styles.timeChoices} role="group" aria-label="手动指定每段秒数">
        {choices.map(value => <button key={value} type="button" aria-label={value + " 秒"}
          aria-pressed={!automatic && seconds === value} onClick={() => choose(value)}>{value} 秒</button>)}
      </div>
    </PopoverContent>
  </Popover>;
}
