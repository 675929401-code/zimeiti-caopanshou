import { MediaHistoryWorkspace } from "@/components/media-history-workspace";
import { MEDIA_HISTORY_CATEGORY_KEYS, type MediaHistoryCategoryKey } from "@/lib/media-history-contract";
import styles from "./media-history.module.css";

const labels: Record<MediaHistoryCategoryKey, string> = {
  "video-production": "视频创作",
  "storyboard-workbench": "分镜编排",
  "cover-studio": "封面设计",
  "agent-output": "智能体图片",
  "short-drama": "影视工坊",
  "image-workbench": "旧生图工作台",
  "digital-human": "数字人",
  "free-canvas": "自由画布",
  "commerce-agent": "带货创作",
  "publish-center": "发布中心",
  "other-tools": "其他工具",
};

export default async function MediaHistoryPage({ searchParams }: { searchParams: Promise<{ source?: string | string[] }> }) {
  const { source } = await searchParams;
  const category = MEDIA_HISTORY_CATEGORY_KEYS.find(key => key === source && key !== "commerce-agent");
  if (category) return <MediaHistoryWorkspace key={category} workspaceCategory={category} />;

  return <main className={styles.main}>
    <header>
      <h1>作品历史</h1>
      <p>选择作品来源</p>
    </header>
    <nav className={styles.filterButtons} aria-label="选择历史来源">
      {Object.entries(labels).map(([key, label]) => <a key={key} className={styles.filterButton}
        href={key === "commerce-agent" ? "/commerce" : "/media-history?source=" + key}>{label}</a>)}
    </nav>
  </main>;
}
