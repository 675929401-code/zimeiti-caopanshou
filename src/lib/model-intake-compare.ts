import { isExchangeType } from "./model-exchange";
import { modelSheetRow, SHEET_HEADERS, type SheetCell } from "./model-exchange-sheet";

const priceColumns = [
  "基础成本","基础售价","输入成本/百万","输出成本/百万","缓存读成本/百万","缓存写成本/百万","毛利率%",
  "分档成本 JSON","分档售价 JSON","参考图成本/张","参考图售价/张",
] as const;
const bindingColumns = ["站点分组", "渠道分组", "API 协议", "API 接口地址", "提交路径", "查询路径", "计费单位"] as const;
const kindLabel: Record<string, string> = {text:"对话",drawing:"生成／绘图",video:"视频"};
type Data = Record<string, unknown>;

function origin(value: SheetCell | unknown) {
  try { return new URL(String(value)).origin; } catch { return ""; }
}

function changed(label: string, before: SheetCell, after: unknown) {
  if (after === "" || after === null || after === undefined) return false;
  if (label.endsWith(" JSON")) {
    try {
      const current: Record<string, unknown> = before ? JSON.parse(String(before)) : {};
      const next: Record<string, unknown> = JSON.parse(String(after));
      return Object.entries(next).some(([key, value]) => String(current[key] ?? "") !== String(value));
    } catch { return true; }
  }
  return String(before) !== String(after);
}

export function compareCollectedModels(
  rows: Array<{ row: number; values: Data }>,
  pool: Array<Data>,
) {
  const current = pool.flatMap(model => isExchangeType(model.model_type) ? [modelSheetRow(model.model_type, model)] : []);
  const at = (row: SheetCell[], label: typeof SHEET_HEADERS[number]) => row[SHEET_HEADERS.indexOf(label)] ?? "";
  return rows.map(({ row, values }) => {
    const site = origin(values["站点网址"] || values["API 接口地址"]);
    const model = String(values["上游模型标识"] || "").trim();
    const type = kindLabel[String(values["模型类型"])] || values["模型类型"];
    if (!site || !model || !type) return { row, model, message: "补充站点、类型和上游模型标识后再核对" };
    let matches = current.filter(entry => at(entry,"站点网址") === site && at(entry,"上游模型标识") === model && at(entry,"模型类型") === type);
    if (!matches.length) return { row, model, message: "池内未找到同站点、同类型的模型。核实后可标为导入" };
    const rowId = String(values["记录 ID"] || "");
    if (rowId) {
      matches = matches.filter(entry => at(entry,"记录 ID") === rowId);
      if (!matches.length) return { row, model, message: "记录 ID 与当前模型部署不匹配，请重新导出基线" };
    }
    if (!rowId && matches.length > 1) {
      const group = values["渠道分组"] || values["站点分组"];
      matches = matches.filter(entry => group && (at(entry,"渠道分组") === group || at(entry,"站点分组") === group));
      if (matches.length !== 1) return { row, model, message: "同一模型有多个部署。请填写原记录 ID，确认比较目标" };
    }
    const [existing] = matches;
    const changes = [...bindingColumns,...priceColumns].filter(label => changed(label, at(existing,label), values[label]));
    return { row, model, message: changes.length ? "与当前配置有差异：" + changes.join("、") : "已填写项目与当前配置一致" };
  });
}
