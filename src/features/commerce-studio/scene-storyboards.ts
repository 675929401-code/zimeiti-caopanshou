import {activeWorkflow,creativeEntries} from './creative-workflows';
import {compareDirectory,directoryPositions,positionFor} from '@/commerce/shared/card-directory';
import {additionalScenes} from '@/commerce/shared/additional-director-scenes';
import type {DirectorNavCard} from '@/commerce/components/commerce-agent/director-nav';
import {directorScenes,isDirectorScene} from '@/commerce/shared/director-scenarios';
import {sceneKeys,videoPath} from './routes';
import {visualDirectorCatalog} from '@/commerce/components/commerce-agent/personal-ip-cards';

export const storyboards:Record<string,{name:string;fields:readonly string[];legacy?:string}>={
  ...additionalScenes,
  'personal-story':directorScenes['personal-story'],
  'personal-diary':directorScenes['personal-diary'],
  'personal-advice':directorScenes['personal-advice'],
  'personal-opinion':directorScenes['personal-opinion'],
  'reversal-payoff':directorScenes['reversal-payoff'],
  'brand-product-showcase':{...directorScenes['brand-product-showcase'],legacy:'品牌主张'},
  'brand-benefit':{...directorScenes['brand-benefit'],legacy:'品牌故事'},
  'brand-creative-ad':{...directorScenes['brand-creative-ad'],legacy:'生活方式'},
  'drama-selling':directorScenes['drama-selling'],
  'thai-selling':directorScenes['thai-selling'],
  'absurd-selling':directorScenes['absurd-selling'],
  'reverse-attribution-ad':directorScenes['reverse-attribution-ad']
};
export function manualSceneNeeded(scene:string,cards:DirectorNavCard[]){
  const spec=storyboards[scene];
  if(cards.some(card=>card.default&&card.suppressedScenes?.includes(scene)))return false;
  const card=cards.find(item=>sceneKeys[item.key]===scene);
  return !!spec&&!!cards.length&&(spec.legacy?!!card&&card.name===spec.legacy:!card);
}
// Both the persistent sidebar and the editor picker use this route.
// Some visible cards use a scene on the default director, others own a catalog entry.
export function videoDraftRoute(director:string|undefined,chat:boolean){
  const key=director||'default-director';
  const brief=key.startsWith('brief:')?key.slice(6):'';
  const scene=isDirectorScene(brief)?brief:sceneKeys[key]||key;
  const mode=chat?'director':'direct';
  // Keep even the generic director explicit. Bare video URLs reset to production mode.
  return {scene,mode,path:videoPath+'?scene='+encodeURIComponent(scene)+'&mode='+mode};
}
export function directorCardPath(key:string){
  return videoDraftRoute(key,true).path;
}
export function resolveDirectorRoute<T extends DirectorNavCard>(scene:string,cards:T[]){
  if(!scene)return;
  const workflow=activeWorkflow(scene,cards);
  if(workflow)return {card:workflow.card,selection:workflow.flow.key};
  const manual=isDirectorScene(scene)&&manualSceneNeeded(scene,cards);
  const card=manual?cards.find(c=>c.key==='default-director'):cards.find(c=>c.key===scene||sceneKeys[c.key]===scene);
  if(!card)return;
  return {card,selection:manual?'brief:'+scene:card.key};
}

export function visibleSceneCards(cards:DirectorNavCard[]):DirectorNavCard[]{
  const visible=cards.filter(item=>!item.default).map(item=>{
    const scene=sceneKeys[item.key];
    const reference=manualSceneNeeded(scene,cards)&&visualDirectorCatalog.find(row=>row.key===item.key);
    const card=reference||item;
    if(scene==='reverse-attribution-ad'&&card.name==='创意广告')return {...card,name:directorScenes[scene].name};
    return card;
  });
  if(cards.some(card=>card.default))for(const reference of visualDirectorCatalog){
    const scene=sceneKeys[reference.key];
    if(!visible.some(card=>card.key===reference.key)&&manualSceneNeeded(scene,cards))visible.push(reference);
  }
  const common=cards.find(card=>card.default);
  const index=directoryPositions(common?.directoryGroups||[]);
  return visible.map(item=>{
    const routed=manualSceneNeeded(sceneKeys[item.key],cards)?common:cards.find(c=>c.key===item.key);
    return {...item,...positionFor(index,item.key,item.category,item.sortOrder),modelLabel:routed?.modelLabel,plannedModelLabel:routed?.plannedModelLabel};
  }).sort(compareDirectory);
}

// The sidebar and the video picker show the same groups. Keep all extra
// local categories and all card identities, including renamed custom cards.
const studioGroups=['电商带货','同城到店','品牌广告','短剧编导','个人IP','外星人带货','自然流反转','艺术编导','搞笑编导','红果短剧','复刻与超越'];
const reversalKeys=['turn-store','turn-proof','comic-reveal'];
function orderIn(sequence:readonly string[],key:string){
  const index=sequence.indexOf(key);
  return index<0?sequence.length:index;
}
export function studioVideoMenu(cards:DirectorNavCard[]){
  const entries=[...visibleSceneCards(cards),...creativeEntries(cards)];
  return entries.sort((a,b)=>orderIn(studioGroups,a.category)-orderIn(studioGroups,b.category)||
    (a.category==='自然流反转'&&a.category===b.category?orderIn(reversalKeys,a.key)-orderIn(reversalKeys,b.key):0));
}
