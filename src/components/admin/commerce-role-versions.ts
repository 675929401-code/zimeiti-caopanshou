import {parseRole,rolePrefix,type RoleDefinition,type RoleEntry} from '@/commerce/shared/commerce-roles';

type Row=Record<string,unknown>;
export type RoleDraft={key:string;name:string;baseVersion:number;definition:RoleDefinition;editBase?:number};
export type EditorRole=RoleDraft&{id:string;active:boolean;status:string};
export function entryState(entry:RoleEntry){
  if(entry.draftOnly)return '卡片草稿';
  if(entry.adminOnly)return '仅后台';
  if(entry.alternate)return '备用入口';
  return '当前入口';
}

// Rollback can leave several published records. Only the manifest owns live
// bindings. The latest sequence number still guards concurrent saves.
export function roleEditorVersions(rows:Row[],current:string[]){
  const latest:EditorRole[]=[],live:EditorRole[]=[],errors:string[]=[];
  const groups=new Map<string,Row[]>(),ids=new Set(current);
  for(const row of rows){
    const key=String(row.prompt_key);
    if(!key.startsWith(rolePrefix))continue;
    const group=groups.get(key)||[];
    group.push(row);
    groups.set(key,group);
  }
  for(const [key,group] of groups){
    group.sort((a,b)=>Number(b.version)-Number(a.version));
    const head=group[0],published=group.find(row=>ids.has(String(row.id)));
    function read(row:Row):EditorRole|undefined{
      try{
        return {key,id:String(row.id),name:String(row.name),status:String(row.status),
          baseVersion:Number(row.version),editBase:Number(head.version),
          definition:parseRole(String(row.content)),active:row===published};
      }catch{errors.push(String(row.name)+' v'+row.version);}
    }
    const active=published&&read(published);
    if(active)live.push(active);
    const editable=head!==published&&['draft','validated','pending_validation'].includes(String(head.status));
    const version=editable?read(head):active;
    if(version)latest.push(version);
  }
  return {latest,live,errors};
}

export function entryBindings(target:string,live:EditorRole[],latest:EditorRole[]){
  const bound=(v:EditorRole)=>v.definition.enabled&&v.definition.targets.includes(target);
  const active=live.find(bound);
  const pending=latest.filter(v=>!v.active&&(bound(v)||v.key===active?.key));
  const next=latest.filter(bound);
  return {active,pending,conflict:next.length>1};
}
