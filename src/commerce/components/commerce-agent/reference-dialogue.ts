import {angleTitles,type RewriteAngle} from '../../shared/reference-copy';

function chineseNumber(word:string){
  if(/^\d+$/.test(word))return Number(word);
  const digit=(n:string)=>'零一二三四五六七八九'.indexOf(n.replace('两','二'));
  if(word.length===1&&word!=='十')return digit(word);
  if(!/^[一二三四五六七八九]?十[一二三四五六七八九]?$/.test(word))return NaN;
  const [a,b]=word.split('十');
  return (a?digit(a):1)*10+(b?digit(b):0);
}

// Commands only choose an existing result or prepare a quote. Free text is
// never interpreted as permission to submit, and unclear targets stay local.
export function dialogueIntent(text:string,count:number,chosen?:number){
  const value=text.trim().normalize('NFKC');
  if(/^(对比|比较|对照)(一下|各版|脚本|版本|几版|这几版|三版)?[。！!？?]?$/.test(value))return {kind:'compare'} as const;
  const version=value.match(/^(?:请|帮我)?(?:切换到|换成|选用|选择|用|选)(?:第)?([一二两三123]|需求切入|商品演示|场景种草)(?:版|稿|方案)?[。！!]?$/);
  if(version){
    const angle=(Object.keys(angleTitles) as RewriteAngle[]).find(k=>angleTitles[k]===version[1]);
    return {kind:'version',index:chineseNumber(version[1])-1,angle} as const;
  }
  if(/^(?:整篇|整版|全片|整条|整个脚本|重新写|重写整)/.test(value))return {kind:'brief'} as const;
  const ids=Array.from(value.matchAll(/(?:第\s*)?([零一二两三四五六七八九十0-9]+)\s*(?:个)?镜(?:头)?|镜头\s*([零一二两三四五六七八九十0-9]+)/g),m=>chineseNumber(m[1]||m[2])-1);
  if(/^(开头|开场|首镜|第一幕)/.test(value))ids.push(0);
  if(/^(结尾|收尾|末镜|最后一镜|最后一个镜头)/.test(value)){
    if(/^最后一(?:个)?镜/.test(value))ids.shift();
    ids.push(count-1);
  }
  if(/([一二三四五六七八九十0-9]+)\s*[、与和到至~\-]\s*第?\s*[一二三四五六七八九十0-9]+\s*个?镜/.test(value)||new Set(ids).size>1)
    return {kind:'clarify',message:'这次提到了多个镜头。可以逐镜修改，或把要求带到整版改写。'} as const;
  const index=ids[0]??chosen;
  if(index===undefined)return {kind:'clarify',message:'这条意见用在哪一镜？选定镜头后，我会先查改写费用。'} as const;
  if(!Number.isInteger(index)||index<0||index>=count)return {kind:'clarify',message:'当前稿有 '+count+' 镜，请核对镜头编号。'} as const;
  if(ids.length&&chosen!==undefined&&index!==chosen)return {kind:'clarify',message:'文字和已选镜头不一致，请先核对镜头编号。'} as const;
  if(value.length>600||/^(?:改|修改)?(?:第)?[零一二两三四五六七八九十0-9]+个?镜头?[。！! ]*$/.test(value))
    return {kind:'clarify',message:'请用 600 字以内说明画面怎么改，例如“第 2 镜推近到衣领”。'} as const;
  return {kind:'shot',index} as const;
}
