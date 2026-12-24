import Link from "next/link";
import { ToolsPageHeader } from "./tools-page-header";
import { TOOL_TABS } from "./toolbox-tabs";
import styles from "./tools.module.css";
import navigation from "./tools-navigation.module.css";

export function ToolboxOpening() {
  return (
    <div className={styles.page} data-page="tools" data-workspace-loading>
      <ToolsPageHeader title="效率工具" />
      <main className={styles.main}>
        <section className={styles.workbenchFrame} aria-label="效率工具工作区">
          <div className={navigation.dock}>
            <nav className={styles.toolRail} aria-label="工具功能">
              <div className={navigation.tabs}>
                {TOOL_TABS.map(({ id, label, detail, Icon }) => (
                  <Link key={id} prefetch={false} href={`/tools?tab=${id}`} data-tool-choice={id} aria-label={label}>
                    <span className={navigation.icon}><Icon aria-hidden="true" /></span>
                    <span className={navigation.caption}><strong>{label}</strong><small>{detail}</small></span>
                  </Link>
                ))}
              </div>
            </nav>
            <div className={navigation.feature} aria-hidden="true" />
          </div>
          <section className={styles.stage} aria-busy="true">
            <p className={styles.loading} role="status">正在打开编辑区…</p>
          </section>
        </section>
      </main>
    </div>
  );
}
