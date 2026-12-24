import type {ImageReferenceDocument} from '@/commerce/shared/image-reference-mentions';
import {referenceNames} from '@/commerce/shared/director-reference-names';

type Input = {id:string;type:string;slot:string};
type Target = 'video'|'detail'|'depth';

// Home numbers images in upload order. The director numbers each kind separately
// and depth groups products, people and backgrounds. Names can be identical.
export function homeTransferPlan(items:readonly Input[], document:ImageReferenceDocument, target:Target) {
  const photos=items.filter(item=>item.type.startsWith('image/'));
  const slots=photos.map(item=>{
    if(['character','scene-character','person'].includes(item.slot))return 'person';
    if(item.slot==='background')return 'background';
    return target==='detail'?'reference':'product';
  });
  const ids=photos.map(item=>item.id);
  const grouped=['product','person','background'].flatMap(slot=>ids.filter((_,i)=>slots[i]===slot));
  const labels=target==='video'?referenceNames(photos):
    ids.map((id,i)=>'@图片'+(1+(target==='depth'?grouped.indexOf(id):i)));
  let result='',offset=0;
  for(const mention of document.mentions){
    const index=mention.instanceId===null?-1:ids.indexOf(mention.instanceId);
    if(index<0||mention.status==='missing'||mention.status==='unassigned'||mention.start<offset||
      document.text.slice(mention.start,mention.end)!==mention.label){
      throw Error('图片引用已变化，请重新选择对应素材。');
    }
    result+=document.text.slice(offset,mention.start)+labels[index];
    offset=mention.end;
  }
  return {text:result+document.text.slice(offset),slots,labels};
}
