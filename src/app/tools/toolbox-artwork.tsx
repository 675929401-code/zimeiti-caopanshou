import Image from "next/image";
import { TOOL_TABS } from "./toolbox-tabs";
import styles from "./tools-navigation.module.css";

export function ToolboxArtwork({ activeTab }: { activeTab: (typeof TOOL_TABS)[number]["id"] }) {
  return (
    <div className={styles.artwork} aria-hidden="true">
      {TOOL_TABS.map(({ id }) => (
        <Image
          key={id}
          src={`/assets/tools-workbench/${id}.webp`}
          alt=""
          fill
          unoptimized
          loading="eager"
          data-tool-art={id}
          data-active={id === activeTab ? "true" : undefined}
        />
      ))}
    </div>
  );
}
