import type {HomeCatalog,HomeQuickTool} from '@/commerce/components/commerce-agent/use-home-catalog';

const tips:Record<string,string>={
  replicate:'点“爆款裂变”选择复刻方式。想只换脸或衣服用元素替换，按镜头节奏拍用分镜复刻，重写情节用超越复刻。',
  detail:'添加 1 至 5 张商品图和卖点。先分析商品，再逐屏修改文案和构图。',
  ecommerce:'添加商品图，说明目标人群和卖点。选开场，核对口播与镜头顺序。',
  local:'写下店名、地点和到店理由。用门店实拍图核对探店路线与镜头。',
  brand:'说明品牌主张和受众，添加参考图。先确认视觉风格和镜头方案。',
  drama:'交代人物、冲突和结尾，核对角色与分镜，再制作视频。',
  'image-create':'输入不超过 5000 字的画面要求。可附参考图，请勿夹带视频或音频。',
};
const tools:Record<number,string>={
  0:'新建画布或打开已保存的画布，继续编排图片和视频。',
  1:'导入原片，裁切、调整顺序，预览后导出成片。',
  2:'选择要增强的原片，核对输出规格和费用后处理。',
  3:'选取自有视频中的水印区域与时段，检查预览后导出。框选区域不会自动跟踪。',
  4:'框选字幕区域并设置起止时间，先确认不会遮挡主体。',
  7:'选择人物与声音，检查口播内容和生成设置。',
};
export const quickToolTip=(t:HomeQuickTool)=>t.action==='roles'?'新建或选择角色。回到输入框，输入 @ 即可从角色库引用。':tools[t.tool??-1];
export const sceneTip=(id:string)=>tips[id];
export function HomeGuide({catalog}:{catalog:HomeCatalog}){
  return <details className="cs-home-guide">
    <summary>素材、费用与找回作品</summary>
    <div className="cs-guide-content">
      <p>先在上方写要求，用“＋”添加素材，再选创作目标。快捷工具有独立的素材选择区。</p>
      <dl>{catalog.scenarios.map(s=><div key={s.id}><dt>{s.name}</dt><dd>{tips[s.id]||s.description}</dd></div>)}</dl>
      <p><strong>费用</strong>　打开工作区不会扣费。生成前核对模型、数量和页面报价。提交后遇到断网，请先查原任务，避免重复下单。</p>
      <p><strong>找回</strong>　首页输入只暂存在此标签页。已生成的视频和图片可到“资产”查看。剪辑和画布项目请从原工具重新打开。</p>
    </div>
  </details>;
}
