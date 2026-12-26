import { planChatVideoCards } from '../src/lib/chat-video-card-placement';
import assert from 'node:assert/strict';
import { buildChatVideoPromptTransfer } from '../src/lib/chat-video-prompt-transfer';
import { buildCurrentChatStoryboardPromptDetail } from '../src/lib/chat-storyboard-prompt-draft';
import { parseStoryboardCanvasImport } from '../src/lib/storyboard-canvas-bridge';
const message = (content: string) => ({id:'test-reply',role:'assistant' as const,content});
const fence = (text: string) => '\x60\x60\x60text\n' + text + '\n\x60\x60\x60';
const images = ['第1格，客厅远景。','第1格，门外近景。'];
const videos = ['镜头推进，等待。','镜头拉远，挥手。'];
const titles = ['等待。','挥手。'];
for (const id of ['agent-1785658026345-k6yy99','agent-1785688061259-4xww99']) {
  for (const fenced of [true,false]) {
    const content = '# 全局资产设定\n人物穿蓝衣。\n' + titles.map((title,i) =>
      '### 段落' + (i+1) + '＋【' + title + '】\n' + (id.includes('178565') || !fenced ? '文生视频提示词：\n' : '') +
      (fenced ? fence(videos[i]) : videos[i])).join('\n');
    const build = (text: string, block?: number) => buildChatVideoPromptTransfer(text,block,undefined,id);
    assert.deepEqual(build(content)?.items.map(item => [item.order,item.prompt]), [[1,videos[0]],[2,videos[1]]]);
    if (fenced) assert.deepEqual(build(content,1)?.items.map(item => item.order),[2]);
    for (const invalid of [content.replace('段落2','段落1'),content.replace('段落2','段落3'),content.replace(videos[1],'')]) assert.equal(build(invalid),null);
  }
}
for (const id of ['agent-1786843330392-emdjv2','agent-1786633444187-594spj','agent-1793171231055-r9qzu6','agent-1793173660476-ci8pl8']) {
  for (const [label,mode] of [['普通模式','ordinary'],['角色参考模式','reference'],['串联模式','chained']]) {
    for (const fenced of [true,false]) {
      const wrap = (text: string) => fenced ? fence(text) : text;
      const pair = (i:number) => '**段落 '+(i+1)+'**：【'+titles[i]+'】\n**生图 Prompt**\n'+wrap(images[i])+'\n**图生视频 Prompt**\n'+wrap(videos[i]);
      const reply = message('模式：'+label+'\n'+(mode==='reference' ? '视觉资产：宠物 · 小狗\n三视图生图 Prompt\n'+wrap('毛色与蓝项圈，三视图。')+'\n' : '')+[pair(0),pair(1)].join('\n'));
      const detail = buildCurrentChatStoryboardPromptDetail(reply,[reply],id,{});
      assert.ok(detail, id+' '+label);
      const plan = parseStoryboardCanvasImport(detail);
      assert.equal(plan?.executionMode,mode);
      assert.equal(plan?.intakeVerified,false);
      assert.deepEqual(plan.segments.map(s=>[s.imagePrompt,s.videoPrompt]),images.map((image,i)=>[image,videos[i]]));
      assert.equal(plan.visualAssetPlan?.assets.length,mode==='reference'?1:0);
      if (mode==='reference') assert.equal(plan.visualAssetPlan?.assets[0].referencePrompts[0].prompt,'毛色与蓝项圈，三视图。');
    }
  }
}
console.log('PASS 24 director/mode/format combinations and 4 video architect/format combinations, including incomplete and duplicated segments.');

const director = 'agent-1786843330392-emdjv2';
const pair = '段落 1：【等待。】\n生图 Prompt\n'+fence(images[0])+'\n视频 Prompt\n'+fence(videos[0]);
const inspect = (body: string) => {
  const reply=message(body);
  const detail=buildCurrentChatStoryboardPromptDetail(reply,[reply],director,{});
  return detail && parseStoryboardCanvasImport(detail);
};
for(const alias of ['创作模式：连续串联模式','execution_mode: CHAINED','视觉资产模式：串联生成模式']) assert.equal(inspect(alias+'\n'+pair)?.executionMode,'chained');
for(const bad of ['模式：集中模式\n'+pair,'模式：普通模式\n模式：串联模式\n'+pair,pair+'\n'+pair,pair.replace('段落 1','段落 3')]) assert.equal(inspect(bad),null);
assert.equal(inspect(pair.replace(images[0],images[0]+'\n模式：串联模式\n段落 4：镜头内文字'))?.executionMode,'ordinary');
assert.equal(inspect('模式：串联\n'+pair.replace('段落 1：【等待。】\n',''))?.executionMode,'chained');
assert.equal(inspect(pair.replace('：【等待。】',''))?.segments.length,1);
console.log('PASS mode aliases, unnumbered prompt pairs, literal shot text, unknown/conflicting declarations, missing/duplicate numbering.');

const mixed=inspect('模式：角色参考模式\n视觉资产：宠物 · 小狗\n三视图生图 Prompt\n蓝项圈，小狗三视图。\n'+pair);
assert.equal(mixed?.visualAssetPlan?.assets[0].referencePrompts[0].prompt,'蓝项圈，小狗三视图。');

for(const title of ['**原文案内容段落 1**：等待。','**分段 1（分段文案）**：\n等待。','1.【等待。】']){
  const reply=title+'\n故事板分镜图文生图 Prompt（共4格）：\n'+fence(images[0])+'\n图生视频 Prompt（10秒3镜）：\n'+fence(videos[0])+'\n导演注释：保留在聊天原文。';
  const plan=inspect(reply);
  assert.deepEqual(plan?.segments.map(s=>[s.narration,s.imagePrompt,s.videoPrompt]),[[titles[0],images[0],videos[0]]]);
}

assert.equal(inspect('模式：角色参考模式\n视觉资产：环境 · 空房间\n三视图生图 Prompt\n墙面。\n'+pair),null);

const architects = ['agent-1785658026345-k6yy99', 'agent-1785688061259-4xww99'];
for (const id of [...architects, 'new-text-agent-without-any-catalog-entry']) {
  const build = (raw: string) => buildChatVideoPromptTransfer(raw, undefined, undefined, id);
  const entries = Array.from({ length: 41 }, (_, index) => {
    const n = index + 1;
    const head = id === architects[0] ? '### 段落[' + n + ']｜文案：【第' + n + '段】\n文生视频提示词：' : '段落' + n + '＋【第' + n + '段】';
    return head + '\n' + fence('镜头横移，第' + n + '段。');
  });
  for (const n of [1, 12, 40]) {
    const result = build(entries.slice(0, n).join('\n'));
    assert.deepEqual(result?.items.map(item => item.prompt), Array.from({length:n}, (_, i) => '镜头横移，第' + (i+1) + '段。'));
    assert.deepEqual(planChatVideoCards(result!.items, []), Array.from({length:n}, (_,i) => i));
  }
  assert.throws(() => build(entries.join('\n')), /40/u);
  assert.equal(build('请粘贴分段文案，并选择时长、比例和3D动画风格。'), null);
  const both = build(entries.slice(0,2).join('\n'))!.items;
  assert.deepEqual(planChatVideoCards(both, [true, false, true]), [1, 3]);
  assert.deepEqual(planChatVideoCards([both[1]], []), [1]);
  assert.equal(planChatVideoCards(both, Array(39).fill(true)), null);
  for (const invalid of [[], [both[0], both[0]], [both[1], both[0]], [{ order: 1, prompt: ' ' }], [{ order: 1, prompt: '字'.repeat(20_001) }]]) {
    assert.equal(planChatVideoCards(invalid, []), null);
  }
  const reply = message(pair);
  assert.ok(buildCurrentChatStoryboardPromptDetail(reply, [reply], id, {}, true));
  assert.equal(buildCurrentChatStoryboardPromptDetail({ ...reply, isStreaming: true }, [reply], id, {}, true), null);
}
console.log('PASS architect formats, manual paired imports, 1/12/40 cards, ordering, overflow, greetings and occupied slots.');

for (const id of [undefined, 'customer-added-agent', director, ...architects]) {
  const read = (content: string) => buildChatVideoPromptTransfer(content, undefined, undefined, id)?.items.map(v => v.prompt);
  assert.deepEqual(read('文生视频提示词：\n1. 白鹤飞过。\n2. 湖面泛起涟漪。'), ['白鹤飞过。', '湖面泛起涟漪。']);
  assert.deepEqual(read('文生视频提示词：镜头慢推。'), ['镜头慢推。']);
  assert.deepEqual(read('镜头慢慢拉远。'), ['镜头慢慢拉远。']);
  assert.deepEqual(read('视频提示词 1：清晨。\n视频提示词 2：傍晚。'), ['清晨。', '傍晚。']);
  assert.deepEqual(read('第一组\n1. 镜头慢推。\n2. 镜头拉远。'), ['镜头慢推。', '镜头拉远。']);
  assert.deepEqual(read('段落1：镜头左移。\n段落2：镜头右移。'), ['镜头左移。', '镜头右移。']);
  assert.deepEqual(read('Video prompt: dolly in.\nVideo prompt: pan left.'), ['dolly in.', 'pan left.']);
  assert.deepEqual(read('第1段\n文生视频提示词：\nA\n第2段\n文生视频提示词：\nB'), ['A', 'B']);
  for (const bad of ['视频提示词1：A\n视频提示词3：C','视频提示词1：A\n视频提示词1：A','请粘贴分段文案，并选择时长、比例和3D动画风格。','段落1：\n视频提示词：A\n段落2：\n视频提示词：']) assert.equal(read(bad), undefined);
}
console.log('PASS per-message routing for unregistered assistants, single, mixed and numbered text prompts.');

for (const id of ['future-agent', ...architects]) {
  const draft = (text: string) => buildChatVideoPromptTransfer(text, undefined, undefined, id)?.items.map(item=>item.prompt);
  const one = '一叶小舟缓缓划过清晨的湖面。';
  for (const text of [one, fence(one)]) assert.deepEqual(draft(text), [one]);
  assert.deepEqual(draft('1. 白鹤飞过。\n2. 湖面泛起涟漪。'), ['白鹤飞过。','湖面泛起涟漪。']);
  assert.deepEqual(draft('第一段\n提示词：纸船漂过。\n第二段\n提示词：纸船停下。'), ['纸船漂过。','纸船停下。']);
  assert.deepEqual(draft('视频提示词一：纸船漂过。\n视频提示词二：纸船停下。'), ['纸船漂过。','纸船停下。']);
  for (const bad of ['请先提供原文。','1. 纸船漂过。\n3. 湖面泛起涟漪。','生图提示词：一叶小舟。','![图片](https://example.invalid/image.png)','这次想要怎样的故事？']) assert.equal(draft(bad), undefined);
}
console.log('PASS explicit unlabeled single prompt, Chinese ordinals and plain list across unknown and known assistants.');

assert.deepEqual(buildChatVideoPromptTransfer('第一段：白鹤飞过。\n第二段：湖面泛起涟漪。')?.items.map(x=>x.prompt),['白鹤飞过。','湖面泛起涟漪。']);
assert.deepEqual(buildChatVideoPromptTransfer('段落1：镜头甲\n文生视频提示词：推近。\n段落2：镜头乙\n文生视频提示词：拉远。')?.items.map(x=>x.prompt),['推近。','拉远。']);
assert.deepEqual(buildChatVideoPromptTransfer('第1段\n湖水荡漾。\n第2段\n白鹤飞过。')?.items.map(x=>x.prompt),['湖水荡漾。','白鹤飞过。']);
