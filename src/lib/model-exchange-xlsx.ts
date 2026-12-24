import { strFromU8, strToU8, Unzip, UnzipInflate, zipSync } from 'fflate';
import { compactModelSheetRows, COMPACT_MODEL_SHEETS } from './model-compact-sheet';
import { MODEL_SHEET, SHEET_HEADERS, SHEET_DISPLAY_COLUMNS, type SheetCell } from './model-exchange-sheet';

import { INTAKE_GUIDE, INTAKE_HEADERS, MODEL_TYPE_SHEETS, PRICE_HEADERS, PRICE_SHEET, intakeWorkbookRows, type IntakeNote } from './model-intake-sheet';

export const MODEL_XLSX_BYTES = 8 * 1024 * 1024;
const xmlns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRel='http://schemas.openxmlformats.org/package/2006/relationships';
const esc=(s:unknown)=>String(s).replace(/[<>&"']/gu,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]!));
function column(n:number):string {return n>26?column(Math.floor((n-1)/26))+column((n-1)%26+1):String.fromCharCode(64+n);}

function sheetXml(matrix:readonly (readonly SheetCell[])[], filter:boolean, visibleColumns=matrix[0].length, extraVisible:readonly string[]=[]) {
  const wrapColumns=matrix[0].map(label=>['模型名称','采集备注','协议说明','上游模型标识','站点分组'].includes(String(label)));
  const rows=matrix.map((row,i)=>{
    const lines=Math.max(1,...row.map((value,j)=>wrapColumns[j]
      ? Math.ceil([...String(value)].reduce((n,char)=>n+(/[^\x00-\x7f]/u.test(char)?2:1),0)/28) : 1));
    const height=i===0?30:Math.min(lines,5)*16+3;
    const cells=row.map((v,j)=>{
      const ref=column(j+1)+(i+1);
      if(v==='')return '';
      const issue=i>0&&matrix[0][j]==='采集备注'&&typeof v==='string'&&/^(?:本地阻塞|上游待核|凭据异常)/u.test(v);
      const style=i===0?1:issue?3:wrapColumns[j]?(i%2?4:5):(i%2?0:2);
      const attrs=' r="'+ref+'" s="'+style+'"';
      return typeof v==='number'?'<c'+attrs+'><v>'+v+'</v></c>':'<c'+attrs+' t="inlineStr"><is><t xml:space="preserve">'+esc(v)+'</t></is></c>';
    }).join('');
    return '<row r="'+(i+1)+'" ht="'+height+'" customHeight="1">'+cells+'</row>';
  }).join('');
  const cols=matrix[0].map((label,i)=>{
    const width = filter ? ({
      '采集编号':13, '中转站或服务商':19, '站点网址':27, '渠道字母':12, '模型名称':31,
      '上游模型标识':27, '站点分组':17, 'API 协议':22, 'API 凭据引用':22, '操作':12,
      '资料来源':30, '采集备注':31, '协议说明':45, '中转站/服务商':19, '地址':29, '秘钥':24, '提交路径':27, '使用条件':15, '计价项':12, '分辨率':10, '计费单位':18,
      '成本价（元）':15, '销售价（元）':15, '上下文 Token':16, '毛利率%':12,
    } as Record<string,number>)[String(label)] ?? 21 : i ? 115 : 25;
    const collapsed = i>=visibleColumns&&!extraVisible.includes(String(label)) ? ' hidden="1"' : '';
    return '<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"'+collapsed+'/>';
  }).join('');
  return '<worksheet xmlns="'+xmlns+'"><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+rows+'</sheetData>'+(filter?'<autoFilter ref="A1:'+column(matrix[0].length)+matrix.length+'"/>':'')+'</worksheet>';
}
export function writeModelXlsx(rows:SheetCell[][], notes?: IntakeNote[]):Uint8Array {
  const intake = intakeWorkbookRows(rows, notes);
  const [headers, ...body] = intake.modelRows;
  const typeColumn = headers.indexOf('模型类型');
  const worksheets = MODEL_TYPE_SHEETS.map<{name:string;xml:string}>(sheet => ({
    name:sheet.name,
    xml:sheetXml([headers, ...body.filter(row=>row[typeColumn]===sheet.label||row[typeColumn]===sheet.type)],
      true,intake.visibleColumns,sheet.type==='text'?['毛利率%','上下文 Token']:[]),
  })).concat([
    {name:PRICE_SHEET,xml:sheetXml(intake.priceRows,true)},
    {name:'填写说明',xml:sheetXml(INTAKE_GUIDE,false)},
  ]);
  return packModelWorkbook(worksheets);
}

export function writeCompactModelXlsx(rows: SheetCell[][], keys?: ReadonlyMap<string, string>) {
  return packModelWorkbook(compactModelSheetRows(rows, keys).map(sheet => ({
    name: sheet.name, xml: sheetXml(sheet.rows, true),
  })));
}

function packModelWorkbook(worksheets: Array<{name:string;xml:string}>): Uint8Array {
  const indexes=worksheets.map((_,i)=>i+1);
  const titles=worksheets.map(sheet=>sheet.name);
  const sheets = titles.map((name,i)=>'<sheet name="'+name+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('');
  const content:Record<string,string>={
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+indexes.map(i=>'<Override PartName="/xl/worksheets/sheet'+i+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>',
    '_rels/.rels':'<Relationships xmlns="'+packageRel+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+xmlns+'" xmlns:r="'+rel+'"><sheets>'+sheets+'</sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+packageRel+'">'+indexes.map(i=>'<Relationship Id="rId'+i+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+i+'.xml"/>').join('')+'<Relationship Id="rId'+(indexes.length+1)+'" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml':'<styleSheet xmlns="'+xmlns+'"><fonts count="3"><font><sz val="11"/><name val="宋体"/></font><font><b/><sz val="12"/><color rgb="FF0E2841"/><name val="宋体"/></font><font><sz val="11"/><name val="宋体"/><color rgb="FFA21D2A"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE0EFF7"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF4F9FC"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf xfId="0" fillId="3" applyFill="1"/><xf xfId="0" fontId="2" fillId="3" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf><xf xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf><xf xfId="0" fillId="3" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    ...Object.fromEntries(worksheets.map(({xml},i)=>['xl/worksheets/sheet'+(i+1)+'.xml',xml])),
  };
  return zipSync(Object.fromEntries(Object.entries(content).map(([key,value])=>[key,strToU8('<?xml version="1.0" encoding="UTF-8"?>'+value)])),{level:4});
}
/** Read only workbook metadata and worksheet XML; never follow external relationships. */
export function readModelWorkbook(bytes:Uint8Array):{ models: SheetCell[][]; prices?: SheetCell[][]; compactSheets?:Array<{name:string;rows:SheetCell[][]}> } {
  if(bytes.byteLength>MODEL_XLSX_BYTES || bytes[0]!==80 || bytes[1]!==75)throw Error('请选择未加密的模型交换表（.xlsx，最多 8 MB）。');
  const parts=new Map<string,string>();let total=0,entries=0;
  const unzip=new Unzip(file=>{
    if(++entries>256)throw Error('工作簿包含过多文件');
    if(!/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/u.test(file.name))return;
    if(parts.has(file.name))throw Error('工作簿存在重复文件');
    parts.set(file.name,'');
    const chunks:Uint8Array[]=[];let size=0;
    file.ondata=(error,data,final)=>{
      if(error)throw Error('工作簿压缩数据无效');
      size+=data.length;total+=data.length;
      if(size>12*1024*1024 || total>24*1024*1024)throw Error('工作簿展开后超过读取上限');
      chunks.push(data);
      if(final){const out=new Uint8Array(size);let offset=0;for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.length;}parts.set(file.name,strFromU8(out));}
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for(let offset=0;offset<bytes.length;offset+=4096)unzip.push(bytes.subarray(offset,offset+4096),offset+4096>=bytes.length);
  function xml(path:string){
    const source=parts.get(path);
    if(!source || /<!DOCTYPE|<!ENTITY/iu.test(source))throw Error('工作簿缺少必要数据或包含不支持的 XML');
    const doc=new DOMParser().parseFromString(source,'application/xml');
    if(doc.getElementsByTagName('parsererror').length)throw Error('无法读取工作簿 XML');
    return doc;
  }
  const sheets=Array.from(xml('xl/workbook.xml').getElementsByTagNameNS('*','sheet'));
  const relationships=Array.from(xml('xl/_rels/workbook.xml.rels').getElementsByTagNameNS('*','Relationship'));
  const strings=parts.has('xl/sharedStrings.xml')?Array.from(xml('xl/sharedStrings.xml').getElementsByTagNameNS('*','si')).map(si=>Array.from(si.getElementsByTagNameNS('*','t')).map(t=>t.textContent).join('')):[];
  function readSheet(name:string, expectedColumns:number, optional=false) {
    const matches=sheets.filter(sheet=>sheet.getAttribute('name')===name);
    if(optional && matches.length===0) return undefined;
    if(matches.length!==1) throw Error('需要名为“'+name+'”的工作表。');
    const id=matches[0].getAttributeNS(rel,'id');
    const link=relationships.find(item=>item.getAttribute('Id')===id);
    const target=link?.getAttribute('Target')?.replace(/^\/?xl\//u,'');
    if(link?.getAttribute('TargetMode')==='External'||!target||!/^worksheets\/sheet\d+\.xml$/u.test(target)) throw Error('工作表引用无效');
  const matrix:SheetCell[][]=[];
  for(const row of Array.from(xml('xl/'+target).getElementsByTagNameNS('*','row'))){
    const index=Number(row.getAttribute('r') || matrix.length+1);
    if(!Number.isInteger(index)||index<1||index>5001||index<=matrix.length)throw Error('行号无效或工作表超过 5000 条');
    while(matrix.length<index)matrix.push([]);
    const values=matrix[index-1];
    for(const cell of Array.from(row.getElementsByTagNameNS('*','c'))){
      const addr=cell.getAttribute('r')||'';
      if(cell.getElementsByTagNameNS('*','f').length)throw Error(addr+' 含公式。导入清单请使用值。');
      const tag=cell.getAttribute('t');
      const raw=cell.getElementsByTagNameNS('*','v')[0]?.textContent??'';
      let value:SheetCell;
      if(tag==='s'){value=strings[Number(raw)];if(value===undefined)throw Error('共享字符串引用无效');}
      else if(tag==='inlineStr')value=Array.from(cell.getElementsByTagNameNS('*','t')).map(t=>t.textContent).join('');
      else if(!tag||tag==='n')value=raw===''?'':Number(raw);
      else if(tag==='str')value=raw;
      else throw Error(addr+' 包含不支持的数据类型');
      if(value==='')continue;
      const match=/^([A-Z]{1,3})(\d+)$/u.exec(addr);
      if(!match||Number(match[2])!==index)throw Error('单元格地址无效');
      const col=[...match[1]].reduce((n,c)=>26*n+c.charCodeAt(0)-64,0);
      if(col>expectedColumns) {
        // WPS can expand a table to the full width and fill only its heading with 列1, 列2, ...
        const placeholder = typeof value === 'string' ? /^(?:列|Column)\s*(\d+)$/iu.exec(value) : null;
        if(index<=2 && placeholder && Number(placeholder[1])===col-expectedColumns) continue;
        throw Error('模型清单含额外列');
      }
      if(values[col-1]!==undefined)throw Error('模型清单含重复单元格');
      values[col-1]=value;
    }
  }
    return matrix;
  }
  const prices = readSheet(PRICE_SHEET, PRICE_HEADERS.length, true);
  const names = new Set(sheets.map(sheet=>sheet.getAttribute('name')));
  if (!prices && !names.has(MODEL_SHEET) && COMPACT_MODEL_SHEETS.some(sheet=>names.has(sheet.name))) {
    if ([...names].some(name=>!COMPACT_MODEL_SHEETS.some(sheet=>sheet.name===name))) throw Error("简版模板页签不一致");
    const compactSheets=COMPACT_MODEL_SHEETS.filter(sheet=>names.has(sheet.name)).map(sheet=>({
      name:sheet.name,rows:readSheet(sheet.name,sheet.headers.length)!,
    }));
    return {models:[],compactSheets};
  }
  if (MODEL_TYPE_SHEETS.some(sheet=>names.has(sheet.name))) {
    if (names.has(MODEL_SHEET) || !prices) throw Error('分表模板需三类模型和价格明细，请按固定模板填写。');
    const merged:SheetCell[][]=[INTAKE_HEADERS];
    const typeColumn=INTAKE_HEADERS.indexOf('模型类型');
    for (const sheet of MODEL_TYPE_SHEETS) {
      const [headers,...rows]=readSheet(sheet.name,INTAKE_HEADERS.length)!;
      if (!headers || headers.length!==INTAKE_HEADERS.length || new Set(headers).size!==headers.length
        || !INTAKE_HEADERS.every(label=>headers.includes(label))) throw Error(sheet.name+'表头与固定模板不一致。');
      const columns=INTAKE_HEADERS.map(label=>headers.indexOf(label));
      for (const [i,row] of rows.entries()) {
        if (!row.some(value=>value!==''&&value!=null) || (i===0&&headers.every((label,index)=>row[index]===label))) continue;
        const model=columns.map(index=>row[index]??'');
        if (model[typeColumn] && model[typeColumn]!==sheet.label && model[typeColumn]!==sheet.type) {
          throw Error(sheet.name+'第 '+(i+2)+' 行的模型类型与所在工作表不一致。');
        }
        model[typeColumn]=sheet.label;
        merged.push(model);
      }
    }
    return {models:merged,prices};
  }
  const count = prices ? INTAKE_HEADERS.length : SHEET_HEADERS.length + SHEET_DISPLAY_COLUMNS.length;
  return { models: readSheet(MODEL_SHEET, count)!, prices };
}
