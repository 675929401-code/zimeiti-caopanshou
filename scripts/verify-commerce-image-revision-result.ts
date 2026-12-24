import assert from 'node:assert/strict';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ImageVersionOutput } from '../src/commerce/components/commerce-agent/image-revision-result';
import type { UIJob } from '../src/commerce/components/commerce-agent/runtime-ui';

const calls: string[] = [];
const make = (status: string, jobId = 'original') => ({
  job: { id: jobId, status, input: { format: 'JPEG' }, assetIds: ['first-' + jobId, 'second-' + jobId] } as UIJob,
  busy: false,
  retrySave: (job: UIJob) => calls.push('save:' + job.id),
  refresh: () => calls.push('refresh'),
  onReuse: (job: UIJob) => calls.push('edit:' + job.id),
  onImageToVideo: (id: string) => calls.push('video:' + id),
});
const render = (status: string) => renderToStaticMarkup(createElement(ImageVersionOutput, make(status)));
const ready = render('succeeded');
for (const id of ['first-original', 'second-original']) {
  assert(ready.includes('href="/api/commerce/assets/' + id + '?download=1"'));
  assert(ready.includes('src="/api/commerce/assets/' + id + '"'));
}
assert.equal(ready.match(/用此版本做视频/g)?.length, 2);
assert.match(ready, /用此版提示词和参考图再编辑/);
for (const state of ['save_failed', 'unknown', 'failed', 'queued', 'processing']) {
  assert.doesNotMatch(render(state), /download=1|用此版本做视频/);
}
assert.match(render('save_failed'), /重试保存原结果/);
assert.match(render('unknown'), /查询原任务/);
assert.match(render('failed'), /带回编辑区修改/);
assert.equal(calls.length, 0);

type Action = ReactElement<{ onClick(): void; useForVideo(): void; children: ReactElement[] }>;
for (const id of ['previous', 'next']) {
  const item = ImageVersionOutput(make('succeeded', id)) as Action;
  const [pictures, edit] = item.props.children;
  (pictures as unknown as Action[])[1].props.useForVideo();
  (edit as Action).props.onClick();
}
const retry = ImageVersionOutput(make('save_failed')) as Action;
retry.props.onClick();
const check = ImageVersionOutput(make('unknown')) as Action;
(check.props.children[1] as Action).props.onClick();
assert.deepEqual(calls, ['video:second-previous', 'edit:previous', 'video:second-next', 'edit:next', 'save:original', 'refresh']);
console.log('Image history, exact version download and hand-off, save recovery and pending checks passed.');
