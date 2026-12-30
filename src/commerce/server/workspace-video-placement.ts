import type { Model } from './models';

type Entry = Pick<Model, 'commercePlacements' | 'source'>;
export type VideoLane = 'generation' | 'remix';

// An old bridge or a standalone catalog has no workspace metadata. Keep its
// previous policy. A present map without this lane is an explicit exclusion.
export function inVideoWorkspace(model: Entry, lane: VideoLane) {
  return model.source !== 'main' || model.commercePlacements == null
    || Number.isFinite(model.commercePlacements[lane]);
}

export function rankInVideoWorkspace(model: Entry | undefined, lane: VideoLane) {
  return model?.commercePlacements?.[lane] ?? Number.MAX_SAFE_INTEGER;
}
