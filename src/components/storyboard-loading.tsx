import { SubPageHeader } from "@/components/sub-page-header";
import type { ReactNode } from "react";
import styles from "@/app/storyboard-workbench/loading.module.css";

type Segment = { narration: string; imagePrompt: string; videoPrompt: string };

export function StoryboardLoading({ message, segments, children }: {
  message: string; segments?: readonly Segment[]; children?: ReactNode;
}) {
  return (
    <div className={`voice-studio-root vs-workbench ${styles.workspace}`} data-storyboard-route-loading>
      <SubPageHeader title="分镜工作台" workspaceHeader />
      <section className={styles.content} aria-label="分镜编辑区">
        <p role="status" className={styles.status}>
          <span className={styles.indicator} aria-hidden="true" />
          {message}
        </p>
        {children}
        {segments?.length ? (
          <ol className={styles.segments} aria-label="分镜文案预览">
            {segments.map((segment, index) => (
              <li key={index}>
                <strong>分段 {index + 1}</strong>
                <p>{segment.narration?.trim() || segment.imagePrompt || segment.videoPrompt}</p>
              </li>
            ))}
          </ol>
        ) : <div className={styles.preview} aria-hidden="true">
          <div className={styles.rail}>
            <span /><span /><span />
          </div>
          <div className={styles.editor}>
            <div className={styles.toolbar}><span /><span /></div>
            {[1, 2, 3].map((card) => (
              <div key={card} className={styles.card}><span /><span /><span /></div>
            ))}
          </div>
        </div>}
      </section>
    </div>
  );
}
