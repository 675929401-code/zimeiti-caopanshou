import { exchangeRecord } from "./model-exchange";
import { SHEET_HEADERS, MODEL_SHEET_GUIDE, sheetToModelManifest, type SheetCell } from "./model-exchange-sheet";

export const PRICE_SHEET = "价格明细";
export const INTAKE_FIELDS = ["采集编号", "资料来源", "采集备注", "上下文 Token"] as const;
export const PRICE_HEADERS = ["采集编号", "模型名称", "计价项", "分辨率", "使用条件", "计费单位", "成本价（元）", "销售价（元）"] as const;

export const MODEL_TYPE_SHEETS = [
  { name: "生图模型", label: "生成／绘图", type: "drawing" },
  { name: "对话模型", label: "对话", type: "text" },
  { name: "视频模型", label: "视频", type: "video" },
] as const;
const mainFront = ["渠道字母", "中转站或服务商", "站点网址", "模型名称", "采集备注", "上游模型标识", "站点分组", "计费单位", "采集编号", "操作", "API 协议", "API 凭据引用"];
const advancedFields = ["模型类型", "资料来源", "毛利率%", "上下文 Token"];
export const INTAKE_HEADERS = [...mainFront, ...advancedFields, ...SHEET_HEADERS.filter(label => !mainFront.includes(label) && !advancedFields.includes(label))];
export const INTAKE_GUIDE = [
  ["模型交换模板 v3","生图、对话和视频各一张表，每行一个部署。价格明细按采集编号关联。"],
  ["填写最低要求","填写对应模型页的上游标识、计费单位、同类 API 凭据引用及报价。资料未齐时保留待补资料。"],
  ["报价填写","统一人民币。按次填元/次，按时长填元/输出秒，按 Token 分输入、输出、缓存读写填元/百万Token。"],
  ["对话售价","对话生成目前按 Token 结算。输入、输出、缓存成本分行，对话页输入毛利率，平台计算售价。上游按次报价可先登记待适配。"],
  ["素材规格","规格计价填分辨率，例如 720p。视频 Token 规格分有参考视频与无参考视频。参考图另填元/张。"],
  ["填写操作","可填写待补资料、导入、核对变更或仅查阅。核对变更显示本次资料与当前部署的差异。"],
  ["凭据与分组","同站点、同基础地址、同协议、同分组方可复用凭据。首次接入渠道请在后台建立受控凭据。"],
  ["新增编号","复制模型行时新建采集编号，价格明细同步用同一编号，便于多档报价对齐。"],
  ...MODEL_SHEET_GUIDE.filter(row=>["上传方式","候选及展示","批量范围"].includes(row[0])),
];

type IntakeField = typeof INTAKE_FIELDS[number];
export type IntakeNote = Partial<Record<IntakeField, SheetCell>>;

// Prices project into the existing server-side pricing model only after review.
const simplePrices = [
  ["基础", 9, 10], ["输入", 11, 12], ["输出", 13, 14],
  ["缓存读", 15, 16], ["缓存写", 17, 18], ["参考图", 22, 23],
] as const;

function jsonRates(value: SheetCell | undefined) {
  if (!value) return {};
  return exchangeRecord(JSON.parse(String(value)));
}

export function intakeWorkbookRows(rows: SheetCell[][], notes?: IntakeNote[]) {
  const modelRows: SheetCell[][] = [INTAKE_HEADERS];
  const priceRows: SheetCell[][] = [[...PRICE_HEADERS]];
  for (const [index, original] of rows.entries()) {
    const row = [...original];
    const note = notes?.[index];
    const code = note?.["采集编号"] || "M" + String(index + 1).padStart(4, "0");
    const name = row[6] ?? "";
    const unit = row[8] ?? "";
    const ratesCost = jsonRates(row[20]), ratesSale = jsonRates(row[21]);
    for (const [item, costColumn, saleColumn] of simplePrices) {
      const cost = row[costColumn] ?? "", sale = row[saleColumn] ?? "";
      if (cost !== "" || sale !== "") {
        priceRows.push([code, name, item, "", "", item === "参考图" ? "元/张" : unit, cost,
          sale]);
      }
      row[costColumn] = ""; row[saleColumn] = "";
    }
    for (const key of new Set([...Object.keys(ratesCost), ...Object.keys(ratesSale)])) {
      const [resolution, condition] = key.split(":");
      const label = condition === "reference_video" ? "有参考视频" : condition === "no_reference_video" ? "无参考视频" : "";
      priceRows.push([code, name, "规格", label ? resolution : key, label, unit, ratesCost[key] as SheetCell ?? "", ratesSale[key] as SheetCell ?? ""]);
    }
    row[20] = ""; row[21] = "";
    modelRows.push(INTAKE_HEADERS.map(label => label === "采集编号" ? code
      : label === "上下文 Token" ? (jsonRates(row[33]).max_context_tokens as SheetCell ?? "")
        : INTAKE_FIELDS.includes(label as IntakeField) ? (note?.[label as IntakeField] ?? "")
        : row[SHEET_HEADERS.indexOf(label as typeof SHEET_HEADERS[number])] ?? ""));
  }
  return { modelRows, priceRows, visibleColumns: mainFront.length };
}

export function readModelIntake(models: SheetCell[][], prices?: SheetCell[][]) {
  if (!prices) return sheetToModelManifest(models);
  const [labels, ...body] = models;
  if (!labels || new Set(labels).size !== labels.length || !INTAKE_HEADERS.every(label => labels.includes(label))) throw Error("新版模板缺少采集编号、资料来源或采集备注");
  const column = labels.indexOf("采集编号"), action = labels.indexOf("操作"), unit = labels.indexOf("计费单位");
  const byCode = new Map<string, SheetCell[]>();
  for (const [i, row] of body.entries()) {
    if (!row.some(cell => cell !== "" && cell != null) || (i === 0 && labels.every((label, col) => row[col] === label))) continue;
    const code = String(row[column] ?? "").trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/u.test(code) || byCode.has(code)) throw Error("模型清单第 " + (i + 2) + " 行：请填写唯一的采集编号，如 M0021");
    byCode.set(code, row);
  }
  const [priceLabels, ...priceBody] = prices;
  if (!priceLabels || priceLabels.slice(0, PRICE_HEADERS.length).join("|") !== PRICE_HEADERS.join("|")) throw Error("价格明细表头与模板不一致");
  const detailKeys = new Set<string>();
  const incompletePrices = new Set<SheetCell>();
  for (const [i, detail] of priceBody.entries()) {
    if (!detail.some(cell => cell !== "" && cell != null)
      || (i === 0 && PRICE_HEADERS.every((label, col) => detail[col] === label))) continue;
    const [code, , kind, resolution, condition, priceUnit, rawCost = "", rawSale = ""] = detail;
    const row = byCode.get(String(code ?? "").trim());
    const fail = (reason: string): never => { throw Error("价格明细第 " + (i + 2) + " 行：" + reason); };
    if (!row) return fail("采集编号在模型清单中不存在");
    if (row[action] !== "导入" && row[action] !== "核对变更") continue;
    if (rawCost === "" && rawSale === "") continue;
    const number = (value: SheetCell) => {
      if (value === "") return undefined;
      const parsed = typeof value === "number" ? value : Number(value);
      if (String(value).trim() === "" || !Number.isFinite(parsed) || parsed < 0) return fail("价格须为非负数");
      return parsed;
    };
    const cost = number(rawCost), sale = number(rawSale);
    const type = row[labels.indexOf("模型类型")];
    const priceLabel = row[unit] ?? "";
    if (priceLabel !== "" && priceUnit !== (kind === "参考图" ? "元/张" : priceLabel)) return fail("计费单位与模型清单不一致");
    const tokenVideo = (type === "视频" || type === "video") && priceLabel === "元/百万Token";
    const suffix = condition === "有参考视频" ? ":reference_video" : condition === "无参考视频" ? ":no_reference_video" : "";
    const key = typeof resolution === "string" ? resolution.trim() + suffix : "";
    const unique = JSON.stringify([code, kind, key]);
    if (detailKeys.has(unique)) return fail("同一计价项、分辨率和条件重复");
    detailKeys.add(unique);
    if (kind === "规格") {
      if (row[action] === "导入" && (cost === undefined || sale === undefined)) incompletePrices.add(row[column]);
      if (!key || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/u.test(key) || key.includes("__proto__")
        || (tokenVideo && !suffix) || (!tokenVideo && Boolean(condition))) return fail("请核对分辨率与参考视频条件");
      for (const [label, value] of [["分档成本 JSON", cost], ["分档售价 JSON", sale]] as const) {
        if (value === undefined) continue;
        const col = labels.indexOf(label);
        row[col] = JSON.stringify({ ...jsonRates(row[col]), [key]: value });
      }
      continue;
    }
    const fields = simplePrices.find(([label]) => label === kind);
    if (!fields || resolution || condition) return fail("计价项无效，基础价和 Token 价格无需填写分辨率");
    for (const [col, value] of [[fields[1], cost], [fields[2], sale]] as const) {
      if (value !== undefined) row[labels.indexOf(SHEET_HEADERS[col])] = value;
    }
  }
  const contextColumn = labels.indexOf("上下文 Token");
  const paramsColumn = labels.indexOf("模型参数 JSON");
  const editableGroup = labels.indexOf("站点分组"), group = labels.indexOf("渠道分组");
  for (const [i, row] of body.entries()) {
    const groupName = String(row[editableGroup] ?? "").trim();
    if (["导入","核对变更"].includes(String(row[action])) && groupName && groupName!=="分组待核对" && groupName!=="官方账户权限") row[group] = groupName;
    if (row[action] !== "导入" || row[contextColumn] == null || row[contextColumn] === "") continue;
    const size = Number(row[contextColumn]);
    if (!Number.isSafeInteger(size) || size < 1) throw Error("模型清单第 " + (i + 2) + " 行：上下文 Token 须为正整数");
    row[paramsColumn] = JSON.stringify({ ...jsonRates(row[paramsColumn]), max_context_tokens: size });
  }
  const keep = labels.map((label, index) => ({ label, index })).filter(({ label }) => !INTAKE_FIELDS.includes(label as IntakeField));
  const numbered = new Set<number>();
  for (const [i, row] of body.entries()) {
    if (incompletePrices.has(row[column])) {
      numbered.add(i + 2);
      row[action] = "待补资料";
    }
  }
  const result = sheetToModelManifest(models.map(row => keep.map(({ index }) => row[index] ?? "")));
  for (const pending of result.pending) {
    if (numbered.has(pending.row)) pending.fields = ["价格明细需补齐同规格的成本价与销售价"];
  }
  return result;
}
