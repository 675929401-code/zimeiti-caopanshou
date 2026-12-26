import observed from '../components/commerce-agent/observed-catalog.json';
import { directorScenes, sceneImageSlot, type DirectorScene } from './director-scenarios';

type Slot = { key: string; label: string; kinds: string[]; min: number; max: number };
const observedCards = new Map(observed.directors.map(card => [card.key, card]));

export function directorReferenceLayout<T extends Slot>(card: { key: string; slots: readonly T[] }, scene?: DirectorScene) {
  const reference = observedCards.get(scene ? directorScenes[scene].cardKey : card.key);
  const product = sceneImageSlot(card.slots);
  const nativeActor = card.slots.find(slot => slot.label === '角色' && slot.kinds.includes('image'));
  // Personal IP briefs share the general director's image/character/audio contract.
  const actorTemplate=reference || (scene ? observedCards.get('default-director') : undefined);
  const observedActor = actorTemplate?.slots.find(slot => slot.label === '角色');
  const actor = nativeActor || (observedActor ? product : undefined);
  // Inherited scenes declare their image minimum. An independent published card
  // can require a material while allowing any of its permitted media types.
  // Preserve legacy built-in image requirements and stricter published minima.
  const templateMinimum=scene?Number(directorScenes[scene].productImage)
    :reference&&card.key!=='default-director'&&product?Math.max(1,sceneImageSlot(reference.slots)?.min||0):0;
  const productMinimum=Math.max(product?.min||0,templateMinimum);
  // The general card may share its image quota between products and actors.
  // Keep this distinction visible whenever the published layout supports it.
  const offerActor=Boolean(actor);
  const requiresMaterial=!!(scene||card.key!=='default-director')&&card.slots.some(s=>s.max>0);
  return { product, productMinimum, requiresMaterial, actor, nativeActor, offerActor, actorMax: nativeActor?.max ?? Math.min(observedActor?.max || 0, actor?.max || 0) };
}

export function directorInputRequirement(layout:{productMinimum:number;requiresMaterial:boolean},pictures:number,total:number){
  if(pictures<layout.productMinimum)return layout.productMinimum===1?'请先添加图片':'请至少添加 '+layout.productMinimum+' 张图片';
  return layout.requiresMaterial&&!total?'请先添加素材':'';
}
