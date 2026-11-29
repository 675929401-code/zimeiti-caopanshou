"use client";

import { ChevronRight, ExternalLink } from "lucide-react";
import type { WorkspaceProjectId, WorkspaceProjectNavigationEntry } from "@/lib/workspace-project-navigation";
import styles from "./workspace-configuration.module.css";

type OverviewItem = { title: string; description: string; action: string; target: string };
type Overview = { description: string; items?: readonly OverviewItem[] };

const overviews: Partial<Record<WorkspaceProjectId, Overview>> = {
  cover: {
    description: "管理会员制作封面时能选的图片模型，以及用于解读脚本、生成画面的封面模板。",
  },
  "free-canvas": {
    description: "管理自由画布的图片与视频节点。当前仅向管理员开放预览，普通会员看到开发中提示。",
  },
  video: {
    description: "维护会员视频创作页的模型选择器与页面标题。",
  },
  film: {
    description: "管理影视工坊项目内的画面制作。剧本、角色、场景和分镜项目仍由会员在工坊内编辑。",
  },
  "publish-center": {
    description: "配置会员发布时能看到的平台、排列顺序和可用渠道。",
  },
  commerce: {
    description: "从带货首页的会员卡片进入配置，管理编导、模型路由与发布版本。",
  },
  voice: {
    description: "管理会员语音合成所用的音色、计费和服务配置。",
    items: [
      { title: "会员音色目录", description: "查询已收录的音色并管理可用状态。", action: "管理音色", target: "workspace-voice-catalog" },
      { title: "合成与克隆计价", description: "调整服务模型的计费单位、单价和启用状态。", action: "管理计价", target: "workspace-voice-pricing" },
    ],
  },
  tools: {
    description: "按会员看到的工具查看当前入口与执行配置。需要接入第三方服务时，可在下方管理插件。",
  },
  "marketplace-navigation": {
    description: "维护会员端一级导航的名称、可见性和顺序。发布后从首页对照实际展示。",
  },
  presets: {
    description: "审核角色参考图并发布为官方预设。会员可在分镜工作台的角色参考中使用。",
  },
  "cover-templates": {
    description: "维护会员封面工作台中的风格与拆解规则，发布后应用于此后的封面分析和生成。",
  },
};

export function WorkspaceConfigurationOverview({ project, memberHref }: {
  project: WorkspaceProjectNavigationEntry;
  memberHref?: string;
}) {
  const overview = overviews[project.id];
  const items = overview?.items;

  return <>
    <header className={styles.hero} data-testid="workspace-page-header">
      <div className={styles.heroRow}>
        <div>
          <h2>{project.label}</h2>
          <p>{overview?.description ?? project.description}</p>
        </div>
        {memberHref && <a href={memberHref} target="_blank" rel="noopener noreferrer" data-testid="workspace-member-entry" className={styles.button}>
          <ExternalLink size={16} aria-hidden="true" />{project.id === "free-canvas" ? "打开管理员预览" : "打开会员页面"}
        </a>}
      </div>
    </header>
    {items?.length ? <section className={styles.overview} aria-label="会员功能对应设置" data-testid="workspace-member-mapping">
      {items.map(item => <article key={item.target} className={styles.overviewItem}>
        <h3>{item.title}</h3><p>{item.description}</p>
        <button type="button" onClick={() => {
          (document.getElementById(item.target) ?? document.getElementById("workspace-specialized"))?.scrollIntoView({ block: "start" });
        }}>{item.action}<ChevronRight size={14} aria-hidden="true" /></button>
      </article>)}
    </section> : null}
  </>;
}
