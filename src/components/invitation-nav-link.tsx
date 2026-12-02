import Link from "next/link";
import { DEFAULT_INVITATION_NAV_COPY, type InvitationNavCopy } from "@/lib/invitation-nav-copy";
import styles from "./invitation-nav-link.module.css";

export function InvitationNavLink({ copy, preview = false }: { copy?: InvitationNavCopy; preview?: boolean }) {
  const title = copy?.title || DEFAULT_INVITATION_NAV_COPY.title;
  const firstLine = copy?.firstLine || DEFAULT_INVITATION_NAV_COPY.firstLine;
  const secondLine = copy?.secondLine || DEFAULT_INVITATION_NAV_COPY.secondLine;
  const content = (
    <>
      <span className={styles.gift} aria-hidden="true">
        <span className={styles.burst}>
          {Array.from({ length: 7 }, (_, index) => <i key={index} />)}
        </span>
        <i className={styles.box} />
        <i className={styles.ribbon} />
        <span className={styles.cap}>
          <i className={styles.bow} />
          <i className={styles.lid} />
        </span>
      </span>
      <span className={styles.copy}>
        <span className={styles.title}>{title}</span>
        <span className={styles.tagline} data-rotate={firstLine !== secondLine} aria-hidden="true">
          <span>{firstLine}</span>
          <span>{secondLine}</span>
        </span>
      </span>
    </>
  );
  return preview
    ? <span className={styles.link} aria-hidden="true">{content}</span>
    : <Link href="/profile?tab=invitation" prefetch={false} className={styles.link}>{content}</Link>;
}
