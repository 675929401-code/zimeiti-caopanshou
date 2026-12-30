"use client";

import { ChevronRight, Search, ImageIcon, Lightbulb, Video, X } from "lucide-react";
import type { ReactNode } from "react";

export type StoryboardPicker = "image" | null;

type ModelSummary = {
  name: string;
  description: string;
  icon?: ReactNode;
  detail?: string;
  meta?: string;
  controls: ReactNode;
  issue?: string;
  disabled?: boolean;
};

export function StoryboardInspector({ image, video, billing, picker, onPicker, onVideoSearch, advice }: {
  image: ModelSummary;
  video: ModelSummary;
  billing: ReactNode;
  picker: StoryboardPicker;
  onPicker: (value: StoryboardPicker) => void;
  onVideoSearch: () => void;
  advice: string;
}) {
  if (picker) return (
    <div className="sbi-picker-heading">
      <span>选择后自动收起</span>
      <button type="button" className="sbi-back" onClick={() => onPicker(null)}
        aria-label="关闭模型选择" title="关闭模型选择 (Esc)">
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <div className="sbi-inspector">
      {(["image", "video"] as const).map(kind => {
        const model = kind === "image" ? image : video;
        const label = kind === "image" ? "生图模型" : "视频模型";
        const Icon = kind === "image" ? ImageIcon : Video;
        return <section key={kind} className="sbi-section" aria-label={label + "设置"}>
          <div className="sbi-heading">
            <h3><Icon size={15} aria-hidden="true" />{kind === "image" ? label : "视频设置"}</h3>
            {model.detail && <span title={model.detail}>{model.detail}</span>}
          </div>
          <button type="button" className="sbi-choice" data-picker={kind}
            aria-label={"切换" + label + "，当前" + model.name} aria-description={model.description} title={kind === "image" ? model.description : "在下方搜索视频模型\n" + model.description}
            disabled={model.disabled} onClick={kind === "image" ? () => onPicker("image") : onVideoSearch}>
            {model.icon}
            <span className="sbi-choice-copy">
              <strong className="sbi-choice-text">{model.name}</strong>
              {model.meta && <small>{model.meta}</small>}
            </span>
            {kind === "image" ? <ChevronRight size={16} aria-hidden="true" /> : <Search size={15} aria-hidden="true" />}
          </button>
          {model.issue && <p role="status">{model.issue}</p>}
          {model.controls}
        </section>;
      })}
      {billing}
      {advice && <div className="sbi-advice" role="status">
        <Lightbulb size={16} aria-hidden="true" />
        <div><strong>生成建议</strong><p>{advice}</p></div>
      </div>}
    </div>
  );
}
