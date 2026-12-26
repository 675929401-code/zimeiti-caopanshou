import { exchangeRecord, isExchangeType, MODEL_EXCHANGE_LIMIT, MODEL_EXCHANGE_SCHEMA, modelExchangeEndpoint, pickExchangeConfiguration, portableExchangeRow, type ExchangeType } from './model-exchange';
import { modelConnectionSummary, modelRelayChannelLetter } from './model-connection-summary';

type Data = Record<string, unknown>;
export type SheetCell = string | number;
export const MODEL_SHEET = '模型清单';
export const SHEET_HEADERS = [
  '操作','中转站或服务商','站点网址','渠道字母','渠道分组','模型类型','模型名称','上游模型标识','计费单位','基础成本','基础售价',
  '输入成本/百万','输入售价/百万（计算）','输出成本/百万','输出售价/百万（计算）','缓存读成本/百万','缓存读售价/百万（计算）',
  '缓存写成本/百万','缓存写售价/百万（计算）','毛利率%','分档成本 JSON','分档售价 JSON','参考图成本/张','参考图售价/张',
  'API 协议','API 接口地址','提交路径','查询路径','API 凭据引用','密钥状态','目录状态','渠道标识','协议配置 JSON','模型参数 JSON','记录 ID','协议说明','站点分组',
] as const;
export const SHEET_DISPLAY_COLUMNS = ["API 密钥", "成本价（速览）", "销售价（速览）"] as const;
export function isRelaySheetRow(row: SheetCell[]) {
  return modelConnectionSummary(String(row[25] || "")).kind === "relay";
}
type Column = typeof SHEET_HEADERS[number];
const kinds = {text:'对话', drawing:'生成／绘图', video:'视频'};
const units: Record<string,string> = {per_use:'元/次',per_job:'元/次',output_second:'元/输出秒',per_second:'元/秒',input_output_second:'元/输入与输出秒',token:'元/百万Token'};
const paramNames = ['category','description','max_context_tokens','max_reply_tokens','max_context_rounds','timeout','frequency_limit','duration_seconds','max_duration','supports_image_input','requires_image'] as const;
const tierFields = ['resolution_cost_prices','resolution_prices','token_cost_prices_per_million','token_sale_prices_per_million'] as const;
export const MODEL_SHEET_GUIDE = [
  ['模型表格 v1','每行一个渠道部署；同名模型在不同中转站、分组或协议下可有多行。'],
  ['上传方式','后台 → 模型管理 → 批量导入与导出 → 上传 .xlsx → 预检清单 → 保存为候选。也支持原有 JSON 清单。'],
  ['新模型','复制同站点、同协议、同分组的行，保留凭据引用，修改名称、上游模型标识、价格，将操作设为“导入”。新渠道先在后台安全配置一条同类凭据。'],
  ['已存在的模型','批量入口只新增模型。已存在的部署跳过；改价、换密钥或调整可见性请使用已有记录的编辑入口。'],
  ['候选及展示','核对候选差异并发布后，模型进入对应的对话、绘图或视频分类。验证与工作台授权沿用各类型已有流程。'],
  ['全部记录','与后台目录一致，已删除及退役记录排除。导出行默认为“仅查阅”，需要新增的行请改为“导入”。“仅查阅”行不参加导入。空白价格表示未提供，数字 0 表示已配置为零。'],
  ['价格','金额均为人民币。对话按输入、输出、缓存读写每百万 Token 分列；计算售价 = 成本 ÷ (1 − 毛利率/100)，缓存读按平台封顶规则。标有“计算”的列仅供核对。'],
  ['分档','图像及按次、按秒的视频按分辨率填写 JSON，例如 {"720p":0.20}。Token 视频按分辨率和参考视频条件填写每百万 Token 费率。'],
  ['连接','API 接口地址、协议、提供方和凭据来源由服务端匹配；提交和查询路径可按适配器使用默认路径。渠道字母是显示信息，不能作为接口或密钥匹配依据。'],
  ['凭据','交换表只使用“API 凭据引用”。跨环境需改为目标后台已有来源；上传时会忽略清单的密钥展示列。新站点请先在后台配置渠道凭据。'],
  ['批量范围','不同模型类型可混合导入。每批最多 '+MODEL_EXCHANGE_LIMIT+' 条；预检错误会阻止整个候选提交。'],
];

function numberCell(value: unknown): number | '' {
  if (value == null || value === '' || (typeof value !== 'number' && typeof value !== 'string')) return '';
  const n = Number(value);
  return Number.isFinite(n) ? n : '';
}
function jsonCell(value: unknown) {
  const obj = exchangeRecord(value);
  return Object.keys(obj).length ? JSON.stringify(obj) : '';
}
function text(value: unknown) { return typeof value === 'string' ? value.trim() : ''; }

/** Public configuration projection shared by the admin export and the private offline inventory. */
export function modelSheetRow(type: ExchangeType, model: Data): SheetCell[] {
  const raw = exchangeRecord(model.api_protocol_config);
  const cfg = pickExchangeConfiguration(raw);
  const endpoint = text(model.api_endpoint) || text(model.proxy_url);
  let url: URL | undefined;
  try { url = new URL(endpoint); } catch { /* incomplete recorded endpoint */ }
  const cleanEndpoint = url && !url.search && !url.hash && !url.username && !url.password ? url.href : '';
  const site = modelConnectionSummary(cleanEndpoint,raw);
  const retired = site.host === 'retired.invalid' || text(model.id).startsWith('ad17cafe-') || text(model.provider) === 'retired';
  const protocol = text(type === 'text' ? raw.protocol || model.protocol_type : model.protocol_type || raw.protocol) || (type==='drawing' ? 'openai_image' : '');
  const provider = text(raw.provider) || text(model.provider);
  const hasKey = model.api_key_configured === true;
  const portable = portableExchangeRow(type, {...model,api_endpoint:cleanEndpoint,protocol_type:protocol});
  const token = type==='text' && model.token_billing_enabled === true;
  const billing = token ? 'token' : text(raw.billing_unit) || (type==='video' && ['output_second','token','input_output_second'].includes(text(model.billing_mode)) ? text(model.billing_mode) : 'per_use');
  const unit = type==='text' && !token ? 'Token 计费未启用' : units[billing] || billing;
  const margin = numberCell(model.profit_margin);
  const input = numberCell(model.input_cost_per_million);
  const cache = numberCell(model.cached_cost_per_million);
  const sale = (cost: unknown) => {
    const n = numberCell(cost);
    return n !== '' && margin !== '' && margin>=0 && margin<100 ? Number((n/(1-margin/100)).toFixed(8)) : '';
  };
  const group = text(raw.connection_group);
  const letter = modelRelayChannelLetter(site.host);
  const cost = type==='text' ? '' : numberCell(model.cost_price);
  const sell = type==='text' ? '' : numberCell(type==='drawing' ? model.selling_price ?? model.cost_per_use : model.price_per_use ?? model.cost_per_use);
  const advanced = {...cfg};
  for (const key of [...tierFields,'cache_write_cost_per_million','reference_image_unit_cost','reference_image_unit_price','connection_group','submit_path','poll_path','billing_unit']) delete advanced[key];
  const params = Object.fromEntries(paramNames.filter(key=>portable?.[key]!=null).map(key=>[key,portable![key]]));
  return [
    '仅查阅',retired?'已退役':site.provider, url?.origin || '',letter,group,kinds[type],text(model.name),text(model.model_name),unit,cost,sell,
    token?input:'',token?sale(input):'',token?numberCell(model.output_cost_per_million):'',token?sale(model.output_cost_per_million):'',
    token?cache:'',token&&cache!==''&&input!==''?sale(Math.min(input,cache)):'',token?numberCell(raw.cache_write_cost_per_million):'',token?sale(raw.cache_write_cost_per_million):'',token?margin:'',
    jsonCell(billing==='token'&&type==='video'?raw.token_cost_prices_per_million:raw.resolution_cost_prices),jsonCell(billing==='token'&&type==='video'?raw.token_sale_prices_per_million:raw.resolution_prices),
    numberCell(raw.reference_image_unit_cost),numberCell(raw.reference_image_unit_price),protocol,cleanEndpoint,text(raw.submit_path),text(raw.poll_path),
    hasKey?type+':'+text(model.id):'',hasKey?'已配置':'未配置',retired?'已退役':model.is_active===false?'已停用':model.is_hidden===true?'已隐藏':'已启用',provider,jsonCell(advanced),jsonCell(params),text(model.id),protocol ? (type==='text' ? (protocol==='anthropic_messages'?'Anthropic Messages':'OpenAI Chat Completions') : (text(raw.provider_contract)||protocol)+(type==='video'?' · 视频任务适配器':' · 图像生成接口')) : '未绑定协议，需在后台配置并验证', site.group,
  ];
}
export function orderedSheetRows(rows: SheetCell[][]) {
  const typeOrder = [kinds.video, kinds.drawing, kinds.text];
  return rows.sort((a,b)=>
    Number(!a[3]) - Number(!b[3])
    || String(a[3]).localeCompare(String(b[3]), "en", { numeric: true })
    || typeOrder.indexOf(String(a[5])) - typeOrder.indexOf(String(b[5]))
    || [2,4,6,7,34].reduce((n,i)=>n || String(a[i]).localeCompare(String(b[i]),'zh-CN'),0),
  );
}

export function sheetToModelManifest(matrix: SheetCell[][]) {
  const [labels,...rows]=matrix;
  if (!labels || new Set(labels).size!==labels.length || !SHEET_HEADERS.every(h=>labels.includes(h)) || labels.some(h=>!(SHEET_HEADERS as readonly SheetCell[]).includes(h) && !(SHEET_DISPLAY_COLUMNS as readonly SheetCell[]).includes(h))) throw Error('模型清单表头不匹配。请下载最新版导入模板，并保留原表头。');
  const indexes=new Map(labels.map((h,i)=>[h,i]));
  const models: Data[]=[];
  const sourceRows:number[]=[];
  let archived=0;
  const pending: Array<{ row: number; name: string; fields: string[] }> = [];
  const comparisons: Array<{ row: number; values: Data }> = [];
  for (const [i,row] of rows.entries()) {
    if (!row.some(v=>v!==''&&v!=null)) continue;
    if (i===0 && row.length===labels.length && labels.every((label,col)=>row[col]===label)) continue;
    const at=(col:Column)=>row[indexes.get(col)!] ?? '';
    try {
      if (at('操作')==='仅查阅') {archived++;continue;}
      const action = at('操作');
      const name = String(at('模型名称') || at('上游模型标识') || '');
      if (action==='待补资料' || action==='') {
        pending.push({ row: i+2, name, fields: ['待补全并标为导入'] });
        continue;
      }
      if (action==='核对变更') {
        comparisons.push({ row: i+2, values: Object.fromEntries(SHEET_HEADERS.map(label=>[label,at(label)])) });
        continue;
      }
      if (action!=='导入') throw Error('操作应为导入、待补资料、核对变更或仅查阅');
      const required: Column[] = ['模型类型','上游模型标识','计费单位','API 凭据引用'];
      const missing = required.filter(field=>at(field)==='');
      const type=(Object.keys(kinds) as ExchangeType[]).find(k=>kinds[k]===at('模型类型')||k===at('模型类型'));
      if(type==='text') {
        if(at('计费单位')==='元/次') { pending.push({row:i+2,name,fields:['上游按次报价已登记，当前对话链路需要 Token 计价配置']});continue; }
        missing.push(...(['输入成本/百万','输出成本/百万','缓存读成本/百万','毛利率%'] as const).filter(field=>at(field)===''));
      } else if(type && !(type==='video' && at('计费单位')==='元/百万Token')) {
        missing.push(...(['基础成本','基础售价'] as const).filter(field=>at(field)===''));
      } else if(type==='video') {
        missing.push(...(['分档成本 JSON','分档售价 JSON'] as const).filter(field=>at(field)===''));
      }
      if(missing.length) { pending.push({ row:i+2,name,fields:missing });continue; }
      if(!isExchangeType(type)) throw Error('模型类型无效');
      const num=(col:Column)=>{const v=at(col);if(v==='')return undefined;const n=numberCell(v);if(n===''||n<0)throw Error(col+'须为非负数');return n;};
      const obj=(col:Column):Data=>{if(at(col)==='')return {};let val;try{val=JSON.parse(String(at(col)));}catch{throw Error(col+' 不是有效 JSON');}if(!val||Array.isArray(val)||typeof val!=='object')throw Error(col+' 须为 JSON 对象');return val;};
      const cfg=obj('协议配置 JSON'), params=obj('模型参数 JSON');
      if(Object.keys(params).some(k=>!(paramNames as readonly string[]).includes(k)))throw Error('模型参数 JSON 含未开放字段');
      const unit=at('计费单位')==='元/秒' ? 'output_second' : Object.entries(units).find(([,label])=>label===at('计费单位'))?.[0];
      if(!unit || (type==='text'&&unit!=='token') || (type==='drawing'&&unit!=='per_use'))throw Error('计费单位与模型类型不匹配');
      if(type==='video')cfg.billing_unit=unit;
      const set=(key:string,col:Column,numeric=false)=>{if(at(col)!=='')cfg[key]=numeric?num(col):at(col);};
      set('connection_group','渠道分组');if(type!=='text')set('submit_path','提交路径');set('poll_path','查询路径');
      set('reference_image_unit_cost','参考图成本/张',true);set('reference_image_unit_price','参考图售价/张',true);set('cache_write_cost_per_million','缓存写成本/百万',true);
      for(const [col,key] of [['分档成本 JSON',unit==='token'&&type==='video'?tierFields[2]:tierFields[0]],['分档售价 JSON',unit==='token'&&type==='video'?tierFields[3]:tierFields[1]]] as const) if(at(col)!=='')cfg[key]=obj(col);
      if(type==='text' && !Number(params.max_context_tokens)) { pending.push({ row:i+2,name,fields:['上下文 Token'] });continue; }
      const record:Data={...params,model_type:type,name,model_name:at('上游模型标识'),api_endpoint:at('API 接口地址'),protocol_type:at('API 协议'),provider:at('渠道标识'),credential_source:at('API 凭据引用'),api_protocol_config:cfg};
      if(record.api_endpoint) modelExchangeEndpoint(record.api_endpoint);
      if(at('站点网址')) record.expected_origin = modelExchangeEndpoint(at('站点网址')).origin;
      for(const [key,col] of [['cost_price','基础成本'],['cost_per_use','基础售价'],['input_cost_per_million','输入成本/百万'],['output_cost_per_million','输出成本/百万'],['cached_cost_per_million','缓存读成本/百万'],['profit_margin','毛利率%']] as const){const n=num(col);if(n!==undefined)record[key]=n;}
      if(models.length>=MODEL_EXCHANGE_LIMIT)throw Error('超过本批行数上限');
      models.push(record);sourceRows.push(i+2);
    }catch(error){throw Error('模型清单第 '+(i+2)+' 行：'+(error instanceof Error?error.message:'格式有误'));}
  }
  return {manifest:{schema:MODEL_EXCHANGE_SCHEMA,models},sourceRows,archived,pending,comparisons};
}
