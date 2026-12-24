import type {DirectorSettings} from './director-conversation-schema';

// Keys match the member-facing scene or director. No fallback by category,
// product name or keyword in reference material.
const cues = {
  'turn-product': '让一个容易误会的日常动作先响一次。再拍清商品时让同一个声源入画，观众才明白刚才在做什么。别用旁白抢先说破。',
  'turn-store': '从门外的疑问进入门内。让顾客先听见一处服务动作，再看到它和门店线索如何对应。别用虚构的排队人声暗示生意好。',
  'turn-proof': '有对白时让质疑和改口出自同一人。验证瞬间留出听清操作的空隙，前后声量条件一致，不用喝彩或夸张拟音证明性能。',
  'thai-heart': '用同一处生活声串起被误解的举动和后来发现的付出。揭晓后留一拍自然反应，避免提前响起煽情配乐。',
  'thai-comedy': '让同一短声跟着误判重复，按动作缩短间隔。预期它再响时突然收住，留给人物反应，别叠加罐头笑声。',
  'thai-visual': '让一个不暴露真实尺度的声音贯穿两种相似轮廓。拉开视角时才显出声源，检查去掉解说仍能看懂错觉。',
  'art-form': '画面靠色彩和留白成立。默认不口播，用克制的空间底声衬托明暗，静止物体不凭空发声。',
  'art-motion': '让空间声的远近随视点靠近、穿行、离开而变化。运镜落稳时声音也落稳，不给每次移镜配呼啸声，默认不口播。',
  'lux-form': '特写时留出安静的空间，只有实际接触才给细小近声。不能用敲击音暗示未证实的材质或价值，默认不口播。',
  'lux-motion': '围绕真实支点保持声场连续。微距滑行时保留空间感，停在辨识细节时收尾，不让高光发出金属声，默认不口播。',
  'ecommerce-spoken-selling': '由一位讲述者回答一个顾客问题。把短句放在动作前，实物特写留给观众看清，切到手部也不换说话人。背景不得盖过关键词。',
  'ecommerce-promotion-conversion': '有口播时把规格、优惠和生效条件放在同一语义段。数字处留停顿，不靠加速挤掉限制，也不用倒计时音效制造假紧迫。',
  'ecommerce-scene-seeding': '从一个生活片段的现场声进入使用情境。动作接续时保持环境连贯，让观众先听见生活在继续，避免硬切到叫卖。',
  'ecommerce-pain-point-solution': '复现麻烦和解决后的状态时保持相同听音条件。仅用可见动作解释改变，不能把调低音量伪装成产品降噪效果。',
  'ecommerce-function-demo': '只给实际发生的操作配同步声。起手、接触、完成中选一个关键点让人听清，不编造提示音、卡扣或性能反馈。',
  'local-store-discovery': '门外到门内用可定位的声源引路。旁白如需指路只说已给的地标，不能靠虚构广播补出地址。',
  'local-store-visit-record': '跟随一次来访保留连贯的现场底声和动作先后。未经提供的访谈、评价或店员承诺不能当作实录。',
  'local-store-signature-experience': '让招牌项目的一道真实工序占据听觉焦点，讲解在关键动作时让开，收尾回到顾客所在的空间。不用赞叹代替细节。',
  'local-store-group-buy-conversion': '若有口播，按套餐内容、适用条件和核销顺序分句。限制与价格都要听清，不编付款成功音或成交播报。',
} as const;

export function soundCue(settings: Pick<DirectorSettings, 'skillKey' | 'sceneTask'>) {
  const key = settings.sceneTask || settings.skillKey;
  return Object.hasOwn(cues, key) ? cues[key as keyof typeof cues] : '';
}

// Shared by the role editor and the two runtime callers. A published custom
// role replaces the built-in suggestion, never the user's voice/mute settings.
export function soundMethod(settings: Pick<DirectorSettings, 'skillKey' | 'sceneTask'>) {
  const cue = soundCue(settings);
  return cue ? '有声时按需选用，用户指定的声音、原话和静音区间优先。' + cue : '';
}
