import type {DirectorScript} from '../server/director-conversation-schema';

// A cue for human review, never an automatic change to the order or its text.
// Limit the scan to concrete volume and weight units, not shot numbers or SKUs.
const digits='零一二三四五六七八九';
function valueOf(raw:string){
  if(/^\d/.test(raw))return Number(raw);
  const [whole,fraction]=raw.replace(/两/g,'二').replace(/〇/g,'零').split('点');
  const asDigits=(part:string)=>[...part].map(c=>digits.indexOf(c)).join('');
  let value=0,number=0;
  if(!/[十百千]/.test(whole))value=Number(asDigits(whole));
  else{
    for(const c of whole){
      const scale=c==='千'?1000:c==='百'?100:c==='十'?10:0;
      if(scale){value+=(number||1)*scale;number=0;}
      else number=digits.indexOf(c);
    }
    value+=number;
  }
  return value+(fraction?Number('0.'+asDigits(fraction)):0);
}
function quantities(input:string){
  const matches=input.normalize('NFKC').matchAll(/(\d{1,7}(?:\.\d{1,5})?|[一二三四五六七八九零〇两十百千]{1,10}(?:点[一二三四五六七八九零〇]{1,5})?)\s*(毫升|千克|公斤|升|克|ml|kg|g|l)(?![a-z])/gi);
  return Array.from(matches,([label,num,unit])=>{
    const mass=/^(千克|公斤|克|kg|g)$/i.test(unit);
    const scale=/^(升|l|千克|公斤|kg)$/i.test(unit)?1000:1;
    return {label,mass,amount:Math.round(valueOf(num)*scale*100000)};
  });
}

export function reviewSpokenSpec(script:Pick<DirectorScript,'materials'|'shots'>|null|undefined){
  if(!script?.materials?.length||!script.shots?.length)return;
  const source=script.materials.flatMap(row=>quantities(row.observation));
  if(source.length<2)return;
  const visible=script.shots.flatMap(shot=>quantities(shot.visual));
  for(const [index,shot] of script.shots.entries()){
    for(const spoken of quantities(shot.speech)){
      const matches=(v:typeof spoken)=>v.mass===spoken.mass&&v.amount===spoken.amount;
      if(!source.some(matches))continue;
      const other=source.find(v=>v.mass===spoken.mass&&!matches(v)&&visible.some(q=>q.mass===v.mass&&q.amount===v.amount));
      if(!other)continue;
      return {shot:index+1,spoken:spoken.label,visible:other.label,
        suggestion:'只改第'+(index+1)+'镜的台词。保留原意，用自然的问句表达疑惑，不念有歧义的规格数字，其他镜头和画面不变。'};
    }
  }
}
