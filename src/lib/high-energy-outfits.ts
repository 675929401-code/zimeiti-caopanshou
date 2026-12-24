import { STORYBOARD_DIRECTOR_TEXT_OUTFITS } from "./storyboard-director-text-casting";

export interface HighEnergyLook {
  id: string;
  name: string;
  clothing: string;
  previewId?: string;
  previewRevision?: number;
}

// A visual preset is used only for its optional thumbnail. The character's identity
// and the URL of the preview never become part of the user's prompt.
const casual: HighEnergyLook[] = [
  { id: "01", name: "黄色卫衣", clothing: "芥末黄落肩棉卫衣，白抽绳，深蓝直筒牛仔裤，白球鞋", previewId: "preset-studio3d-h01", previewRevision: 1 },
  { id: "02", name: "卡其短外套", clothing: "砂卡其短款翻领外套，细海军蓝白条纹内搭，深蓝阔腿牛仔裤，白鞋", previewId: "preset-studio3d-h02", previewRevision: 1 },
  { id: "03", name: "珊瑚棒球衫", clothing: "珊瑚红短棒球外套，米白拼袖，素白内搭，浅卡其休闲裤，白鞋", previewId: "preset-studio3d-h03", previewRevision: 1 },
  { id: "04", name: "浅蓝牛仔", clothing: "浅蓝短牛仔外套，奶黄内搭，米白直筒裤，白色低帮鞋", previewId: "preset-studio3d-h04", previewRevision: 1 },
  { id: "05", name: "杏橙轻户外", clothing: "杏橙轻薄防风外套，白色内搭，浅沙色束脚工装裤，米白短靴", previewId: "preset-studio3d-n02", previewRevision: 1 },
  { id: "06", name: "奶黄牛仔", clothing: "奶黄细针织开衫，白圆领内搭，浅蓝直筒牛仔裤，白鞋", previewId: "preset-studio3d-n03", previewRevision: 1 },
  { id: "07", name: "蓝白春日", clothing: "浅蓝短牛仔夹克，珊瑚细条纹内搭，象牙白高腰 A 字中长裙，白鞋", previewId: "preset-studio3d-n04", previewRevision: 1 },
  { id: "08", name: "玫瑰粉开衫", clothing: "灰玫瑰粉短开衫，白色内搭，深蓝微喇牛仔裤，白鞋", previewId: "preset-studio3d-n05", previewRevision: 1 },
];

export const highEnergyLooks: readonly HighEnergyLook[] = [
  ...casual,
  ...STORYBOARD_DIRECTOR_TEXT_OUTFITS.filter(look => look.gender === "male").map(look => ({
    id: look.id, name: look.name, clothing: look.items.join("、") + "（" + look.materials + "）",
  })),
];

export function highEnergyNotes(text: string, choice: string) {
  const look = highEnergyLooks.find(item => item.id === choice);
  if (!look) return text;
  const wardrobe = `主人穿搭（仅取衣着，${look.id}）为${look.clothing}。只用于本篇已有主人，保留身份与发型。手写备注指定的单品优先，参考模式按最终采用图。`;
  return text.trim() ? `${wardrobe}\n${text}` : wardrobe;
}
