"use client";

import { useState } from "react";
import type { GovernancePayload } from "./super-admin-governance-panel";

const fieldLabels: Record<string, string> = {
  groupKey: "分组", label: "名称", description: "说明文字", riskLevel: "风险等级",
  stepUpRequired: "身份验证要求", sortOrder: "显示顺序", delegable: "可授权范围",
  dependencies: "关联权限", missing: "未登记", inactive: "已停用",
};

function catalogIssues(coverage: GovernancePayload["catalogCoverage"]) {
  const issues = (coverage.affectedPermissions || []).map(({ label, fields }) =>
    `「${label}」：${fields.map(field => fieldLabels[field] || "权限设置").join("、")}`);
  if (!issues.length) {
    if (coverage.missingCount) issues.push(`未登记权限 ${coverage.missingCount} 项`);
    if (coverage.inactiveCount) issues.push(`已停用权限 ${coverage.inactiveCount} 项`);
    for (const [field, count] of Object.entries(coverage.fieldMismatchCounts || {})) {
      if (count > 0) issues.push(`${fieldLabels[field] || "权限设置"}不一致 ${count} 项`);
    }
  }
  if (coverage.unknownCount) issues.push(`存在 ${coverage.unknownCount} 项当前版本未定义的权限`);
  if (coverage.codeContractMismatchCount) issues.push("当前版本的权限分组或顺序配置有误");
  return issues.length ? issues : ["已启用的权限目录与当前版本不一致"];
}

function profileIssues(health: GovernancePayload["health"]) {
  const issues: string[] = [];
  if (health.active_super_count !== 1) issues.push(`当前有 ${health.active_super_count} 个有效超级管理员，预期为 1 个`);
  const checks = [
    [health.missing_profile_count, "个管理员缺少授权记录"],
    [health.invalid_checksum_count, "份授权记录未通过完整性校验"],
    [health.noncanonical_profile_count, "份授权记录的权限组合不符合规则"],
    [health.orphan_profile_count, "份授权记录找不到所属账号"],
    [health.catalog_invalid_dependency_count, "个权限引用了无效的关联权限"],
    [health.catalog_cycle_count, "组权限存在循环依赖"],
  ] as const;
  for (const [count, label] of checks) if (count > 0) issues.push(count + label);
  return issues.length ? issues : ["账号授权状态未通过检查"];
}

export function AdminAuthorizationStatus({ payload, loading, readError, catalogReady, hasDraft }: {
  payload: GovernancePayload | null; loading: boolean; readError: string; catalogReady: boolean; hasDraft: boolean;
}) {
  const [copiedText, setCopiedText] = useState("");
  const [manualText, setManualText] = useState("");
  const recheck = hasDraft ? "请先撤销未保存的修改，再点「重新检查」。" : "点「重新检查」。";
  if (loading || readError || !payload) {
    return <p data-testid="admin-governance-health" data-health={loading ? "loading" : "unavailable"}
      role={readError && !loading ? "alert" : "status"} className="py-2 text-sm text-[var(--secondary-foreground)]">
      {loading ? "正在读取账号和权限…" : readError ? `权限资料读取失败。暂时无法添加管理员或保存授权。${readError} ${recheck}` : "等待读取账号和权限…"}
    </p>;
  }
  const catalogDetails = catalogReady ? [] : catalogIssues(payload.catalogCoverage);
  const accountDetails = payload.health.healthy ? [] : profileIssues(payload.health);
  const healthy = !catalogDetails.length && !accountDetails.length;
  const title = catalogDetails.length ? "暂时无法添加管理员或保存授权" : "账号授权记录需要修复";
  const instructions = [
    catalogDetails.length ? "请平台维护人员同步当前版本的权限目录。" : "",
    accountDetails.length ? "请平台维护人员核对账号与授权记录。" : "",
    hasDraft ? recheck : "处理后点「重新检查」。",
  ].join("");
  const text = [title, ...catalogDetails, ...accountDetails, instructions].join("\n");

  return <section data-testid="admin-governance-health" data-health={String(healthy)} aria-label="账号与权限状态">
    <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-b border-[var(--border)] pb-2 text-sm text-[var(--secondary-foreground)]">
      <span>管理员 <strong>{payload.administrators.length}</strong> 位</span>
      <span>有效超级管理员 <strong>{payload.health.active_super_count}</strong> 位</span>
      <span data-testid="admin-permission-catalog-summary" data-catalog-ready={String(catalogReady)}>
        已启用权限 <strong>{payload.catalogCoverage.databaseCount} / {payload.catalogCoverage.codeCount}</strong>
      </span>
    </div>
    {!healthy && <div role="alert" className="mt-3 border-l-2 border-amber-600 pl-3 text-sm">
      <p className="font-semibold">{title}</p>
      {catalogDetails.length > 0 && <p data-testid="admin-permission-catalog-drift" className="mt-1 break-words">权限目录差异：{catalogDetails.join("；")}。</p>}
      {accountDetails.length > 0 && <p data-testid="admin-permission-profile-drift" className="mt-1 break-words">{accountDetails.join("；")}。</p>}
      <p className="mt-1 text-[var(--secondary-foreground)]">{instructions}</p>
      <button type="button" className="mt-1 py-1 font-medium text-[var(--primary)] hover:underline"
        onClick={async () => {
          try { await navigator.clipboard.writeText(text); setCopiedText(text); setManualText(""); }
          catch { setManualText(text); setCopiedText(""); }
        }}>{copiedText === text ? "已复制问题说明" : "复制问题说明"}</button>
      {manualText === text && <textarea aria-label="可手动复制的问题说明" readOnly value={text}
        onFocus={event => event.target.select()} className="mt-1 block w-full rounded border p-2" />}
    </div>}
  </section>;
}
