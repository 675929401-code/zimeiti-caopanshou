import { NextRequest, NextResponse } from 'next/server';
import { localSuperAdmin } from '@/lib/server/local-admin-engineering';
import { readAdminAccessSnapshot } from '@/lib/server/admin-governance-authority';
import { requireCommerceAdmin } from '@/lib/commerce-admin-auth';
import {readCardDirectory} from '@/commerce/server/card-directory';
import {roleEntries} from '@/commerce/server/commerce-roles';
import { commerceAdminOverview } from '@/commerce/server/configuration-admin';
import { commerceConfigurationStatus, currentCommerceModelConfiguration } from '@/commerce/server/configuration-platform';
import { configurationSourceStatus } from '@/storage/database/configuration-source';
import { classifyCommerceCuratedModel } from '@/commerce/server/commerce-curated-model-profiles';
import { models, modelMatchesIdentifier } from '@/commerce/server/models';
import { db } from '@/commerce/server/store';
import type { Job } from '@/commerce/server/jobs';
import { getJobBillingState } from '@/commerce/server/billing';
import { commerceModelAcceptanceIndex, commerceModelAcceptanceKey } from '@/commerce/server/model-acceptance';
import {isCommerceRoleTarget} from '@/commerce/shared/commerce-scope';
import {directorModelReadiness} from '@/commerce/server/director-model-readiness';
import {classifyDepthCloneModel} from '@/commerce/server/depth-video-clone-model-profiles';
import { inheritedDirectors } from '@/commerce/server/inherited-directors';
import { directorCatalog } from '@/commerce/server/director-catalog';
import { operations } from '@/commerce/server/operation-routing';
import { resolveOperationPrompt } from '@/commerce/server/prompts';

export const runtime = 'nodejs'; export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) {
  const auth = await requireCommerceAdmin(request, {
    requiredPermissions: ['agents.view', 'prompts.view', 'models.view'],
    stepUpPermissions: ['prompts.view'],
    operation: 'commerce_configuration_overview',
  });
  if ('response' in auth) return auth.response;
  try {
    const [overview, agent, image, video, acceptance, directorPool] = await Promise.all([commerceAdminOverview(), models('agent'), models('image'), models('video'), commerceModelAcceptanceIndex(),models('agent',true)]);
    const settledRuns = new Map<string, number>();
    const recentMemberJobs = db().prepare(`SELECT value FROM records WHERE bucket='jobs'
      AND json_extract(value,'$.status')='succeeded'
      AND COALESCE(json_extract(value,'$.input.purpose'),'') NOT IN ('commerce-canary','commerce-card-canary')
      AND COALESCE(json_extract(value,'$.input.rollingChild'),0)=0
      AND updated >= ? ORDER BY updated DESC LIMIT 300`).all(Date.now() - 30 * 86_400_000);
    for (const row of recentMemberJobs) {
      const job = JSON.parse(String(row.value)) as Job;
      const terminal = job.events?.find(event => event.stage === 'succeeded')?.at || job.updatedAt;
      if (!terminal || !job.model?.configHash || (job.input.kind === 'agent' ? !job.text : !job.assetIds?.length)) continue;
      const state = getJobBillingState(job);
      if (!state || !['revenue_recorded', 'zero_price', 'exempt'].includes(state.status)) continue;
      const key = commerceModelAcceptanceKey(job.model.kind, job.model.id, job.model.configHash);
      settledRuns.set(key, Math.max(settledRuns.get(key) || 0, terminal));
    }
    const safeModels = [...agent, ...image, ...video].map(model => {
      const evidence = acceptance.get(commerceModelAcceptanceKey(model.kind, model.id, model.configHash));
      return { id: model.id, displayName: model.displayName, kind: model.kind, directorProfile: model.kind==='agent'?classifyCommerceCuratedModel(model):undefined, publicPrice: model.publicPrice, costPrice: model.costPrice,
        billingUnit: model.billingUnit, directorTokenReady:!!model.directorPricing, configHash: model.configHash, verifiedAt: evidence?.verifiedAt || null,
        settledRunAt: settledRuns.get(commerceModelAcceptanceKey(model.kind, model.id, model.configHash)) ?? null,
        sourceVideoProfile: model.kind==='video'&&model.capabilities.supportsGenerateAudioToggle===true?classifyDepthCloneModel(model):null,
        available: model.capabilities.available !== false, explicitlyFree: model.capabilities.explicitlyFree === true };
    });
    const directorModels=directorPool.map(model=>{
      const status=directorModelReadiness(model);
      return {id:model.id,displayName:model.displayName,kind:'agent',available:status.ready,
        directorProfile:status.profileId,directorReady:status.ready,directorReason:status.reason,
        configHash:model.configHash,billingUnit:model.billingUnit,directorTokenReady:!!model.directorPricing,
        costPrice:null,publicPrice:0};
    });
    // Historical route identifiers may predate the public ids used by the model picker.
    const allModels=[...agent,...image,...video];
    const publicId=(kind:string,id:string)=>allModels.find(m=>m.kind===kind&&modelMatchesIdentifier(m,id))?.id??id;
    const viewRoutes=overview.routes.map((r:Record<string,unknown>)=>({...r,primary_model_id:publicId(String(r.model_kind),String(r.primary_model_id)),
      fallback_model_ids:Array.isArray(r.fallback_model_ids)?r.fallback_model_ids.map((id:unknown)=>publicId(String(r.model_kind),String(id))):[]}));
    const configuration = currentCommerceModelConfiguration();
    const routes = new Map(operations().map(route => [route.id, route]));
    const directorBindings = directorCatalog('admin').map(card => {
      const operationId = `director.${card.key}`;
      const route = routes.get(operationId);
      const releasedCard = configuration?.cards.find(item => item.stableKey === card.key);
      let prompt = null;
      try {
        const resolved = resolveOperationPrompt(route?.promptId || operationId, releasedCard?.promptVersionId, configuration);
        prompt = { ...resolved.prompt, versionId: resolved.publishedPrompt?.id ?? null };
      } catch { /* Keep cards with a missing binding visible so admins can repair them. */ }
      return { key: card.key, name: card.name, category: card.category, operationId, prompt, releaseId: configuration?.releaseId ?? null,
        cardVersionId: releasedCard?.id ?? null, primaryModelId: publicId('agent',route?.modelId??''), fallbackModelIds: (route?.fallbackModelIds??[]).map(id=>publicId('agent',id)),
        routeVersion: route?.revision ?? null, capabilityRequirements: route?.capabilityRequirements ?? {} };
    });
    const modelBindings = configuration && {
      defaultModels: configuration.defaultModels,
      routes: configuration.routes.map(({ operationId, modelKind, primaryModelId, fallbackModelIds }) =>
        ({ operationId, modelKind, primaryModelId, fallbackModelIds })),
    };
    const localCardTrial=localSuperAdmin(request,await readAdminAccessSnapshot(auth.actor.userId));
    const inherited=inheritedDirectors(directorBindings.find(d=>d.key==='default-director')?.primaryModelId || '');
    const targets=roleEntries(overview.cards,overview.cardVersions).filter(entry=>
      isCommerceRoleTarget(entry)&&(entry.key!=='director.default-director'||inherited.length>0));
    return NextResponse.json({ ok: true, ...overview, localCardTrial, cardDirectory:await readCardDirectory(), inheritedDirectors:inherited, routes:viewRoutes, roleEntries:targets, modelBindings, directorBindings, directorModels, models: safeModels, runtime: commerceConfigurationStatus(), storage: configurationSourceStatus() }, { headers: { 'Cache-Control': 'no-store' } });
  }
  catch (error) { return NextResponse.json({ ok: false, code: 'COMMERCE_ADMIN_UNAVAILABLE', error: error instanceof Error ? error.message : '带货后台暂不可用' }, { status: 503 }); }
}
