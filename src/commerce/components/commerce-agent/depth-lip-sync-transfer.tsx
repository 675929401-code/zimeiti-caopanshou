import {AudioLines} from 'lucide-react';

export function DepthLipSyncTransfer({assetId}:{assetId:string}){
  return <a href={'/commerce/toolbox/digital-human?lipSource='+encodeURIComponent(assetId)}
    target="_blank" rel="noopener" title="带入成片并提取原声，可更换配音。确认费用并生成前不会扣费。">
    <AudioLines size={15}/>视频改口型
  </a>;
}
