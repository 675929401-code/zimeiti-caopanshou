"use client";

import { ArrowUpRight, ChevronRight, Film, Image as ImageIcon } from "lucide-react";
import styles from "./storyboard-configuration.module.css";

const modelStages = [
  {
    id: "storyboard-image",
    label: "分镜生图",
    description: "画面、比例与参考图",
    icon: ImageIcon,
  },
  {
    id: "storyboard-video",
    label: "分镜生视频",
    description: "镜头时长与运动表现",
    icon: Film,
  },
] as const;

export function StoryboardConfigurationHeader({
  memberHref,
  activeSurface,
  onSelect,
}: {
  memberHref?: string;
  activeSurface: "storyboard-image" | "storyboard-video";
  onSelect: (surface: "storyboard-image" | "storyboard-video") => void;
}) {
  return (
    <div className={styles.headerGroup} data-testid="workspace-storyboard-design">
      <header className={styles.hero} data-testid="workspace-page-header">
        <div className={styles.heroContent}>
          <h2>AI 分镜工作台</h2>
          <p>管理会员制作分镜图、生成镜头视频时可选的模型，以及可复用的角色参考。</p>
          {memberHref && (
            <a href={memberHref} target="_blank" rel="noopener noreferrer" data-testid="workspace-member-entry" className={styles.previewLink}>
              打开会员工作台 <ArrowUpRight size={17} aria-hidden="true" />
            </a>
          )}
        </div>
      </header>

      <nav
        aria-label="分镜工作台配置"
        className={styles.stages}
        data-testid="workspace-member-mapping"
      >
        {modelStages.map(({ id, label, description, icon: Icon }) => (
          <button key={id} type="button" className={styles.stage} aria-pressed={activeSurface === id}
            aria-controls="workspace-editor" data-testid={`workspace-tab-surface-${id}`} onClick={() => onSelect(id)}>
            <Icon size={21} className={styles.stageIcon} aria-hidden="true" />
            <span><strong>{label}</strong><small>{description}</small></span>
            <ChevronRight size={17} className={styles.indicator} aria-hidden="true" />
          </button>
        ))}
      </nav>
    </div>
  );
}
