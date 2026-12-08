import { SubPageHeader } from "@/components/sub-page-header";
import styles from "./loading.module.css";

export default function StoryboardWorkbenchLoading() {
  return (
    <div className={`voice-studio-root vs-workbench ${styles.workspace}`} data-storyboard-route-loading>
      <SubPageHeader title="分镜工作台" workspaceHeader />
      <section className={styles.content} aria-label="分镜编辑区">
        <p role="status" className={styles.status}>
          <span className={styles.indicator} aria-hidden="true" />
          正在打开分镜工作台…
        </p>
        <div className={styles.preview} aria-hidden="true">
          <div className={styles.rail}>
            <span /><span /><span />
          </div>
          <div className={styles.editor}>
            <div className={styles.toolbar}><span /><span /></div>
            {[1, 2, 3].map((card) => (
              <div key={card} className={styles.card}><span /><span /><span /></div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
