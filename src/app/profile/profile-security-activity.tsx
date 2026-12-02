import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import styles from "./profile-layout.module.css";

interface SignInRecord {
  id: string;
  createdAt: string;
  device: string;
  method: "password" | "email_code" | "unknown";
  status: "success" | "failed" | "unknown";
}

type History = { state: "loading" } | { state: "unavailable" } | { state: "ready"; records: SignInRecord[] };

const loginMethod = { password: "密码登录", email_code: "邮箱验证码", unknown: "账号登录" };
const loginStatus = { success: "成功", failed: "未成功", unknown: "未记录" };

export function ProfileSecurityActivity({ token, formatTime }: { token: string; formatTime: (date: string) => string }) {
  const [history, setHistory] = useState<History>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/user/security-activity", {
          cache: "no-store",
          headers: { Authorization: "Bearer " + token },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("LOGIN_ACTIVITY_UNAVAILABLE");
        const data: { records?: SignInRecord[] } = await response.json();
        if (!Array.isArray(data.records)) throw new Error("LOGIN_ACTIVITY_UNAVAILABLE");
        if (!controller.signal.aborted) setHistory({ state: "ready", records: data.records });
      } catch {
        if (!controller.signal.aborted) setHistory({ state: "unavailable" });
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, token]);

  return (
    <section className={styles.section} aria-labelledby="profile-security-activity-title">
      <header className={styles.sectionHeader}>
        <h2 id="profile-security-activity-title">最近登录</h2>
      </header>
      {history.state === "loading" ? <p className={styles.activityState} role="status">正在读取登录记录…</p>
        : history.state === "unavailable" ? (
          <div className={styles.activityState} role="alert">
            登录记录暂时无法读取。
            <Button variant="link" size="sm" onClick={() => { setHistory({ state: "loading" }); setAttempt(value => value + 1); }}>重试</Button>
          </div>
        ) : history.records.length === 0 ? <p className={styles.activityState}>暂无登录记录</p>
        : <div className={styles.tableFrame}>
          <table className={styles.records + " " + styles.activityTable} aria-label="最近登录记录">
            <thead><tr><th scope="col">时间</th><th scope="col">登录方式</th><th scope="col">设备</th><th scope="col">结果</th></tr></thead>
            <tbody>{history.records.map(record => (
              <tr key={record.id}>
                <td className={styles.quiet}>
                  {Number.isFinite(Date.parse(record.createdAt)) ?
                    <time dateTime={record.createdAt}>{formatTime(record.createdAt)}</time> : "时间未记录"}
                </td>
                <td>{loginMethod[record.method] ?? loginMethod.unknown}</td>
                <td className={styles.quiet}>{record.device}</td>
                <td>{loginStatus[record.status] ?? loginStatus.unknown}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>}
    </section>
  );
}
