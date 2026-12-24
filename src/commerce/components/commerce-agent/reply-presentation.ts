import type {DirectorBusinessResult} from '../../server/director-conversation-schema';

// Advice and clarification share a non-script envelope. Present the author's own
// words in both chat and copy, without the old blanket request for information.
export function directorReplyText(business?:DirectorBusinessResult){
  if(business?.state==='needs_input'){
    const parts=business.reply?.questions;
    if(parts?.length) return parts.join('\n\n');
  }
  return business?.displayText;
}

// Formatting below is for display only.
export function conversationLabel(title:string){
  const label=title.replace(/^\s*(?:#{1,6}\s+|>\s*|[-+*]\s+)/u,'')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g,'$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
    .replace(/(\*\*|__|\x60)(.+?)\1/g,'$2')
    .replace(/\s+/g,' ').trim();
  return label || title.trim() || '新聊天';
}

export function readableScript(source:string){
  let fence='';
  return source.split(/\r?\n/).map(line=>{
    const tag=/^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
    if(fence){
      if(tag&&tag.startsWith(fence)&&line.trim()===tag)fence='';
      return line;
    }
    if(tag){fence=tag;return line;}
    if(!line.trim()||/^(?: {4}|\t| {0,3}(?:[>#|]|[-+*]\s|\d+\. ))/.test(line))return line;
    if(/^\*\*\[镜头\s*\d+.*\]\*\*\s*$/.test(line))return '### '+line.trim().slice(3,-3);
    if(/^(?:[一二三四五六七八九十]+、|\d+\.\d+\s+)[^。！？：；|]{2,32}$/.test(line))return '### '+line;
    if(/^(?:始终禁止|始终保持|镜头清单|素材要求|拍摄要求|画面提示词|视频提示词|负面提示词|正向提示词)$/.test(line))return '#### '+line;
    return line.replace(/^(摄影设计|表演与台词|表演|景别\/机位|画面|旁白|台词|环境声|动作音效|配乐|全片保持|素材与职责|主体与关系|人物与关系|创意核心与风格|转化收尾|镜头运动|声音|收尾要求|视频提示词|画面提示词|负面提示词|正向提示词|提示词)(：| · )/u,'**$1**$2');
  }).join('\n');
}
