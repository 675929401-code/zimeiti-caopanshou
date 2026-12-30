import { storyboardWait, type WaitInput } from "@/lib/storyboard-wait";

export function StoryboardWait({ label, ...props }: WaitInput & { label: string }) {
  const wait = storyboardWait(props);
  const measured = wait.measured !== undefined;
  const value = measured ? "上游回报 " + wait.measured + "%" : "";
  return (
    <div className="sbw-wait-meter" title={wait.source}>
      <div className="sbw-render-progress" data-indeterminate={wait.fill === undefined ? "true" : undefined}
        role="progressbar" aria-label={label + (measured ? "上游进度" : "等待时间预估")}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={wait.measured}
        aria-valuetext={[value, wait.label, wait.hint].filter(Boolean).join("，")}>
        <span style={wait.fill === undefined ? undefined : { width: wait.fill + "%" }} />
      </div>
      <div className="sbw-wait-label">
        <small>{wait.label}</small><small>{wait.hint}</small>
      </div>
      {measured && <small className="sbw-render-progress-label">{value}</small>}
    </div>
  );
}
