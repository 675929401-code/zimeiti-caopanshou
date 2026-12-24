/** A heading, empty worksheet or "write a script" alone gives the director no subject. */
export function hasMerchantBrief(value:unknown):value is string{
 if(typeof value!=='string'||value.length>8000)return false;
 const text=value.split(/\r?\n/).map(s=>s.trim()).filter(line=>line&&!/[：:]$/.test(line)&&!line.endsWith('任务单')).join('');
 const topic=text.normalize('NFKC').replace(/[\s\p{P}\p{S}]+/gu,'');
 const remainder=topic.replace(/请|帮我|麻烦|给我|想|我要|直接|自动|写|策划|做|一下|一|篇|段|条|个|生成|制作|创作|短剧|短|视频|编导|文案|脚本|分镜|拍|吧|爆款|反转|剧情|给|我/gu,'');
 return !!remainder;
}
