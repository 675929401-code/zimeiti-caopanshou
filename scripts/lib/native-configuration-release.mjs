import { sha256, versionIdentity, projectMarketplaceNavigation } from './public-configuration-parity.mjs';

const demand = (condition, code) => { if (!condition) throw new Error(code); };
const digest = value => /^[a-f0-9]{64}$/u.test(value ?? '');
const uuid = value => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(value ?? '');
const modelKey = (kind, id) => `${kind}:${id}`;
const routeKey = model => sha256([model.kind, model.provider, model.protocol, model.modelName, model.endpoint]);

const PATHS = {
  pool: '/api/admin/model-pool-releases',
  workspace: '/api/admin/workspace-model-releases',
  commerce: '/api/admin/commerce',
  navigation: '/api/admin/workspace-models/navigation',
  credentials: '/api/admin/credential-health',
};
const manifestCollections = {
  cardVersionIds: { table: 'cardVersions', fields: ['display','material_slots','input_fields','executor_type','output_contract','quality_rules','model_policy','video_defaults'] },
  promptVersionIds: { table: 'prompts', key: 'prompt_key', fields: ['name','content'] },
  knowledgeDocumentIds: { table: 'knowledge', fields: ['title','content','kind','source'] },
  operationRouteIds: { table: 'routes', key: 'operation_id', fields: ['label','model_kind','primary_model_id','fallback_model_ids','capability_requirements','user_selectable'] },
};
const select = (row, keys) => Object.fromEntries(keys.map(key => [key, row[key] ?? null]));

function nativeRelease(payload, kind, contract, historical = false) {
  const row = payload?.current;
  const expectedStatus = historical ? 'superseded' : 'published';
  demand(payload?.ok === true && uuid(row?.id) && row.status === expectedStatus && row.is_current === !historical
    && Number.isSafeInteger(row.release_version) && row.release_version > 0 && digest(row.snapshot_sha256), 'NATIVE_RELEASE_IDENTITY_REQUIRED');
  // Verify the stored release before normalizing unordered assignments for comparison.
  demand(contract.configurationSha256(row.snapshot) === row.snapshot_sha256, 'NATIVE_RELEASE_HASH_MISMATCH');
  const snapshot = contract.normalizePlatformConfigurationSnapshot(kind, row.snapshot);
  return { id: row.id, version: row.release_version, sha256: row.snapshot_sha256, snapshot };
}

function indexRows(rows) {
  demand(Array.isArray(rows), 'NATIVE_OBJECT_LIST_REQUIRED');
  const result = new Map();
  for (const row of rows) {
    demand(typeof row?.id === 'string' && row.id && !result.has(row.id), 'NATIVE_OBJECT_ID_COLLISION');
    result.set(row.id, row);
  }
  return result;
}

function commerceRelease(body) {
  demand(body?.ok === true && Object.hasOwn(body, 'current'), 'COMMERCE_AUTHORITY_REQUIRED');
  const active = body.current;
  if (active === null) return { current: null };
  demand(uuid(active.releaseId) && Number.isSafeInteger(active.releaseVersion) && digest(active.manifestSha256)
    && active.manifest?.schema === 'commerce-config/v1', 'COMMERCE_RELEASE_INVALID');
  const cards = indexRows(body.cards);
  const collections = Object.fromEntries(Object.entries(manifestCollections).map(([key, {table, key: stableField, fields}]) => {
    const required = active.manifest[key];
    demand(Array.isArray(required) && new Set(required).size === required.length, 'COMMERCE_MANIFEST_LIST_INVALID');
    const records = indexRows(body[table]);
    return [key, required.map(id => {
      const row = records.get(id);
      demand(row, 'COMMERCE_PUBLISHED_OBJECT_NOT_CAPTURED');
      const stableKey = table === 'cardVersions' ? cards.get(row.card_id)?.stable_key : stableField ? row[stableField] : row.id;
      demand(typeof stableKey === 'string' && stableKey, 'COMMERCE_STABLE_KEY_REQUIRED');
      return { id, stableKey, version: row.version ?? null, state: row.status ?? null,
        contentSha256: sha256(select(row, fields)),
        dependencySha256: sha256(select(row, ['prompt_version_id','knowledge_document_ids','primary_model_id','fallback_model_ids'])) };
    })];
  }));
  return {
    current: { id: active.releaseId, version: active.releaseVersion, sha256: active.manifestSha256 },
    collections, defaultModelsSha256: sha256(active.manifest.defaultModels),
  };
}

function credentialInventory(payload) {
  const rows = payload?.credentials;
  demand(Array.isArray(rows) && payload.summary?.total === rows.length && payload.policy?.plaintextCredentialReturned === false,
    'CREDENTIAL_STATUS_EXPORT_INCOMPLETE');
  return Object.fromEntries(indexRows(rows.map(row => {
    demand(['text','image','video'].includes(row.kind) && typeof row.modelId === 'string' && row.modelId
      && typeof row.configured === 'boolean', 'CREDENTIAL_STATUS_ROW_INVALID');
    return { id: modelKey(row.kind === 'text' ? 'agent' : row.kind, row.kind === 'text' ? 'llm:' + row.modelId : row.modelId),
      configured: row.configured, validation: row.validationStatus ?? null, credentialStorage: row.storageMode ?? null };
  })).entries());
}

export async function captureNativeConfiguration(read, contract, expectedSource) {
  const required = async route => {
    const response = await read(route);
    demand(response?.ok === true && response.body, 'NATIVE_ENDPOINT_READ_FAILED');
    return response.body;
  };
  const readVersion = async () => versionIdentity(await required('/api/version'));
  const before = await readVersion();
  demand(before.sourceVersion === expectedSource, 'SOURCE_VERSION_NOT_PINNED');
  const [poolResponse, workspaceResponse, commerceResponse, navigationResponse, credentialResponse] = await Promise.all(
    Object.values(PATHS).map(required),
  );
  const pool = nativeRelease(poolResponse, 'model-pool', contract);
  const workspace = nativeRelease(workspaceResponse, 'workspace-models', contract);
  const reference = workspace.snapshot.modelPoolRelease;
  const legacyRow = poolResponse.releases?.find(row => row.id === reference.releaseId);
  const historicalPool = reference.releaseId === pool.id ? pool : nativeRelease({
    ok: true, current: legacyRow ?? null,
  }, 'model-pool', contract, true);
  demand(historicalPool.sha256 === reference.snapshotSha256, 'WORKSPACE_PARENT_HASH_MISMATCH');
  demand(contract.validateWorkspaceModelSnapshot(workspace.snapshot, historicalPool.snapshot).ok, 'WORKSPACE_PARENT_CONTRACT_INVALID');
  const rebasedWorkspace = { ...workspace.snapshot, modelPoolRelease: { releaseId: pool.id, snapshotSha256: pool.sha256 } };
  const workspaceCompatibleWithCurrentPool = contract.validateWorkspaceModelSnapshot(rebasedWorkspace, pool.snapshot).ok;
  const navigation = projectMarketplaceNavigation({ entries: navigationResponse.published?.entries });
  const commerce = commerceRelease(commerceResponse);
  const credentials = credentialInventory(credentialResponse);

  // Both identities matter. A stable Web build does not preclude concurrent
  // configuration publication while a release inventory is being captured.
  const [latestIdentity, latestCommerce, latestNavigation] = await Promise.all(
    ['/api/admin/configuration-identity','/api/admin/commerce/releases',PATHS.navigation].map(required),
  );
  const latestPool = latestIdentity.modelPoolRelease?.identity, latestWorkspace = latestIdentity.workspaceModelRelease?.identity;
  demand(latestPool?.releaseId === pool.id && latestPool?.snapshotSha256 === pool.sha256
    && latestWorkspace?.releaseId === workspace.id && latestWorkspace?.snapshotSha256 === workspace.sha256
    && (latestCommerce.current?.releaseId ?? null) === (commerce.current?.id ?? null)
    && (latestCommerce.current?.manifestSha256 ?? null) === (commerce.current?.sha256 ?? null)
    && latestNavigation.published?.revision === navigationResponse.published?.revision
    && sha256(latestNavigation.published?.entries) === sha256(navigationResponse.published?.entries), 'PUBLISHED_CONFIGURATION_CHANGED_DURING_READ');
  demand(sha256(before) === sha256(await readVersion()), 'SOURCE_VERSION_CHANGED_DURING_READ');

  return {
    identity: before,
    pool: {
      id: pool.id, version: pool.version, sha256: pool.sha256,
      objects: pool.snapshot.models.map(({ credentialRef, ...model }) => ({
        id: modelKey(model.kind, model.id), label: model.name, kind: model.kind, state: model.catalogState,
        routeSha256: routeKey(model), releaseFieldsSha256: sha256(model), hasCredentialReference: Boolean(credentialRef),
      })),
    },
    workspace: {
      id: workspace.id, version: workspace.version, sha256: workspace.sha256, parent: reference,
      compatibleWithCurrentPool: workspaceCompatibleWithCurrentPool, surfaces: workspace.snapshot.surfaces,
    },
    commerce,
    navigation: { revision: navigationResponse.published?.revision, entries: navigation.rows, sha256: sha256(navigation.effective) },
    credentials,
  };
}

function distinctRouteReviews(review, local, production) {
  if (review === undefined) return new Map();
  demand(review?.schema === 'zimeiti-distinct-model-routes.v1'
    && Object.keys(review).every(key => ['schema','localPoolSha256','productionPoolSha256','evidenceSha256','decisions'].includes(key))
    && Array.isArray(review.decisions) && review.decisions.length > 0
    && digest(review.evidenceSha256), 'DISTINCT_MODEL_ROUTE_REVIEW_INVALID');
  demand(digest(review.localPoolSha256) && digest(review.productionPoolSha256)
    && review.localPoolSha256 === local.pool.sha256
    && review.productionPoolSha256 === production.pool.sha256, 'DISTINCT_MODEL_ROUTE_POOL_CHANGED');
  return indexRows(review.decisions);
}

export function nativeConfigurationPlan(local, production, distinctRoutes) {
  const productionModels = indexRows(production.pool.objects);
  const wanted = indexRows(local.pool.objects);
  const reviewed = distinctRouteReviews(distinctRoutes, local, production);
  const preservedDistinctRoutes = [];
  const models = local.pool.objects.map(model => {
    const existing = productionModels.get(model.id);
    const matchedBinding = existing?.routeSha256 === model.routeSha256;
    const candidates = existing ? [] : production.pool.objects.filter(item => item.routeSha256 === model.routeSha256).map(item => item.id);
    const decision = reviewed.get(model.id);
    if (decision) {
      // A reviewed independent binding is created under its local ID. Candidate
      // production bindings remain independent and keep their references.
      demand(candidates.length > 0 && Array.isArray(decision.preserveProductionIds)
        && Object.keys(decision).every(key => ['id','preserveProductionIds','reason'].includes(key))
        && decision.reason === 'distinct-configuration-and-credential-reference'
        && sha256([...decision.preserveProductionIds].sort()) === sha256([...candidates].sort()),
      'DISTINCT_MODEL_ROUTE_CANDIDATES_CHANGED');
      preservedDistinctRoutes.push({ id: model.id, preserveProductionIds: [...candidates].sort(), reason: decision.reason });
    }
    const changed = existing?.releaseFieldsSha256 !== model.releaseFieldsSha256;
    const credential = production.credentials[model.id];
    return {
      id: model.id, label: model.label, kind: model.kind, state: model.state,
      action: !existing ? candidates.length && !decision ? 'review-id-mapping' : 'create' : !matchedBinding ? 'review-route-change' : changed ? 'update' : 'same',
      candidates, productionCredential: credential?.configured ?? null, productionValidation: credential?.validation ?? null,
      requiresCredentialPreflight: model.state === 'enabled' && (!matchedBinding || credential?.configured !== true),
      requiresTargetValidation: model.state === 'enabled' && (changed || credential?.validation !== 'verified'),
    };
  });
  demand(preservedDistinctRoutes.length === reviewed.size, 'DISTINCT_MODEL_ROUTE_LOCAL_ID_CHANGED');
  const workspaces = Object.entries(local.workspace.surfaces).map(([id, row]) => {
    const previous = production.workspace.surfaces[id];
    return { id, action: !previous ? 'create' : sha256(previous) === sha256(row) ? 'same' : 'update',
      desired: row.assignedModelIds.length, current: previous?.assignedModelIds.length ?? 0,
      dependencies: row.assignedModelIds.map(modelId => modelKey(row.kind, modelId)),
    };
  });
  const blockers = [];
  if (!local.workspace.compatibleWithCurrentPool) blockers.push('LOCAL_WORKSPACE_HAS_INVALID_CURRENT_POOL_BINDING');
  if (!production.workspace.compatibleWithCurrentPool) blockers.push('PRODUCTION_WORKSPACE_HAS_INVALID_CURRENT_POOL_BINDING');
  if (models.some(row => row.requiresCredentialPreflight)) blockers.push('PRODUCTION_MODEL_CREDENTIALS_REQUIRE_PREFLIGHT');
  if (models.some(row => row.requiresTargetValidation)) blockers.push('PRODUCTION_MODEL_VALIDATION_REQUIRES_EVIDENCE');
  if (models.some(row => row.action === 'review-id-mapping')) blockers.push('MODEL_IDS_REQUIRE_EXPLICIT_MAPPING');
  if (local.commerce.current?.sha256 !== production.commerce.current?.sha256) blockers.push('COMMERCE_PUBLISHED_VERSION_DIFFERS');
  return {
    models, workspaces, blockers,
    ...(distinctRoutes ? { distinctRouteReview: { evidenceSha256: distinctRoutes.evidenceSha256, decisions: preservedDistinctRoutes } } : {}),
    productionOnlyModels: [...productionModels.keys()].filter(id => !wanted.has(id)),
    navigationChanged: local.navigation.sha256 !== production.navigation.sha256,
  };
}

export function nativeReleaseInventories(environment, captured, refs, capturedAt) {
  const make = (domain, items) => ({
    schema: 'zimeiti-release-inventory.v1', domain, environment, identity: captured.identity.sourceVersion, capturedAt,
    complete: true, total: items.length, items, sourceEvidence: refs,
    ...(items.length ? {} : { emptyReason: 'Published configuration authority has no entries' }),
  });
  const entry = (id, sha256, dependencies = []) => ({ id, sha256, state: 'published', dependencies });
  const models = captured.pool.objects.map(row => entry(row.id, row.releaseFieldsSha256));
  const workspaces = Object.entries(captured.workspace.surfaces).map(([id, row]) => entry(id, sha256(row),
    row.assignedModelIds.map(modelId => ({ domain: 'models', id: modelKey(row.kind, modelId) }))));
  if (captured.commerce.current) {
    // Keep the published card, prompt and route closure in the workspaces
    // inventory. Hashes keep owner-only instructions out of release evidence.
    const objects = Object.entries(captured.commerce.collections).flatMap(([collection, rows]) => rows.map(row =>
      entry(`commerce:${collection}:${row.stableKey}`, sha256([row.contentSha256,row.dependencySha256]))));
    const unique = indexRows(objects);
    workspaces.push(...objects, entry('commerce:published-release', sha256({
      ...Object.fromEntries(Object.entries(captured.commerce.collections).map(([key, values]) => [key, values.map(row => row.stableKey)])),
      defaults: captured.commerce.defaultModelsSha256,
    }), [...unique.keys()].map(id => ({ domain: 'workspaces', id }))));
  }
  const navigation = captured.navigation.entries.map((row, order) => entry(row.id, sha256({ ...row, order })));
  return [make('models', models), make('workspaces', workspaces), make('navigation', navigation)];
}
