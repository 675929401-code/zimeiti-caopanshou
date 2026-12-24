type RegionAsset={id:string;type:string;name:string};
export function regionInstruction(text:string,extraCount:number){
 const instruction=text.trim();
 if(!instruction)throw Error('请填写选区修改要求');
 if(!Number.isInteger(extraCount)||extraCount<0||extraCount>7)throw Error('附加参考图最多 7 张');
 const mentions=Array.from(instruction.matchAll(/[@＠]图片(\d+)/g));
 if(mentions.some(m=>!Number.isSafeInteger(+m[1])||+m[1]<1||+m[1]>1+extraCount||String(+m[1])!==m[1]))throw Error('修改要求中有不存在的图片编号，请核对参考图。');
 if(mentions.length>90)throw Error('修改要求中的图片引用过多');
 const extras=Array.from({length:extraCount},(_,i)=>'@图片'+(i+2));
 return '以 @图片1 为原图。'+(extras.length?extras.join('、')+' 仅为附加参考，不替换整张原图。':'')+
  '@图片'+(2+extraCount)+' 是同一张图的选区示意，仅修改蓝色涂抹覆盖的区域，其他区域保持原样。修改要求为“'+instruction.replaceAll('＠图片','@图片')+'”。不要输出涂抹标记。';
}
export function regionMaterials(original:RegionAsset,extras:RegionAsset[],guide:RegionAsset){
 const images=[original,...extras];
 if(extras.length>7||new Set(images.map(a=>a.id)).size!==images.length||images.some(a=>!a.id||!a.type.startsWith('image/')))throw Error('原图和参考素材必须为不同的有效图片');
 return [
  ...images.map(a=>({id:crypto.randomUUID(),serverId:a.id,slot:'reference',type:a.type,name:a.name})),
  {...guide,slot:'reference'}
 ];
}
export function removeRegionReference(text:string,number:number){
 if(Array.from(text.matchAll(/[@＠]图片(\d+)/g)).some(m=>Number(m[1])===number))throw Error('请先删掉修改要求中对 @图片'+number+' 的引用。');
 return text.replace(/([@＠]图片)(\d+)/g,(label,base,digits)=>Number(digits)>number?base+(Number(digits)-1):label);
}
