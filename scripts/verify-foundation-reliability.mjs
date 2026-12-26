// Run from a checkout with Node 24. No live orders, provider credentials,
// signed-in browser or business database should be needed by these checks.
// Add --standalone to check the packaged worker modules after a local build.
// Add --local-preview to also read the local public video model catalog.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const localPreview = process.argv.includes("--local-preview");
const cases = [
  // 导航及会话
  "verify-client-bootstrap-cache.ts",
  "verify-marketplace-layout-contract.ts",
  "verify-root-layout-performance.ts",
  "verify-auth-me-readonly-contract.ts",
  "verify-sidebar-home-entry-contract.mjs",
  "verify-agent-favorites-contract.mjs",
  "verify-navigation-performance-contract.ts",
  "verify-local-customer-session-isolation-zero-network.mjs",
  // 对话及工具
  "verify-chat-stream-delivery-contract.ts",
  "verify-chat-stream-wait-behavior.ts",
  "verify-chat-streaming-monotonic.ts",
  "verify-extraction-feature-lock.mjs",
  "verify-chat-reliability-lock.mjs",
  "verify-chat-reliability-lock-zero-network.mjs",
  "verify-cover-review-client-zero-network.mjs",
  "verify-chat-client-reliability-zero-cost.ts",
  // 模型与创作
  "verify-video-workspace-catalog-zero-network.ts",
  "verify-storyboard-mode-and-chain-readback-zero-network.mjs",
  "verify-storyboard-project-save-rate-limit-zero-network.mjs",
  "verify-storyboard-video-resolution-labels-zero-network.ts",
  "verify-storyboard-automatic-video-inputs-zero-network.ts",
  "verify-native-agent-runtime-config.ts",
  "verify-native-agent-sdk-runtime.ts",
  "verify-video-page-chain-safety.ts",
  "verify-video-workbench-ergonomics.mjs",
  "verify-video-duration-behavior-notice.ts",
  "verify-media-public-model-pricing-contract.ts",
  "verify-media-history-cache-concurrency.ts",
  // 中断恢复及重复请求
  "verify-gpt-image-exactly-once.ts",
  "verify-llm-durable-exactly-once.ts",
  "verify-storyboard-image-recovery.mjs",
  "verify-storyboard-tracking-recovery.mjs",
  "verify-video-finalizing-recovery.ts",
  "verify-video-refresh-recovery.ts",
  "verify-video-history-worker-recovery.mjs",
  "verify-video-lastframe-recovery.mjs",
  "verify-video-provider-progress.mjs",
  "verify-video-submission-expiry-contract.mjs",
  // 后台与账单
  "verify-admin-capability-concealment.mjs",
  "verify-admin-button-failure-feedback.mjs",
  "verify-admin-draft-receipts-zero-network.mjs",
  "verify-payment-config-roundtrip-zero-network.mjs",
  "verify-payment-config-control-plane.ts",
  "verify-unified-model-billing.ts",
  "verify-credits-public-transactions-zero-network.mjs",
  "verify-admin-settings-save-receipt.mjs",
  "verify-public-settings-boundary.ts",
  "verify-public-billing-explanation-zero-network.ts",
  "verify-platform-settings-runtime-consumers-zero-network.mjs",
  "verify-admin-recharge-ledger-contract.mjs",
  "verify-admin-navigation-contract.ts",
  "verify-admin-navigation-information-architecture.ts",
  "verify-admin-member-ui-permissions.ts",
  "verify-menu-lifecycle-zero-network.mjs",
  "verify-cover-settings-sync-zero-network.ts",
  "verify-platform-settings-other-user-consumers-zero-network.mjs",
  "verify-platform-settings-user-requests-zero-network.mjs",
  "verify-admin-model-candidate-ui-zero-network.ts",
  "verify-admin-model-price-and-publish-zero-network.mjs",
  "verify-model-maintenance-zero-network.ts",
  "verify-llm-model-validation-gate.ts",
  "verify-llm-diagnostic-route-isolation.ts",
  "verify-llm-vision-validation-zero-network.mjs",
  "verify-text-pricing-settlement-zero-network.mjs",
  "verify-llm-reservation-margin-guard.ts",
  "verify-model-pool-mutation-http-zero-network.mjs",
  "verify-chat-public-model-switching-zero-cost.ts",
  "verify-youcai-agent-send-chain.ts",
  "verify-payment-recharge-evidence.ts",
  "verify-payment-refund-exactly-once.mjs",
  "verify-payment-callback-request-bounds.ts",
  "verify-publishing-studio-boundaries-zero-network.mjs",
  "verify-publishing-studio-review-zero-network.mjs",
  "verify-voice-workspace-p1-zero-cost.mjs",
  "verify-cover-completed-recovery-zero-network.mjs",
  "verify-cover-catalog-recovery-zero-network.mjs",
  "verify-member-recharge-timeline-contract.ts",
  "verify-admin-agent-sort-facets-local.mjs",
  "verify-staged-local-preview.mjs",
  "verify-member-feature-auth-initialization-zero-network.mjs",
  "verify-admin-command-center-concealment.mjs",
  "verify-admin-command-center-contract.ts",
  "verify-admin-llm-reconciliation-contract.mjs",
  "verify-payment-create-idempotency-faults.ts",
  "verify-production-client-idempotency.ts",
  "verify-workspace-order-and-video-reconciliation-contract.mjs",
  "verify-user-transactions-payment-orders-zero-network.mjs",
  "verify-video-history-unsettled-billing-protection-zero-network.mjs",
  "verify-admin-agent-reorder-permissions-zero-network.mjs",
  "verify-payment-atomic-hardening.ts",
  "verify-payment-reconciliation-hardening.ts",
  "verify-admin-inquiry-evidence.ts",
  "verify-video-budget-reservation-atomic.ts",
  "verify-video-terminal-billing-p0.ts",
  "verify-voice-wallet-authorization-p0.ts",
  "verify-voice-actual-model-billing.ts",
  "verify-image-generation-db-idempotency.ts",
  "verify-image-rejection-billing-zero-cost.ts",
  "verify-commerce-member-billing-lifecycle.ts",
  "verify-commerce-voice-billing-boundary.ts",
  "verify-member-billing-boundaries.ts",
  "verify-full-financial-reconciliation-contract.ts",
];

function checkStandalone() {
  const output = path.join(root, ".next");
  const standalone = realpathSync(path.join(output, "standalone"));
  const id = directory => readFileSync(path.join(directory, "BUILD_ID"), "utf8").trim();
  const build = id(output);
  assert.ok(build);
  assert.equal(id(path.join(standalone, ".next")), build);
  const entry = path.join(standalone, "integrations/aitoearn-agent-runtime/package.json");
  const lookup = createRequire(entry);
  // Node can silently fall back to the checkout's node_modules. Reject that
  // match, including symlinks pointing back outside the standalone output.
  for (const file of [entry, lookup.resolve("@anthropic-ai/claude-agent-sdk"), lookup.resolve("zod")]) {
    const relative = path.relative(standalone, realpathSync(file));
    assert.ok(relative && !path.isAbsolute(relative) && !relative.startsWith(".." + path.sep), "Worker dependency outside standalone");
    assert.ok(statSync(file).isFile() && statSync(file).size > 0);
  }
  console.log("PASS packaged worker dependencies", build);
}

const failures = [];
for (const file of cases) {
  const args = file.endsWith(".ts") ? ["scripts/run-node-maintenance-tsx.mjs"] : [];
  const result = spawnSync(process.execPath, [...args, "scripts/" + file], {
    cwd: root, windowsHide: true, timeout: 120_000, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, VIDEO_PAGE_STATIC_ONLY: localPreview ? "0" : "1", BASE_URL: "http://127.0.0.1:5000" },
  });
  const passed = !result.error && result.status === 0 && !/^SKIP\b/im.test(result.stdout);
  console.log(passed ? "PASS" : "FAIL", file);
  if (!passed) {
    failures.push(file);
    console.error(result.error?.message || result.stderr?.slice(0, 900) || result.stdout?.slice(-900));
  }
}
console.log("Foundation checks", cases.length - failures.length, "/", cases.length, localPreview ? "(local preview)" : "(isolated)");
if (failures.length) process.exitCode = 1;
if (process.argv.includes("--standalone")) checkStandalone();
