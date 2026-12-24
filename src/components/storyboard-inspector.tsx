"use client";

import { ChevronLeft, ChevronsUpDown } from "lucide-react";
import type { ReactNode } from "react";

type ModelSummary = {
  name: string;
  description: string;
  icon?: ReactNode;
  detail?: string;
  controls: ReactNode;
  issue?: string;
  disabled?: boolean;
};

export function StoryboardInspector({ image, video, billing, imagePickerOpen, onImagePicker }: {
  image: ModelSummary;
  video: Pick<ModelSummary, "name" | "description" | "issue" | "controls">;
  billing: ReactNode;
  imagePickerOpen: boolean;
  onImagePicker: (open: boolean) => void;
}) {
  if (imagePickerOpen) return (
    <button type="button" className="sbi-back" onClick={() => onImagePicker(false)}>
      <ChevronLeft size={16} aria-hidden="true" /> 返回生成设置
    </button>
  );

  return (
    <div className="sbi-inspector">
      <section className="sbi-section" aria-label="生图模型设置">
        <div className="sbi-heading">
          <h3>生图模型</h3>
          {image.detail && <span title={image.detail}>{image.detail}</span>}
        </div>
        <button type="button" className="sbi-choice" data-picker="image"
          aria-label={`切换生图模型，当前${image.name}`} aria-description={image.description} title={image.description}
          disabled={image.disabled} onClick={() => onImagePicker(true)}>
          {image.icon}
          <strong className="sbi-choice-text">{image.name}</strong>
          <ChevronsUpDown size={16} aria-hidden="true" />
        </button>
        {image.issue && <p role="status">{image.issue}</p>}
        {image.controls}
      </section>
      <section className="sbi-section" aria-label="视频模型设置">
        <div className="sbi-heading">
          <h3>视频设置</h3>
          <span title={video.description}>{video.name}</span>
        </div>
        {video.issue && <p role="status">{video.issue}</p>}
        {video.controls}
      </section>
      {billing}
    </div>
  );
}
