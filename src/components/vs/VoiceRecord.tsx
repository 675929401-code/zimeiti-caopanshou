import type { ReactNode } from 'react';
import styles from './VoiceRecord.module.css';

/** Only the grooves move. The label, transport icon and hit area stay still. */
export default function VoiceRecord({ speaker, playing, label, children }: {
  speaker: string;
  playing: boolean;
  label?: ReactNode;
  children: ReactNode;
}) {
  let tone = 0;
  for (let i = 0; i < speaker.length; i++) tone = (tone * 31 + speaker.charCodeAt(i)) % 6;
  return (
    <span className={styles.record} data-playing={playing} data-tone={tone} aria-hidden="true">
      <span className={styles.label}>{label}</span>
      <span className={styles.transport} data-portrait={!!label}>{children}</span>
    </span>
  );
}
