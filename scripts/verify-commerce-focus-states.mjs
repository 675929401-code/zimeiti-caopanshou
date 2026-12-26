import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

// Parse with the version already used by this project's Next build.
const resolve=createRequire(import.meta.url);
const postcss=resolve(resolve.resolve('postcss',{paths:[resolve.resolve('next/package.json')]}));
const root=fileURLToPath(new URL('..',import.meta.url));
const dirs=['src/commerce/components/commerce-agent','src/features/commerce-studio'];
const problems=[];
let files=0,keyboard=false,forced=false,cardFocus=false;
function highContrast(rule){
  for(let p=rule.parent;p;p=p.parent)if(p.type==='atrule'&&/forced-colors\s*:\s*active/.test(p.params))return true;
  return false;
}
for(const dir of dirs){
  for(const file of fs.readdirSync(path.join(root,dir)).filter(f=>f.endsWith('.css')&&f!=='admin.css')){
    const from=path.join(root,dir,file);
    files++;
    postcss.parse(fs.readFileSync(from,'utf8'),{from}).walkRules(rule=>{
      const s=rule.selector.replace(/:not\(:is\([^()]*\)\)|:not\([^()]*\)/g,'');
      if(highContrast(rule)){if(file==='workspace.css'&&s.includes(':focus-visible'))forced=true;return;}
      if(file==='workspace.css'&&s.includes('button')&&s.includes('focus-visible'))keyboard=true;
      if(file==='canvas-studio.css'&&s.includes('.cc-step')&&s.includes('focus-within'))cardFocus=true;
      rule.each(d=>{
        if(d.type!=='decl'||!['outline','box-shadow'].includes(d.prop)||/^(?:none|0(?:px)?)(?:\s|$)/.test(d.value))return;
        const outline=d.prop==='outline';
        const textField=/(?:^|[\s,(])(?:textarea|input|select)(?=[\s,):.])|\[contenteditable(?:=true)?\]|\.cc-node-text/.test(s);
        // Text fields match :focus-visible on click as well as on Tab.
        // Permit a neutral surface tint but catch an inset line on any side.
        const edge = !outline && /\binset\b/.test(d.value) &&
          /(?:^|\s)(?:0(?:px)?\s+-?[1-9][\d.]*px|-?[1-9][\d.]*px\s+0(?:px)?)(?:\s|$)/.test(d.value);
        const globalFocus=/(?:^|\s):focus(?:-visible)?\s*(?:,|$)/.test(s);
        const square=outline||/0(?:px)?\s+0(?:px)?\s+0(?:px)?\s+[1-9][\d.]*px/.test(d.value);
        const wrapper=/\.react-flow__node(?:-commerce)?\b/.test(s)&&!s.includes('.cc-step');
        const folder=s.includes('cs-folder-art')&&s.includes('aria-pressed');
        const fieldSurface=(textField&&!s.includes(':has(input:focus-visible)'))||/\.cs-market-search|\.cs-connector-tools label/.test(s);
        if((edge&&fieldSurface&&/:(?:hover|focus)/.test(s))||(outline&&(textField||globalFocus)&&s.includes(':focus')&&!s.includes('input:focus-visible+span'))||(square&&(wrapper||folder))){
          problems.push(file+':'+d.source.start.line+' '+s+' → '+d.prop+' '+d.value);
        }
      });
    });
  }
}
assert.deepEqual(problems,[],'单行输入和复合编辑器不要叠加实框，保留键盘及系统高对比度指示。');
assert.ok(keyboard&&forced&&cardFocus,'缺少键盘、高对比度或容器焦点反馈');
console.log(JSON.stringify({checkedStylesheets:files,keyboard,forced,cardFocus,problems}));
