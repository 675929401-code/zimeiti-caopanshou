'use client';
import { useState } from 'react';
import type { UIJob } from './runtime-ui';
import { ReferenceZoom } from './reference-preview';

export type ImageVersionActions = {
  onImageToVideo?: (id: string) => void;
  onReuse?: (job: UIJob) => void;
};

type PictureProps = {
  id: string; format?: string; busy: boolean; useForVideo?: () => void;
};

function VersionPicture({ id, format, busy, useForVideo }: PictureProps) {
  const [broken, setBroken] = useState(false);
  const src = '/api/commerce/assets/' + encodeURIComponent(id);
  const extension = format?.toLowerCase().replace(/^jpeg$/, 'jpg');
  const name = '单图修订-' + id.slice(0, 8) + (extension ? '.' + extension : '');
  if (broken) return <div>
    <p role="alert">这张图片暂时无法读取。请重试，或在资产中查找原文件。</p>
    <button type="button" onClick={() => setBroken(false)}>重新读取图片</button>
  </div>;
  return <div>
    <ReferenceZoom label="单张编辑后的结果" file={{ url: src, name, type: 'image/*' }}>
      <img src={src} loading="lazy" alt="单张编辑后的结果" onError={() => setBroken(true)} />
    </ReferenceZoom>
    <a href={src + '?download=1'} download>下载此版本</a>
    {useForVideo && <button type="button" disabled={busy} onClick={useForVideo}>用此版本做视频</button>}
  </div>;
}

export function ImageVersionOutput({ job, busy, retrySave, refresh, onReuse, onImageToVideo }: ImageVersionActions & {
  job: UIJob; busy: boolean; retrySave: (original: UIJob) => void; refresh: () => void;
}) {
  if (job.status === 'unknown') return <>
    <p>正在核对原任务结果，请勿重复生成。</p>
    <button type="button" disabled={busy} onClick={refresh}>查询原任务</button>
  </>;
  if (job.status === 'save_failed') return <button type="button" disabled={busy}
    onClick={() => retrySave(job)}>重试保存原结果</button>;
  if (job.status !== 'succeeded' && job.status !== 'failed') return null;
  return <>
    {job.status === 'succeeded' && job.assetIds.map(id =>
      <VersionPicture key={id} id={id} format={job.input.format} busy={busy}
        useForVideo={onImageToVideo ? () => onImageToVideo(id) : undefined} />)}
    {onReuse && <button type="button" disabled={busy} onClick={() => onReuse(job)}>
      {job.status === 'failed' ? '带回编辑区修改' : '用此版提示词和参考图再编辑'}
    </button>}
  </>;
}
