import {depthImageIds,type DepthConfig,type DepthReference,type DepthTarget} from '../../server/depth-video-clone-schema';
import './depth-element-targets.css';

const labels={product:'商品',person:'整个人物',face:'只换脸',clothes:'只换服装',background:'背景'};
const faceAdvice='只换脸会尽量保留发型和服装。生成结果可能仍像原片人物，无法保证与参考脸完全一致。若人物相似度更重要，可选“整个人物”，发型和服装也将参考人物图。';
const hints={product:'如 主播右手的白色杯子',person:'如 左侧穿灰衣的讲解员',face:'如 正对镜头的女主播的脸',clothes:'如 主播的黑色外套',background:'如 人物身后的厨房'};

export function DepthElementTargets({references,config,disabled,onChange}:{
 references:DepthReference[];config:DepthConfig;disabled:boolean;onChange:(next:DepthConfig)=>void;
}){
 const ids=depthImageIds(references);
 if(!ids.length)return null;
 const values=ids.map(id=>{
  const slot=references.find(ref=>ref.id===id)!.slot;
  const scope=slot==='voice'?'person':slot;
  return config.targets?.find(t=>t.id===id)??{id,scope,source:''};
 });
 const set=(index:number,patch:Partial<Pick<DepthTarget,'source'|'scope'>>)=>{
   onChange({...config,targets:values.map((t,i)=>i===index?{...t,...patch}:t)});
 };
 return <section className="ca-remix-targets" aria-label="指定替换对象">
  <strong>指定原片中的对象</strong>
  <small>每张图片对应一个替换目标。写清位置和特征，未指定的部分尽量保持原样。</small>
  {values.map(({id,scope,source},index)=>{
    const tag='@图片'+(index+1);
    return <div key={id}><span>{tag}</span>
     {scope==='product'||scope==='background'?<b>{labels[scope]}</b>:
      <select disabled={disabled} aria-label={tag+' 的替换范围'} value={scope}
       onChange={e=>set(index,{scope:e.target.value as DepthTarget['scope'],source:''})}>
       <option value="person">整个人物</option><option value="face">只换脸</option><option value="clothes">只换服装</option>
      </select>}
      <input aria-label={tag+' 对应的原片对象'} disabled={disabled} value={source} placeholder={hints[scope]} maxLength={96}
       onChange={e=>set(index,{source:e.target.value})}/>
     </div>;
  })}
  {values.some(t=>t.scope==='face')&&<small role="note">{faceAdvice}</small>}
 </section>;
}

export function DepthTargetSummary({config,imageIds}:{config:DepthConfig;imageIds:string[]}){
 if(config.elementMode)return <>{config.targets?.some(t=>t.scope==='face'&&imageIds.includes(t.id))&&<p role="note">{faceAdvice}</p>}<div className="ca-remix-review">{imageIds.map((id,i)=>{
  const t=config.targets?.find(item=>item.id===id);
  return t?<p key={id}>@图片{i+1} · {labels[t.scope]} · {t.source}</p>:null;
 })}</div></>;
 if(config.remixMethod==='shots'&&config.shotTiming)return <>
  <p role="note">时间点来自原片采样，生成动作可能提前或延后。对切点有严格要求时，请在剪辑台核对。</p>
  <details><summary>已应用 {config.shotTiming.seconds} 秒分镜动作时间表</summary><p className="ca-remix-review">{config.shotTiming.text}</p></details>
 </>;
 return config.remixMethod==='original'&&config.analysis?<details><summary>已确认超越脚本</summary><p className="ca-remix-review">{config.analysis.plan}</p></details>:null;
}
