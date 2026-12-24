'use client';
import type {CanvasEdit} from '../../shared/canvas-history';
import {captureCanvasPrompt,applyCanvasPrompt} from './canvas-node-prompt-data';
import {UserPromptLibrary} from './user-prompt-library';
import './canvas-node-prompts.css';

export function CanvasNodePrompts({ownerKey,id,empty,read,apply,onNotice}:{
 ownerKey:string;id:string;empty:boolean;read:()=>CanvasEdit;apply:(value:CanvasEdit)=>void;onNotice:(text:string)=>void;
}){
 return <div className="cc-node-saved-prompts">
  <UserPromptLibrary canvasNode ownerKey={ownerKey} onNotice={onNotice} saveDisabled={empty}
   capture={async include=>captureCanvasPrompt(read(),id,include)}
   onApply={item=>{
    const graph=applyCanvasPrompt(read(),id,item);
    apply(graph);
    const missing=graph.nodes.find(n=>n.id===id)?.data.mention_document?.mentions.some(m=>m.status==='missing');
    onNotice(missing?'已应用正文，请输入 @ 重新选择未保存的参考素材。':'提示词已应用到当前节点。');
   }}/>
 </div>;
}
