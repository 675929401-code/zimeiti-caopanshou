import { spawn } from "node:child_process";
import path from "node:path";

/**
 * 本地预览保存智能体后，把提示词与生成行为字段异步推送到云端配置库，
 * 使线上立即加载最新提示词。仅本地验收进程生效：
 * - 生产进程不执行（LOCAL_ACCEPTANCE_PREVIEW 不为 true）；
 * - 未注入云端配置时不执行；
 * - 派生进程失败不影响本地保存结果。
 */
export function schedulePromptSyncPush(agentId: string): void {
  if (!agentId) return;
  if (process.env.LOCAL_RUNTIME_PROFILE !== "local-acceptance") return;
  if (process.env.LOCAL_ACCEPTANCE_PREVIEW !== "true") return;
  const root = process.env.LOCAL_ACCEPTANCE_SOURCE_ROOT || "";
  const url = process.env.PROMPT_SYNC_CLOUD_URL || "";
  const key = process.env.PROMPT_SYNC_CLOUD_KEY || "";
  if (!root || !url || !key || !/^https:\/\//u.test(url)) return;
  try {
    const child = spawn(
      process.execPath,
      [path.join(root, "scripts", "sync-agent-prompts.mjs"), "--mode=push", `--agent=${agentId}`, "--apply"],
      {
        cwd: root,
        detached: true,
        stdio: "ignore",
        env: { ...process.env, PROMPT_SYNC_CLOUD_URL: url, PROMPT_SYNC_CLOUD_KEY: key },
      },
    );
    child.unref();
  } catch {
    // 远端同步失败时保留本地保存结果，下一次启动的 pull 会再对齐。
  }
}
