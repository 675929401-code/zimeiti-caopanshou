import {curatedProfileForModel} from './commerce-curated-model-profiles';
import {filterModelsByVisibility} from './model-visibility';
import type {Model} from './models';

/** A selected channel must still be in the same picker when the request is confirmed or dispatched. */
export function assertCuratedUserSelection(model:Model) {
  if (!curatedProfileForModel(model)?.userVisible || !filterModelsByVisibility(model.kind,[model]).length)
    throw Error('所选模型已不在当前可用目录中，请重新选择。');
}
