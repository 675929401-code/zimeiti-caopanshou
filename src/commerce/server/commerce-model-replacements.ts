import { toPublicModelId } from '../../lib/public-model-dto';
import { RETIRED_MODEL_PROVIDER } from '../../lib/model-retirement';
import type { PublishedCommerceConfiguration } from '../shared/configuration-types';
import { isCuratedConfigurationSelectable } from './commerce-curated-model-profiles';

// Explicit successors for retired channels only. Never resolve a user-supplied
// ID or a frozen job by similarity, display name or price.
const replacements = [
  { kind: 'image', table: 'cover_models', previous: 'pending-cover-model-1789087566193-f4a5f4f1190f',
    successor: 'gemini-3-1-flash-image-chA', model: 'nano-banana-2', provider: 'secure_skill_images' },
  { kind: 'video', table: 'video_models', previous: 'magi-2-ssa',
    successor: 'secure-skill-dec11-g74-magi-2', model: 'magi-2', provider: 'secure_skill_video' },
] as const;

type Identity = { id: string; model_name: string; provider: string; is_active: boolean; is_hidden: boolean };
type ReadIdentities = (table: 'cover_models' | 'video_models', ids: string[]) => Promise<readonly Identity[]>;

// Keep the verified release intact for auditing and publication. This projection
// only supplies defaults to new selections. Pricing, capability, acceptance and
// frozen quote checks continue to run against the actual selected model.
export async function resolveCommerceModelBindings(config: PublishedCommerceConfiguration, read: ReadIdentities) {
  const rules = await Promise.all(replacements.map(async rule => {
    const kind = rule.kind === 'image' ? 'cover' : 'video';
    const previous = toPublicModelId(kind, rule.previous);
    const matches = (id?: string) => id === previous || id === rule.previous;
    const used = config.routes.some(route => route.modelKind === rule.kind && (
      rule.kind === 'image' ? matches(route.primaryModelId) || route.fallbackModelIds.some(matches)
        : route.operationId === 'video.generate' && route.userSelectable && route.fallbackModelIds.some(matches)
    ));
    if (!used && !(rule.kind === 'image' && matches(config.defaultModels.image))) return;
    const rows = await read(rule.table, [rule.previous, rule.successor]);
    const old = rows.find(row => row.id === rule.previous);
    const next = rows.find(row => row.id === rule.successor);
    if (old?.provider !== RETIRED_MODEL_PROVIDER || old.is_active !== false || old.is_hidden !== true ||
        next?.provider !== rule.provider || next.model_name !== rule.model || next.is_active !== true || next.is_hidden !== false) return;
    if (rule.kind === 'image' && !isCuratedConfigurationSelectable('image', rule.successor)) return;
    const target = toPublicModelId(kind, rule.successor);
    return { kind: rule.kind, replace: (id: string) => matches(id) ? target : id };
  }));
  const image = rules.find(rule => rule?.kind === 'image');
  const video = rules.find(rule => rule?.kind === 'video');
  if (!image && !video) return config;
  const defaultModels = { ...config.defaultModels };
  if (image && defaultModels.image) defaultModels.image = image.replace(defaultModels.image);
  const routes = config.routes.map(route => {
    const rule = route.modelKind === 'image' ? image
      : route.modelKind === 'video' && route.operationId === 'video.generate' && route.userSelectable ? video : undefined;
    if (!rule) return route;
    const primaryModelId = rule.kind === 'image' ? rule.replace(route.primaryModelId) : route.primaryModelId;
    const fallbackModelIds = [...new Set(route.fallbackModelIds.map(rule.replace))].filter(id => id !== primaryModelId);
    return { ...route, primaryModelId, fallbackModelIds };
  });
  return { ...config, defaultModels, routes };
}
