type Reference = {type:string; id:string; serverId?:string; partnerId?:string};
type VideoSoundOptions = {
  refs:readonly Reference[];
  tags:readonly string[];
  muted:boolean;
  mutedByText:boolean;
  mode:'director'|'toggle'|'default'|'pending';
};

// Use the same per-kind numbers as the editor, including hidden role voices.
// A standalone clip may be a rhythm or sound effect. Never infer a speaker.
export function videoSoundSummary({refs,tags,mode,muted,mutedByText}:VideoSoundOptions){
  const pairs:string[]=[], clips:string[]=[];
  refs.forEach((file,index)=>{
    if(!file.type.startsWith('audio/'))return;
    const sound=tags[index]||'声音';
    if(!file.partnerId){clips.push(sound);return;}
    const role=refs.findIndex(ref=>ref.type.startsWith('image/')&&(ref.serverId||ref.id)===file.partnerId);
    pairs.push(role>=0&&tags[role]?tags[role]+' 自带音色':'角色附带声音');
  });
  const hasReference=!!(clips.length||pairs.length);
  const state=mutedByText?'文案要求静音':muted?'已选静音':mode==='director'?'生成视频时配声':mode==='pending'?'声音设置待匹配':mode==='toggle'?'视频含音频':'是否出声按模型默认';
  const usage=muted||mutedByText?'仍保留 '+(pairs.length+clips.length)+' 段声音参考':[...pairs,clips.length?clips.join('、')+' 请注明用途':''].filter(Boolean).join(' · ');
  const brief=hasReference?usage:refs.some(file=>file.type.startsWith('video/'))?'未另加声音参考':'未指定参考音色';
  const note=muted||mutedByText
    ?hasReference?'成片静音，声音参考仍占用名额。可移除参考或切换为有声。':'成片不输出声音。'
    :mode==='director'?'编导只写脚本。生成视频时由视频模型处理声音。'
    :mode==='toggle'?'视频模型根据画面和文案生成声音。':'是否生成声音取决于可用的视频模型和设置。';
  const detail=[note,!muted&&!mutedByText&&clips.length?'请在文案中指明谁参考哪段音色，也可指定节奏或环境声。':'',
    hasReference?'声音仅供参考，可能改变可选模型和计费方式，请核对报价。':'不会自动从音色库抽取配音。'].filter(Boolean).join('');
  return {summary:state+' · '+brief, detail};
}

// Only simplify the sample picker. Orders and receipts keep their catalog names.
export function referenceVoiceName(name:string){
  return name.replace(/\s+(?:1\.[05]|[23]\.0)$/u,'').trim()||name;
}
