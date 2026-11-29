import type { ReactNode } from "react";
import styles from "./wallet-layout.module.css";

export function WalletPresets({ values, selected, onSelect, format }: {
  values: readonly number[];
  selected: number;
  onSelect: (value: number) => void;
  format: (value: number) => string;
}) {
  return <div className={styles.presets}>
    {values.map(value => <button key={value} type="button" aria-pressed={selected === value}
      onClick={() => onSelect(value)}>{format(value)}</button>)}
  </div>;
}

export function WalletPreview({ title, heading, amount, lines, action, disabled, onReview }: {
  title: string;
  heading: string;
  amount: string;
  lines: ReadonlyArray<readonly [string, ReactNode]>;
  action: string;
  disabled?: boolean;
  onReview: () => void;
}) {
  return <section className={styles.preview} aria-label={title}>
    <div className={styles.previewAmount}>
      <h3>{title}</h3>
      <div className={styles.amountCaption}>{heading}</div>
      <p className={styles.amount}>{amount}</p>
    </div>
    <dl className={styles.previewDetails}>
      {lines.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    <div className={styles.previewFooter}>
      <button type="button" className={styles.primaryButton} disabled={disabled} onClick={onReview}>{action}</button>
    </div>
  </section>;
}
