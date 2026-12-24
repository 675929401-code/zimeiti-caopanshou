'use client';

import {useEffect,useEffectEvent,useRef,useState} from 'react';
import type {HumanAsset} from './client-state';
import {importCommerceLipSource,readLipSelection,replaceLipSelection,restoreCommerceLipSource,type LipSourceSelection} from './commerce-lip-source';

type Props={
  token:string; userId:string; useUpload:boolean; enabled:boolean; blocked:boolean; loading:boolean; className:string;
  personId?:string; audioId?:string; upload:Parameters<typeof importCommerceLipSource>[3];
  onBusy:(pending:boolean)=>void; onLoaded:(person:HumanAsset,audio:HumanAsset|null)=>void;
  onCancel:()=>void;
};

export function CommerceLipSource(props:Props){
  const [source,setSource]=useState('');
  const [saved,setSaved]=useState<LipSourceSelection|null>(null);
  const [status,setStatus]=useState<'waiting'|'busy'|'loaded'|'failed'>('waiting');
  const [message,setMessage]=useState('');
  const [ids,setIds]=useState({video:'',audio:''});
  const running=useRef<AbortController|null>(null);
  useEffect(()=>{
    const incoming=new URLSearchParams(window.location.search).get('lipSource')||'';
    setSource(incoming);
    setSaved(incoming?null:readLipSelection(window.history.state,props.userId));
    return ()=>{const active=running.current;running.current=null;active?.abort();};
  },[props.userId]);
  function forget(){
    replaceLipSelection(null);
    setSource('');setSaved(null);
  }
  useEffect(()=>{
    if(!source&&!saved)return;
    if(status==='busy')return;
    const changed=status==='loaded'
      ?props.personId!==ids.video||(props.audioId||'')!==ids.audio||!props.useUpload
      :!!props.personId||!!props.audioId||(!props.loading&&!props.useUpload);
    if(changed)forget();
  },[source,saved,status,ids,props.loading,props.personId,props.audioId,props.useUpload]);
  async function start(){
    if(running.current||props.blocked||!props.enabled||(!source&&!saved))return;
    const controller=new AbortController();
    running.current=controller;
    props.onBusy(true);setStatus('busy');
    try{
      const {person,audio}=saved
        ?await restoreCommerceLipSource(saved,props.userId,props.token,controller.signal)
        :await importCommerceLipSource(source,props.token,controller.signal,props.upload);
      controller.signal.throwIfAborted();
      replaceLipSelection({userId:props.userId,videoId:person.id,audioId:audio?.id||''});
      props.onLoaded(person,audio);
      setIds({video:person.id,audio:audio?.id||''});
      setStatus('loaded');
    }catch(cause){
      const error=cause instanceof Error?cause.message:'';
      if(controller.signal.aborted||error.startsWith('已取消导入')){
        if(running.current===controller)forget();
        return;
      }
      setMessage(/^[\u4e00-\u9fff]/u.test(error)?error:'导入失败，请检查网络后重试。');
      setStatus('failed');
    }finally{
      if(running.current===controller){running.current=null;props.onBusy(false);}
    }
  }
  const begin=useEffectEvent(start);
  useEffect(()=>{
    if(status==='waiting'&&(source||saved)&&!props.loading&&props.enabled&&!props.blocked&&props.useUpload&&!props.personId&&!props.audioId)void begin();
  },[status,source,saved,props.loading,props.enabled,props.blocked,props.useUpload,props.personId,props.audioId]);
  if((!source&&!saved)||status==='loaded'&&props.personId!==ids.video)return null;
  if(status==='busy')return <div className={props.className} role="status">
    {saved?'正在核对并恢复已导入的素材，不会重复上传。':'正在导入成片并提取原声，暂不扣费。'}<button type="button" onClick={()=>{running.current?.abort();props.onCancel();}}>取消导入</button>
  </div>;
  if(status==='loaded')return <div className={props.className} role="status">
    {ids.audio&&props.audioId===ids.audio?'已带入复刻成片和原声，可试听或替换配音。':!props.audioId?'已带入复刻成片，未提取到可用的原声，请添加配音。':'已带入复刻成片，请核对配音。'}
    建议单人正脸连续出镜。切镜、遮挡、多人或背景音乐可能影响口型。核对预计费用后再生成。
  </div>;
  if(props.loading)return null;
  return <div className={props.className} role="status">
    {status==='failed'?message:!props.enabled?'请选择可用的视频改口型模型后导入。':'复刻成片等待导入。'}
    <button type="button" disabled={!props.enabled||props.blocked}
      onClick={()=>{if((!props.personId&&!props.audioId)||window.confirm('用复刻成片和原声替换当前素材？'))void start();}}>
      {saved?'恢复已导入的素材':status==='failed'?'重新导入':'导入成片和原声'}
    </button>
    <button type="button" onClick={forget}>取消导入</button>
  </div>;
}
