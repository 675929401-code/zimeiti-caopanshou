import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { changeProject, loadProject } from '../src/features/commerce-studio/project-store';
import { groupBuyDirectorDraft, groupBuyVersionMatchesProject } from '../src/features/commerce-studio/group-buy';

process.env.COMMERCE_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'commerce-group-buy-'));
const owner = 'group-buy-standard-member';
const projectId = crypto.randomUUID();
const facts = {
  store: '测试小馆', meal: '一份砂锅和两份小菜', guests: '适合两人', price: '68 元',
  dates: '周一至周四', booking: '提前一天预约', redemption: '到店出示订单码',
};
const initial = { action: 'plan', projectId, requestId: crypto.randomUUID(), revision: 0, facts, brief: '优先展示菜品', imageIds: [] };
const first = changeProject(owner, initial);
assert(first.versions[0]);
assert.equal(changeProject(owner, initial).versions[0].id, first.versions[0].id);
assert.match(groupBuyDirectorDraft(first.project, first.versions[0]).prompt, /周一至周四/u);
assert.throws(() => loadProject('other-member', projectId), /无权访问/u);
const changed = { ...initial, action: 'save', requestId: crypto.randomUUID(), revision: first.project.revision, facts: { ...facts, dates: '周二至周五' } };
const saved = changeProject(owner, changed);
assert.deepEqual(saved.project.facts, { ...facts, dates: '周二至周五' });
assert.equal(groupBuyVersionMatchesProject(saved.project, first.versions[0]), false);
assert.throws(() => groupBuyDirectorDraft(saved.project, first.versions[0]), /团购资料已过期/u);
const current = groupBuyDirectorDraft(saved.project).prompt;
assert.match(current, /周二至周五/u);
assert.doesNotMatch(current, /周一至周四/u);
assert.throws(() => changeProject(owner, { ...changed, action: 'revise', requestId: crypto.randomUUID(), revision: saved.project.revision,
  versionId: first.versions[0].id, edit: { index: 2, field: 'speech', text: '沿用过期口播' } }), /项目资料已变化/u);

const replanned = changeProject(owner, { ...changed, action: 'plan', requestId: crypto.randomUUID(), revision: saved.project.revision });
const [latest, historical] = replanned.versions;
assert(latest && historical);
assert.deepEqual(latest.shots.slice(0, 2), historical.shots.slice(0, 2));
assert.match(latest.shots[2].subtitle, /周二至周五/u);
assert.match(historical.shots[2].subtitle, /周一至周四/u);
assert.match(groupBuyDirectorDraft(replanned.project, latest).prompt, /周二至周五/u);
assert.doesNotMatch(groupBuyDirectorDraft(replanned.project, latest).prompt, /周一至周四/u);
const canvas = changeProject(owner, { ...changed, action: 'canvas', requestId: crypto.randomUUID(), revision: replanned.project.revision, versionId: latest.id });
assert.ok(canvas.canvasId);
assert.equal(loadProject(owner, projectId).versions[0].canvasId, canvas.canvasId);
console.log(JSON.stringify({ passed: true, fixture: 'isolated commerce SQLite', unchangedShots: 2, retainedHistory: true, oldVersionCannotReturnToDirector: true, savedCanvas: true }));
