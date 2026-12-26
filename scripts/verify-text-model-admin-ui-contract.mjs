import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import ts from 'typescript';

const root = process.cwd();
const files = [
  'src/components/unified-model-dialog.tsx',
  'src/components/unified-models-tab.tsx',
  'src/components/admin/PlatformConfigurationReleasePanel.tsx',
  'src/components/admin/model-catalog-row.tsx',
];
const source = files.map(file => fs.readFileSync(path.join(root, file), 'utf8'));
for (let i = 0; i < files.length; i++) {
  const result = ts.transpileModule(source[i], {
    fileName: files[i], reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ES2022 },
  });
  assert.equal(result.diagnostics?.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0, files[i]);
}
const [dialog, tab, release, row] = source;
assert.match(dialog, /import \{ LLM_PROVIDER_PRESETS, getLlmProviderPreset \}/);
assert.doesNotMatch(dialog, /fetch\("\/api\/admin\/llm-test"/);
for (const label of ['对话模型认证方式', 'Anthropic API 版本', '用户展示名称', '最大回复 Token', '请求超时（秒）', '思考请求策略', '输出上限字段名']) assert.ok(dialog.includes(`aria-label="${label}"`), label);
assert.match(dialog, /<option value="max_completion_tokens">max_completion_tokens<\/option>/);
assert.match(dialog, /output_token_field: "max_tokens"/);
assert.match(dialog, /delete protocolConfig\.output_token_field/);
assert.match(dialog, /form\.max_reply_tokens > form\.max_context_tokens/);
assert.match(dialog, /protocol_version: form\.api_protocol_config\.protocol_version \|\| "2023-06-01"/);
assert.match(dialog, /<Dialog\.Content[\s\S]*data-model-editor=\{form\.model_type\}/);
assert.match(dialog, /onCloseAutoFocus=/);
assert.match(row, /data-model-delete[^>]+disabled=\{editingLocked \|\| ordering \|\| removing\}/);
assert.match(row, /onClick=\{onDelete\}/);
assert.doesNotMatch(row + tab, /data-model-more|data-model-validate|配置与维护记录|真实生成验证|\/api\/admin\/llm-test/);
assert.match(tab, /if \(!confirm\(\x60永久删除[\s\S]+?return;[\s\S]+?await removeModelRow\(/);
assert.match(tab, /onDelete=\{\(\) => void handleDelete\(m\)\}/);
assert.match(tab, /await loadModels\(\)/);
assert.match(tab, /focusReleaseId=\{focusReleaseId\}/);
assert.match(release, /focusReleaseId\?: string \| null/);
assert.match(release, /setExpanded\(true\)/);
console.log(JSON.stringify({ passed: true, files, networkCalls: 0, verification: 'TSX syntax and administrator request/UI contract only; not browser or provider acceptance' }, null, 2));
