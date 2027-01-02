// Keep the previous public example accessible to existing formatter links.
export const RIDER_EXAMPLE = "night-ride";
export const RIDER_COPY = [
  "雨刚停，隧道里亮着冷蓝色的灯。红衣骑手压过浅浅的积水，车轮扬起一排细小的水珠。",
  "镜头贴着他的背影向前移动。他压低肩膀拐过弯道，路面的倒影从冷蓝变成亮红。",
  "镜头慢慢拉远，整条隧道出现在画面里。骑手冲过最后一道光带，驶向雨后的街口。",
].join("\n");

// Pass only a known ID through the login redirect. Never take draft text from the URL.
export const landingStories = {
  paw: { title: "抢占脚边", copy: "他瞬间就能翻身爬起，悄无声息的抢占你脚边的最佳位置。一旦站稳了地盘，他的战术立马升级。" },
  bowl: { title: "护食的小心思", copy: "狗盆里那碗永远跑不掉的干粮，是它的保底筹码。而你筷子上夹的肉丝，手里撕开的零食，才是他真正想搏一把的大奖。" },
} as const;
export type LandingStoryId = keyof typeof landingStories;

export function getLandingExample(id: string | null) {
  if (id === RIDER_EXAMPLE) return { title: "雨夜骑行", copy: RIDER_COPY };
  if (id && Object.hasOwn(landingStories, id)) return landingStories[id as LandingStoryId];
  return null;
}
