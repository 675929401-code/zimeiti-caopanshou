"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { petTrackFlow, type SquareTab } from "@/lib/square-agent-catalog";
import { flowSchema, moveItem, type SquareCard } from "@/lib/square-layout";
import { flowKinds, flowLimit, type FlowKind, type TrackFlow, type TrackStep } from "@/lib/square-track-flow";
import styles from "./square-track-flow-editor.module.css";

const kinds: Record<FlowKind,string> = {
  extract: "文案提取", rewrite: "改写文案", format: "文字排版", segment: "智能分段",
  direct: "写提示词", send: "推送说明", create: "分镜编排", note: "自定义说明",
};

type Props = {
  tab: SquareTab;
  cards: Map<string, SquareCard>;
  cancel: () => void;
  apply: (flow: TrackFlow) => void;
};

function blank(): TrackStep {
  return { key: crypto.randomUUID(), kind: "note", title: "", detail: "", exampleTitle: "", example: "", agentIds: [] };
}

export function TrackFlowEditor({tab,cards,cancel,apply}:Props) {
  const initial = tab.flow ?? {enabled:false,steps:[]};
  const [flow,setFlow] = useState<TrackFlow>(initial);
  const [index,setIndex] = useState(0);
  const [error,setError] = useState("");
  const step = flow.steps[index];
  const ids = tab.sections[0].ids;
  const changed = JSON.stringify(initial)!==JSON.stringify(flow);
  const update = (next:TrackFlow) => {setError("");setFlow(next)};
  function patch(fields: Partial<TrackStep>){
    update({...flow,steps:flow.steps.map((s,i)=>i===index?{...s,...fields}:s)});
  }
  function add(){
    if(flow.steps.length>=flowLimit)return;
    setIndex(flow.steps.length);update({enabled:true,steps:[...flow.steps,blank()]});
  }
  function move(delta:number){
    const steps=[...flow.steps];
    moveItem(steps,index,index+delta);
    setIndex(index+delta);update({...flow,steps});
  }
  function remove(){
    if(!step || (step.title && !window.confirm("删除「"+step.title+"」这一步？关联的智能体会保留。")))return;
    const steps=flow.steps.filter((_,i)=>i!==index);
    setIndex(Math.max(0,Math.min(index,steps.length-1)));
    update({enabled:flow.enabled&&steps.length>0,steps});
  }
  function template(){
    if(flow.steps.length&&!window.confirm("用宠物视频七步示例替换当前流程？卡片顺序不会改变。"))return;
    setIndex(0); update(petTrackFlow(ids));
  }
  function close(){
    if(!changed||window.confirm("放弃刚才对制作流程的修改？"))cancel();
  }
  function submit(){
    const result=flowSchema.safeParse(flow);
    if(!result.success){
      const bad=result.error.issues[0]?.path[1];
      if(typeof bad==="number")setIndex(bad);
      setError(flow.steps.length?"请填写步骤名称和操作说明，文字中请勿使用尖括号。":"请先添加步骤。");
      return;
    }
    apply(result.data);
  }
  return <Dialog open onOpenChange={open=>{if(!open)close()}}>
    <DialogContent className={styles.dialog+" !max-w-[min(870px,94vw)]"}>
      <div>
        <DialogTitle>{tab.label} · 制作流程</DialogTitle>
        <DialogDescription className="mt-2">仅在这个赛道展示。关联卡片会在对应步骤高亮，原分类和顺序保持不变。</DialogDescription>
      </div>
      <div className={styles.line}>
        <label className={styles.check}><input type="checkbox" checked={flow.enabled}
          onChange={e=>{if(e.target.checked&&!flow.steps.length)add();else update({...flow,enabled:e.target.checked})}}/>
          在赛道显示流程</label>
        <button type="button" onClick={template}>使用宠物视频模板</button>
      </div>
      {step ? <div className={styles.columns}>
        <div className={styles.list}>
          {flow.steps.map((s,i)=><button key={s.key} type="button" aria-pressed={index===i}
            onClick={()=>{setIndex(i);setError("")}}><span>{i+1}</span>{s.title||"未命名步骤"}</button>)}
          <button type="button" className={styles.add} disabled={flow.steps.length>=flowLimit} onClick={add}><Plus size={15}/>添加步骤</button>
        </div>
        <div className={styles.fields} key={step.key}>
          <div className={styles.tools}>
            <b>第 {index+1} 步</b>
            <button type="button" disabled={!index} onClick={()=>move(-1)}><ArrowUp size={15}/>上移</button>
            <button type="button" disabled={index===flow.steps.length-1} onClick={()=>move(1)}><ArrowDown size={15}/>下移</button>
            <button type="button" onClick={remove}><Trash2 size={14}/>删除步骤</button>
          </div>
          <div className={styles.pair}>
            <label>步骤名称<input maxLength={20} value={step.title} placeholder="例如，改成自己的话" onChange={e=>patch({title:e.target.value})}/></label>
            <label>步骤类型<select value={step.kind} onChange={e=>patch({kind:e.target.value as FlowKind})}>
              {flowKinds.map(kind=><option key={kind} value={kind}>{kinds[kind]}</option>)}
            </select></label>
          </div>
          <label>操作说明<textarea rows={2} maxLength={220} value={step.detail} placeholder="告诉用户这一步该怎么做"
            onChange={e=>patch({detail:e.target.value.replaceAll("\r","")})}/></label>
          <label>例子标题（选填）<input value={step.exampleTitle} maxLength={48} onChange={e=>patch({exampleTitle:e.target.value})}/></label>
          <label>例子内容（选填）<textarea rows={3} maxLength={700} value={step.example} placeholder="不填则隐藏「看例子」"
            onChange={e=>patch({example:e.target.value.replaceAll("\r","")})}/></label>
          <fieldset><legend>关联赛道内的智能体（{step.agentIds.length}）</legend>
            {ids.length?<div className={styles.agents}>{ids.map(id=><label key={id} className={styles.check}>
              <input type="checkbox" checked={step.agentIds.includes(id)}
                onChange={e=>patch({agentIds:e.target.checked?[...step.agentIds,id]:step.agentIds.filter(x=>x!==id)})}/>
              {cards.get(id)?.name??id}
            </label>)}</div>:<p>先把智能体添加到赛道，再来关联。</p>}
          </fieldset>
        </div>
      </div> : <div className={styles.empty}>
        <p>从第一个步骤开始，也可以套用上方模板再修改。</p>
        <button type="button" onClick={add}><Plus size={16}/>添加步骤</button>
      </div>}
      <div className={styles.footer}>
        {error?<p role="alert">{error}</p>:<p>应用后，在广场管理页点击「保存并生效」。</p>}
        <button type="button" onClick={close}>取消</button>
        <button type="button" className={styles.primary} onClick={submit} disabled={!changed}>应用到草稿</button>
      </div>
    </DialogContent>
  </Dialog>;
}
