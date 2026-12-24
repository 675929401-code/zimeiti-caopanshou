import {directorScenes} from './director-scenarios';

// The preparation view and server-side prompt use the same sequence.
const beatChains:Record<string,string>={
 'ecommerce-spoken-selling':'截停具体困扰→拿出商品建立判断→可见操作或试用证明→反馈结果→锁定适合人群并给出单一建议',
 'ecommerce-promotion-conversion':'真实利益截停→用途与价值证明→完整交代已确认权益和限制→单一购买动作',
 'ecommerce-scene-seeding':'生活情境与需求→商品自然介入→使用过程→可见变化或体验反馈→分享建议',
 'ecommerce-pain-point-solution':'可见困扰→困扰代价→商品介入动作→相同条件下验证→建议与收尾',
 'ecommerce-function-demo':'任务和标准→操作步骤→关键细节特写→可见反馈→确认功能价值',
 'local-store-discovery':'街区或门头发现→进入与目标→招牌环境或项目→体验反馈→真实到店理由',
 'local-store-visit-record':'抵达→进入与沟通→体验过程→现场反馈→离店建议',
 'local-store-signature-experience':'到店动机→招牌项目准备→关键制作或体验→细节反馈→适合人群与到店动作',
 'local-store-group-buy-conversion':'到店动机→套餐内容证明→权益与限制→预约核销和购买动作',
 'advertising-creative-concept':'视觉规则建立→规则升级→商品成为转折媒介→视觉变化兑现→回环首镜形成记忆点',
 'short-drama-dialogue':'目标冲突→对白施压→行动改变判断→关系或选择收束',
 'short-drama-reversal':'先建立可被误读的事实→用同一物件或动作强化预期并埋伏笔→揭开已有线索→新含义收束',
 'short-drama-suspense':'具体异常→追问与线索→关键揭晓→结果反馈→余波收束',
 'short-drama-emotional':'关系与压力→具体关怀行动→防备变化→可见情绪落点→余味收束',
 'short-drama-product-placement':'人物目标与阻碍→商品参与解决→结果改变人物选择→剧情自然收束',
 'pcc62f09b-6a69c3':'建立人物目标或冲突→情绪逐镜升级→反转高点→商品兑现价值→情感收尾',
 'pcc62f09b-6d3d7e':'荒诞结果开场→疑问牵引→前段线索逐步揭示→真实因果落到商品→喜剧余味',
 'pcc62f09b-c92a82':'夸张世界规则建立→离谱事件按规则发生→商品成为规则关键→顺滑收尾形成记忆点',
 'pcc62f09b-d5eb08':'目标记忆点设定→倒推归因情境→画面证据逐级铺垫→商品出场兑现归因'
};

const personalKeys:Record<string,string>={
  'test-characterstories':'personal-story','test-dailydocumentary':'personal-diary',
  'test-experience':'personal-advice','test-opinion':'personal-opinion',
};
// Published templates retain their versioned chains. Additional scenes are
// applied to preparation and the current turn, never retrofitted to old releases.
export function templateDirectorBeats(key:string):string[] {
  return Object.hasOwn(beatChains,key)?beatChains[key].split('→'):[];
}

export function directorBeats(key:string):string[] {
  const fixed=templateDirectorBeats(key);
  if(fixed.length)return fixed;
  const cardKey=Object.hasOwn(personalKeys,key)?personalKeys[key]:key;
  const scene=Object.values(directorScenes).find(item=>item.cardKey===cardKey);
  return scene?[...scene.fields]:[];
}
