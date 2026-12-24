import type {UIAsset} from './runtime-ui';
import type {SelectionAsset,SelectionLimits} from './material-selection';

export type AttachedFile = SelectionAsset & {partnerId?:string;url?:string};
export type ExistingChoice = UIAsset & {retainedId?:string;characterVoice?:UIAsset};

// Reopened independent sounds are counted in selected, while linked voices
// remain outside the editable lane and still consume the model's allowance.
export function soundSelectionUsage(outside:AttachedFile[],lane:string,laneLimit:number,selected:number,limits?:SelectionLimits){
  const sounds=outside.filter(item=>item.type.startsWith('audio/'));
  const retained=sounds.filter(item=>item.slot===lane&&!item.partnerId).length;
  const reserved=sounds.filter(item=>!!item.partnerId).length;
  const fixedInLane=outside.filter(item=>item.slot===lane).length-retained;
  const modelLimit=limits?.byKind.audio??(limits?0:3);
  const audioLimit=modelLimit<0?laneLimit+sounds.length-retained:modelLimit;
  const capacity=Math.max(0,Math.min(laneLimit-fixedInLane,audioLimit-sounds.length+retained,
    (limits?.total??15)-outside.length+retained));
  return {count:selected+retained,capacity,reserved,total:sounds.length+selected,audioLimit};
}

// The append picker keeps existing independent audio outside selected. Its
// first new item follows those sounds. Role voices use their own numbering.
export function soundSelectionNumber(usage:{count:number},selected:number,index:number){
  return usage.count-selected+index+1;
}

// The picker edits one lane. Everything else consumes capacity but cannot be
// removed by clearing this dialog. Local blob URLs stay local until submission.
export function openDirectorSelection(files:AttachedFile[],lane:string,enabled:boolean){
  const current=enabled?files.filter(f=>f.slot===lane&&!f.partnerId&&f.url):[];
  const keys=new Set(current.map(f=>f.serverId||f.id));
  const outside=files.filter(f=>!current.includes(f)&&!(f.partnerId&&keys.has(f.partnerId)));
  function view(f:AttachedFile):UIAsset{
    return {id:f.serverId||f.id,url:f.url||'',name:f.name,size:f.size,type:f.type,
      sha256:f.sha256,source:'upload',createdAt:0};
  }
  const chosen:ExistingChoice[]=current.map(f=>{
    const audio=files.find(a=>a.partnerId===(f.serverId||f.id)&&a.type.startsWith('audio/'));
    return {...view(f),retainedId:f.id,...(audio?{characterVoice:view(audio)}:{})};
  });
  return {chosen,outside};
}

export function keepDirectorSelection<T extends AttachedFile>(files:T[],discard:ReadonlySet<string>){
  const removed=new Set(files.filter(f=>discard.has(f.id)).map(f=>f.serverId||f.id));
  return files.filter(f=>!discard.has(f.id)&&!(f.partnerId&&removed.has(f.partnerId)));
}

// Sort by purpose, never by filename or the order in which library tabs were
// opened. Standalone sounds keep their numbers when cast voices are attached.
export function orderDirectorSelection<T extends AttachedFile>(files:T[],actor:(item:T)=>boolean){
  const lane=(f:T)=>f.partnerId?3:actor(f)?2:f.type.startsWith('audio/')?1:0;
  return [...files].sort((a,b)=>lane(a)-lane(b));
}

// The same portrait can appear as a role and as a plain image. A face-page
// "select all" must never remove a role (and its voice) with the same ID.
export function visiblePageSelection<T extends {id:string}>(
  choices:readonly T[], selected:readonly {id:string}[], protectedIds:ReadonlySet<string>,
  issue:(item:T)=>string,
){
  const present=new Set(selected.map(item=>item.id));
  const current=new Set<string>();
  let available=false;
  for(const item of choices){
    if(present.has(item.id)){
      if(!protectedIds.has(item.id))current.add(item.id);
    }
    else if(!available&&!issue(item))available=true;
  }
  const checked:boolean|'mixed'=current.size===0?false:available?'mixed':true;
  return {current,checked,disabled:!available&&current.size===0};
}
