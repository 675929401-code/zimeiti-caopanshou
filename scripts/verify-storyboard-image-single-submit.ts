import { STORYBOARD_WORKSPACE_HEADER, STORYBOARD_WORKSPACE_SURFACE } from '../src/lib/storyboard-workspace-access';
import assert from 'node:assert/strict';
import { planShot, storyboardCastIssue, continuityPrompt, sourceStillCurrent } from '../src/lib/storyboard-smart-continuity';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { webcrypto } from 'node:crypto';
import { buildClientRequestFingerprint } from '../src/lib/browser-client-attempt';
import { resolveStoryboardExecutionMode } from '../src/lib/storyboard-chain-contract';
import { activeStoryboardVisualAssetRefs } from '../src/lib/storyboard-visual-asset-binding';
import { storyboardProductionImageFingerprint } from '../src/lib/storyboard-continuous-production';
import { storyboardImageFailurePresentation } from '../src/lib/storyboard-image-failure-presentation';
import { isUnavailableCompletedStoryboardImage } from '../src/lib/storyboard-image-result-state';
import { GeneratedImageReferenceSchema } from '../src/lib/generated-image-reference';
import {isOwnedStoryboardBoard,rememberStoryboardBoardBlob,type StoryboardBoardBlob} from '../src/lib/storyboard-board-export';
import {refreshStoryboardVisualAssetReferences} from '../src/lib/storyboard-visual-asset-submission';
const source=readFileSync('src/components/storyboard-workbench.tsx','utf8'),tree=ts.createSourceFile('main.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let expression='';function visit(n:ts.Node){if(ts.isVariableDeclaration(n)&&n.name.getText(tree)==='generateImage'&&n.initializer&&ts.isCallExpression(n.initializer))expression=n.initializer.arguments[0].getText(tree);ts.forEachChild(n,visit);}visit(tree);assert.ok(expression);assert.doesNotMatch(expression,/generationAttempts|for \(let attempt/);
// Execute the component's current guards and request identity helpers alongside its callback.
const helperNames = new Set(['pendingShotImageNotice', 'clearResolvedShotNotice', 'effectiveImageRatio', 'supportedImageRatios', 'storyboardImageSubmissionInput', 'batchSettings', 'batchCardInput',
 'assertBatchAuthorization', 'assertBatchSnapshotCurrent', 'isCompletedInlineImageReceipt', 'imageAttemptNeedsResolution',
 'storyboardImageFingerprintPayload', 'stableImageRequestDigest']);
const callbackNames = new Set(['ensureInitialReferencesAdopted', 'verifyPlannedDirectorReferences']);
const helperDeclarations: string[] = [];
function collectHelpers(n: ts.Node) {
 if (ts.isFunctionDeclaration(n) && n.name && helperNames.has(n.name.text)) { helperDeclarations.push(n.getText(tree)); helperNames.delete(n.name.text); }
 if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && callbackNames.has(n.name.text) && n.initializer && ts.isCallExpression(n.initializer)) {
  helperDeclarations.push('const '+n.name.text+' = '+n.initializer.arguments[0].getText(tree)+';'); callbackNames.delete(n.name.text);
 }
 ts.forEachChild(n, collectHelpers);
}
collectHelpers(tree); assert.equal(helperNames.size, 0); assert.equal(callbackNames.size, 0);
const helperCode = ts.transpileModule('const WORKBENCH_RATIOS = ["16:9", "9:16", "1:1"];\n'+helperDeclarations.join('\n'), {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
class RetryableImageFileError extends Error {}
async function scenario(mode:'success'|'decode-failure'|'network-unknown'|'inline-success'){
 const model={id:'fixture-flare-not-the-legacy-public-id',name:'GPT-2.5 Flare FIXTURE'},urls=['https://fixture.invalid/person.png','https://fixture.invalid/pet.png'];
 const assets=['character','pet'].map((role,i)=>({id:'asset_'+i,role,name:role,source:{kind:'generated-image-history',assetId:'owned-'+i}}));
 const originalCard={id:'shot',order:1,imagePrompt:'四格故事板：人物与柯基连续动作，完整16:9图。',videoPrompt:'',narration:'',imageStatus:'idle',videoStatus:'idle',referenceImageUrls:[],visualAssetRefs:[]};
 const runRef={current:{id:'project-flare',ratio:'16:9',videoDuration:10,imageResolution:'2K',imageModelId:model.id,visualAssetPlan:{mode:'selected',assets},cards:[originalCard] as Array<typeof originalCard & {imageClientRequestId?:string;imageRetryBlocked?:boolean}>}};
 const posts:Array<Record<string,unknown>>=[],notices:string[]=[];const originalBoardBlobsRef={current:new Map<string,StoryboardBoardBlob>()};const nativeBlob=new Blob([new Uint8Array([137,80,78,71,13,10,26,10])],{type:"image/png"});let decodes=0,statusReads=0,saves=0;
 const referenceLimit = source.match(/const MAX_REFERENCES = (\d+);/u);
 assert.ok(referenceLimit, 'Missing reference capacity in workbench');
 const globals={MAX_REFERENCES:Number(referenceLimit[1]),planShot,storyboardCastIssue,continuityPrompt,sourceStillCurrent,STORYBOARD_WORKSPACE_HEADER,STORYBOARD_WORKSPACE_SURFACE,resolveStoryboardExecutionMode,activeStoryboardVisualAssetRefs,storyboardProductionImageFingerprint,storyboardImageFailurePresentation,isUnavailableCompletedStoryboardImage,crypto:webcrypto,TextEncoder,imageDownloadOwnerRef:{current:'fixture-user\0fixture'},imageSubmissionOperationsRef:{current:new Map()},initialReferenceBlockedRef:{current:new Set()},visibleReferenceChoicesRef:{current:null},referenceDisplayMode:'reference',originalBoardBlobsRef,rememberStoryboardBoardBlob,userId:"fixture-user",resolveGeneratedImageClientDelivery:async()=>({url:"blob:http://127.0.0.1:5000/native-inline",blob:nativeBlob,revoke:()=>{throw Error("Valid current inline image must remain alive");}}),boardExportLocksRef:{current:new Set()},isOwnedStoryboardBoard,hasValidatedImage:()=>false,restoreOwnedBoard:async()=>{throw Error("Fresh generation must not recover unrelated owned files");},Error,Date,URL,AbortSignal,RetryableImageFileError,contextReadyRef:{current:true},navigationRef:{current:false},view:'workbench',scopeMountedRef:{current:true},visualAssetMutationRef:{current:false},runRef,imageSubmissionsRef:{current:new Set()},token:'fixture',setNotice:(v:string)=>notices.push(v),batchAuthorizationRef:{current:null},isActiveVideoStatus:()=>false,inferStoryboardNarration:()=>'',validateStoryboardNarrationCapacity:()=>({ok:true}),imageModels:[model],storyboardImageModelSelectionIssue:()=>'',getImageModelCapabilities:()=>({maxReferenceImages:3,maxCharacterReferences:2,supportsReferenceInput:true}),refreshStoryboardVisualAssetReferences,resolveVisualAssetUrls:async()=>assets.map((a,i)=>({assetId:a.source.assetId,previewUrl:urls[i]})),patchCard:(id:string,patch:Record<string,unknown>)=>{runRef.current={...runRef.current,cards:runRef.current.cards.map(c=>c.id===id?{...c,...patch}:c)};},storyboardImageModelName:()=>model.name,storyboardImagePrice:()=>0.5,effectiveImageResolution:()=> '2K',window:{confirm:()=>{throw Error('Generation must submit directly without a confirmation dialog');}},buildClientRequestFingerprint,resolveBrowserClientAttempt:()=>{throw Error('Legacy opaque-ID path must not be used for new Flare');},archiveRunSnapshot:()=>{},createStoryboardPersistenceSnapshot:(v:unknown)=>v,setRun:()=>{},saveStoryboardProject:async()=>{saves++;return true;},submittedRunIdsRef:{current:new Set()},fetch:async(url:string,init:{body:string})=>{assert.equal(url,'/api/image/generate');posts.push(JSON.parse(init.body));if(mode==='network-unknown')throw Error('fixture transport lost');return{ok:true,json:async()=>({images:[{url:'https://fixture.invalid/complete-board.png',deliveryMode:mode==='inline-success'?'inline_ephemeral':'provider_url',recordId:'c'.repeat(64)}]})};},storyboardInlineReceiptFields:()=>null,providerMediaUrl:(v:string)=>v,browserImageReady:async()=>{decodes++;if(mode==='decode-failure')throw new RetryableImageFileError('fixture decoded image unavailable');return{width:1600,height:900};},imageDimensionsMatchAspectRatio:()=>true,ephemeralImageUrlsRef:{current:new Set()},GeneratedImageReferenceSchema,inspectStoryboardImageAttempt:async()=>{statusReads++;return{state:'processing',canRecover:false};},clearBrowserClientAttempt:()=>{throw Error('Unknown request must keep original identity');}};
 const context=vm.createContext(globals);vm.runInContext(helperCode,context);const fn=vm.runInContext(ts.transpileModule('('+expression+')',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);await fn('shot');assert.equal(posts.length,1,JSON.stringify(notices));assert.equal(posts[0].modelId,model.id);assert.equal(posts[0].prompt,originalCard.imagePrompt);assert.deepEqual(posts[0].referenceImageUrls,urls);assert.equal(posts[0].noRetry,true);assert.equal(posts[0].strictSingleSubmit,true);assert.equal(posts[0].resumeDeliveryOnly,false);assert.equal(posts[0].referenceUsage,'character-identity');assert.ok(posts[0].clientTraceId&&posts[0].clientIdempotencyKey);assert.equal(saves,1);if(mode==='inline-success'){const entry=originalBoardBlobsRef.current.get('blob:http://127.0.0.1:5000/native-inline');assert.equal(entry?.blob,nativeBlob);assert.equal(entry?.owner,'fixture-user\0fixture');assert.equal(entry?.cardId,'shot');assert.equal(entry?.recordId,'c'.repeat(64));assert.equal(decodes,1);assert.equal(statusReads,0);}else if(mode==='success'){assert.equal(decodes,1);assert.equal(statusReads,0);}else{assert.equal(statusReads,1);assert.ok(runRef.current.cards[0].imageClientRequestId);assert.equal(runRef.current.cards[0].imageRetryBlocked,true);}return{mode,posts:posts.length,statusReads,automaticResubmits:0};
}
async function main(){
 const context=vm.createContext({});
 vm.runInContext(helperCode,context);
 for(const retry of [false,true]){
   const first=context.pendingShotImageNotice(1,retry);
   const other=context.pendingShotImageNotice(2,retry);
   assert.equal(context.clearResolvedShotNotice(first,1),'');
   assert.equal(context.clearResolvedShotNotice(other,1),other);
   assert.equal(context.clearResolvedShotNotice('分段1视频处理中',1),'分段1视频处理中');
 }
 const results=[];for(const mode of ['success','decode-failure','network-unknown','inline-success'] as const)results.push(await scenario(mode));console.log(JSON.stringify({passed:results.length,failed:0,scope:'Actual generateImage callback and POST payload; nonlegacy Flare + two references; all I/O mocked',results,realProviderRequests:0,databaseWrites:0}));}
void main().catch(e=>{console.error(e);process.exitCode=1;});
