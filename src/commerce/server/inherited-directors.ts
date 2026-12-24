import { sceneKeys } from '@/features/commerce-studio/routes';
import { manualSceneNeeded, visibleSceneCards } from '@/features/commerce-studio/scene-storyboards';
import type { InheritedDirector } from '../shared/card-creation';
import { directorReferenceLayout } from '../shared/director-reference-layout';
import { directorScenes, isDirectorScene } from '../shared/director-scenarios';
import { sceneBriefContent } from './director-scene-brief';
import { directorCatalog } from './director-catalog';
import { roleExpertise } from './director-expertise';
import { resolveRole } from './commerce-roles';
import { currentPublishedCommerceConfiguration } from './configuration-platform';

// Only the permission-checked admin overview calls this projection. Reading the
// catalog must never create drafts, expose system prompts to members or change a route.
export function inheritedDirectors(modelId:string):InheritedDirector[] {
  const catalog=directorCatalog();
  const common=catalog.find(c=>c.default);
  if(!common)return [];
  const published=currentPublishedCommerceConfiguration();
  const prompts=published?.prompts || [];
  const inherited:InheritedDirector[]=[];
  for (const card of visibleSceneCards(catalog)) {
    const scene=sceneKeys[card.key];
    if (!isDirectorScene(scene)||!manualSceneNeeded(scene,catalog)) continue;
    const settings={sceneTask:scene,skillKey:'default-director'};
    const binding=resolveRole('director.default-director',{directorTurn:{settings}},prompts);
    const method=roleExpertise(settings);
    const spec=directorScenes[scene];
    const layout=directorReferenceLayout(common,scene);
    const rules=[spec.name+'。按以下脉络组织镜头：'+spec.fields.join(' → ')+'。',
      sceneBriefContent(scene,prompts),method,binding?.instruction].filter(Boolean);
    inherited.push({
      stableKey:card.key,sceneTask:scene,name:card.name,category:card.category,description:card.description,
      icon:card.icon||'',sortOrder:card.sortOrder??0,chatGuide:spec.question,
      prompt:[...new Set(rules)].join('\n\n'),modelId,offerCharacter:layout.offerActor,productMinimum:layout.productMinimum,actorMax:layout.actorMax,
    });
  }
  return inherited;
}
