import type {VideoGenerateParams,VideoModelConfig} from '../../lib/video-adapter';
import {gaoruiSeedanceNativeBody,isGaoruiSeedanceNativeModel} from '../../lib/gaorui-seedance-native-contract';
import {isSecureSkillWan3Dashscope,secureSkillWan3DashscopeBody} from '../../lib/video-secure-skill-wan3-dashscope';

import {isSecureSkillH3Reference,secureSkillH3ReferenceBody} from '../../lib/video-secure-skill-h3-reference';

type Media = {images:string[];audios:string[];videos:string[]};

/** Commerce keeps source, replacement reference and first/last frame roles distinct on the native wire. */
export function commerceVideoParameters(config:VideoModelConfig,base:VideoGenerateParams,media:Media,frames:boolean):VideoGenerateParams {
  const {images,audios,videos}=media;
  if(isSecureSkillH3Reference(config)){
    if(frames||videos.length>1)throw new Error('VIDEO_MEDIA_CONTRACT_REJECTED_BEFORE_DISPATCH');
    // Keep the requested audio state on the job. H3 does not accept an audio switch.
    const params={...base,generateAudio:undefined,imageUrls:images,audioUrls:audios,sourceVideoUrl:videos[0]};
    try{secureSkillH3ReferenceBody(config,params);}catch{
      throw new Error('VIDEO_MEDIA_CONTRACT_REJECTED_BEFORE_DISPATCH');
    }
    return params;
  }
  const secureWan=isSecureSkillWan3Dashscope(config);
  if(config.protocol_type==='toapis_video'||config.protocol_type==='secure_skill_doubao_seedance'||secureWan){
    const params={...base,imageUrl:frames?images[0]:undefined,lastFrameUrl:frames?images[1]:undefined,
      imageUrls:frames?images.slice(2):images,sourceVideoUrl:videos[0],audioUrls:audios};
    if(secureWan){
      try{secureSkillWan3DashscopeBody(config,params);}catch{
        throw new Error('VIDEO_MEDIA_CONTRACT_REJECTED_BEFORE_DISPATCH');
      }
    }
    return params;
  }
  if(config.protocol_type==='gaorui_video'&&isGaoruiSeedanceNativeModel(config.model_name)){
    const plain=config.model_name==='seedance-2.0'||config.model_name==='seedance-2.5';
    const framed=plain||frames;
    const params:VideoGenerateParams={...base,...(config.model_name==='seedance-2.5'&&images[0]?{aspectRatio:'adaptive'}:{}),commerceReferenceSubmission:true,sourceVideoUrl:videos[0],audioUrls:audios,
      ...(framed?{imageUrl:images[0],lastFrameUrl:images[1],imageUrls:images.slice(2)}:{imageUrls:images})};
    try{gaoruiSeedanceNativeBody(config,params);}catch{
      throw new Error('VIDEO_MEDIA_CONTRACT_REJECTED_BEFORE_DISPATCH');
    }
    return params;
  }
  if (config.protocol_type === 'gaorui_video') {
    // Native Grok and H3 preserve reference slots. Never duplicate the first image or audio.
    return {...base, imageUrl: images[0], lastFrameUrl: frames ? images[1] : undefined,
      imageUrls: images.slice(frames ? 2 : 1), sourceVideoUrl: videos[0], audioUrls: audios};
  }
  return {...base,imageUrl:images[0],imageUrls:images,lastFrameUrl:frames?images[1]:undefined,sourceVideoUrl:videos[0],audioUrl:audios[0],audioUrls:audios};
}
