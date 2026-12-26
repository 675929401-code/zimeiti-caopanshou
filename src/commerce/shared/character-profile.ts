export const characterImageSlots = ['人物正脸图','左侧脸','右侧脸','人脸特征图','人脸特征图','人脸特征图'] as const;

// Optional creative labels selected by the member, never inferred from an image.
export const characterGroups=['都市蓝领','新锐白领','小镇青年','Z世代','都市银发','资深中产','小镇中老年','精致妈妈'] as const;
export type CharacterGroup=typeof characterGroups[number];
export function characterGroup(value:unknown):CharacterGroup|undefined{
  if(value===undefined||value==='')return undefined;
  const match=characterGroups.find(item=>item===value);
  if(!match)throw Error('请选择有效的角色分类');
  return match;
}

export type CharacterProfile = {
  group?: CharacterGroup;
  images: (string | null)[];
  audioId: string | null;
  videoId: string | null;
  consentAt: number;
};

export const characterVoiceLimits={minSeconds:4,maxSeconds:10} as const;
export const characterVoiceHelp=`请选择不少于 ${characterVoiceLimits.minSeconds} 秒的音频，超过 ${characterVoiceLimits.maxSeconds} 秒将截取前 ${characterVoiceLimits.maxSeconds} 秒`;
