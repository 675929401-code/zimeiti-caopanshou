export const spokenOpenings = [
  '直击产品核心痛点', '利用新奇场景开场', '制造强烈情绪反转',
  '用反常识观点开场', '真实痛点引出需求', '强烈对比突出差异',
] as const;

export type DirectorWelcomeFields = { chatGuide?:string; openingSuggestions?:string[] };

// These two public fields are intentionally separate from the private system prompt.
export function directorWelcomeFields(source:DirectorWelcomeFields):DirectorWelcomeFields {
  const chatGuide = typeof source.chatGuide==='string' ? source.chatGuide.trim() : '';
  const values = Array.isArray(source.openingSuggestions) ? source.openingSuggestions : [];
  const openingSuggestions = [...new Set(values.filter((s):s is string=>typeof s==='string').map(s=>s.trim()).filter(Boolean))];
  if (chatGuide.length>160) throw Error('聊天引导语最多 160 字');
  if (openingSuggestions.length>6 || openingSuggestions.some(s=>s.length>30||/[\r\n]/.test(s))) throw Error('快捷开场最多 6 条，每条不超过 30 字');
  return {...(chatGuide?{chatGuide}:{}),...(openingSuggestions.length?{openingSuggestions}:{})};
}

const line = (choice: string) => '开场方式：' + choice;

// Only a complete, unedited suggestion belongs to the selector. Custom wording
// (even one extra character) stays in the author's brief when switching.
export function selectedOpening(prompt: string, choices:readonly string[]=spokenOpenings) {
  const lines = new Set(prompt.split('\n'));
  return choices.find(choice => lines.has(line(choice)));
}

export function chooseOpening(prompt: string, choice: string, choices:readonly string[]=spokenOpenings) {
  if (!choices.includes(choice)) return prompt;
  const current = selectedOpening(prompt,choices);
  if (!current) return prompt ? prompt + '\n' + line(choice) : line(choice);
  const lines = prompt.split('\n');
  const index = lines.indexOf(line(current));
  if (current === choice) lines.splice(index, 1);
  else lines[index] = line(choice);
  return lines.join('\n');
}
