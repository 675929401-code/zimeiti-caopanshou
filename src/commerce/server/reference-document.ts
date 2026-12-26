import {strToU8,zipSync} from 'fflate';
import type {readCreativeReportFrames} from './creative-video-evidence';
import type {ReferenceBreakdown} from './reference-video-schema';
import type {ReferenceTransitionScan} from './reference-transition-evidence';
import {beatRoles,copyCueLabels} from '../shared/reference-copy';

type Input=Awaited<ReturnType<typeof readCreativeReportFrames>>&{
  copy:string;analysis?:ReferenceBreakdown;scan?:ReferenceTransitionScan;
};
const escapeText=(value:string)=>value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const seconds=(time:number)=>Number(time.toFixed(3))+' 秒';
const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
const art='http://schemas.openxmlformats.org/drawingml/2006/';

function line(text:string,size=21,color='293853',heading=false,center=false):string{
 // The Word editor protects runs with embedded objects or breaks. Keep each line independently editable.
 if(/[\r\n]/.test(text))return text.split(/\r\n?|\n/).map(s=>line(s,size,color,heading,center)).join('');
 const content='<w:t xml:space="preserve">'+escapeText(text)+'</w:t>';
 return '<w:p><w:pPr>'+(heading?'<w:keepNext/>':'')+'<w:spacing w:before="'+(heading?150:40)+'" w:after="80"/>'+(center?'<w:jc w:val="center"/>':'')+
   '</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="微软雅黑"/>'+(heading?'<w:b/>':'')+
   '<w:color w:val="'+color+'"/><w:sz w:val="'+size+'"/></w:rPr>'+content+'</w:r></w:p>';
}
function picture(index:number,w:number,h:number){
 const factor=Math.min(2610000/w,1880000/h);
 const extent='cx="'+Math.round(w*factor)+'" cy="'+Math.round(h*factor)+'"';
 const identity='id="'+index+'" name="画面 '+index+'"';
 return '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline>'+
  '<wp:extent '+extent+'/><wp:docPr '+identity+'/><a:graphic><a:graphicData uri="'+art+'picture">'+
  '<pic:pic><pic:nvPicPr><pic:cNvPr '+identity+'/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill>'+
  '<a:blip r:embed="frame'+index+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'+
  '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext '+extent+'/></a:xfrm><a:prstGeom prst="rect"><a:avLst/>'+
  '</a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
}
export function referenceDocument({manifest,frames,analysis,copy,scan}:Input){
 const {source,cuts,audio}=manifest;
 const files:Record<string,Uint8Array>={};
 const links:string[]=[];
 const title=(s:string)=>line(s,26,'105B84',true);
 const parts=[
   line(analysis?'视频拆解报告':'原片画面与时间轴',38,'122A40',true),
   line(source.name,24,'34546D'),
   line([seconds(source.durationSeconds),source.width+' × '+source.height,Number(source.fps.toFixed(2))+' 帧/秒',audio.hasTrack?'有音轨':'无音轨',frames.length+' 张采样画面'].join('    ·    ')),
   line(analysis?'报告沿用项目已保存的镜头分析。':'本页使用原片采样，画面变化点需要结合动作核实。尚未生成语义拆解。',19,'52677D'),
   title('画面与转场'),
   line(cuts.length?'画面变化候选点    '+cuts.map(c=>seconds(c.timeSeconds)).join('、'):'未检测到明显的画面突变。'),
   line(scan?.status!=='complete'?'没有可用的叠化检测结果。':scan.windows.length?
      '疑似叠化    '+scan.windows.map(v=>seconds(v.start)+' 至 '+seconds(v.end)).join('、'):'未发现疑似叠化。'),
 ];
 if(manifest.facts.blackTail.detected)parts.push(line('片尾检测到黑色画面，原片未裁切。'));
 if(copy.trim())parts.push(title('已核对的原文'),line(copy));
 if(analysis){
   parts.push(title('镜头拆解'));
   analysis.shots.forEach((shot,i)=>{
     parts.push(line('镜头 '+(i+1)+'    '+seconds(shot.start)+' 至 '+seconds(shot.end),23,'263B53',true),line(shot.action));
     if(shot.camera)parts.push(line('运镜    '+shot.camera));
     if(shot.transition)parts.push(line('转场    '+shot.transition));
     if(shot.visualText)parts.push(line('画面文字    '+shot.visualText));
     for(const beat of analysis.semantics?.filter(v=>v.shotIndex===i)??[]){
       parts.push(line(beatRoles[beat.role]+'    '+beat.explanation));
       for(const cue of analysis.confirmedCues?.filter(v=>beat.cueIds.includes(v.id))??[])parts.push(line(copyCueLabels[cue.source]+'    '+cue.text,20,'395D7D'));
     }
   });
   if(analysis.script)parts.push(title('原片脚本'),line(analysis.script));
   if(analysis.uncertainties?.length)parts.push(title('待核实'),...analysis.uncertainties.map(v=>line(v)));
 }
 parts.push(title('原片画面索引'),'<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="4800"/><w:gridCol w:w="4800"/></w:tblGrid>');
 const cell='<w:tc><w:tcPr><w:tcW w:w="4800" w:type="dxa"/></w:tcPr>';
 frames.forEach((frame,i)=>{
   const n=i+1,path='media/'+n+'.jpg';
   files['word/'+path]=frame.data;
   links.push('<Relationship Id="frame'+n+'" Type="'+office+'/image" Target="'+path+'"/>');
   const shot=analysis?.shots.findIndex(s=>s.frameIds.includes(frame.id))??-1;
   const caption='画面 '+n+'    '+seconds(frame.timeSeconds)+(shot>=0?'    镜头 '+(shot+1):'');
   if(i%2===0)parts.push('<w:tr><w:trPr><w:cantSplit/></w:trPr>');
   parts.push(cell+picture(n,frame.width,frame.height)+line(caption,19,'405675',false,true)+'</w:tc>');
   if(i%2===1)parts.push('</w:tr>');
 });
 if(frames.length%2)parts.push(cell+'<w:p/></w:tc></w:tr>');
 parts.push('</w:tbl><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1080" w:right="1120" w:bottom="1080" w:left="1120" w:header="450" w:footer="450" w:gutter="0"/></w:sectPr>');
 const rel=(body:string)=>strToU8(xml+'<Relationships xmlns="'+pkg+'">'+body+'</Relationships>');
 files['_rels/.rels']=rel('<Relationship Id="main" Type="'+office+'/officeDocument" Target="word/document.xml"/>');
 files['word/_rels/document.xml.rels']=rel(links.join(''));
 files['[Content_Types].xml']=strToU8(xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
 files['word/document.xml']=strToU8(xml+'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="'+office+'" xmlns:wp="'+art+'wordprocessingDrawing" xmlns:a="'+art+'main" xmlns:pic="'+art+'picture"><w:body>'+parts.join('')+'</w:body></w:document>');
 return Buffer.from(zipSync(files,{level:0,mtime:new Date(2020,0,1)}));
}
