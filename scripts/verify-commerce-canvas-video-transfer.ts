import assert from 'node:assert/strict';
import {canvasVideoTransfer,checkStudio,canTransferCanvasVideo,recommendedVideo,type StudioDirectory} from '../src/commerce/shared/canvas-studio';
import {projectCreation,reviseCreation,beginCreation} from '../src/commerce/components/commerce-agent/creation-task';
import {VIDEO_SOUND_REFERENCE} from '../src/commerce/shared/chat-materials';

const token={id:'pay-by-usage',displayName:'按实际用量',memberBilling:{unit:'token'},generationReady:true,capabilities:{}};
const fixed={...token,id:'fixed',memberBilling:{unit:'output_second'},capabilities:{supportsImageInput:true,supportsAudioInput:true,supportsSourceVideoInput:true,supportsGenerateAudioToggle:true,maxReferenceAudios:1,maxReferenceVideos:1,nativeDurations:[8]}};
const directory:StudioDirectory={defaultModelId:token.id,models:[token,{...fixed,id:'off',generationReady:false},fixed]};
assert.equal(recommendedVideo(directory)?.id,'fixed');
assert.equal(recommendedVideo({models:[token,{...fixed,memberBilling:{unit:'per_use'}}]}),undefined);
assert(!canTransferCanvasVideo(directory,token.id));
assert(canTransferCanvasVideo(directory,fixed.id));
const graph:Parameters<typeof canvasVideoTransfer>[0]={
 nodes:[
  {id:'copy',data:{kind:'text',label:'文案',prompt:'轻轻放到桌面',mode:'input'}},
  {id:'image-node',data:{kind:'image',label:'商品图',mode:'generate',prompt:'素材生成要求',resultAssetIds:['pic-asset'],status:'succeeded'}},
  {id:'video-node',data:{kind:'video',label:'参考片',mode:'input',prompt:'',assetIds:['clip-asset']}},
  {id:'voice-node',data:{kind:'audio',label:'声音参考',mode:'input',prompt:'',assetIds:['sound-asset']}},
  {id:'output',data:{kind:'video',label:'成片',mode:'generate',prompt:'末帧停两秒',modelId:fixed.id,duration:8,aspectRatio:'9:16',resolution:'720p',generateAudio:false}}
 ],
 edges:[
  {source:'copy',target:'output',data:{edgeType:'instruction'}},
  {source:'voice-node',target:'output',data:{edgeType:'instruction'}},
  {source:'image-node',target:'output'},{source:'video-node',target:'output'},
  {source:'image-node',target:'output'},{source:'video-node',target:'output',data:{edgeType:'derived'}}
 ]
};
const move=()=>canvasVideoTransfer(graph,'output',directory);
const sent=move();
assert.equal(sent.text,'轻轻放到桌面\n\n末帧停两秒');
assert.deepEqual(sent.ids,['pic-asset','clip-asset','sound-asset']);
assert.deepEqual(sent.settings,{modelId:fixed.id,duration:8,aspectRatio:'9:16',resolution:'720p',generateAudio:false,audioReferenceIds:['sound-asset']});
assert.deepEqual(checkStudio(graph,['output'],directory).issues,[]);

// A restored node without optional settings matches the server's saved defaults.
// A previous standalone draft must never leak its mute, duration or resolution.
const legacy=structuredClone(graph);
const legacyNode=legacy.nodes[4].data;
delete legacyNode.duration;
delete legacyNode.aspectRatio;
delete legacyNode.resolution;
delete legacyNode.generateAudio;
assert.throws(()=>canvasVideoTransfer(legacy,'output',directory),/时长/);
assert.match(checkStudio(legacy,['output'],directory).issues[0].reason,/时长/);
const defaultModel={...fixed,capabilities:{...fixed.capabilities,aspectRatios:['16:9','1:1'],nativeDurations:[4,5,8],defaultDuration:8,resolutionOptions:['480p','720p'],defaultResolution:'480p'}};
const legacyMove=()=>canvasVideoTransfer(legacy,'output',{models:[defaultModel]}).settings;
const prior={modelId:'previous',duration:15,aspectRatio:'9:16',resolution:'1080p',generateAudio:false};
const transferred={...prior,...legacyMove()};
assert.equal(transferred.modelId,fixed.id);
assert.equal(transferred.duration,5);
assert.equal(transferred.aspectRatio,'1:1');
assert.equal(transferred.resolution,'720p');
assert.equal(transferred.generateAudio,undefined);
assert.equal(legacyNode.duration,undefined);
for(const explicit of [true,false]){
 legacyNode.generateAudio=explicit;
 assert.equal(legacyMove().generateAudio,explicit);
}
delete legacyNode.generateAudio;
legacyNode.duration=4;
legacyNode.resolution='480p';
legacyNode.aspectRatio='16:9';
assert.equal(legacyMove().duration,4);
assert.equal(legacyMove().resolution,'480p');
assert.equal(legacyMove().aspectRatio,'16:9');
const recovered=sent.ids.map((serverId,i)=>({id:'ref'+i,serverId,slot:sent.settings.audioReferenceIds.includes(serverId)?VIDEO_SOUND_REFERENCE:'reference',type:['image/png','video/mp4','audio/wav'][i],name:'素材'+i,url:'/local/'+serverId}));
const task=reviseCreation(beginCreation('owner','video',sent.text),'reply',recovered);
const projected=projectCreation(task,'video');
assert.deepEqual(projected.materials.map(m=>m.serverId),sent.ids);
assert.equal(projected.materials[2].slot,'sound');
graph.nodes[1].data.status='save_failed';
assert.throws(move,/请先完成/);
graph.nodes[1].data.status='succeeded';
graph.nodes[4].data.duration=6;
assert.throws(move,/时长/);
graph.nodes[4].data.duration=8;
graph.nodes[4].data.modelId=token.id;
assert.throws(move,/重新检查/);
assert.match(checkStudio(graph,['output'],directory).issues[0]?.reason,/按输出秒/);
console.log('Canvas video handoff passed: request, model, settings, ordered image + video + sound, no silent replacement');