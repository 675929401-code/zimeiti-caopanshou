export type ExtractionMember = { username: string | null; display_name: string | null };
export type BillEntry = {
  id: string | number; operation_kind: string; status: string; amount: number | string;
  balance_after: number | string | null; created_at: string; completed_at: string | null;
  description: string;
};
export type ExtractionBill = {
  recordId: string; requestId: string; memberId: string; member: ExtractionMember | null;
  kind: string; state: string; createdAt: string; subject: string; entries: BillEntry[];
};

export function memberLabel(member: ExtractionMember | null | undefined) {
  return member?.display_name?.trim() || member?.username?.trim() || "账号资料缺失";
}

export function taskLabel(kind: string) {
  const names: Record<string, string> = { single: "单条提取", batch: "主页批量提取", search: "关键词搜索", coze: "工作流提取", video: "视频提取", text: "文案提取" };
  return names[kind] || "提取任务";
}

export function operationLabel(entry: BillEntry) {
  return entry.operation_kind === "cash_refund" ? "现金退款" : "现金扣款";
}

export function entryStatus(entry: BillEntry) {
  return entry.status === "completed" ? "已入账" : entry.status === "processing" ? "处理中" : "待核实";
}

export function billTime(value: string | null | undefined) {
  if (!value || Number.isNaN(Date.parse(value))) return "—";
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(value)).replaceAll("/", "-");
}

export function billMoney(value: number | string | null) {
  if (value == null || value === "" || !Number.isFinite(Number(value))) return "—";
  return "¥" + Number(value).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

export function extractionBillCsv(bill: ExtractionBill) {
  const columns = ["会员名称", "登录账号", "会员编号", "任务类型", "提交内容摘要", "请求编号", "对账记录号", "任务状态", "提交时间（北京时间）", "钱包流水号", "业务", "流水状态", "金额（元）", "入账后余额（元）", "发生时间（北京时间）", "备注"];
  const task = [memberLabel(bill.member), bill.member?.username, bill.memberId, taskLabel(bill.kind), bill.subject, bill.requestId, bill.recordId,
    ({failed_unknown: "结果待确认", running: "运行中", succeeded: "已成功", failed: "已失败"} as Record<string, string>)[bill.state] || "待核实", billTime(bill.createdAt)];
  const rows = bill.entries.length ? bill.entries.map(entry => [
    ...task, entry.id, operationLabel(entry), entryStatus(entry), entry.amount, entry.balance_after, billTime(entry.completed_at || entry.created_at), entry.description,
  ]) : [[...task, "", "", "未找到对应现金流水", "", "", "", "扣款与退款情况待核对"]];
  return "\uFEFF" + [columns, ...rows].map(row => row.map(value => {
    const raw = String(value ?? "");
    const safe = /^[\s]*[=+@-]/u.test(raw) && typeof value !== "number" ? "'" + raw : raw;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n") + "\r\n";
}
