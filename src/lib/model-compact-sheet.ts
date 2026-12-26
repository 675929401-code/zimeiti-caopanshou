import { exchangeGroupValue, exchangeRouteGroup, modelExchangeConnectionBase, modelExchangeEndpoint, portableExchangeRow, type ExchangeType } from "./model-exchange";
import { SHEET_HEADERS, sheetToModelManifest, type SheetCell } from "./model-exchange-sheet";

const common = ["渠道字母", "中转站/服务商", "地址", "上游模型标识", "秘钥", "站点分组"] as const;
const protocol = ["协议说明", "API 协议", "提交路径"] as const;

export const COMPACT_MODEL_SHEETS = [
  { name: "生图模型", type: "drawing", label: "生成／绘图", headers: [...common, "成本价/次", "利润价/次", ...protocol] },
  { name: "视频模型", type: "video", label: "视频", headers: [...common, "秒计费/元", "次计费/元", ...protocol] },
  { name: "对话模型", type: "text", label: "对话", headers: [...common, "输入成本/token/元", "输出成本/token/元", "命中换成/token/元", "净利润/1-20%", ...protocol] },
] as const;

type Row = Record<string, unknown>;

const string = (value: unknown) => typeof value === "string" ? value.trim() : "";
const groupIdentity = (value: unknown) => {
  const text = exchangeGroupValue(value);
  const suffix = /(?:^|分组\s*|[·•#]\s*)(\d+)$/u.exec(text);
  return suffix ? "#" + suffix[1] : text.toLowerCase().replace(/[\s·•_-]+/gu, "");
};
const number = (value: SheetCell | undefined, label: string) => {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "number" && !/^(?:\d+(?:\.\d+)?|\.\d+)$/u.test(value.trim())) throw Error(label + "请填写非负数字");
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw Error(label + "请填写非负数字");
  return n;
};
const valueAt = (row: SheetCell[], label: typeof SHEET_HEADERS[number]) => row[SHEET_HEADERS.indexOf(label)] ?? "";
const money = (cost: SheetCell, sale: SheetCell) => typeof cost === "number" && typeof sale === "number" && sale >= cost
  ? Number((sale - cost).toFixed(8)) : "";

export function compactModelSheetRows(rows: SheetCell[][], keysByModelId?: ReadonlyMap<string,string>) {
  return COMPACT_MODEL_SHEETS.map(sheet => ({
    name: sheet.name,
    rows: [
      [...sheet.headers],
      ...rows.filter(row => valueAt(row, "模型类型") === sheet.label).map(row => {
        const get = (label: typeof SHEET_HEADERS[number]) => valueAt(row, label);
        const id = get("记录 ID");
        const fields: SheetCell[] = [get("渠道字母"),get("中转站或服务商"),get("站点网址"),get("上游模型标识"),
          keysByModelId?.get(String(id)) ?? get("API 凭据引用"), get("站点分组")];
        const cost = get("基础成本");
        const unit = get("计费单位");
        const baseNote = get("协议说明");
        let notes = "";
        if (sheet.type === "drawing") {
          fields.push(cost, money(cost, get("基础售价")));
        } else if (sheet.type === "text") {
          fields.push(get("输入成本/百万"),get("输出成本/百万"),get("缓存读成本/百万"),get("毛利率%"));
          if (unit === "元/次") notes = "按次计费，请在后台核对计费方式。";
        } else {
          fields.push(unit === "元/输出秒" || unit === "元/秒" ? cost : "", unit === "元/次" ? cost : "");
          if (unit && unit !== "元/输出秒" && unit !== "元/秒" && unit !== "元/次") notes = String(unit) + "，价格见后台。";
        }
        if (get("分档成本 JSON")) {
          const rates = JSON.parse(String(get("分档成本 JSON"))) as Record<string,unknown>;
          const priced = Object.entries(rates).filter(([,price]) => typeof price === "number");
          if (priced.length) notes = [notes,new Set(priced.map(([,price])=>price)).size === 1 ? priced.map(([tier])=>tier).join("/") + " 同价" : priced.map(([tier,price])=>tier + " ¥" + price).join(" / ")].filter(Boolean).join(" · ");
        }
        const status = get("目录状态");
        const readOnly = status === "已停用" || status === "已隐藏" ? status + "，仅查阅" : "";
        return [...fields, [readOnly,notes,baseNote].filter(Boolean).join(" · "), get("API 协议"), get("提交路径")];
      }),
    ],
  }));
}

export function readCompactModelWorkbook(
  worksheets: Array<{name:string; rows:SheetCell[][]}>, models: Row[], videoSales: Record<number, string> = {},
) {
  const classified = worksheets.map(({name,rows}) => {
    const sheet = COMPACT_MODEL_SHEETS.find(entry=>entry.name===name);
    if (!sheet || !sheet.headers.every((label,index)=>string(rows[0]?.[index])===label)) {
      throw Error("简版清单的页签或表头不一致，请保留原模板表头");
    }
    return {sheet,rows};
  });
  if (!classified.length) throw Error("请选择新版生图、视频、对话模型模板");
  const basics = models.flatMap<Row & { raw:Row }>(entry => {
    if (!COMPACT_MODEL_SHEETS.some(sheet => sheet.type === entry.model_type)) return [];
    const source = portableExchangeRow(entry.model_type as ExchangeType, entry);
    return source?.credential_source ? [{...source, raw:entry}] : [];
  });
  const pending: Array<{row:number; name:string; fields:string[]}> = [];
  const videoPricing: Array<{ row:number; model:string; unit:string; cost:number }> = [];
  const legacy: SheetCell[][] = [[...SHEET_HEADERS]];
  const positions: number[] = [];
  let archived = 0, count = 0;
  for (const {sheet,rows} of classified) {
    for (let index=1; index<rows.length; index++) {
      const row = rows[index];
      if (!row.some(value=>value!==""&&value!=null)) continue;
      if (++count>500) throw Error("简版清单每批最多 500 条");
      const line = index+1;
      const at=(label:string)=>row[sheet.headers.indexOf(label as never)] ?? "";
      const name = string(at("上游模型标识"));
      try {
        if (row.slice(sheet.headers.length).some(value=>value!=="")) throw Error("表头右侧有额外内容");
        if (!name) throw Error("缺少上游模型标识");
        const endpoint = modelExchangeEndpoint(string(at("地址")));
        const groupLabel = exchangeGroupValue(at("站点分组"));
        const unconfirmedGroup = groupLabel === "分组待核对";
        const group = groupIdentity(groupLabel);
        const explicitRef = string(at("秘钥"));
        const matches = basics.filter(source => {
          if (source.model_type!==sheet.type) return false;
          const config = source.api_protocol_config as Row;
          let sameEndpoint = false;
          try {
            const supplied = modelExchangeConnectionBase(endpoint.href,sheet.type);
            const configured = modelExchangeConnectionBase(String(source.api_endpoint),sheet.type);
            sameEndpoint = supplied === configured || (endpoint.pathname === "/" && new URL(configured).origin === endpoint.origin);
          } catch { return false; }
          if (!sameEndpoint || (explicitRef && source.credential_source !== explicitRef)
            || (at("API 协议") && source.protocol_type !== at("API 协议"))
            || (at("提交路径") && config.submit_path !== at("提交路径"))) return false;
          const groups = [config.connection_group, config.channel_group, config.provider_group_id, config.provider_group_name, config.provider_channel];
          // An exported placeholder can identify the original row for review only.
          // Never let it choose a credential for a different model.
          if (unconfirmedGroup) return Boolean(explicitRef) && source.model_name === name
            && !groups.some(value => exchangeGroupValue(value) && exchangeGroupValue(value) !== groupLabel);
          return !group || groups.some(value => groupIdentity(value) === group);
        });
        // Disabled rows can round-trip as inventory, but can never authorize a new route.
        const refs = matches.filter(source => source.raw.is_active !== false && source.raw.is_hidden !== true);
        if ((explicitRef ? matches : refs).some(source => source.model_name === name)) { archived++; continue; }
        if (unconfirmedGroup) throw Error("请核对站点分组和原模型凭据，新增型号需填写实际分组");
        if (!refs.length) throw Error(explicitRef && !/^(?:drawing|text|video):/u.test(explicitRef)
          ? "新密钥请先在后台添加模型时保存，再使用同分组凭据引用"
          : "缺少可复用的同站点、同分组凭据");
        const contracts = new Set(refs.map(source => {
          const config=source.api_protocol_config as Row;
          return JSON.stringify([source.provider,source.protocol_type,exchangeRouteGroup(config),config.provider_contract,config.submit_path,config.poll_path,config.auth_scheme,source.credential_source]);
        }));
        if (contracts.size!==1) throw Error("同站点匹配到多个凭据或分组，请明确选择凭据引用");
        const [source]=refs;
        const config=source.api_protocol_config as Row;
        const raw=source.raw;
        const copy:Partial<Record<typeof SHEET_HEADERS[number],SheetCell>>={
          操作:"导入",模型类型:sheet.label,模型名称:name,上游模型标识:name,
          "API 协议":String(source.protocol_type),"API 接口地址":String(source.api_endpoint),"API 凭据引用":String(source.credential_source),
          渠道标识:String(source.provider),站点网址:endpoint.origin,渠道分组:string(config.connection_group),
          提交路径:string(config.submit_path),查询路径:string(config.poll_path),
        };
        if (sheet.type==="drawing") {
          const cost=number(at("成本价/次"),"成本价/次");
          const profit=number(at("利润价/次"),"利润价/次");
          if(cost===undefined||profit===undefined) throw Error("请填写成本价/次和利润价/次");
          Object.assign(copy,{计费单位:"元/次",基础成本:cost,基础售价:Number((cost+profit).toFixed(8))});
        } else if (sheet.type==="text") {
          const input=number(at("输入成本/token/元"),"输入成本");
          const output=number(at("输出成本/token/元"),"输出成本");
          const cache=number(at("命中换成/token/元"),"缓存命中成本");
          const marginCell=at("净利润/1-20%");
          const margin=typeof marginCell==="string"&&marginCell.endsWith("%")
            ? number(marginCell.slice(0,-1),"净利润")
            : number(marginCell,"净利润");
          const marginPercent=typeof marginCell==="number"&&marginCell>0&&marginCell<1?marginCell*100:margin;
          if(input===undefined||output===undefined||cache===undefined||marginPercent===undefined) throw Error("请填写输入、输出、缓存成本和净利润");
          if(marginPercent<1||marginPercent>20) throw Error("净利润填 1% 到 20%");
          const context=Number(raw.max_context_tokens);
          if(!Number.isSafeInteger(context)||context<1) throw Error("当前线路上下文规格待核对，请在后台填写");
          Object.assign(copy,{计费单位:"元/百万Token","输入成本/百万":input,"输出成本/百万":output,"缓存读成本/百万":cache,
            "毛利率%":marginPercent,"模型参数 JSON":JSON.stringify({max_context_tokens:context})});
        } else {
          const seconds=number(at("秒计费/元"),"秒计费/元");
          const calls=number(at("次计费/元"),"次计费/元");
          if((seconds===undefined)===(calls===undefined)) throw Error("请填写一种计费方式");
          const cost=seconds??calls!;
          const unit=seconds===undefined?"元/次":"元/输出秒";
          const sale=number(videoSales[line],"视频售价");
          if(sale===undefined){
            videoPricing.push({row:line,model:name,unit,cost});
            throw Error("请在下方填写视频售价");
          }
          Object.assign(copy,{计费单位:unit,基础成本:cost,基础售价:sale});
        }
        copy["协议配置 JSON"]=JSON.stringify(Object.fromEntries(["provider_contract","provider_group_id","provider_channel","channel_group","auth_scheme","reference_transport"].flatMap(field=>config[field]===undefined?[]:[[field,config[field]]])));
        legacy.push(SHEET_HEADERS.map(label=>copy[label]??""));
        positions.push(line);
      } catch (error) {
        pending.push({row:line,name:name?sheet.name+" / "+name:sheet.name,fields:[error instanceof Error?error.message:"请核对本行"]});
      }
    }
  }
  const result=sheetToModelManifest(legacy);
  return { ...result, archived, videoPricing, pending:[...pending,...result.pending], sourceRows:result.sourceRows.map(row=>positions[row-2]) };
}
