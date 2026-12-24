import { createHash } from 'node:crypto';
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { configurationSourceStatus, sharedConfigurationEnabled } from '@/storage/database/configuration-source';
import type {
  CommerceCardVersion,
  CommerceKnowledgeDocument,
  CommercePromptVersion,
  CommerceReleaseManifest,
  CommerceRoutePolicy,
  PublishedCommerceConfiguration,
  PublicCommerceCard,
} from '../shared/configuration-types';
import {isCuratedConfigurationSelectable,isCuratedRouteCandidate,matchesCuratedPoolIdentity} from './commerce-curated-model-profiles';
import { resolveCommerceModelBindings } from './commerce-model-replacements';

type Row = Record<string, unknown>;
type CacheState = {
  value?: PublishedCommerceConfiguration;
  modelBindings?: PublishedCommerceConfiguration;
  checkedAt: number;
  error?: string;
  nextRead?: number;
  settledRead?: number;
};
const globalState = globalThis as unknown as { commerceConfigurationCache?: CacheState };
const cache = globalState.commerceConfigurationCache ||= { checkedAt: 0 };
const CACHE_MS = 15_000;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function requiredIds(value: unknown, label: string): string[] {
  const ids = strings(value);
  if (ids.some((id) => !UUID.test(id)) || new Set(ids).size !== ids.length) throw Error(`COMMERCE_CONFIG_INVALID_${label}`);
  return ids;
}

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value as Row).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stableJson(nested)}`).join(',')}}`;
  return JSON.stringify(value);
}

export function manifestHash(manifest: CommerceReleaseManifest): string {
  return createHash('sha256').update(stableJson(manifest)).digest('hex');
}

function parseManifest(value: unknown): CommerceReleaseManifest {
  const raw = object(value);
  if (raw.schema !== 'commerce-config/v1') throw Error('COMMERCE_CONFIG_SCHEMA_UNSUPPORTED');
  const defaults = object(raw.defaultModels);
  const defaultModels: CommerceReleaseManifest['defaultModels'] = {};
  for (const kind of ['agent', 'image', 'video'] as const) {
    if (typeof defaults[kind] === 'string' && defaults[kind]) defaultModels[kind] = String(defaults[kind]);
  }
  return {
    schema: 'commerce-config/v1',
    cardVersionIds: requiredIds(raw.cardVersionIds, 'CARD_IDS'),
    promptVersionIds: requiredIds(raw.promptVersionIds, 'PROMPT_IDS'),
    knowledgeDocumentIds: requiredIds(raw.knowledgeDocumentIds, 'KNOWLEDGE_IDS'),
    operationRouteIds: requiredIds(raw.operationRouteIds, 'ROUTE_IDS'),
    defaultModels,
  };
}

export function commerceCardVersion(row: Row, cardKey: string): CommerceCardVersion {
  return {
    id: String(row.id), cardId: String(row.card_id), stableKey: cardKey, version: Number(row.version),
    display: object(row.display) as unknown as CommerceCardVersion['display'],
    materialSlots: (Array.isArray(row.material_slots) ? row.material_slots : []) as CommerceCardVersion['materialSlots'],
    inputFields: (Array.isArray(row.input_fields) ? row.input_fields : []) as CommerceCardVersion['inputFields'],
    executorType: row.executor_type as CommerceCardVersion['executorType'],
    promptVersionId: typeof row.prompt_version_id === 'string' ? row.prompt_version_id : null,
    knowledgeDocumentIds: strings(row.knowledge_document_ids),
    outputContract: object(row.output_contract), qualityRules: object(row.quality_rules), modelPolicy: object(row.model_policy),
    videoDefaults: object(row.video_defaults), testCases: Array.isArray(row.test_cases) ? row.test_cases : [],
    status: row.status as CommerceCardVersion['status'], validationResult: object(row.validation_result),
  };
}

function prompt(row: Row): CommercePromptVersion {
  return { id: String(row.id), promptKey: String(row.prompt_key), version: Number(row.version), name: String(row.name), content: String(row.content), source: String(row.source), status: row.status as CommercePromptVersion['status'] };
}

function knowledge(row: Row): CommerceKnowledgeDocument {
  return { id: String(row.id), knowledgeKey: String(row.knowledge_key), version: Number(row.version), name: String(row.name), content: String(row.content), enabled: row.enabled === true, applicableCardKeys: strings(row.applicable_card_keys), status: row.status as CommerceKnowledgeDocument['status'] };
}

function route(row: Row): CommerceRoutePolicy {
  return { id: String(row.id), operationId: String(row.operation_id), version: Number(row.version), label: String(row.label), modelKind: row.model_kind as CommerceRoutePolicy['modelKind'], primaryModelId: String(row.primary_model_id || ''), fallbackModelIds: strings(row.fallback_model_ids), capabilityRequirements: object(row.capability_requirements), userSelectable: row.user_selectable === true, status: row.status as CommerceRoutePolicy['status'] };
}

async function rowsByIds(table: string, ids: string[]): Promise<Row[]> {
  if (!ids.length) return [];
  const { data, error } = await getSupabaseAdminClient().from(table).select('*').in('id', ids);
  if (error) throw Error(`COMMERCE_CONFIG_${table.toUpperCase()}_UNAVAILABLE`);
  const rows = (data || []) as Row[];
  if (rows.length !== ids.length) throw Error(`COMMERCE_CONFIG_${table.toUpperCase()}_INCOMPLETE`);
  const order = new Map(ids.map((id, index) => [id, index]));
  return rows.sort((a, b) => Number(order.get(String(a.id))) - Number(order.get(String(b.id))));
}

export async function primePublishedCommerceConfiguration(options: { force?: boolean; required?: boolean; verifyCurrent?: boolean } = {}): Promise<PublishedCommerceConfiguration | null> {
  const required = options.required ?? sharedConfigurationEnabled();
  if (!sharedConfigurationEnabled() && !required && !options.force) return cache.value || null;
  if (!options.force && !options.verifyCurrent && cache.value && !cache.error && Date.now() - cache.checkedAt < CACHE_MS) return cache.value;
  const read = (cache.nextRead ?? 0) + 1;
  cache.nextRead = read;
  const superseded = () => read < (cache.settledRead ?? 0);
  const latestSettledValue = () => {
    if (required && cache.error) throw Error(cache.error);
    return cache.value || null;
  };
  try {
    const { data: release, error } = await getSupabaseAdminClient().from('commerce_config_releases').select('*').eq('is_current', true).eq('status', 'published').limit(1).maybeSingle();
    if (superseded()) return latestSettledValue();
    if (error) throw Error('COMMERCE_CONFIG_RELEASE_UNAVAILABLE');
    if (!release) throw Error('COMMERCE_CONFIG_RELEASE_MISSING');
    if (!options.force && options.verifyCurrent && cache.value && !cache.error && Date.now() - cache.checkedAt < CACHE_MS
      && cache.value.releaseId === String(release.id) && cache.value.manifestSha256 === release.manifest_sha256) {
      cache.settledRead = read;
      return cache.value;
    }
    const manifest = parseManifest(release.manifest);
    const calculated = manifestHash(manifest);
    if (calculated !== release.manifest_sha256) throw Error('COMMERCE_CONFIG_RELEASE_HASH_MISMATCH');
    const [cardRows, promptRows, knowledgeRows, routeRows] = await Promise.all([
      rowsByIds('commerce_card_versions', manifest.cardVersionIds),
      rowsByIds('commerce_prompt_versions', manifest.promptVersionIds),
      rowsByIds('commerce_knowledge_documents', manifest.knowledgeDocumentIds),
      rowsByIds('commerce_operation_routes', manifest.operationRouteIds),
    ]);
    const cardIds = [...new Set(cardRows.map((row) => String(row.card_id)))];
    const { data: cards, error: cardsError } = cardIds.length
      ? await getSupabaseAdminClient().from('commerce_cards').select('id, stable_key, status').in('id', cardIds)
      : { data: [], error: null };
    if (cardsError || (cards || []).length !== cardIds.length) throw Error('COMMERCE_CONFIG_CARD_IDENTITIES_INCOMPLETE');
    const keys = new Map<string, string>(((cards || []) as Row[]).map((row) => [String(row.id), String(row.stable_key)]));
    const releaseValidation = object(release.validation_result);
    const migrationBaseline = releaseValidation.migrationBaseline === true;
    // A local trial records the full quality report but never grants a production release.
    const trial = object(releaseValidation.localDirectorTrial);
    const localTrial = releaseValidation.localDirectorTrial !== undefined;
    if (localTrial) {
      const source = configurationSourceStatus();
      if (source.configuration !== 'local-acceptance' || source.businessData !== 'local' ||
          process.env.LOCAL_ACCEPTANCE_PREVIEW !== 'true' || migrationBaseline ||
          trial.manifestSha256 !== calculated || trial.routingReady !== true || !trial.baseReleaseId) {
        throw Error('COMMERCE_LOCAL_DIRECTOR_TRIAL_INVALID');
      }
    }
    const value: PublishedCommerceConfiguration = {
      releaseId: String(release.id), releaseVersion: Number(release.release_version), manifestSha256: calculated,
      publishedAt: String(release.published_at || release.created_at),
      validationMode: localTrial ? 'local-director-trial' : migrationBaseline ? 'migration-baseline' : 'full',
      paidJobsReady: !migrationBaseline && (localTrial ? trial.routingReady === true : releaseValidation.ok === true),
      cards: cardRows.map((row) => commerceCardVersion(row, keys.get(String(row.card_id)) || '')),
      prompts: promptRows.map(prompt), knowledge: knowledgeRows.map(knowledge), routes: routeRows.map(route),
      defaultModels: manifest.defaultModels,
    };
    // Published releases keep their stable IDs. An additional channel must
    // resolve to an exact product in the main pool, never to a display label.
    const additional={agent:new Set<string>(),image:new Set<string>()};
    for(const item of value.routes){
      const kind=item.modelKind;
      if(!item.userSelectable||kind==='video')continue;
      for(const id of [item.primaryModelId,...item.fallbackModelIds]){
        if(isCuratedConfigurationSelectable(kind,id))continue;
        if(!isCuratedRouteCandidate(kind,id))throw Error('COMMERCE_CONFIG_RELEASE_INVALID');
        additional[kind].add(id);
      }
    }
    for(const kind of ['agent','image'] as const){
      if(!additional[kind].size)continue;
      const {data,error}=await getSupabaseAdminClient().from(kind==='agent'?'llm_models':'cover_models')
        .select('id,model_name,provider,channel:api_protocol_config->>provider');
      if(error||!data||[...additional[kind]].some(id=>!data.some((row:{id:unknown;model_name:unknown;provider:unknown;channel?:unknown})=>matchesCuratedPoolIdentity(kind,id,row))))
        throw Error('COMMERCE_CONFIG_RELEASE_INVALID');
    }
    if (value.cards.some((item) => !item.stableKey)) throw Error('COMMERCE_CONFIG_RELEASE_INVALID');
    const modelBindings = await resolveCommerceModelBindings(value, async (table, ids) => {
      const { data, error } = await getSupabaseAdminClient().from(table)
        .select('id,model_name,provider,is_active,is_hidden').in('id', ids);
      // A failed identity read must never authorize a replacement.
      return error ? [] : data || [];
    });
    if (superseded()) return latestSettledValue();
    cache.settledRead = read;
    cache.modelBindings = modelBindings;
    cache.value = value; cache.checkedAt = Date.now(); cache.error = undefined;
    return value;
  } catch (error) {
    if (superseded()) return latestSettledValue();
    cache.settledRead = read;
    cache.value = undefined;
    cache.modelBindings = undefined;
    cache.checkedAt = Date.now(); cache.error = error instanceof Error ? error.message : 'COMMERCE_CONFIG_UNAVAILABLE';
    if (required) throw error;
    return null;
  }
}

export function currentPublishedCommerceConfiguration(): PublishedCommerceConfiguration | null {
  return cache.value || null;
}

export function currentCommerceModelConfiguration(): PublishedCommerceConfiguration | null {
  return cache.modelBindings || currentPublishedCommerceConfiguration();
}

export function assertPublishedCommercePaidJobsReady(): void {
  if (cache.value && !cache.value.paidJobsReady) throw Error('COMMERCE_CONFIG_PAID_JOBS_NOT_READY');
}

export function invalidatePublishedCommerceConfiguration(): void {
  // In-flight readers started before this invalidation may no longer cache a version.
  cache.settledRead = (cache.nextRead ?? 0) + 1;
  cache.nextRead = cache.settledRead;
  cache.checkedAt = 0;
}

export function commerceConfigurationStatus() {
  return { enabled: sharedConfigurationEnabled(), loaded: Boolean(cache.value), releaseId: cache.value?.releaseId, releaseVersion: cache.value?.releaseVersion, manifestSha256: cache.value?.manifestSha256, checkedAt: cache.checkedAt, error: cache.error };
}

export function publicCommerceCard(value: CommerceCardVersion): PublicCommerceCard {
  return {
    ...(value.display.chatGuide ? {chatGuide:value.display.chatGuide} : {}),
    ...(value.display.openingSuggestions?.length ? {openingSuggestions:value.display.openingSuggestions} : {}),
    key: value.stableKey, version: value.version, name: value.display.name, description: value.display.description,
    category: value.display.category, icon: value.display.icon, recommended: value.display.recommended,
    sortOrder: value.display.sortOrder,
    slots: value.materialSlots.map((slot) => ({ key: slot.id, label: slot.label, responsibility: slot.responsibility, min: slot.minCount, max: slot.maxCount, kinds: [...slot.mediaTypes], maxFileBytes: slot.maxFileBytes, minDurationSeconds: slot.minDurationSeconds, maxDurationSeconds: slot.maxDurationSeconds, cover: slot.cover || '' })),
    inputFields: value.inputFields,
  };
}

export function promptWithKnowledge(promptVersionId: string | null, knowledgeIds: string[]): { prompt?: CommercePromptVersion; knowledge: CommerceKnowledgeDocument[] } {
  const config = currentPublishedCommerceConfiguration();
  if (!config) return { knowledge: [] };
  return {
    prompt: config.prompts.find((item) => item.id === promptVersionId),
    knowledge: knowledgeIds.map((id) => config.knowledge.find((item) => item.id === id)).filter((item): item is CommerceKnowledgeDocument => Boolean(item?.enabled)),
  };
}
