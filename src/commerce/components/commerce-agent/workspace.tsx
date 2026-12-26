'use client';
import { toApisStandardNativeSize } from "@/lib/toapis-image-contract";
import {useVideoPreflight} from './video-preflight';
import {isMemberChatSkill} from '@/commerce/shared/member-chat-skills';
import factStyles from './product-fact-review.module.css';
import {outputLengthIssue,visualRequestIssue} from '../../shared/creation-brief';
import {creationDispatchIssue,creationIntake,detectCreationGoal,firstVideoSettings,fullFrameRatio,needsFullFrame,referenceVideoSettings,selectCreationGoal,stripCreationCommand,targetLength} from '../../shared/creation-routing';
import {CreationRouteBar,originalFrame,useReferenceRoute} from './creation-route';
import {factCurrent,factSnapshot,moveFactSheet,scanFacts,directorNeedsFactSource,directorTextNeedsReview,type FactSheet} from '@/commerce/shared/product-facts';
import {ProductFactReview} from './product-fact-review';
import {assertDistinctImages,beginCreation,chatCheckpoint,projectCreation,materialRecord,readCreationTask,replyRecords,reviseCreation,type CreationTask} from './creation-task';
import {VIDEO_SOUND_REFERENCE,FACTS_ONLY,assertChatReferenceUse,chatOutputMode} from '@/commerce/shared/chat-materials';
import {isMemberConversationId,memberChatPath} from '@/commerce/shared/member-conversation';
import {workspaceInputs} from '@/commerce/shared/transient-workspace';
import {isPlainDirectorNote,matchingEditorDraft,sameDirectorNote} from './script-history';
import {EditEntry,keepEditBrief} from './edit-brief';
import {ImageEditorIcon} from './image-editor-icons';
import type {ApplyRegion} from './image-result';
import {regionInstruction,regionMaterials} from './image-region-input';
import {RailNavigationPanel} from './rail-navigation-panel';
import {ImageRailMenu} from './image-rail-menu';
import {imageRailSkillFromPath} from './image-rail-menu-data';
import {ImagePromptLine} from './image-prompt-line';
import {audioOnlyReferenceIssue,directVideoPrompt,isDirectProductImage} from '../../shared/direct-video-brief';
import {videoConstraints} from '../../shared/product-direction';
import {useProductFrame} from './use-product-frame';

import {ReferenceProjectEntry} from './reference-project-entry';

import {PromptAssist} from './prompt-assist';
import {DiscoveryGallery} from './discovery-gallery';
import {AssetPicker,type PickedAsset} from './asset-picker';
import {ImageReferenceControls} from './image-reference-controls';
import {imageEditorReferences,orderImageEditorMaterials,restoreImageEditorDocument,imageLegacyFilenameMentions,assignSingleImageSlot,assignOpenImageSlots} from './image-reference-editor';
import {createImageReferenceDocument,reconcileImageReferenceDocument,editImageReferenceDocument,applyImageReferenceTextEdit,completeImageReferenceUpload,validateImageReferenceDocument,type ImageReferenceDocument} from '../../shared/image-reference-mentions';
import {duplicateImage,imageDigest,selectionError,type SelectionLimits} from './material-selection';
import {keepDirectorSelection,orderDirectorSelection} from './director-picker-selection';
import {recoverMaterials as recoverWorkspaceMaterials,type MaterialReference} from './material-recovery';
import {ReferenceRepairPanel} from './reference-repair-panel';
import {missingReferenceIndexes,replaceMissingReferences,type Replacements} from './reference-repair';
import {ReferenceRecoveryState,type RecoveryAttempt,type RecoveryKind} from './reference-recovery-state';
import {DETAIL_QUALITY_OPTIONS,isDetailImageQuality,supportsWorkspaceQuality,type DetailImageQuality} from '../../shared/detail-image-quality';
import {getImageInputContract,validateImageInput} from '../../image-input-contract';
import {WorkspaceIdentity} from './workspace-identity';
import {workspaceOwnerKey} from './workspace-storage';
import {UserPromptLibrary,type UserPromptCapture} from './user-prompt-library';
import type {UserPrompt} from '../../server/user-prompts';
import {MediaTools} from './media-tools';
import {HotVideoRemixStudio} from './hot-video-remix-studio';
import {VoiceSynthesisStudio} from './voice-synthesis-studio';
import {videoPickerProfile,videoFamilyIcons,imageModelIcon} from '../../shared/video-picker-catalog';
import {availableModelId,videoModelCatalogUrl} from './model-selection';
import {matchingAssistApplication} from './assist-application';
import type {AssistApplication} from '../../server/prompt-assist-schema';
import {DIRECTOR_SCRIPT_DEFAULT,directorDurationLimits,restoreDirectorDuration} from '../../shared/director-parameters';
import {DIRECTOR_MEDIA_LIMITS,DIRECTOR_REFERENCE_LIMIT,matchingDirectorApplication,type DirectorApplication,type DirectorPage,type DirectorMessage} from '../../server/director-conversation-schema';

import { startTransition, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { listMaterials as listOwnedMaterials, saveMaterial as saveOwnedMaterial, type StoredMaterial } from './material-store';
import { Video, Image as ImageIcon, ArrowLeft, Plus, ArrowUp, ChevronDown, ChevronRight, X, Scissors, Sparkles, Eraser, Captions, SlidersHorizontal, Upload, Download, Save, Search, Heart, Play, Check, FileText, ShoppingBag, Megaphone, Clock, RotateCcw, Shirt, Package, Music, Mic, ScanText, Eye, Pencil } from 'lucide-react';
import {CommerceRouteContext} from './commerce-route-link';
import {IntentRouteLink} from '@/components/intent-route-link';
import { useRouter } from 'next/navigation';
import { markSecondaryPageReturn } from '@/lib/marketplace-navigation';
import {estimateCashHint} from './commerce-wallet';
import {RailAvatar, RailLogin, RailMore, RailWallet, useMemberCashBalance, useRailAccount} from './rail-account';
import { DIRECTOR_GROUPS, VIDEO_SLOTS, SCENARIOS, IMAGE_SKILLS, DETAIL_PANELS, HOME_QUICK_TOOLS, type CommerceTab, type MaterialSlot, type CommerceSkill } from './catalog';
import { useHomeCatalog } from './use-home-catalog';
import {CheckoutRecovery} from './checkout-recovery';
import {useRuntime,TaskPreview,TaskQueue,ChatPanel,api,type UIJob,type UIAsset} from './runtime-ui';
import './workspace.css';
import './delivery.css';
import './alignment.css';
import './image-visible-alignment.css';
import './workbench-nav-align.css';
import {MemberAssets} from '@/features/commerce-studio/member-assets';
import {StudioLibrary} from '@/features/commerce-studio/asset-library';
import {RemixChoiceDialog,StudioHome} from '@/features/commerce-studio/home';
import {homeTransferPlan} from '@/features/commerce-studio/home-transfer';
import {homeSessionKey,parseHomeDraft,saveHomeDraft} from '@/features/commerce-studio/home-recovery';
import {StudioScenes} from '@/features/commerce-studio/scenes';
import {directoryCategory} from '@/commerce/shared/card-directory';
import type {DirectorNavCard} from './director-nav';
type StudioDirector=(typeof DIRECTORS)[number]&DirectorNavCard&import('../../shared/director-openings').DirectorWelcomeFields;
import {referenceNames,referenceProblem,remapReferenceText,resolveAppliedPositions,videoReferencePlan} from '@/commerce/shared/director-reference-names';
import {ScriptEditor} from './script-editor';
import {DirectorReferenceLine,putReference} from './director-reference-line';
import {videoSoundSummary} from './video-sound-summary';
import {directorInputRequirement,directorReferenceLayout} from '@/commerce/shared/director-reference-layout';
import {directorScenes,isDirectorScene,sceneCharacterSlot} from '@/commerce/shared/director-scenarios';
import {CharacterCreate} from '@/features/commerce-studio/character-create';
import {depthRoute,linkedReferencePath,linkedSource,returnMedia,type RemixHandoff,type RemixSession,type RemixSource} from '../../shared/remix-handoff';
import {activeWorkflow,creativeProductRequirement,packDraft,projectPackInputs,type PackContext,type PackKey} from '@/features/commerce-studio/creative-workflows';
import {directorCardPath,resolveDirectorRoute,videoDraftRoute,studioVideoMenu} from '@/features/commerce-studio/scene-storyboards';
import {SceneStoryboard} from '@/features/commerce-studio/reversal';
import {SkillDirectory} from '@/features/commerce-studio/skill-directory';
import {marketPath,marketTab,resolveMarketEntry} from '@/features/commerce-studio/skill-market-navigation';
import {builtinSkills,commerceSkills,expertCatalog,type MemberSkill,type SkillLibrary} from '@/features/commerce-studio/member-skills';
import type {OpenCreativeSkill} from './creative-skill';
import {AgentPreferencePanel} from '@/features/commerce-studio/agent-preference-panel';
import {defaultAgentPreferences,preferenceBrief,type AgentPreferences,type MediaPreferences,type PreferenceMedia} from '@/features/commerce-studio/agent-preferences';
import {RoleDirectory} from '@/features/commerce-studio/directories';
import {GroupBuyEditor} from '@/features/commerce-studio/group-buy-editor';
import {groupBuyScene,groupBuyDirectorDraft,type StoreProject,type StudioVersion} from '@/features/commerce-studio/group-buy';
import {canResumeMedia,leavesMediaVisit,leavesDirectorRecovery,sameSavedReferences} from '@/features/commerce-studio/media-visit';
import {sceneKeys,imageKeys,groupKeys,scenarioPath,imagePath,videoPath,referenceRemixPath} from '@/features/commerce-studio/routes';
import '@/features/commerce-studio/studio.css';
import './creation-composer.css';
import {CaseComposer} from './case-composer';
import {applicationVideoSlots,directorEntrySeconds,directorThreadFor,isVideoEditorMode,resumeDirectorText,videoEditorRoute,videoRouteState,type VideoEditorMode} from '../../shared/video-director-mode';
import {DirectorHistory} from './director-history';
import {DirectorRecent} from './director-recent';
import {VersionChecker} from '@/components/version-checker';
import {ScriptContent} from './script-content';
import {DirectorMore,DirectorAttachments} from './director-editor-tools';
import {VideoStoryStart} from './video-story-start';
import {RailHomeIcon,RailAgentIcon,RailVideoIcon,RailImageIcon,RailCanvasIcon,RailFolderIcon} from './rail-icons';
import {AnchoredPanel,CreationPicker,MediaSettings,ModelPopover,DirectorPanel,ImageExample,DIRECTORS,PUBLIC_UI,observedImage,slotFromObserved} from './reference-ui';
import {
  commerceVideoSupportsAudioToggle,
  commerceVideoNativeDurationOptions,
  COMMERCE_VIDEO_MAX_TOTAL_DURATION,
  resolveCommerceVideoDurationPlan,
  videoSegmentSummary,
} from '../../shared/video-generation-capabilities';

import type {CanvasRemix,CanvasVideoSettings} from './canvas-live';
const CommerceCanvas = dynamic(() => import('./canvas-live').then(module => module.CommerceCanvas), { ssr: false, loading: () => <div className="ca-empty" role="status">正在加载画布…</div> });
const DetailSetStudio = dynamic(() => import('./detail-set-studio').then(module => module.DetailSetStudio), { ssr: false, loading: () => <div className="ca-empty" role="status">正在加载商详工作台…</div> });
const DepthVideoCloneStudio = dynamic(() => import('./depth-video-clone-studio').then(module => module.DepthVideoCloneStudio), { ssr: false, loading: () => <div className="ca-empty" role="status">正在加载深度复刻…</div> });
type Model = { id: string; memberPrice?:string; memberResolutionOptions?:string[]; memberChannelIds?:string[]; agentPreferenceRank?:number; selectionId?: string; displayName: string; publicPrice: number; memberBilling?:import('../../shared/video-picker-catalog').MemberVideoBilling; capabilities: Record<string, unknown>; verified?: boolean; generationReady?: boolean; readinessMessage?: string; configurationSelectable?: boolean; selectionAvailable?: boolean; selectionCompatible?: boolean; selectionIncompatibleReasons?: string[]; modeCompatible?: boolean; modeIncompatibleReasons?: string[]; curatedProfileId?: string; curatedStatus?: string; tier?: number; tierLabel?: string };
type ModelKind = 'image' | 'video' | 'agent';
type VideoPromptUsage={characters:number;limit:number;condensed:boolean};
type EditorEstimate={key:string;revision:string;modelId:string;price?:number;usage?:VideoPromptUsage;issue?:string};
type ModelCatalogState = { pausedVideoIds?:string[];defaultModelId?:string;routeVersion?:number;releaseVersion?:number;settingsOptions?:{resolutionOptions:string[];aspectRatios?:string[];nativeDurations?:number[];supportsGenerateAudioToggle?:boolean}; configurationReady: boolean; userSelectable: boolean; error: string };
type Material = { partnerId?:string; sha256?:string; serverId?: string; id: string; name: string; url: string; type: string; size: number; slot: string; blob?: Blob };

// Preview URLs can be revoked and CSP disallows fetch(blob:). Keep the original
// bytes for uploads, including drafts recovered from the current owner's store.
function localMaterialFile(item: Material): File {
  const blob = item.blob;
  if (!blob || blob.size !== item.size || !blob.size) throw Error('素材已失效，请重新选择 '+item.name);
  return blob instanceof File && blob.name===item.name && blob.type===item.type
    ? blob : new File([blob],item.name,{type:item.type});
}
type Product = { name: string; audience: string; sellingPoints: string; specifications: string; language: string };
type Draft = { imageHistoryId?:string; creation?:CreationTask; id: string; number?: number; title: string; kind: 'image' | 'video' | 'agent'; prompt: string; skillId: string; createdAt: number; modelId: string; aspectRatio: string; resolution: string; format: string; imageQuality?: DetailImageQuality; duration: number; materials: Array<{ id: string; name: string; type: string; slot: string;serverId?:string }>; imageReferenceDocument?:ImageReferenceDocument; scriptSourceJobId?:string; assistApplication?:AssistApplication; directorApplication?:DirectorApplication; helperConversationId?:string; helperMode?:boolean; helperPrompt?:string; scriptLanguage?:string; scriptDuration?:number; generateAudio?:boolean; director?: string; agent?: { scenarioId: string; product: Product; panels: string[]; confirmed: boolean } };
const MENU = [{ key: 'home', name: '首页', Icon: RailHomeIcon }, { key: 'agent', name: 'Agent', Icon: RailAgentIcon }, { key: 'video', name: 'AI 视频', Icon: RailVideoIcon }, { key: 'image', name: 'AI图片', Icon: RailImageIcon }, { key: 'canvas', name: '画布', Icon: RailCanvasIcon }, { key: 'assets', name: '资产', Icon: RailFolderIcon }] as const;
type SpeechRecognitionLike = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null };
const accepts = (slot: MaterialSlot) => slot.kinds.map(kind => kind === 'image' ? 'image/png,image/jpeg,image/webp' : kind === 'video' ? 'video/mp4,video/webm,video/quicktime' : 'audio/*').join(',');
const fileKind = (type: string) => type.startsWith('image/') ? 'image' : type.startsWith('video/') ? 'video' : type.startsWith('audio/') ? 'audio' : '';
const emptyCatalogState=():ModelCatalogState=>({configurationReady:false,userSelectable:false,error:''});
const canConfigureModel=(item:Model)=>item.configurationSelectable??item.selectionAvailable??true;
const modelSelectionId=(item:Model)=>item.selectionId||item.id;
const chooseAnotherModel='这个模型暂时无法使用，请选择其他模型。';
function memberCreationError(error:unknown){
  if(!(error instanceof Error))return '未能提交，请重试。';
  if(/尚未发布用于此功能|没有可报价的模型|COMMERCE_CONFIG_|真实 canary|配置哈希/u.test(error.message))return chooseAnotherModel;
  return error.message;
}
function configuredModelId(items:Model[],current?:string,preferred?:string,preferReady=false){
  const selectable=items.filter(canConfigureModel);
  const compatible=selectable.filter(item=>item.modeCompatible!==false&&item.selectionCompatible!==false);
  const recommended=compatible.find(item=>modelSelectionId(item)===preferred||item.id===preferred);
  const ready=preferReady&&(recommended?.generationReady===true?recommended:compatible.find(item=>item.generationReady===true));
  const selected=selectable.find(item=>modelSelectionId(item)===current||item.id===current)
    ||ready||recommended||compatible[0]||selectable[0];
  return selected?modelSelectionId(selected):'';
}
function VideoTriggerIcon({name}:{name?:string}) {
  const profile=name?videoPickerProfile(name):undefined;
  return profile?<img className="ca-video-trigger-brand" src={videoFamilyIcons[profile.family]} alt=""/>:<Sparkles size={18}/>;
}
function pickerModels(items:Model[],kind?:ModelKind){return items.map(item=>{const max=Number(item.capabilities.maxReferenceImages??0),supportsReferences=item.capabilities.supportsImageInput===true||item.capabilities.supportsReferenceInput===true;const configurationHint=kind==='image'?(supportsReferences?max>0?`最多 ${max} 张参考图`:'支持参考图':'仅文字生图，不支持参考图'):undefined;const incompatibleReasons=[...new Set([...(item.modeIncompatibleReasons||[]),...(item.selectionIncompatibleReasons||[])].filter(Boolean))];return {...item,id:modelSelectionId(item),configurationHint,modeCompatible:item.modeCompatible!==false&&item.selectionCompatible!==false,modeIncompatibleReasons:incompatibleReasons,capabilities:{...item.capabilities,available:canConfigureModel(item)}};});}
const prettyDate = (at: number) => new Date(at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const COMMERCE_BASE_PATH='/commerce';
const skillCreationIntro='请帮我创建一个创作技能。先询问我想解决的任务、要提供的素材，以及最终需要交付什么，再把确认的步骤写成一份可以保存和复用的创作指令。';

function commerceInternalPath(path:string){
  const url=new URL(path,'http://commerce.local');
  const pathname=url.pathname===COMMERCE_BASE_PATH?'/':url.pathname.startsWith(COMMERCE_BASE_PATH+'/')?url.pathname.slice(COMMERCE_BASE_PATH.length):url.pathname;
  return memberChatPath(pathname,url.searchParams)??pathname+url.search;
}
function commerceBrowserPath(path:string){
  const url=new URL(commerceInternalPath(path),'http://commerce.local');
  return (url.pathname==='/'?COMMERCE_BASE_PATH:COMMERCE_BASE_PATH+url.pathname)+url.search;
}

export function CommerceWorkspace() {
  return <WorkspaceIdentity>{ownerKey=><CommerceBody key={ownerKey} ownerKey={ownerKey}/>}</WorkspaceIdentity>;
}

function CommerceBody({ ownerKey }: { ownerKey: string }) {
  const router = useRouter();
  const recoverMaterials=(refs:MaterialReference[],signal?:AbortSignal)=>recoverWorkspaceMaterials(refs,ownerKey,signal);
  const listMaterials=()=>listOwnedMaterials(ownerKey);
  const saveMaterial=(value:StoredMaterial)=>saveOwnedMaterial(value,ownerKey);
  const [tab, setTab] = useState<CommerceTab>('home');
  const roleReturn=useRef(videoPath);
  const [skillView,setSkillView]=useState('');
  const [skillService,setSkillService]=useState('');
  const [agentPrefs,setAgentPrefs]=useState<AgentPreferences>(defaultAgentPreferences);
  const [preferenceIssue,setPreferenceIssue]=useState(false),[preferenceRetry,setPreferenceRetry]=useState(0);
  const [prefsLoaded,setPrefsLoaded]=useState(false),[prefsSaving,setPrefsSaving]=useState(false);
  const preferenceWrite=useRef(false);
  const [agentSkillId,setAgentSkillId]=useState('');
  // Only the rail resumes a selected skill. Explicit removal, another
  // conversation and a new chat still use their own route.
  const railChat=useRef<{owner:string;thread:string;skill:string}|null>(null);
  const agentSkill=builtinSkills.find(skill=>skill.id===agentSkillId);
  const [skillDraft,setSkillDraft]=useState<{id:string;text:string}|null>(null);
  const [requestedDraftId,setRequestedDraftId]=useState('');
  const [extraView,setExtraView]=useState(''),[studioScene,setStudioScene]=useState(''),[studioGroup,setStudioGroup]=useState(''),[studioProjectId,setStudioProjectId]=useState(''),[groupEditorVisit,setGroupEditorVisit]=useState(0),[studioVersionId,setStudioVersionId]=useState('');
  const [homeNav,setHomeNav]=useState(false);
  const groupLeave=useRef<null|(()=>boolean)>(null);
  const [libraryView,setLibraryView]=useState('materials');
  const [studioMode,setStudioMode]=useState('');
  const groupDirectorKey=tab==='video'&&studioScene===groupBuyScene&&studioProjectId&&studioMode==='director'?studioProjectId+'/'+studioVersionId:'';
  const [groupHandoff,setGroupHandoff]=useState({key:'',error:''});
  const groupBuyOpen=tab==='video'&&studioScene===groupBuyScene&&!isVideoEditorMode(studioMode);
  const [directorCards, setDirectorCards] = useState<StudioDirector[]>([]);
  const storyboardOpen=tab==='video'&&studioMode==='storyboard'&&isDirectorScene(studioScene);
  const [directorCatalogIssue,setDirectorCatalogIssue]=useState('');
  const [catalogAttempt,setCatalogAttempt]=useState(0);
  const [prompts, setPromptValues] = useState<Record<string, string>>({ home: '', image: '', video: '', agent: '' });
  const homeDocument=useRef<ImageReferenceDocument>({version:1,text:'',mentions:[]});
  const [homeReady,setHomeReady]=useState(false),[homeLoadError,setHomeLoadError]=useState(''),[homeAttempt,setHomeAttempt]=useState(0);
  const homeSession=useRef('');
  const homeCreationId=useRef('');
  const [creation,setCreation]=useState<Partial<Record<RecoveryKind,CreationTask>>>({});
  const [estimate,setEstimate]=useState<EditorEstimate | null>(null);
  const [transferBusy,setTransferBusy]=useState(false);
  const transferring=useRef(false);
  const [homeSaveFailed,setHomeSaveFailed]=useState(false);
  const homeImages=(items:Material[])=>imageEditorReferences(items.filter(item=>item.type.startsWith('image/')).map(item=>({...item,slot:'reference'})));
  const promptValues=useRef(prompts);promptValues.current=prompts;
  const [imageDocument,setImageDocument]=useState<ImageReferenceDocument>({version:1,text:'',mentions:[]});const imageDocumentRef=useRef(imageDocument);const imageSkillRef=useRef('default');const imageTextarea=useRef<HTMLTextAreaElement>(null);
  const setPrompts=(value:Record<string,string>|((previous:Record<string,string>)=>Record<string,string>))=>{const next=typeof value==='function'?value(promptValues.current):value;if(next.home!==homeDocument.current.text){homeDocument.current=editImageReferenceDocument(homeDocument.current,next.home,homeImages(materialRef.current.home),['reference']);next.home=homeDocument.current.text;}if(next.image!==imageDocumentRef.current.text){const doc=editImageReferenceDocument(imageDocumentRef.current,next.image,imageEditingReferences(),imageSlotOrder());imageDocumentRef.current=doc;setImageDocument(doc);next.image=doc.text;}promptValues.current=next;setPromptValues(next);};
  const promptKey = tab === 'home' ? 'home' : tab === 'video' ? 'video' : tab === 'agent' ? 'agent' : 'image';
  const prompt = prompts[promptKey];
  const imagePromptLimit=5000;
  const setPrompt = (value: string | ((previous: string) => string)) => setPrompts(current => ({ ...current, [promptKey]: typeof value === 'function' ? value(current[promptKey]) : value }));
  const [homeSkill,setHomeSkill]=useState<MemberSkill|null>(null);
  const [homeMode, setHomeMode] = useState<'agent' | 'image' | 'video'>('agent');
  const railAccount = useRailAccount();
  // 只有后台已打开的试稿可由原管理员手动导入，普通账号忽略旧链接中的编号。
  const canaryJobId = railAccount.user?.role === 'admin' ? requestedDraftId : '';
  const memberCashBalance = useMemberCashBalance(railAccount);
  const [homeImagePicker,setHomeImagePicker]=useState(false);
  const [directorNavCollapsed, setDirectorNavCollapsed] = useState(false);
  const [createRoleMethod,setCreateRoleMethod]=useState<'image'|'camera'|null>(null);
  const [roleLibraryVersion,setRoleLibraryVersion]=useState(0);
  const [pickerCollection, setPickerCollection] = useState<'assets' | 'roles'>('assets');
  const [listening, setListening] = useState(false);
  const voiceRecognition = useRef<SpeechRecognitionLike | null>(null);
  const [skillId, setSkillId] = useState('default');
  const [skillOpen, setSkillOpen] = useState(false);
  useEffect(()=>{
    let alive=true,loading=false,lastRead=0;
    async function refreshCatalog(){
      if(loading)return;
      loading=true;
      try {
        const data=await api<{directors:StudioDirector[]}>('/api/commerce/v1/director-catalog');
        if(!Array.isArray(data.directors))throw Error('编导目录格式无效');
        if(alive){lastRead=Date.now();setDirectorCards(data.directors);setDirectorCatalogIssue(data.directors.length?'':'后台尚未启用编导');}
      } catch {
        if(alive)setDirectorCatalogIssue('编导目录暂时无法更新');
      }finally{loading=false;}
    }
    const onFocus=()=>{if(Date.now()-lastRead>15000)void refreshCatalog();};
    void refreshCatalog();
    window.addEventListener('focus',onFocus);
    return ()=>{alive=false;window.removeEventListener('focus',onFocus);};
  },[catalogAttempt]);
  const [skillSearch, setSkillSearch] = useState('');
  const [directorOpen, setDirectorOpen] = useState(false);
  const [referenceProjectOpen,setReferenceProjectOpen]=useState(false);
  const [assistId,setAssistId]=useState('');
  const [director, setDirector] = useState('default-director');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [modelOpen,setModelOpen]=useState(false);
  const [editorExpanded,setEditorExpanded]=useState(false);
  const [scriptLanguage,setScriptLanguage]=useState('中文');
  const [scriptDuration,setScriptDuration]=useState<number>(DIRECTOR_SCRIPT_DEFAULT);
  const [editorRestored,setEditorRestored]=useState(false);
  const [materialGroups,setMaterialGroups]=useState<Record<CommerceTab,Material[]>>({home:[],image:[],video:[],agent:[],canvas:[],assets:[]});
  const materials=materialGroups[tab];
  const setMaterialsFor=useCallback((kind:CommerceTab,value:Material[]|((previous:Material[])=>Material[]))=>{let next=typeof value==='function'?value(materialRef.current[kind]):value;if(kind==='home'){const revised=reconcileImageReferenceDocument(homeDocument.current,homeImages(next),['reference']);homeDocument.current=revised;if(revised.text!==promptValues.current.home)setPrompts(v=>({...v,home:revised.text}));}if(kind==='image'&&!referenceRecovery.current.get('image')){try{next=orderImageEditorMaterials(next,imageSlotOrder());commitImageDocument(reconcileImageReferenceDocument(imageDocumentRef.current,imageEditorReferences(next),imageSlotOrder()));}catch(error){showNotice((error as Error).message);return;}}const groups={...materialRef.current,[kind]:next};materialRef.current=groups;setMaterialGroups(groups);},[]);
  const setMaterials=(value:Material[]|((previous:Material[])=>Material[]))=>setMaterialsFor(tab,value);
  const materialRef = useRef(materialGroups);materialRef.current=materialGroups;
  const referenceRecovery=useRef(new ReferenceRecoveryState<Draft>());
  const pausedDirectorRead=useRef<Draft|null>(null);
  const [recoveryRevision,setRecoveryRevision]=useState<Partial<Record<RecoveryKind,RecoveryAttempt<Draft>&{missingIndexes?:number[]}>>>({});
  const refreshRecovery=()=>setRecoveryRevision({
    video:referenceRecovery.current.get('video'),image:referenceRecovery.current.get('image'),agent:referenceRecovery.current.get('agent')
  });
  const currentTab=useRef<CommerceTab>('home');
  const [aspectRatios, setAspectRatios] = useState<Record<string,string>>({image:'自适应',video:firstVideoSettings.aspectRatio,agent:'1:1'});
  const [resolutions, setResolutions] = useState<Record<string, string>>({ image: '1K', video: firstVideoSettings.resolution, agent: '1K' });
  const [imageQuality,setImageQuality]=useState<DetailImageQuality>();
  const [format, setFormat] = useState('PNG');
  const [duration, setDuration] = useState(firstVideoSettings.duration);
  const [videoGenerateAudio,setVideoGenerateAudio]=useState(firstVideoSettings.generateAudio);
  const [assistApplication,setAssistApplication]=useState<AssistApplication|null>(null);
  const [historyRevision,setHistoryRevision]=useState(''),[focusTurn,setFocusTurn]=useState('');
  const [turnOrigin,setTurnOrigin]=useState<{id:string;input:DirectorMessage}>();
  const rememberTurn=useCallback((id:string,input:DirectorMessage)=>{
    setTurnOrigin(previous=>previous?.id===id&&previous.input===input?previous:{id,input});
  },[]);
  const [scriptView,setScriptView]=useState<'auto'|'edit'|'preview'>('auto');
  const [directorApplication,setDirectorApplication]=useState<DirectorApplication|null>(null);
  const [assistApplying,setAssistApplying]=useState(false);
  const assistApplyLock=useRef(false);
  const assistRestorePending=useRef(false);
  const [models, setModels] = useState<Record<string, Model[]>>({ image: [], video: [], agent: [] });
  const [modelsLoading, setModelsLoading] = useState<Record<string, boolean>>({ image: true, video: true, agent: true });
  const [catalogRetry, setCatalogRetry] = useState(0);
  function retryCatalog() {
    setModelOpen(false);
    setSettingsOpen(false);
    setCatalogRetry(revision => revision + 1);
  }
  const pendingModelQueries=useRef(new Map<string,ReturnType<Response['json']>>());
  const videoSkuById=useRef(new Map<string,string>());
  const loadedModelQueries=useRef<Partial<Record<ModelKind,{url:string;at:number}>>>({});
  const [modelIds, setModelIds] = useState<Record<string, string>>({});
  const [modelCatalogs,setModelCatalogs]=useState<Record<ModelKind,ModelCatalogState>>({image:emptyCatalogState(),video:emptyCatalogState(),agent:emptyCatalogState()});
  const [previewTab, setPreviewTab] = useState('预览');
  const [showImageExample,setShowImageExample]=useState(true);
  const [queueOpen, setQueueOpen] = useState(true);
  const [drafts, setDrafts] = useState<Draft[]>(() => readDrafts(ownerKey));
  const [selectedDraft, setSelectedDraft] = useState<string>('');
  const [notice, setNotice] = useState('');
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [scenarioId, setScenarioId] = useState('ecommerce');
  const [planConfirmed, setPlanConfirmed] = useState(false);
  const [product, setProduct] = useState({ name: '', audience: '', sellingPoints: '', specifications: '', language: '简体中文' });
  const [panels, setPanels] = useState<string[]>([...DETAIL_PANELS]);
  const [detailTemplate, setDetailTemplate] = useState(0);
  const [assetFilter, setAssetFilter] = useState('全部');
  const [assetSearch, setAssetSearch] = useState('');
  const [library, setLibrary] = useState<Array<StoredMaterial & { url: string }>>([]);
  const libraryRef = useRef<Array<StoredMaterial & { url: string }>>([]);
  const libraryInput = useRef<HTMLInputElement>(null);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => readStringArray(`${ownerKey}:favorites`));

  const [selectedTemplate, setSelectedTemplate] = useState<typeof SCENARIOS[number] | null>(null);
  const [utility, setUtility] = useState('');
  const [minimizedClip,setMinimizedClip]=useState<{asset:string;brief:string;patch:boolean;path:string}|null>(null);
  const [editId,setEditId]=useState('');
  const [editVisit,setEditVisit]=useState(0);
  const incomingUploads=useRef(new WeakMap<Material,string>());
  const [detailOpen,setDetailOpen]=useState(false);
  const detailOpenRef=useRef(false);
  const detailBeforeLeave=useRef<(()=>Promise<boolean>)|null>(null);
  const registerDetailLeave=useCallback((save:(()=>Promise<boolean>)|null)=>{detailBeforeLeave.current=save;},[]);
  const [depthOpen,setDepthOpen]=useState(false);
  const [depthSessionId,setDepthSessionId]=useState('');
  const [hotRemixOpen,setHotRemixOpen]=useState(false);
  const [voiceOpen,setVoiceOpen]=useState(false);
  const depthOpenRef=useRef(false);
  const depthBeforeLeave=useRef<(()=>Promise<boolean>)|null>(null);
  const registerDepthLeave=useCallback((save:(()=>Promise<boolean>)|null)=>{depthBeforeLeave.current=save;},[]);
  const navigationSequence=useRef(0);
  const workspacePath=useRef(COMMERCE_BASE_PATH);
  const nativeEntry=useRef('');
  const [utilityAssetId,setUtilityAssetId]=useState('');
  const [utilityRange, setUtilityRange] = useState({ start: 0, end: 10 });
  const materialInput = useRef<HTMLInputElement>(null);
  const [pickerSlot,setPickerSlot]=useState<MaterialSlot|null>(null);
  useEffect(() => { if (!pickerSlot) setPickerCollection('assets'); }, [pickerSlot]);
  const inputSlot = useRef<MaterialSlot>({ id: 'reference', label: '参考素材', min: 0, max: 9, kinds: ['image', 'video', 'audio'] });
  const [mentionOpen, setMentionOpen] = useState(false);
  const dismissMentionRequest=useCallback(()=>setMentionOpen(false),[]);
  const homeCatalog = useHomeCatalog();
  const imageSkills = homeCatalog.imageSkills;
  const scenarios = homeCatalog.scenarios;
  const canonicalImageSkill = IMAGE_SKILLS.find(item => item.id === skillId) || IMAGE_SKILLS[0];
  const selectedSkill = imageSkills.find(item => item.id === skillId) || canonicalImageSkill;
  const scenario = scenarios.find(item => item.id === scenarioId) || scenarios[2] || SCENARIOS[2];
  const storedScene=director.startsWith('brief:')?director.slice(6):'';
  const sceneTask=isDirectorScene(storedScene)?storedScene:undefined;
  const sceneCard=sceneTask?DIRECTORS.find(d=>d.key===directorScenes[sceneTask].cardKey):undefined;
  const workflow=activeWorkflow(director,directorCards);
  const activeDirector=workflow?.card||directorCards.find(d=>d.key===(sceneTask?'default-director':director))||(!sceneTask?directorCards.find(d=>d.name===director):undefined);
  const directorSpec=activeDirector||DIRECTORS.find(d=>d.default)!;
  const referenceLayout=directorReferenceLayout(directorSpec,sceneTask);
  const {product:productSlot, productMinimum, actor:actorSlot, nativeActor, offerActor, actorMax}=referenceLayout;
  const directorSlots=actorSlot&&!nativeActor ? directorSpec.slots.flatMap(slot => slot===actorSlot
    ? [slot,{...slot,key:sceneCharacterSlot,label:'角色',min:0,max:actorMax,kinds:['image'],cover:sceneCard?.slots.find(v=>v.label==='角色')?.cover||slot.cover}]
    : [slot]) : directorSpec.slots;
  // Direct editor and director sessions can name the same person slot differently.
  // Keep the visible lane, @ menu, capacity check and outgoing role in agreement.
  const directorSeat=(slot:string)=>actorSlot&&(slot==='character'||slot===sceneCharacterSlot)
    ?nativeActor?.key||sceneCharacterSlot:slot;
  const productPictures=materials.filter(item=>item.slot===productSlot?.key&&item.type.startsWith('image/')).length;
  const workflowProduct=creativeProductRequirement(workflow?.flow,productMinimum,productPictures);
  const directorRequirement=workflowProduct.issue||directorInputRequirement(referenceLayout,productPictures,materials.length);
  const videoTags=tab==='video'?referenceNames(materials,nativeActor?.key):[];
  const imageSpec=observedImage(canonicalImageSkill.name);
  const imagePickerSkills=useMemo(()=>{
    const usePublishedOrder=imageSkills.some(skill=>skill.displayOverrides?.sortOrder);
    return imageSkills.filter(skill=>skill.id!=='default'&&!skill.canvasOnly).map((skill,index)=>{
      const reference=observedImage(IMAGE_SKILLS.find(item=>item.id===skill.id)?.name||skill.name);
      return {
        id:skill.id,name:skill.name,description:skill.displayOverrides?.description?skill.description:reference?.description||skill.description,
        category:skill.displayOverrides?.category?skill.category:reference?.category||skill.category,
        icon:skill.cardIcon||reference?.icon,recommended:reference?.recommended,order:usePublishedOrder?index:reference?.order,
      };
    });
  },[imageSkills]);
  const mediaKind = tab === 'video' ? 'video' : tab === 'agent' ? 'agent' : 'image';
  const aspectRatio=aspectRatios[mediaKind];
  const setAspectRatio=(value:string)=>setAspectRatios(current=>({...current,[mediaKind]:value}));
  const resolution = resolutions[mediaKind];
  const setResolution = (value: string) => setResolutions(current => ({ ...current, [mediaKind]: value }));
  const model = models[mediaKind].find(item => modelSelectionId(item) === modelIds[mediaKind] || item.id === modelIds[mediaKind]);
  const qualityCaps=model?.capabilities||{};
  const effectiveImageQuality=supportsWorkspaceQuality(qualityCaps,imageQuality)?imageQuality:supportsWorkspaceQuality(qualityCaps,qualityCaps.detailDefaultQuality)?qualityCaps.detailDefaultQuality:undefined;
  const imageQualityLabel=DETAIL_QUALITY_OPTIONS.find(o=>o.value===effectiveImageQuality)?.label;
  // 应用或退出编导后仍按场景槽位展示（对齐对标站）；素材状态保持 reference/sound 以维持脚本绑定校验。
  const directorSceneActive=Boolean(sceneCard||!directorSpec.default);
  const directorMaterialSlots:MaterialSlot[]=directorSlots.map(slot=>({id:slot.key,label:slot.label,min:slot.min,max:slot.max,kinds:slot.kinds as MaterialSlot['kinds']}));
  const slots:MaterialSlot[] = tab === 'video' ? model?.capabilities.showLastFrame ? [{id:'first-frame',label:'首帧图片',min:1,max:1,kinds:['image']},{id:'last-frame',label:'尾帧图片',min:1,max:1,kinds:['image']}] : directorSceneActive ? directorMaterialSlots : [VIDEO_SLOTS[0],{id:'character',label:'角色',min:0,max:3,kinds:['image']}, ...VIDEO_SLOTS.slice(1)] : selectedSkill.slots;
  const showNotice = useCallback((message: string) => { setNotice(message); if (noticeTimer.current) clearTimeout(noticeTimer.current); noticeTimer.current = setTimeout(() => setNotice(''), 5500); }, []);

  const runtime = useRuntime(showNotice,ownerKey);
  useEffect(()=>{
    const controller=new AbortController();
    async function restoreHome(){
      try{
        let raw=workspaceInputs.get(ownerKey+':studio-home');
        let persisted=false;
        try{
          const key=await homeSessionKey(ownerKey);
          if(controller.signal.aborted)return;
          homeSession.current=key;
          if(!raw){
            raw=sessionStorage.getItem(key)??undefined;
            persisted=Boolean(raw);
          }
        }catch{if(controller.signal.aborted)return;setHomeSaveFailed(true);}
        if(raw){
          let draft:ReturnType<typeof parseHomeDraft>;
          try{draft=parseHomeDraft(raw);}catch{
            showNotice('首页草稿损坏，已打开空白输入框。可重新填写创作要求。');
            setHomeLoadError('');setHomeReady(true);return;
          }
          const result=await recoverMaterials(draft.materials,controller.signal);
          if(controller.signal.aborted){result.materials.filter(m=>m.url.startsWith('blob:')).forEach(m=>URL.revokeObjectURL(m.url));return;}
          homeCreationId.current=draft.creationId||'';
          if(result.missing.length&&!window.confirm('首页草稿有 '+result.missing.length+' 份素材暂时无法读取。放弃这些素材并保留其他内容？取消可保留原稿并重试。')){
            result.materials.filter(m=>m.url.startsWith('blob:')).forEach(m=>URL.revokeObjectURL(m.url));
            throw Error('原稿仍保留，请重新读取缺失素材。');
          }
          homeDocument.current=draft.document;
          setMaterialsFor('home',result.materials);
          setPrompts(v=>({...v,home:homeDocument.current.text}));
          if(draft.skill&&typeof draft.skill.id==='string'&&typeof draft.skill.name==='string')setHomeSkill(draft.skill);
          if(['agent','video','image'].includes(draft.mode))setHomeMode(draft.mode);
          if(result.missing.length)showNotice('以下素材需重新选择：'+result.missing.join('、'));
          else if(persisted&&currentTab.current==='home')showNotice('已恢复此标签页的创作草稿，请核对内容后继续。');
        }
        setHomeLoadError('');setHomeReady(true);
      }catch(error){if(!controller.signal.aborted)setHomeLoadError((error as Error).message);}
    }
    void restoreHome();return()=>controller.abort();
  },[ownerKey,homeAttempt]);
  useEffect(()=>{
    if(!homeReady)return;
    const hasInput=!!(homeDocument.current.text.trim()||materialGroups.home.length||homeSkill);
    homeCreationId.current=hasInput?(homeCreationId.current||crypto.randomUUID()):'';
    const draft={creationId:homeCreationId.current||undefined,mode:homeMode,skill:homeSkill,document:homeDocument.current,materials:materialGroups.home.map(({id,serverId,slot,name,type})=>({id,serverId,slot,name,type}))};
    workspaceInputs.set(ownerKey+':studio-home',JSON.stringify(draft));
    try{saveHomeDraft(homeSession.current,draft);setHomeSaveFailed(!homeSession.current);}
    catch{setHomeSaveFailed(true);}
  },[homeReady,homeMode,homeSkill,prompts.home,materialGroups.home,ownerKey]);
  const [selectedJobId,setSelectedJobId]=useState('editing');
  const resumeImageJob=useRef('');
  const [pinnedNav,setPinnedNav]=useState('');
  const [conversationId,setConversationId]=useState('');
  const currentConversation=useRef('');
  const chatKey=ownerKey+':agent-editor-state';
  const [helperConversationId,setHelperConversationId]=useState('');
  const [helperMode,setHelperMode]=useState(false);
  const [helperPrompt,setHelperPrompt]=useState('');const [scriptSourceJobId,setScriptSourceJobId]=useState('');
  const directorReferenceLimits:SelectionLimits|undefined=helperMode&&tab==='video'?{total:DIRECTOR_REFERENCE_LIMIT,byKind:DIRECTOR_MEDIA_LIMITS}:undefined;
  const genericVideoReferenceLimits:SelectionLimits={total:15,byKind:{image:12,video:12,audio:3}};
  const videoReferenceLimits:SelectionLimits|undefined=tab==='video'?(directorReferenceLimits||genericVideoReferenceLimits):undefined;
  const videoMaterialSnapshot=useRef<Draft['materials']>([]);
  const currentAssistApplication=matchingAssistApplication(assistApplication,prompts.video,tab==='video'?materials:videoMaterialSnapshot.current,{aspectRatio:aspectRatios.video,resolution:resolutions.video,duration,generateAudio:videoGenerateAudio});
  const videoEditorRefs=tab==='video'?materials:videoMaterialSnapshot.current;
  const projectedRefs=helperMode&&directorApplication&&directorApplication.conversationId===helperConversationId
    ?applicationVideoSlots(videoEditorRefs,directorApplication,nativeActor?.key):videoEditorRefs;
  const currentDirectorApplication=matchingDirectorApplication(directorApplication,prompts.video,projectedRefs,{aspectRatio:aspectRatios.video,resolution:resolutions.video,duration,generateAudio:videoGenerateAudio});
  const boundVideoApplication=currentAssistApplication||currentDirectorApplication;
  const standalone=!helperMode&&!boundVideoApplication&&!scriptSourceJobId;
  const promptMuted=standalone&&videoConstraints(prompts.video).silent;
  const outputAudio=videoGenerateAudio&&!promptMuted;
  // The director produces a bound script, whose audio setting must be honored.
  const requireVideoAudioToggle=!outputAudio||Boolean(boundVideoApplication)||helperMode;
  const publishedSpec:NonNullable<import('./director-conversation').DirectorPanelProps['directorSpec']>=directorSpec;
  const scriptRange=directorDurationLimits(publishedSpec.inputFields?.find(field=>field.id==='scriptDuration')?.validation);
  const authoredSeconds=Math.min(scriptRange.max,Math.max(scriptRange.min,scriptDuration));
  const [settledSeconds,setSettledSeconds]=useState(authoredSeconds);
  useEffect(()=>{
    if(!helperMode||authoredSeconds===settledSeconds)return;
    const timer=setTimeout(()=>setSettledSeconds(authoredSeconds),280);
    return ()=>clearTimeout(timer);
  },[helperMode,authoredSeconds,settledSeconds]);
  const videoCapabilities=models.video.find(value=>modelSelectionId(value)===modelIds.video||value.id===modelIds.video)?.capabilities;
  const videoAudioToggleSupported=Boolean(videoCapabilities&&commerceVideoSupportsAudioToggle(videoCapabilities));
  const products=materialGroups.video.filter(isDirectProductImage);
  const composition=useProductFrame(tab==='video'&&standalone&&!prompts.video.trim()&&products.length===1?products[0]:undefined);
  const directInput={prompt:prompts.video,duration,generateAudio:outputAudio,references:materialGroups.video,frame:composition.frame};
  const directPrompt=standalone?directVideoPrompt(directInput):prompts.video;
  const soundPromptIssue=standalone?audioOnlyReferenceIssue(directPrompt,materialGroups.video):'';
  const selectedVideoImageCount=materialGroups.video.filter(item=>item.type.startsWith('image/')).length;
  const selectedVideoAudioCount=materialGroups.video.filter(item=>item.type.startsWith('audio/')).length;
  const selectedVideoSourceCount=materialGroups.video.filter(item=>item.type.startsWith('video/')).length;
  const videoQuery=videoModelCatalogUrl({referenceImages:selectedVideoImageCount,sourceVideos:selectedVideoSourceCount,referenceAudios:selectedVideoAudioCount,duration:helperMode?settledSeconds:duration,aspectRatio:aspectRatios.video,resolution:resolutions.video,requireAudioToggle:requireVideoAudioToggle,firstFrame:materialGroups.video.some(r=>r.slot==='first-frame'),lastFrame:materialGroups.video.some(r=>r.slot==='last-frame')});
  const videoRecovering=Boolean(recoveryRevision.video);
  const imageRecovering=Boolean(recoveryRevision.image);
  const videoQueryCurrent=editorRestored&&!videoRecovering&&loadedModelQueries.current.video?.url===videoQuery&&!modelCatalogs.video.error;
  let videoDurationPlan:ReturnType<typeof resolveCommerceVideoDurationPlan>|null=null,videoDurationIssue='';
  if(videoCapabilities)try{videoDurationPlan=resolveCommerceVideoDurationPlan(videoCapabilities,duration,{maximum:COMMERCE_VIDEO_MAX_TOTAL_DURATION});}catch(error){videoDurationIssue=error instanceof Error?error.message:'当前模型不支持该视频时长';}
  const directorCatalogPending=helperMode&&!modelCatalogs.video.error&&(!videoQueryCurrent||settledSeconds!==authoredSeconds);
  const directorChoices=helperMode&&!directorCatalogPending&&!modelCatalogs.video.error?models.video.filter(item=>
    item.modeCompatible!==false&&item.selectionCompatible!==false&&item.generationReady===true&&canConfigureModel(item)):[];
  const directorChoice=directorChoices.find(item=>modelSelectionId(item)===modelIds.video||item.id===modelIds.video);
  let directorSegments:number[]|undefined;
  if(directorChoice)try{
    directorSegments=resolveCommerceVideoDurationPlan(directorChoice.capabilities,authoredSeconds,{allowRolling:directorChoice.memberBilling?.unit==='output_second'}).segments;
  }catch{ /* Retain the text-only planning route if no exact duration fits. */ }
  const rollingDurationSupported=Boolean(videoDurationPlan&&!videoDurationPlan.native);
  if(rollingDurationSupported&&(videoCapabilities?.firstFrameInputOnly||videoCapabilities?.requiresLastFrame||
    materialGroups.video.some(item=>item.slot==='first-frame'||item.slot==='last-frame')))
    videoDurationIssue='指定首尾帧无法与自动续接混用，请选择单段时长或使用多图参考模型。';
  const rollingImageReserve=rollingDurationSupported?1:0;
  const videoImageCapabilityIssue=videoCapabilities&&(videoCapabilities.requiresImage&&!selectedVideoImageCount?'当前模型需要参考图片，请先添加图片。':selectedVideoImageCount<Number(videoCapabilities.minReferenceImages??0)||videoCapabilities.requiresLastFrame&&selectedVideoImageCount<2?'当前模型需要完整的首尾帧或更多参考图片。':selectedVideoImageCount+rollingImageReserve>Number(videoCapabilities.maxReferenceImages??1)?rollingImageReserve?'当前图片数量未给滚动生成尾帧预留位置，请减少图片或更换模型。':'当前图片数量超出所选模型能力，请减少图片或更换模型。':'');
  const videoAudioCapabilityIssue=selectedVideoAudioCount&&videoCapabilities&&(!videoCapabilities.supportsAudioInput||selectedVideoAudioCount>Number(videoCapabilities.maxReferenceAudios??0))?'当前模型不支持这些声音参考，请更换支持音频输入的模型或移除声音素材。':'';
  const videoSourceCapabilityIssue=videoCapabilities&&(videoCapabilities.requiresSourceVideo&&!selectedVideoSourceCount?'当前模型需要源视频，请从首页 → 爆款裂变 → 深度复刻上传参考原片。':selectedVideoSourceCount&&(!videoCapabilities.supportsSourceVideoInput||selectedVideoSourceCount>Number(videoCapabilities.maxReferenceVideos??1))?'当前模型不支持这些视频参考，请从首页 → 爆款裂变 → 深度复刻上传原片，或更换支持源视频的模型。':'');
  const videoSelectionIssue=tab==='video'&&!modelsLoading.video&&!model
    ?modelCatalogs.video.pausedVideoIds?.includes(modelIds.video)
      ?'原选模型当前不可用，请重新选择模型或稍后重试。'
      :modelCatalogs.video.error||(videoQueryCurrent?modelCatalogs.video.settingsOptions?.nativeDurations?.length
      ?'当前设置没有匹配的模型，请调整清晰度、画幅、时长或声音。':'没有模型能同时接收这些素材，请调整参考图片、视频或音频。':'正在核对素材与模型。')
    :'';
  const referenceIssue=tab==='video'&&!helperMode&&!videoRecovering&&!boundVideoApplication?referenceProblem(prompts.video,videoTags):'';
  let applicationCapabilityIssue='';
  if(tab==='video'){
    // Previous model limits are stale while the catalogue is matching newly selected materials.
    applicationCapabilityIssue=referenceIssue||videoSelectionIssue||(videoQueryCurrent&&
      (videoImageCapabilityIssue||videoAudioCapabilityIssue||videoSourceCapabilityIssue||videoDurationIssue))||'';
    if(videoQueryCurrent&&!applicationCapabilityIssue&&boundVideoApplication&&videoCapabilities){
      if(videoDurationIssue)applicationCapabilityIssue=`当前模型不支持脚本的 ${duration} 秒时长，请更换模型或重新修改脚本。`;
      else if(Array.isArray(videoCapabilities.aspectRatios)&&videoCapabilities.aspectRatios.length&&!videoCapabilities.aspectRatios.includes(aspectRatios.video))applicationCapabilityIssue='当前模型不支持已应用脚本的画幅，请更换模型或修改设置。';
      else if(Array.isArray(videoCapabilities.resolutionOptions)&&videoCapabilities.resolutionOptions.length&&!videoCapabilities.resolutionOptions.some(value=>String(value).toLowerCase()===resolutions.video.toLowerCase()))applicationCapabilityIssue='当前模型不支持已应用脚本的清晰度，请更换模型或修改设置。';
    }
  }
  // 场景槽位激活时，素材按媒体类型和编导角色落位展示；不改变素材自身 slot（提交与绑定校验仍用原值）。
  const sceneSeat=(item:Material):string=>{
    if(tab!=='video'||model?.capabilities.showLastFrame)return item.slot;
    if(!directorSceneActive)return directSlot(item);
    if(slots.some(slot=>slot.id===item.slot))return item.slot;
    if(item.type.startsWith('audio/'))return slots.find(slot=>slot.kinds.includes('audio'))?.id||item.slot;
    const source=currentDirectorApplication?.sourceReferences[materials.indexOf(item)];
    if(source?.sceneRole==='character'||item.slot==='character'||item.slot===sceneCharacterSlot)return slots.find(slot=>slot.id===sceneCharacterSlot||slot.label==='角色')?.id||item.slot;
    return slots.find(slot=>slot.label!=='角色'&&slot.kinds.includes(fileKind(item.type) as MaterialSlot['kinds'][number]))?.id||item.slot;
  };
  const slotMaterials=(slot:MaterialSlot)=>materials.filter(item=>sceneSeat(item)===slot.id);
  function videoPickerSlot(slot:MaterialSlot):MaterialSlot{
    if(tab!=='video'||!directorSceneActive||!actorSlot||nativeActor||![actorSlot.key,sceneCharacterSlot].includes(slot.id))return slot;
    const sibling=slot.id===sceneCharacterSlot?actorSlot.key:sceneCharacterSlot;
    const used=materials.filter(m=>(helperMode?directorSeat(m.slot):sceneSeat(m))===sibling).length;
    return {...slot,max:Math.max(0,Math.min(slot.max,actorSlot.max-used))};
  }
  // The editor stores transport slots. Count and deduplicate against the
  // visible slot without mutating the original signed reference manifest.
  const pickerMaterials=tab==='video'?materials.map(item=>({...item,slot:helperMode?directorSeat(item.slot):sceneSeat(item)})):materials;
  const selectedImageCount=materialGroups.image.filter(item=>item.type.startsWith('image/')).length;
  const imageQuery=`/api/commerce/models?kind=image&operationId=${encodeURIComponent(`image.${skillId||'default'}`)}&referenceImages=${selectedImageCount}&resolution=${encodeURIComponent(resolutions.image)}`;
  const imageQueryCurrent=editorRestored&&!imageRecovering&&loadedModelQueries.current.image?.url===imageQuery&&!modelCatalogs.image.error;
  const selectedImageModel=models.image.find(item=>modelSelectionId(item)===modelIds.image||item.id===modelIds.image);
  const selectedImageMax=Number(selectedImageModel?.capabilities.maxReferenceImages??0);
  const nativeImageSize=tab==='image'?toApisStandardNativeSize(selectedImageModel?.capabilities.nativeImageContract,resolution,aspectRatio):null;
  const imageModelCapabilityIssue=tab==='image'&&imageQueryCurrent&&!modelsLoading.image?(!selectedImageModel?'请选择一个图片模型。':selectedImageModel.selectionCompatible===false||selectedImageModel.modeCompatible===false?[...(selectedImageModel.selectionIncompatibleReasons||[]),...(selectedImageModel.modeIncompatibleReasons||[])].filter(Boolean).join('；')||'当前模型与参考图数量或图片设置不兼容。':selectedImageCount>0&&selectedImageModel.capabilities.supportsImageInput!==true&&selectedImageModel.capabilities.supportsReferenceInput!==true?'当前模型只支持文字生图；请移除参考图或更换支持参考图的模型。':selectedImageMax>0&&selectedImageCount>selectedImageMax?`当前模型最多支持 ${selectedImageMax} 张参考图，已选择 ${selectedImageCount} 张。`:''):'';
  const imageExecutionIssue=tab==='image'&&imageQueryCurrent&&!!selectedImageModel&&(!modelCatalogs.image.configurationReady||selectedImageModel.generationReady!==true);
  function imageSlotOrder(){return getImageInputContract(imageSkillRef.current).slots.map(slot=>slot.id);}
  function imageEditingReferences(){return imageEditorReferences(referenceRecovery.current.get('image')?.snapshot.materials||materialRef.current.image);}
  function commitImageDocument(document:ImageReferenceDocument){imageDocumentRef.current=document;setImageDocument(document);const next={...promptValues.current,image:document.text};promptValues.current=next;setPromptValues(next);}
  function commitImageEditorEdit(document:ImageReferenceDocument){
    const currentLength=imageDocumentRef.current.text.length;
    if(document.text.length>Math.max(imagePromptLimit,currentLength)){
      showNotice('图片创作要求最多可输入 5000 字');
      return;
    }
    commitImageDocument(document);
  }
  const pasting=useRef(false);
  const [addingFiles,setAddingFiles]=useState(false);
  function pasteImagePrompt(event:React.ClipboardEvent<HTMLTextAreaElement>){
    const files=Array.from(event.clipboardData.files);
    if(files.length){
      event.preventDefault();
      if(tab!=='video'&&tab!=='image'||!slots.length)return;
      const kind=fileKind(files[0].type);
      const slot=kind&&slots.find(s=>s.kinds.includes(kind)&&slotMaterials(s).length<s.max);
      if(!slot){showNotice('没有可用的素材位置，请检查文件类型或移除已选素材。');return;}
      void addFiles(files,tab==='video'?videoPickerSlot(slot):slot);
      return;
    }
    if(tab!=='image')return;
    const text=event.clipboardData.getData('text/plain');
    if(!text)return;
    event.preventDefault();
    const {selectionStart:start,selectionEnd:end}=event.currentTarget;
    const doc=imageDocumentRef.current;
    const remaining=Math.max(imagePromptLimit,doc.text.length)-doc.text.length+(end-start);
    const inserted=text.slice(0,remaining);
    if(!inserted)return;
    try{
      const updated=applyImageReferenceTextEdit(doc,{start,end,text:inserted},imageEditingReferences(),imageSlotOrder());
      commitImageEditorEdit(updated);
    }catch(error){showNotice((error as Error).message);}
  }
  function prepareImageSnapshot(snapshot:Draft){if(snapshot.kind!=='image')return snapshot;const slots=getImageInputContract(snapshot.skillId).slots.map(slot=>slot.id),materials=orderImageEditorMaterials(snapshot.materials,slots),document=restoreImageEditorDocument(snapshot.prompt,snapshot.imageReferenceDocument,materials,slots);return {...snapshot,materials,prompt:document.text,imageReferenceDocument:document};}
  function editorSnapshot(kind:RecoveryKind):Draft{return {id:drafts.some(item=>item.id===selectedDraft&&item.kind===kind)?selectedDraft:crypto.randomUUID(),title:kind==='image'?selectedSkill.name:kind==='video'?'视频创作':'Agent',kind,prompt:prompts[kind],skillId:kind==='image'?skillId:'default',createdAt:Date.now(),modelId:modelIds[kind]||'',...(kind==='image'?{imageReferenceDocument:imageDocumentRef.current,imageQuality}:{}),aspectRatio:aspectRatios[kind]||'1:1',resolution:resolutions[kind]||'1K',format,duration,materials:materialRef.current[kind].map(materialRecord),...(kind==='video'?{director,scriptSourceJobId,assistApplication:assistApplication||undefined,directorApplication:directorApplication||undefined,helperConversationId,helperMode,helperPrompt,scriptLanguage,scriptDuration,generateAudio:videoGenerateAudio}:{}),...(kind==='agent'?{agent:{scenarioId,product:{...product},panels:[...panels],confirmed:planConfirmed}}:{})};}
  function linkedEditor(kind:RecoveryKind):Draft{
    return {...editorSnapshot(kind),creation:creation[kind]};
  }
  // The legacy key tracks the last editor for generic re-entry. A named tool
  // only restores its own draft, never a different tool's prompt or slot IDs.
  function isActiveEditor(key:string){
    return key===ownerKey+':video-editor-state'||key.startsWith(ownerKey+':image-editor-state')||key===chatKey+':current';
  }
  function readEditorRecord(key:string){
    const memory=workspaceInputs.get(key);
    if(memory!==undefined)return memory;
    try{
      // A fresh navigation (including a duplicated tab) starts clean. An accidental
      // reload may resume only the editor in this tab. Saved drafts stay shared.
      if(isActiveEditor(key)){
        const nav=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
        if(key!==chatKey+':current'){
          const kind=key===ownerKey+':video-editor-state'?'video':'image';
          if(!canResumeMedia(kind,commerceInternalPath(window.location.pathname),nav?.type))return null;
        }
        return nav?.type==='reload'?sessionStorage.getItem(key):null;
      }
      return localStorage.getItem(key);
    }catch{return null;}
  }
  function writeEditorRecord(key:string,serialized:string){
    workspaceInputs.set(key,serialized);
    try{(isActiveEditor(key)?sessionStorage:localStorage).setItem(key,serialized);}catch{
      if(isActiveEditor(key))showNotice('暂时无法保存刷新恢复点，请在离开前保存草稿。');
    }
  }
  function imageToolDraft(requested?:string){
    const key=ownerKey+':image-editor-state';
    const last=readEditorRecord(key);
    const prior=last?JSON.parse(last) as Partial<Draft>:undefined;
    const previous=prior?.skillId||'default';
    // Keep pre-upgrade drafts reachable when the first visit is to another tool.
    if(last&&IMAGE_SKILLS.some(v=>v.id===previous&&!v.canvasOnly)&&!readEditorRecord(key+':'+previous)){
      writeEditorRecord(key+':'+previous,last);
    }
    const target=requested||previous;
    if(!IMAGE_SKILLS.some(v=>v.id===target&&!v.canvasOnly))return;
    const raw=readEditorRecord(key+':'+target);
    if(!raw)return;
    const saved=JSON.parse(raw) as Partial<Draft>;
    if((saved.skillId||'default')!==target)throw Error('图片草稿和当前工具不匹配');
    const refs=saved.materials;
    if(!Array.isArray(refs)||refs.length>15||refs.some(ref=>!ref||typeof ref.id!=='string'||typeof ref.name!=='string'||typeof ref.type!=='string'||typeof ref.slot!=='string'||ref.serverId!==undefined&&typeof ref.serverId!=='string'))throw Error('图片草稿中的素材引用格式不正确');
    const snapshot=editorSnapshot('image');
    snapshot.creation=readCreationTask(saved.creation,ownerKey);
    snapshot.skillId=target;
    snapshot.prompt=String(saved.prompt||'');
    snapshot.materials=refs;
    snapshot.imageReferenceDocument=saved.imageReferenceDocument;
    snapshot.imageHistoryId=typeof saved.imageHistoryId==='string'?saved.imageHistoryId:undefined;
    snapshot.modelId=typeof saved.modelId==='string'?saved.modelId:'';
    snapshot.imageQuality=isDetailImageQuality(saved.imageQuality)?saved.imageQuality:undefined;
    snapshot.format=saved.format&&['PNG','JPEG','JPG','WEBP'].includes(saved.format)?saved.format:'PNG';
    if(typeof saved.aspectRatio==='string')snapshot.aspectRatio=saved.aspectRatio;
    if(typeof saved.resolution==='string')snapshot.resolution=saved.resolution;
    return snapshot;
  }
  function persistEditor(snapshot:Draft,pending=false){
    const value=snapshot.kind==='video'?{mode:snapshot.helperMode?'director':'direct',director:snapshot.director||'default-director',prompt:snapshot.helperPrompt||'',language:snapshot.scriptLanguage||'中文',duration:snapshot.scriptDuration||15,conversationId:snapshot.helperConversationId||'',scriptSourceJobId:snapshot.scriptSourceJobId||'',assistApplication:snapshot.assistApplication||null,directorApplication:snapshot.directorApplication||null,videoPrompt:snapshot.prompt,videoMaterials:snapshot.materials,modelId:snapshot.modelId,videoSettings:{aspectRatio:snapshot.aspectRatio,resolution:snapshot.resolution,duration:snapshot.duration,generateAudio:snapshot.generateAudio!==false},pendingRecovery:pending}:snapshot.kind==='image'?{prompt:snapshot.prompt,skillId:snapshot.skillId,aspectRatio:snapshot.aspectRatio,resolution:snapshot.resolution,format:snapshot.format,imageQuality:snapshot.imageQuality,modelId:snapshot.modelId,materials:snapshot.materials,imageReferenceDocument:snapshot.imageReferenceDocument,imageHistoryId:snapshot.imageHistoryId,pendingRecovery:pending}:{...snapshot,modelId:snapshot.modelId};
    const key=ownerKey+':'+snapshot.kind+'-editor-state',serialized=JSON.stringify({...value,creation:snapshot.creation});
    if(snapshot.kind==='agent'){
      const thread=currentConversation.current;
      if(!isMemberConversationId(thread))return;
      writeEditorRecord(chatKey+':current',thread);
      const scopedKey=chatKey+':'+thread;
      if(snapshot.creation||snapshot.prompt||snapshot.materials.length||snapshot.agent?.confirmed||snapshot.agent&&(
        snapshot.agent.scenarioId!=='ecommerce'||Object.entries(snapshot.agent.product).some(([k,v])=>k==='language'?v!=='简体中文':!!v)||
        JSON.stringify(snapshot.agent.panels)!==JSON.stringify(DETAIL_PANELS)))writeEditorRecord(scopedKey,serialized);
      else forgetChatDraft(thread);
      return;
    }
    if(snapshot.kind==='image')writeEditorRecord(key+':'+snapshot.skillId,serialized);
    writeEditorRecord(key,serialized);
  }
  function replaceEditorMaterials(kind:CommerceTab,next:Material[]){const old=materialRef.current[kind];materialRef.current={...materialRef.current,[kind]:next};setMaterialsFor(kind,next);old.filter(value=>value.url.startsWith('blob:')&&!Object.values(materialRef.current).some(group=>group.some(item=>item.url===value.url))).forEach(value=>URL.revokeObjectURL(value.url));}
  function applyEditorSnapshot(snapshot:Draft){
    if(snapshot.kind==='video')setScriptView('auto');
    setCreation(current=>({...current,[snapshot.kind]:snapshot.creation}));
    if(snapshot.kind==='image'){imageSkillRef.current=snapshot.skillId;if(snapshot.imageReferenceDocument)commitImageDocument(snapshot.imageReferenceDocument);}
    setPrompts(current=>({...current,[snapshot.kind]:snapshot.prompt}));setModelIds(current=>({...current,[snapshot.kind]:snapshot.modelId||''}));setAspectRatios(current=>({...current,[snapshot.kind]:snapshot.aspectRatio}));setResolutions(current=>({...current,[snapshot.kind]:snapshot.resolution}));
    if(snapshot.kind==='image'){setImageQuality(snapshot.imageQuality);setSkillId(snapshot.skillId);setFormat(snapshot.format==='JPG'?'JPEG':snapshot.format);}
    if(snapshot.kind==='video'){setDuration(snapshot.duration);setDirector(snapshot.director||'default-director');setAssistApplication(snapshot.assistApplication||null);setDirectorApplication(snapshot.directorApplication||null);setHelperPrompt(snapshot.helperPrompt||'');setScriptLanguage(snapshot.scriptLanguage||'中文');setScriptDuration(restoreDirectorDuration(snapshot.scriptDuration));setVideoGenerateAudio(snapshot.generateAudio!==false);setScriptSourceJobId(snapshot.scriptSourceJobId||'');setHelperMode(snapshot.helperMode===true);setHelperConversationId(snapshot.helperConversationId||crypto.randomUUID());videoMaterialSnapshot.current=snapshot.materials;}
    if(snapshot.kind==='agent'&&snapshot.agent){setScenarioId(snapshot.agent.scenarioId);setProduct(snapshot.agent.product);setPanels(snapshot.agent.panels);setPlanConfirmed(snapshot.agent.confirmed);}
  }
  function completeEditorRecovery(attempt:RecoveryAttempt<Draft>,restored:Material[]){
    if(!referenceRecovery.current.active(attempt)){restored.filter(value=>value.url.startsWith('blob:')).forEach(value=>URL.revokeObjectURL(value.url));return;}
    const snapshot={...attempt.snapshot,materials:restored.map(materialRecord)};
    persistEditor(snapshot);referenceRecovery.current.finish(attempt);replaceEditorMaterials(attempt.kind,restored);if(attempt.kind==='video'){videoMaterialSnapshot.current=snapshot.materials;assistRestorePending.current=false;}refreshRecovery();
  }
  async function resolveEditorRecovery(attempt:RecoveryAttempt<Draft>){
    try{const result=await recoverMaterials(attempt.snapshot.materials,attempt.controller.signal);if(!referenceRecovery.current.active(attempt)){result.materials.filter(value=>value.url.startsWith('blob:')).forEach(value=>URL.revokeObjectURL(value.url));return;}if(result.missing.length){Object.assign(attempt,{missingIndexes:missingReferenceIndexes(attempt.snapshot.materials,result.materials)});result.materials.filter(value=>value.url.startsWith('blob:')).forEach(value=>URL.revokeObjectURL(value.url));const names=result.missing.slice(0,3).map(name=>name.length>26?name.slice(0,23)+'…':name).join('、');throw Error((result.missing.length>3?names+'等 '+result.missing.length+' 个素材':names)+'已移除或暂时无法读取。可重试恢复或补选同类素材。');}completeEditorRecovery(attempt,result.materials);}
    catch(error){if(referenceRecovery.current.fail(attempt,(error as Error).message||'素材读取失败')){refreshRecovery();showNotice('参考素材尚未恢复，请重试或按缺失位置补选。');}}
  }
  async function repairEditorReferences(attempt:RecoveryAttempt<Draft>,missing:number[],picks:Replacements,signal:AbortSignal){
    const {kind}=attempt,navigation=navigationSequence.current,thread=currentConversation.current;
    const current=()=>!signal.aborted&&referenceRecovery.current.get(kind)===attempt&&attempt.status==='failed'&&
      navigationSequence.current===navigation&&currentTab.current===kind&&(kind!=='agent'||thread===currentConversation.current);
    if(!current())return;
    const replacement=()=>replaceMissingReferences(attempt.snapshot.materials,missing,picks,attempt.snapshot.imageReferenceDocument);
    // Verify the full set against the signed-in owner before any draft is changed.
    const verified=await recoverMaterials(replacement().materials,AbortSignal.any([signal,attempt.controller.signal]));
    let installed=false;
    try{
      if(!current())return;
      if(verified.missing.length)throw Error('仍有素材无法读取，请重试恢复，重新核对缺失位置。');
      const base=attempt.snapshot;
      const snapshot=prepareImageSnapshot({...base,...replacement(),materials:verified.materials.map(materialRecord),
        ...(base.agent?{agent:{...base.agent,confirmed:false}}:{})});
      persistEditor(snapshot);
      referenceRecovery.current.cancel(kind);
      if(kind==='video')assistRestorePending.current=false;
      setEstimate(null);setReviewSession(null);setSelectedJobId('editing');
      applyEditorSnapshot(snapshot);replaceEditorMaterials(kind,verified.materials);installed=true;
      refreshRecovery();showNotice('已补齐素材，原有顺序与文案已保留。请核对后再生成。');
    }finally{
      if(!installed)for(const item of verified.materials)if(item.url.startsWith('blob:'))URL.revokeObjectURL(item.url);
    }
  }
  function startEditorRecovery(snapshot:Draft){
    try{snapshot=prepareImageSnapshot({...snapshot,creation:readCreationTask(snapshot.creation,ownerKey)});const attempt=referenceRecovery.current.begin(snapshot,value=>persistEditor(value,true));if(snapshot.kind==='video')assistRestorePending.current=true;applyEditorSnapshot(snapshot);replaceEditorMaterials(snapshot.kind,[]);refreshRecovery();if(snapshot.materials.length)void resolveEditorRecovery(attempt);else completeEditorRecovery(attempt,[]);return true;}
    catch(error){showNotice('恢复内容未能保存：'+(error as Error).message);return false;}
  }
  function retryEditorRecovery(kind:RecoveryKind){const attempt=referenceRecovery.current.get(kind);if(!attempt||attempt.status==='loading')return;try{const next=referenceRecovery.current.begin(attempt.snapshot,value=>persistEditor(value,true));refreshRecovery();void resolveEditorRecovery(next);}catch(error){showNotice('重试内容未能保存：'+(error as Error).message);}}
  function discardEditorRecovery(kind:RecoveryKind){const attempt=referenceRecovery.current.get(kind);if(!attempt)return;try{const snapshot={...attempt.snapshot,materials:[],...(kind==='video'?{assistApplication:undefined,directorApplication:undefined,scriptSourceJobId:''}:{})};persistEditor(snapshot);referenceRecovery.current.cancel(kind);replaceEditorMaterials(kind,[]);if(kind==='video'){videoMaterialSnapshot.current=[];assistRestorePending.current=false;setAssistApplication(null);setDirectorApplication(null);setScriptSourceJobId('');}refreshRecovery();showNotice('已舍弃待恢复素材，创作要求与参数保留。');}catch(error){showNotice('舍弃操作未能保存：'+(error as Error).message);}}
  function blockPendingReferences(kind:CommerceTab=tab){if(!['image','video','agent'].includes(kind)||!referenceRecovery.current.get(kind as RecoveryKind))return false;showNotice('参考素材尚未恢复，请先重试、补选缺失素材或新建创作。');return true;}
  function newEditor(){const kind=mediaKind as RecoveryKind;if(kind==='video'){keepUnsentTurn();setFocusTurn('');setHistoryRevision('');setScriptView('auto');}const snapshot={...editorSnapshot(kind),creation:undefined,prompt:'',materials:[],...(kind==='image'?{imageReferenceDocument:createImageReferenceDocument('',[],imageSlotOrder())}:{}),scriptSourceJobId:'',assistApplication:undefined,directorApplication:undefined,helperPrompt:'',helperConversationId:crypto.randomUUID()};if(!startEditorRecovery(snapshot))return;setReviewSession(null);setSelectedDraft('');setSelectedJobId('editing');setPreviewTab('预览');setShowImageExample(true);}
  useEffect(()=>{if(editorRestored&&tab==='video'&&!assistRestorePending.current&&!assistApplying&&directorApplication&&!currentDirectorApplication){setDirectorApplication(null);setScriptSourceJobId('');showNotice('创作内容已修改，已解除原编导脚本版本绑定。');}},[editorRestored,tab,assistApplying,directorApplication,currentDirectorApplication,showNotice]);
  useEffect(()=>{if(editorRestored&&tab==='video'&&!assistRestorePending.current&&!assistApplying&&assistApplication&&!currentAssistApplication){setAssistApplication(null);setScriptSourceJobId('');showNotice('创作要求、素材或参数已修改，已解除原脚本版本绑定。');}},[editorRestored,tab,assistApplying,assistApplication,currentAssistApplication,showNotice]);
  async function applyAssistScript(text:string,jobId:string,application?:AssistApplication){
    if(assistApplyLock.current)return;
    const navigation=navigationSequence.current;
    assistApplyLock.current=true;setAssistApplying(true);try{
      if(application){const {materials:restored,missing}=await recoverMaterials(application.references.map(ref=>({id:crypto.randomUUID(),serverId:ref.id,slot:ref.slot,name:ref.id,type:''})));
        if(missing.length)throw Error('脚本引用素材不可用，请在向导中重新核对：'+missing.join('、'));
        // The remix route is rendered over the home tab. Bind references to the target editor.
        if(navigation!==navigationSequence.current)return;
        if(!matchingAssistApplication(application,text,restored,application.videoSettings))
          throw Error('脚本与恢复的参考素材不一致，请重新选择脚本。');
        referenceRecovery.current.cancel('video');
        assistRestorePending.current=false;
        refreshRecovery();
        replaceEditorMaterials('video',restored);
        videoMaterialSnapshot.current=restored;
        setAspectRatios(current=>({...current,video:application.videoSettings.aspectRatio}));setResolutions(current=>({...current,video:application.videoSettings.resolution}));setDuration(application.videoSettings.duration);setVideoGenerateAudio(application.videoSettings.generateAudio);
      }
      setPrompts(current=>({...current,video:text}));setScriptSourceJobId(jobId);setAssistApplication(application||null);setDirectorApplication(null);setHelperMode(false);setAssistId('');if(referenceProjectOpen)void navigate('video');setSelectedJobId('editing');setPreviewTab('预览');void runtime.refresh();
    }catch(error){showNotice((error as Error).message);}finally{assistApplyLock.current=false;setAssistApplying(false);}
  }
  async function importCanaryDraft() {
    if(!canaryJobId||assistApplyLock.current||!editorRestored||blockPendingReferences('video'))return;
    if((prompts.video.trim()||materials.length)&&!window.confirm('用所选脚本及其参考素材替换当前视频编辑内容？'))return;
    const sequence=navigationSequence.current;
    assistApplyLock.current=true;
    setAssistApplying(true);
    try {
      const response=await fetch('/api/admin/commerce/cards/canary?view=video-draft&jobId='+encodeURIComponent(canaryJobId),{
        headers:{Authorization:'Bearer '+(localStorage.getItem('auth_token')||'')},cache:'no-store'
      });
      const data=await response.json();
      if(!response.ok)throw Error(typeof data.error==='string'?data.error:'请在带货管理页验证身份后再应用稿件');
      const draft=data.draft as {jobId:string;script:string;duration:number;generateAudio:boolean;materials:MaterialReference[]};
      if(draft.jobId!==canaryJobId)throw Error('原单与所选稿件不一致');
      const result=await recoverMaterials(draft.materials);
      if(sequence!==navigationSequence.current||currentTab.current!=='video')return;
      if(result.missing.length)throw Error('原单的参考素材不可用，请重新核对');
      clearMaterials();
      setMaterials(result.materials);
      videoMaterialSnapshot.current=result.materials;
      setPrompts(previous=>({...previous,video:draft.script}));
      setDuration(draft.duration);
      setVideoGenerateAudio(draft.generateAudio);
      setAssistApplication(null);
      setDirectorApplication(null);
      setScriptSourceJobId(draft.jobId);
      setHelperMode(false);
      setSelectedJobId('editing');
      setPreviewTab('预览');
      showNotice('脚本及参考素材已导入，请核对模型和报价。');
    } catch(error){showNotice((error as Error).message);}
    finally{assistApplyLock.current=false;setAssistApplying(false);}
  }
  async function applyDirectorScript(application:DirectorApplication){
    if(assistApplyLock.current)return;assistApplyLock.current=true;setAssistApplying(true);try{
      const {materials:restored,missing}=await recoverMaterials(application.references.map((ref,index)=>{const source=application.sourceReferences[index];return {id:source?.id===ref.id?(source.instanceId||source.id):crypto.randomUUID(),serverId:ref.id,partnerId:source?.id===ref.id?source.partnerId:undefined,slot:ref.slot,name:ref.id,type:''};}));
      if(missing.length)throw Error('编导素材不可用，请先核对原会话：'+missing.join('、'));
      setScriptView('auto');clearMaterials();setMaterials(restored);videoMaterialSnapshot.current=restored;setPrompts(current=>({...current,video:application.script}));setScriptSourceJobId(application.jobId);setFocusTurn(application.jobId);setDirectorApplication(application);setAssistApplication(null);setHelperConversationId(application.conversationId);
      setAspectRatios(current=>({...current,video:application.videoSettings.aspectRatio}));setResolutions(current=>({...current,video:application.videoSettings.resolution}));setDuration(application.videoSettings.duration);setVideoGenerateAudio(application.videoSettings.generateAudio);setHelperMode(false);reflectVideoMode('direct');setSelectedJobId('editing');setPreviewTab('预览');void runtime.refresh();
    }catch(error){showNotice((error as Error).message);}finally{assistApplyLock.current=false;setAssistApplying(false);}
  }
  useEffect(()=>{
    const coordinator=new ReferenceRecoveryState<Draft>();referenceRecovery.current=coordinator;
    // Chat drafts are restored by their thread route, never into an unrelated conversation.
    for(const kind of ['image','video'] as const)try{
      if(kind==='image'){
        let routeSkill;
        try{routeSkill=imageRailSkillFromPath(commerceInternalPath(window.location.pathname+window.location.search));}catch{/* applyWorkspacePath reports invalid links. */}
        const imageDraft=imageToolDraft(routeSkill?.localId);
        if(imageDraft&&startEditorRecovery(imageDraft)&&imageDraft.imageHistoryId&&
           canResumeMedia('image',commerceInternalPath(window.location.pathname),(performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined)?.type)){
          resumeImageJob.current=imageDraft.imageHistoryId;
        }
        continue;
      }
      const saved=JSON.parse(readEditorRecord(ownerKey+':'+kind+'-editor-state')||'null');if(!saved)continue;
      const snapshot=editorSnapshot(kind),refs=kind==='video'?saved.videoMaterials:saved.materials;
      const maxSavedReferences=kind==='video'&&saved.mode==='director'?DIRECTOR_REFERENCE_LIMIT:15;
      if(!Array.isArray(refs)||refs.length>maxSavedReferences||refs.some(ref=>!ref||typeof ref.id!=='string'||typeof ref.name!=='string'||typeof ref.type!=='string'||typeof ref.slot!=='string'||ref.serverId!==undefined&&typeof ref.serverId!=='string'))throw Error('草稿中的素材引用格式不正确，请保留原草稿后重新选择');
      snapshot.creation=readCreationTask(saved.creation,ownerKey);
      snapshot.materials=refs;snapshot.prompt=String(kind==='video'?saved.videoPrompt||'':saved.prompt||'');snapshot.modelId=typeof saved.modelId==='string'?saved.modelId:'';
      if(kind==='video'){const settings=saved.videoSettings||{};snapshot.aspectRatio=typeof settings.aspectRatio==='string'?settings.aspectRatio:snapshot.aspectRatio;snapshot.resolution=typeof settings.resolution==='string'?settings.resolution:snapshot.resolution;snapshot.duration=Number.isFinite(settings.duration)?settings.duration:snapshot.duration;snapshot.generateAudio=settings.generateAudio!==false;snapshot.director=String(saved.director||'default-director');const entry=new URL(window.location.href);
        const routeState=videoRouteState(entry.searchParams);
        const openDirect=entry.pathname.endsWith(videoPath)&&routeState.direct;
        snapshot.helperMode=!openDirect&&saved.mode==='director';
        if(openDirect&&routeState.resetDirector&&!saved.directorApplication&&!saved.assistApplication){
          snapshot.director='default-director';
          snapshot.materials=snapshot.materials.map(m=>({...m,slot:directSlot(m)}));
        }snapshot.helperPrompt=String(saved.prompt||'');snapshot.scriptLanguage=String(saved.language||'中文');snapshot.scriptDuration=Number(saved.duration)||15;snapshot.helperConversationId=directorThreadFor(String(saved.director||'default-director'),snapshot.director,String(saved.conversationId||''));snapshot.scriptSourceJobId=String(saved.scriptSourceJobId||'');snapshot.assistApplication=saved.assistApplication||undefined;snapshot.directorApplication=saved.directorApplication||undefined;}
      startEditorRecovery(snapshot);
    }catch(error){showNotice('编辑草稿恢复失败：'+(error as Error).message);}
    setEditorRestored(true);setImageEditorRestored(true);return()=>coordinator.dispose();
  },[ownerKey]);
  useEffect(()=>{if(!editorRestored)return;const snapshot=linkedEditor('video'),pending=referenceRecovery.current.get('video');if(pending){snapshot.materials=pending.snapshot.materials;referenceRecovery.current.update('video',snapshot);}videoMaterialSnapshot.current=snapshot.materials;try{persistEditor(snapshot,!!pending);}catch{showNotice('视频草稿暂时无法自动保存，请检查浏览器存储空间。');}},[materialGroups.video,tab,aspectRatios.video,resolutions.video,duration,videoGenerateAudio,assistApplication,directorApplication,prompts.video,scriptSourceJobId,editorRestored,helperMode,director,helperPrompt,scriptLanguage,scriptDuration,helperConversationId,modelIds.video,ownerKey,showNotice]);
  const [imageEditorRestored,setImageEditorRestored]=useState(false);
  useEffect(()=>{if(!imageEditorRestored)return;const snapshot=linkedEditor('image'),pending=referenceRecovery.current.get('image');
    if(tab!=='image')return;
    if(pending)snapshot.imageHistoryId=pending.snapshot.imageHistoryId;
    else if(selectedJobId!=='editing'&&selectedJobId!=='latest')snapshot.imageHistoryId=selectedJobId;
    if(pending){snapshot.materials=pending.snapshot.materials;referenceRecovery.current.update('image',snapshot);}try{persistEditor(snapshot,!!pending);}catch{showNotice('图片草稿暂时无法自动保存，请检查浏览器存储空间。');}},[imageEditorRestored,tab,selectedJobId,prompts.image,imageDocument,imageQuality,skillId,aspectRatios.image,resolutions.image,format,materialGroups.image,modelIds.image,ownerKey,showNotice]);
  // Cross-tool or library references arrive with an unknown slot: seat them into open
  // slots in display order so the manual assignment row only appears for true overflow.
  useEffect(()=>{
    if(tab!=='image'||!imageEditorRestored||referenceRecovery.current.get('image'))return;
    const current=materialRef.current.image,next=assignOpenImageSlots(current,getImageInputContract(skillId).slots);
    if(next!==current)setMaterialsFor('image',next);
  },[tab,skillId,materialGroups.image,imageEditorRestored,setMaterialsFor]);
  useEffect(()=>{if(!editorRestored||tab!=='agent'||!conversationId||conversationId!==currentConversation.current)return;const snapshot=linkedEditor('agent'),pending=referenceRecovery.current.get('agent');if(pending){snapshot.materials=pending.snapshot.materials;referenceRecovery.current.update('agent',snapshot);}try{persistEditor(snapshot,!!pending);}catch{showNotice('Agent 草稿暂时无法自动保存，请检查浏览器存储空间。');}},[editorRestored,tab,conversationId,prompts.agent,materialGroups.agent,modelIds.agent,scenarioId,product,panels,planConfirmed,ownerKey,showNotice]);
  function directSlot(item:{type:string;slot:string}){
    if(['first-frame','last-frame','character'].includes(item.slot))return item.slot;
    if(item.slot===sceneCharacterSlot||directorSlots.find(s=>s.key===item.slot)?.label==='角色')return 'character';
    return item.type.startsWith('audio/')?'sound':'reference';
  }
  // Only a deliberate new input from outside the editor can supersede a
  // background restore. Editing an existing draft still requires its assets.
  function supersedeRestore(kind:RecoveryKind){
    if(!referenceRecovery.current.get(kind))return;
    referenceRecovery.current.cancel(kind);
    if(kind==='video')assistRestorePending.current=false;
    refreshRecovery();
  }
  function freshVideoInput(text:string,items:Material[]){
    pausedDirectorRead.current=null;
    setCreation(current=>({...current,video:undefined}));
    supersedeRestore('video');
    setAssistApplication(null);setDirectorApplication(null);setScriptSourceJobId('');
    setDirector('default-director');setHelperMode(false);setHelperPrompt('');
    setSelectedJobId('editing');setSelectedDraft('');setPreviewTab('预览');
    setHelperConversationId(crypto.randomUUID());
    workspaceInputs.delete(ownerKey+':home-director-brief');
    replaceEditorMaterials('video',items.map(item=>({...item,slot:directSlot(item)})));
    setPrompts(current=>({...current,video:text}));
  }
  function reflectVideoMode(mode:VideoEditorMode){
    if(tab!=='video'||groupBuyOpen||storyboardOpen||utility||depthOpen||detailOpen)return;
    const url=videoEditorRoute(window.location.pathname+window.location.search+window.location.hash,mode);
    // A group-buy handoff already loaded into the editor must not import the project again on return.
    const needsProject=mode==='director'&&studioScene===groupBuyScene&&studioProjectId&&groupHandoff.key!==studioProjectId+'/'+studioVersionId;
    if(studioScene)appliedRouteScene.current=needsProject?'':[studioScene,studioProjectId,mode,studioVersionId].join('|');
    workspacePath.current=url.split('#')[0];
    window.history.replaceState(window.history.state,'',url);
    setStudioMode(mode);
    setModelOpen(false);setSettingsOpen(false);setDirectorOpen(false);setMentionOpen(false);setScriptView('auto');
    setReviewSession(null);
  }
  function openVideoDirector(){
    if(blockPendingReferences('video')||assistApplying||!editorRestored)return;
    if(!activeDirector){showNotice('请先选择可用的编导');return;}
    if(materials.some(item=>item.type.startsWith('video/'))&&!directorSpec.slots.some(s=>s.kinds.includes('video'))){
      showNotice('这位编导不接收原片，请移除视频素材或切换到支持原片的编导');return;
    }
    // A mode toggle only changes the visible editor. Keep both drafts separate.
    const seconds=directorEntrySeconds(duration,scriptDuration,!!boundVideoApplication,scriptRange);
    if(!boundVideoApplication&&seconds!==duration)showNotice(`这位编导支持 ${scriptRange.min}–${scriptRange.max} 秒，已按 ${seconds} 秒打开。`);
    setScriptDuration(seconds);
    chooseDirector(director);
    reflectVideoMode('director');
  }

  const openedTurn=turnOrigin?.id===helperConversationId&&(!focusTurn||focusTurn===turnOrigin.input.jobId)?turnOrigin.input:undefined;
  const originalLabels=openedTurn?referenceNames(openedTurn.references):[];
  const sameTurnSettings=helperMode&&!!openedTurn&&!helperPrompt.trim()
    &&scriptLanguage===openedTurn.settings.spokenLanguage
    &&scriptDuration===restoreDirectorDuration(openedTurn.settings.durationSeconds)
    &&videoGenerateAudio===openedTurn.settings.generateAudio;
  // An unmodified history item is already durable. Missing files still block
  // applying/sending, but do not trap the user on this card or create a copy.
  const restoringVideo=recoveryRevision.video?.snapshot;
  const readOnlyRecovery=!!(sameTurnSettings&&openedTurn&&restoringVideo&&
    restoringVideo.helperConversationId===helperConversationId&&restoringVideo.helperMode&&
    restoringVideo.director===director&&!prompts.video.trim()&&!boundVideoApplication&&
    sameSavedReferences(restoringVideo.materials,openedTurn.references));
  const showingOriginalTurn=sameTurnSettings&&!!openedTurn
    &&materials.length===openedTurn.references.length
    &&materials.every((item,index)=>{
      const original=openedTurn.references[index];
      return (original.instanceId?item.id===original.instanceId:(item.serverId||item.id)===original.id)
        &&videoTags[index]===originalLabels[index];
    });
  // Archive unsent edits on an explicit switch. Completed turns are already in
  // server history and must not be remounted on the next visit to the card.
  function keepUnsentTurn(){
    if(studioProjectId||!helperConversationId||savedEditorDraft||tab!=='video'||referenceRecovery.current.get('video'))return;
    if(!helperMode&&(boundVideoApplication||(!prompt.trim()&&!materialRef.current.video.length)))return;
    if(helperMode&&(showingOriginalTurn||!helperPrompt.trim()&&!materialRef.current.video.length&&!openedTurn))return;
    const draft:Draft={...linkedEditor('video'),id:crypto.randomUUID(),title:workflow?.flow.name||sceneCard?.name||directorSpec.name};
    void updateDrafts(list=>{
      if(list.some(item=>sameDirectorNote(item,draft)))return list;
      draft.number=Math.max(0,...list.filter(item=>item.kind==='video').map(item=>item.number||0))+1;
      return [draft,...list].slice(0,80);
    });
  }
  function resumeDirectorConversation(page:DirectorPage,turn='') {
    const key=page.settings.skillKey,scene=page.settings.sceneTask;
    const spec=directorCards.find(d=>d.key===key);
    if(!spec||reviewSession||studioProjectId||(!readOnlyRecovery&&blockPendingReferences('video'))||assistApplying)return false;
    if(page.workflowKey&&(scene||activeWorkflow(page.workflowKey,directorCards)?.card.key!==key))return false;
    const selection=scene?'brief:'+scene:page.workflowKey||key;
    const targetLayout=directorReferenceLayout(spec,scene);
    if(!turn&&helperPrompt.trim())return false;
    const last=[...page.messages].reverse().find(row=>row.role==='user'&&(!turn||row.jobId===turn));
    if(!last)return false;
    const refs=(last?.references||[]).map((ref,index)=>({
      id:ref.instanceId||ref.id,serverId:ref.id,partnerId:ref.partnerId,slot:ref.sceneRole==='character'?(targetLayout.nativeActor?.key||sceneCharacterSlot):ref.slot,
      name:ref.name||'参考素材 '+(index+1),type:ref.type||''
    }));
    const next:Draft={...linkedEditor('video'),creation:undefined,helperConversationId:page.id,
      helperMode:true,helperPrompt:'',prompt:'',director:selection,materials:refs,scriptLanguage:last.settings.spokenLanguage,
      scriptDuration:restoreDirectorDuration(last.settings.durationSeconds),generateAudio:last.settings.generateAudio,
      scriptSourceJobId:'',assistApplication:undefined,directorApplication:undefined};
    keepUnsentTurn();
    if(!startEditorRecovery(next))return false;
    rememberTurn(page.id,last);
    setHistoryRevision('');setFocusTurn(turn);setScriptView('auto');
    const route=videoDraftRoute(selection,true);
    appliedRouteScene.current=route.scene+'||'+route.mode+'|';
    if(currentTab.current!=='video'||!helperMode||selection!==director)void navigatePath(route.path);
    setSelectedDraft('');setSelectedJobId('editing');setDirectorOpen(false);setPreviewTab('预览');
    return true;
  }
  function chooseDirector(key:string,chat=true){if(blockPendingReferences('video'))return;const brief=key.startsWith('brief:')?key.slice(6):'';const entry=activeWorkflow(key,directorCards);const spec=entry?.card||directorCards.find(d=>d.key===(isDirectorScene(brief)?'default-director':key))||(!isDirectorScene(brief)?directorCards.find(d=>d.name===key):undefined);if(!spec){showNotice('此编导在当前后台目录中不可用，请重新选择');return;}setSelectedJobId('editing');setPreviewTab('预览');const selection=entry?.flow.key||(isDirectorScene(brief)?key:spec.key);const carried=workspaceInputs.get(ownerKey+':home-director-brief');if(carried!=null)workspaceInputs.delete(ownerKey+':home-director-brief');if(selection===director){if(!chat){setHelperMode(false);return;}
      const paused=pausedDirectorRead.current;
      if(paused&&openedTurn&&paused.helperConversationId===helperConversationId&&paused.director===director&&
        carried==null&&!helperMode&&!helperPrompt.trim()&&!prompt.trim()&&!materials.length&&!boundVideoApplication&&
        sameSavedReferences(paused.materials,openedTurn.references)){
        // Retry only this conversation's references. Direct-mode edits take precedence.
        if(startEditorRecovery({...linkedEditor('video'),helperMode:true,materials:paused.materials}))pausedDirectorRead.current=null;
        return;
      }
      pausedDirectorRead.current=null;
      setHelperPrompt(resumeDirectorText(helperPrompt,carried));if(!currentDirectorApplication)setMaterials(current=>current.map(m=>{
    if(directorSlots.some(s=>s.key===m.slot&&s.kinds.includes(fileKind(m.type))))return m;
    const slot=m.slot==='character'?directorSlots.find(s=>s.label==='角色'):directorSlots.find(s=>s.label!=='角色'&&s.kinds.includes(fileKind(m.type)));
    return slot?{...m,slot:slot.key}:m;
  }));if(currentDirectorApplication)setMaterials(current=>current.map((material,index)=>{const source=currentDirectorApplication.sourceReferences[index];return source&&source.id===(material.serverId||material.id)?{...material,id:source.instanceId||source.id,slot:source.sceneRole==='character'?(directorSpec.slots.find(s=>s.label==='角色')?.key||sceneCharacterSlot):source.slot}:material;}));setHelperMode(true);setDirectorOpen(false);setSettingsOpen(false);setModelOpen(false);return;}
    if(chat&&carried==null&&!studioProjectId&&(helperMode||boundVideoApplication||director!=='default-director'||tab==='video'&&(prompt.trim()||materials.length))){
      keepUnsentTurn();
      const next:Draft={...linkedEditor('video'),creation:undefined,director:selection,helperMode:true,helperConversationId:crypto.randomUUID(),
        helperPrompt:'',prompt:'',materials:[],scriptSourceJobId:'',assistApplication:undefined,directorApplication:undefined};
      if(!startEditorRecovery(next))return;
      setSelectedDraft('');setModelIds(current=>({...current,agent:''}));
      setFocusTurn('');setHistoryRevision('');setReviewSession(null);setScriptView('auto');
      setDirectorOpen(false);setSettingsOpen(false);setModelOpen(false);
      return;
    }
    setAssistApplication(null);setDirectorApplication(null);setScriptSourceJobId('');setDirector(selection);setModelIds(current=>({...current,agent:''}));setHelperMode(chat);setDirectorOpen(false);setSettingsOpen(false);setModelOpen(false);setHelperPrompt(resumeDirectorText('',carried));setHelperConversationId(crypto.randomUUID());setMaterials(current=>current.map(m=>{const oldRole=m.slot==='character'?'角色':directorSlots.find(slot=>slot.key===m.slot)?.label;const compatible=spec.slots.filter(s=>s.kinds.includes(fileKind(m.type)));const slot=oldRole==='角色'&&directorReferenceLayout(spec,isDirectorScene(brief)?brief:undefined).actor?(compatible.find(s=>s.label==='角色')?.key||sceneCharacterSlot):(compatible.find(s=>s.label===oldRole)?.key||compatible[0]?.key||m.slot);return {...m,slot};}));}
  const appliedRouteScene=useRef('');
  const importedPack=useRef<{key:PackKey;text:string;owner:string;materials:Draft['materials'];scriptDuration:number;generateAudio:boolean;aspectRatio:string;resolution:string}|undefined>(undefined);
  async function resumeRemixFromReference(input:RemixHandoff){
    const origin=window.location.href,epoch=navigationSequence.current;
    const current=()=>window.location.href===origin&&epoch===navigationSequence.current;
    const link=linkedSource(new URL(origin).searchParams,input.id);
    let source:RemixSource|undefined;
    if(link){
      source=(await api<{session:RemixSource}>('/api/commerce/depth-video-clones?id='+encodeURIComponent(link.id))).session;
      if(!current())return;
      if(source.id!==link.id||source.revision!==link.revision)throw Error('原工作区已更新。请从深度复刻的历史工作区核对最新素材，当前项目已保留。');
    }
    if(input.approach){
      const key=ownerKey+':reference-mode:'+input.id+':'+input.revision+':'+input.approach;
      const request=workspaceInputs.get(key)||crypto.randomUUID();
      workspaceInputs.set(key,request);
      const {session:target}=await api<{session:RemixSession}>('/api/commerce/prompt-assist',{
        action:'open-reference',newRequestId:request,approach:input.approach,
        initialMedia:{videoAssetId:input.videoAssetId,productAssetIds:input.productAssetIds.length?input.productAssetIds:undefined}
      });
      if(!current())return;
      if(await navigatePath(linkedReferencePath(source,target,!!target.originalApproach)))showNotice('已保留原项目。请核对原片和商品图，确认后再拆解。');
      return;
    }
    const result=returnMedia(input,source);
    if(result.existing){await navigatePath(result.existing);return;}
    if(!result.initial)throw Error('请先核对复刻素材。');
    const key=ownerKey+':return-depth:'+input.id+':'+input.revision+':'+input.elements+':'+(link?.id||'');
    const request=workspaceInputs.get(key)||crypto.randomUUID();
    workspaceInputs.set(key,request);
    const {session}=await api<{session:RemixSource}>('/api/commerce/depth-video-clones',{
      action:'open',contextId:request,elementMode:input.elements,initial:result.initial
    });
    if(!current())return;
    if(await navigatePath(depthRoute(session.id,input.elements)))showNotice(result.notice||'原项目已保留，请核对复刻素材、模型和时长。');
  }
  async function openCreativePack(key:PackKey,text:string,context:PackContext){
    const entry=activeWorkflow(key,directorCards);
    if(!entry)throw Error('当前编导不可用，请先保存拆解，稍后重试。');
    if(blockPendingReferences('video'))throw Error('请先完成当前素材恢复，再把拆解交给编导。');
    // Never pass the package, account identifier or source URLs in the route.
    const original=linkedEditor('video');
    const slot=entry.card.slots.find(s=>s.kinds.includes('image')&&s.label!=='角色');
    const incoming=projectPackInputs(key,context,slot,original.materials);
    const prepared=packDraft(text,{sameWorkflow:incoming.matches&&original.director===key&&!!original.helperMode,
      hasTurn:!!openedTurn,isBound:!!boundVideoApplication,text:original.helperPrompt||'',materials:original.materials});
    const materials=prepared.materials===original.materials?prepared.materials:incoming.materials.map(m=>({...m,id:crypto.randomUUID()}));
    const intent={key,text:prepared.helperPrompt,owner:ownerKey,materials,scriptDuration:incoming.scriptDuration,generateAudio:context.generateAudio,
      aspectRatio:context.aspectRatio,resolution:context.resolution};
    importedPack.current=intent;
    try{
      if(!await navigatePath(directorCardPath(key)))throw Error('未切换编导，拆解仍保留在原项目。');
    }catch(error){if(importedPack.current===intent)importedPack.current=undefined;throw error;}
  }
  useEffect(()=>{
    const keepingProject=tab==='video'&&studioScene===groupBuyScene&&studioMode==='direct'&&studioProjectId;
    if(!groupDirectorKey&&!keepingProject)setGroupHandoff(previous=>previous.key?{key:'',error:''}:previous);
    if(!studioScene||groupBuyOpen||storyboardOpen||tab!=='video'){appliedRouteScene.current='';return;}
    // Do not mark a deep link as applied while the saved draft is still fetching assets.
    if(!editorRestored||!directorCards.length||referenceRecovery.current.get('video'))return;
    const target=resolveDirectorRoute(studioScene,directorCards);
    let alive=true;
    if(target){
      const {card,selection}=target;
      const key=studioScene+'|'+studioProjectId+'|'+studioMode+'|'+studioVersionId;
      const pack=importedPack.current;
      if(pack){
        importedPack.current=undefined;
        if(pack.owner===ownerKey&&pack.key===studioScene&&selection===pack.key){
          // Never attach a new source to another script's revision chain. The
          // original project keeps the source file and old turn keeps its refs.
          keepUnsentTurn();
          const prior=linkedEditor('video');
          const draft:Draft={...prior,id:crypto.randomUUID(),creation:undefined,director:selection,
            helperConversationId:crypto.randomUUID(),helperMode:true,helperPrompt:pack.text,prompt:'',materials:pack.materials,
            scriptDuration:pack.scriptDuration,generateAudio:pack.generateAudio,aspectRatio:pack.aspectRatio,resolution:pack.resolution,
            scriptSourceJobId:'',assistApplication:undefined,directorApplication:undefined};
          if(!startEditorRecovery(draft))return;
          appliedRouteScene.current=key;
          setFocusTurn('');setHistoryRevision('');setSelectedDraft('');setSelectedJobId('editing');setPreviewTab('预览');
          setReviewSession(null);setScriptView('auto');setDirectorOpen(false);setModelIds(current=>({...current,agent:''}));
          return;
        }
      }
      if(appliedRouteScene.current===key)return;
      if(studioScene===groupBuyScene&&studioProjectId&&studioMode==='director'){
        void api<{project:StoreProject;versions:StudioVersion[]}>('/api/commerce/studio/projects?projectId='+encodeURIComponent(studioProjectId)).then(({project,versions})=>{
          if(!alive)return;
          const version=studioVersionId?versions.find(item=>item.id===studioVersionId):undefined;
          if(studioVersionId&&!version)throw Error('所选分镜版本不存在，请回到团购项目重新选择。');
          const draft=groupBuyDirectorDraft(project,version);
          chooseDirector(card.key);setHelperConversationId(version?.id||project.id);setHelperPrompt(draft.prompt);
          if(draft.prompt.length>8000)showNotice('编导单次最多接收 8000 字，已保留完整分镜，请在输入框中精简后发送。');
          const slot=card.slots.find(s=>s.kinds.includes('image'))?.key||'reference';
          setMaterialsFor('video',draft.imageIds.map((id,i)=>({id,serverId:id,name:'菜品参考 '+(i+1),type:'image/png',url:'/api/commerce/assets/'+encodeURIComponent(id),slot,size:0})));
          appliedRouteScene.current=key;setGroupHandoff({key:groupDirectorKey,error:''});
        }).catch(e=>{if(alive)setGroupHandoff({key:groupDirectorKey,error:e.message});});
      }else {appliedRouteScene.current=key;chooseDirector(selection,studioMode!=='direct');}
    }
    else showNotice('当前发布目录中没有此编导，请从场景栏选择。');
    return ()=>{alive=false;};
  },[studioScene,studioMode,studioProjectId,studioVersionId,groupDirectorKey,groupBuyOpen,storyboardOpen,tab,editorRestored,directorCards,recoveryRevision]);
  function exitDirector(){
    if(assistApplying)return;
    if(readOnlyRecovery&&restoringVideo){
      // A failed history read must not pin the direct editor or reset the conversation.
      pausedDirectorRead.current=restoringVideo;
      supersedeRestore('video');
      videoMaterialSnapshot.current=[];
    }else if(blockPendingReferences('video'))return;
    setSelectedJobId('editing');setPreviewTab('预览');
    if(!boundVideoApplication)setDuration(authoredSeconds);
    setHelperMode(false);
    setMaterials(current=>current.map((m,index)=>{
      const ref=currentDirectorApplication?.references[index];
      return {...m,slot:ref?.slot??directSlot(m)};
    }));
    reflectVideoMode('direct');
  }
  const currentNote=tab==='video'&&helperMode?{
    kind:tab,helperMode,director,helperConversationId,prompt,helperPrompt,scriptLanguage,scriptDuration,
    generateAudio:videoGenerateAudio,aspectRatio,resolution,materials,creation:creation.video,
    assistApplication,directorApplication,scriptSourceJobId
  }:null;
  const plainNote=currentNote&&isPlainDirectorNote(currentNote)?currentNote:null;
  const savedEditorDraft=(tab==='image'||tab==='video')?matchingEditorDraft(drafts,selectedDraft,draft=>{
    if(plainNote)return sameDirectorNote(draft,plainNote);
    if(draft.kind!==tab||draft.prompt!==prompt||draft.aspectRatio!==aspectRatio||draft.resolution!==resolution||(draft.modelId||'')!==(modelIds[tab]||''))return false;
    if(draft.materials.length!==materials.length||!draft.materials.every((ref,i)=>ref.id===materials[i].id&&ref.slot===materials[i].slot))return false;
    if(tab==='image')return draft.skillId===skillId&&draft.format===format&&draft.imageQuality===imageQuality&&JSON.stringify(draft.imageReferenceDocument?.mentions||[])===JSON.stringify(imageDocument.mentions);
    return draft.director===director&&draft.helperMode===helperMode&&draft.helperConversationId===helperConversationId&&
      (draft.helperPrompt||'')===helperPrompt&&draft.scriptDuration===scriptDuration&&draft.scriptLanguage===scriptLanguage&&
      draft.generateAudio===videoGenerateAudio&&draft.duration===duration&&draft.scriptSourceJobId===scriptSourceJobId;
  }):undefined;
  const viewingScript=tab==='video'&&!savedEditorDraft&&(showingOriginalTurn||!!currentDirectorApplication);
  const relevantJobs=runtime.jobs.filter(j=>j.input.kind===mediaKind);
  const favoriteJobs=relevantJobs.filter(job=>favoriteIds.includes('job:'+job.id));
  const favoriteScenes=scenarios.filter(scene=>favoriteIds.includes(scene.id)&&(tab==='image'?scene.id==='image-create':scene.id!=='image-create'));
  const inlinePicker=tab==='video'?directorOpen&&!!studioGroup:tab==='image'&&skillOpen&&homeImagePicker;
  const pickerGroup=Object.keys(groupKeys).find(name=>groupKeys[name]===studioGroup);
  const pickerGroupName=pickerGroup?directoryCategory('',pickerGroup):undefined;
  const groupOptions=tab==='video'&&inlinePicker?studioVideoMenu(directorCards).filter(card=>card.category===pickerGroupName):[];
  const groupDefault=(studioGroup==='short-drama'?groupOptions.find(card=>card.key==='short-drama-dialogue'):undefined)??groupOptions[0];
  const initializedGroup=useRef('');
  useLayoutEffect(()=>{
    if(!studioGroup){initializedGroup.current='';return;}
    if(!groupDefault||initializedGroup.current===studioGroup||!editorRestored||referenceRecovery.current.get('video'))return;
    initializedGroup.current=studioGroup;
    const scene=sceneKeys[groupDefault.key];
    chooseDirector(resolveDirectorRoute(scene||groupDefault.key,directorCards)?.selection||groupDefault.key);
    setDirectorOpen(true);
  },[studioGroup,groupDefault?.key,editorRestored,recoveryRevision,directorCards]);
  function clearPickerSelection(){
    if(tab==='video'){
      if(assistApplying)return;
      if(readOnlyRecovery)exitDirector();
      else if(blockPendingReferences('video'))return;
      setDirectorOpen(false);
      if(!boundVideoApplication)setDuration(authoredSeconds);
      void navigatePath(videoPath+'?mode=direct');
    }
    else {const item=IMAGE_SKILLS.find(i=>i.id==='default');if(item)openSkill(item);}
  }
  const selectedJob=selectedJobId==='latest'?relevantJobs.find(j=>j.status==='succeeded'&&j.assetIds.length):relevantJobs.find(j=>j.id===selectedJobId);
  function toggleJobFavorite(id:string){setFavoriteIds(current=>{const key='job:'+id;const next=current.includes(key)?current.filter(x=>x!==key):[...current,key];localStorage.setItem(ownerKey+':favorites',JSON.stringify(next));return next;});}
  useEffect(()=>{setHelperConversationId(current=>current||crypto.randomUUID());},[helperConversationId]);
  // A restored draft owns its settings. Never apply another tab's or the previous
  // draft's defaults while references and a compatible deployment are resolving.
  // Video options already reflect server-side filtering for the exact request.
  useEffect(()=>{
    if(tab!=='image'||!imageQueryCurrent||!model||referenceRecovery.current.get('image'))return;
    const caps=model.capabilities;
    const sizes=Array.isArray(caps.resolutionOptions)?caps.resolutionOptions.map(String):[];
    if(sizes.length&&!sizes.some(value=>value.toLowerCase()===resolution.toLowerCase())){
      setResolution(String(caps.defaultResolution||sizes[0]));
    }
    const ratios=caps.aspectRatios;
    if(!['auto','自适应'].includes(aspectRatio)&&Array.isArray(ratios)&&ratios.length&&!ratios.includes(aspectRatio)){
      setAspectRatio(String(ratios[0]));
    }
  },[model?.id,tab,imageQueryCurrent,imageQuery]);
  async function references(exclude?:Set<string>){
    if(blockPendingReferences())throw Error('请先完成参考素材恢复');const target=tab,kind=mediaKind as RecoveryKind,epoch=referenceRecovery.current.epoch(kind);
    const originalReferences=JSON.stringify(materials.map(({id,slot})=>({id,slot})));const stillCurrent=()=>currentTab.current===target&&referenceRecovery.current.epoch(kind)===epoch&&!referenceRecovery.current.get(kind)&&JSON.stringify(materialRef.current[target].map(({id,slot})=>({id,slot})))===originalReferences;
    const result=[];for(const item of materials){if(exclude?.has(item.id))continue;if(!stillCurrent())throw Error('创作内容已切换，本次未提交生成');let serverId=item.serverId;if(!serverId&&item.url.startsWith('/api/commerce/assets/'))serverId=item.id;if(!serverId){const asset=await runtime.upload(localMaterialFile(item));if(!stillCurrent())throw Error('创作内容已切换，本次未提交生成');serverId=asset.id;if(target==='image'){const completed=completeImageReferenceUpload(imageDocumentRef.current,imageEditorReferences(materialRef.current.image),imageSlotOrder(),{instanceId:item.id,assetId:asset.id});commitImageDocument(completed.document);}setMaterialsFor(target,current=>current.map(m=>m.id===item.id?{...m,serverId:asset.id,sha256:asset.sha256}:m));}result.push({id:serverId,slot:target==='video'&&!helperMode&&!boundVideoApplication?directSlot(item):item.slot,...(target==='image'?{instanceId:item.id}:{})});}if(!stillCurrent())throw Error('创作内容已切换，本次未提交生成');return result;
  }
  const activeCreation=tab==='agent'||tab==='video'||tab==='image'?creation[tab]:undefined;
  const creationRevision=activeCreation?activeCreation.id+'/'+(activeCreation.revisionId||activeCreation.revision):'';
  const submitSignature=useRef('');
  const mediaSignature=(revision:string)=>tab==='image'
    ?JSON.stringify([tab,revision,prompt,skillId,modelIds.image,aspectRatio,resolution,format,effectiveImageQuality,materialGroups.image.map(m=>[m.id,m.slot])])
    :JSON.stringify([tab,revision,helperMode,directPrompt,modelIds.video,aspectRatios.video,resolutions.video,duration,videoGenerateAudio,currentDirectorApplication?.id,currentAssistApplication?.id,scriptSourceJobId,materialGroups.video.map(m=>[m.id,m.slot])]);
  submitSignature.current=mediaSignature(creationRevision);
  const promptCaptureSignature=useRef('');promptCaptureSignature.current=JSON.stringify({tab,prompt,skillId,format,aspectRatios,resolutions,duration,videoGenerateAudio,references:materials.map(({id,slot,name,type})=>({id,slot,name,type})),mentions:imageDocument.mentions.map(({start,end,instanceId,slot})=>({start,end,instanceId,slot}))});
  async function captureUserPrompt(includeReferences:boolean):Promise<UserPromptCapture>{
    const kind=mediaKind as 'image'|'video',target=currentTab.current;if(!['image','video'].includes(target))throw Error('请在图片或视频编辑区保存提示词');
    const signature=promptCaptureSignature.current;const session=await api<{user:{id:string}}>('/api/commerce/session');if(workspaceOwnerKey(session.user.id)!==ownerKey)throw Error('账号已切换，请重新打开提示词窗口');if(promptCaptureSignature.current!==signature)throw Error('编辑内容或参考设置已改变，请重新打开保存窗口');
    const original=promptValues.current[kind],before=materialRef.current[target].map(item=>({...item})),referencesSaved=includeReferences?await references():[];
    if(currentTab.current!==target||promptValues.current[kind]!==original||promptCaptureSignature.current!==signature)throw Error('编辑内容或参考设置已改变，请重新打开保存窗口');
    return {prompt_text:original,context_type:kind,source_type:'editor',capture_signature:signature,metadata_json:{...(kind==='image'?{image_skill_id:skillId,imageReferenceDocument:imageDocumentRef.current,format}:{}),aspect_ratio:aspectRatios[kind],resolution:resolutions[kind],...(kind==='video'?{duration,generate_audio:videoGenerateAudio}:{})},reference_elements_json:referencesSaved.map((ref,index)=>{const source=before.find(item=>item.id===('instanceId' in ref?ref.instanceId:before[index]?.id))||before[index];return {instanceId:source.id,assetId:ref.id,slot:ref.slot,name:source.name,type:source.type};})};
  }
  async function applyUserPrompt(value:Pick<UserPrompt,'title'|'prompt_text'|'context_type'|'metadata_json'|'reference_elements_json'>,signal?:AbortSignal){
    const session=await api<{user:{id:string}}>('/api/commerce/session');if(signal?.aborted)throw Error('已离开案例，草稿尚未应用；可重新打开案例继续。');if(workspaceOwnerKey(session.user.id)!==ownerKey)throw Error('账号已切换，请重新打开提示词或案例');
    if(!['image','video'].includes(value.context_type))throw Error('这条提示词属于画布或Agent，请在对应创作位置使用。');
    const kind=value.context_type as 'image'|'video',meta=value.metadata_json,snapshot=editorSnapshot(kind);
    if(kind==='image'&&IMAGE_SKILLS.find(s=>s.id===meta.image_skill_id)?.canvasOnly)throw Error('这项图片技能需要连接画布来源，请在画布中使用。');
    Object.assign(snapshot,{id:crypto.randomUUID(),title:value.title,prompt:value.prompt_text,skillId:kind==='image'?meta.image_skill_id||'default':'default',materials:value.reference_elements_json.map(r=>({id:r.instanceId,serverId:r.assetId,slot:r.slot,name:r.name,type:r.type})),aspectRatio:meta.aspect_ratio||snapshot.aspectRatio,resolution:meta.resolution||snapshot.resolution,format:meta.format||snapshot.format,duration:meta.duration||snapshot.duration,generateAudio:meta.generate_audio??snapshot.generateAudio,imageReferenceDocument:meta.imageReferenceDocument,helperMode:false,helperPrompt:'',helperConversationId:crypto.randomUUID(),director:'default-director',scriptSourceJobId:'',assistApplication:undefined,directorApplication:undefined});
    if(!startEditorRecovery(snapshot))throw Error('提示词未能恢复，原条目仍保留在我的提示词中');
    setSelectedDraft('');setSelectedJobId('editing');await navigate(kind);
    if(referenceRecovery.current.get(kind)?.status==='loading')showNotice('已带入创作要求，正在读取参考素材…');
    else if(!referenceRecovery.current.get(kind))showNotice('已带入创作要求和设置，请核对后生成。');
  }

  const videoPreflight=useVideoPreflight();
  const submittingMedia=useRef(false);
  async function generate(){
    if(submittingMedia.current)return;
    if(videoPromptIssue){showNotice(videoPromptIssue);return;}
    if(wrongEditor||routedVideoIssue){showNotice(wrongEditor||routedVideoIssue);return;}
    if(needsFactCheck())return;
    if(pasting.current||blockPendingReferences())return;if(assistApplying||applicationCapabilityIssue){if(applicationCapabilityIssue)showNotice(applicationCapabilityIssue);return;}
    submittingMedia.current=true;
    try{
      if(tab==='image'){
        if(!imageQueryCurrent)throw Error(modelCatalogs.image.error||'正在更新可选模型，请稍候。');
        if(imageModelCapabilityIssue)throw Error(imageModelCapabilityIssue);
        if(imageExecutionIssue)throw Error(chooseAnotherModel);
        if(!modelIds.image)throw Error('请选择一个图片模型后再生成。');
      }
      if(tab==='video'){
        if(!videoQueryCurrent)throw Error('正在更新可选模型，请稍候。');
        if(!model||!modelIds.video)throw Error(videoSelectionIssue||'请选择一个与当前素材和视频设置兼容的模型。');
        if(model.memberBilling?.unit!=='output_second')throw Error('请选择按输出秒计费的带货视频模型。');
        if(model.selectionCompatible===false||model.modeCompatible===false)throw Error('请调整素材或视频设置，或选择其他模型。');
        if(model.generationReady!==true)throw Error(chooseAnotherModel);
      }
      if(tab==='video'&&composition.pending)throw Error('正在核对参考图构图');
      const startingText=tab==='video'?directPrompt:prompt;
      if(tab==='video'&&startingText.length>12000)throw Error('视频创作要求最多 12000 字');
      if(tab==='video'&&!startingText.trim())throw Error('请添加商品图或填写视频创作要求');
      if(tab==='video'&&soundPromptIssue)throw Error(soundPromptIssue);
      const beforeUpload=submitSignature.current;
      if(tab==='image'){validateImageInput({skillId,prompt,format,references:materials.map(m=>({id:m.serverId||m.id,slot:m.slot}))},materials.map(m=>({id:m.serverId||m.id,type:m.type})));validateImageReferenceDocument(imageDocumentRef.current,prompt,imageEditingReferences(),imageSlotOrder(),{allowUnresolved:true});if(imageDocumentRef.current.mentions.some(value=>['missing','unassigned'].includes(value.status))||imageLegacyFilenameMentions(prompt,imageEditingReferences()).length)throw Error('图片引用尚未明确，请先修复标出的引用');}
      const refs=await references();
      if(beforeUpload!==submitSignature.current)throw Error('上传期间创作要求或设置已改变，请核对后再提交');
      let imageReferenceDocument:ImageReferenceDocument|undefined;
      if(tab==='image'){if(imageDocumentRef.current.text!==startingText)throw Error('上传期间图片正文已改变，请核对后重新提交');imageReferenceDocument=validateImageReferenceDocument(imageDocumentRef.current,startingText,imageEditingReferences(),imageSlotOrder());}
      const kind=mediaKind as 'image'|'video';
      const source=activeCreation||reviseCreation(beginCreation(ownerKey,kind,startingText),kind,materialRef.current[kind]);
      const checkoutRevision=source.id+'/'+(source.revisionId||source.revision);
      if(!activeCreation){
        persistEditor({...editorSnapshot(kind),creation:source});
        setCreation(current=>({...current,[kind]:source}));
      }
      const expected=mediaSignature(checkoutRevision);
      const mediaPlan=tab==='video'?videoReferencePlan(refs.map((ref,index)=>({...ref,type:materials[index].type,
        sceneRole:currentDirectorApplication?.sourceReferences[index]?.sceneRole})),startingText):null;
      const review=mediaPlan?{duration,segments:videoDurationPlan?.segments,rows:refs.map((ref,index)=>({
        id:ref.id,type:materials[index].type,name:materials[index].name,label:mediaPlan.labels[index],destination:mediaPlan.native[index]
      }))}:undefined;
      const value=await runtime.submit({kind:mediaKind as 'image'|'video',modelId:modelCatalogs[mediaKind].userSelectable?modelIds[mediaKind]:undefined,prompt:startingText,skillId:tab==='image'?skillId:undefined,aspectRatio,resolution,format:tab==='image'?format:undefined,imageQuality:tab==='image'?effectiveImageQuality:undefined,imageReferenceDocument,duration:tab==='video'?duration:undefined,generateAudio:tab==='video'&&videoAudioToggleSupported?outputAudio:undefined,assistApplicationId:tab==='video'?currentAssistApplication?.id:undefined,directorApplicationId:tab==='video'?currentDirectorApplication?.id:undefined,parentJobId:tab==='video'&&scriptSourceJobId?scriptSourceJobId:undefined,references:refs},()=>expected===submitSignature.current||beforeUpload===submitSignature.current,checkoutRevision,source.thread,review);if(currentTab.current!==kind||expected!==submitSignature.current&&beforeUpload!==submitSignature.current)return;setSelectedJobId(value.id);setPreviewTab('预览');setShowImageExample(false);showNotice('任务已提交，结果会保存到带货创作资产库。');
    }catch(error){showNotice(memberCreationError(error));}
    finally{submittingMedia.current=false;}
  }
  function preferenceModelOptions(kind:PreferenceMedia){
    const ordered=[...models[kind]].sort((a,b)=>(a.agentPreferenceRank??99)-(b.agentPreferenceRank??99));
    return ordered.map(m=>({id:modelSelectionId(m),name:m.displayName,available:modelCatalogs[kind].userSelectable&&canConfigureModel(m)}));
  }
  const preferenceModels={video:preferenceModelOptions('video'),image:preferenceModelOptions('image')};
  useEffect(()=>{
    if(tab!=='agent')return;
    let live=true;setPrefsLoaded(false);setPreferenceIssue(false);
    api<{preferences:AgentPreferences}>('/api/commerce/studio/preferences').then(d=>{if(live){setAgentPrefs(d.preferences);setPrefsLoaded(true);}}).catch(()=>{if(live){setPreferenceIssue(true);showNotice('创作偏好读取失败，请重试。');}});
    return()=>{live=false;};
  },[tab,ownerKey,showNotice,preferenceRetry]);
  async function changeAgentPreference(kind:PreferenceMedia,field:keyof MediaPreferences,value:string){
    if(preferenceWrite.current)return false;preferenceWrite.current=true;setPrefsSaving(true);
    try{const data=await api<{preferences:AgentPreferences}>('/api/commerce/studio/preferences',{kind,field,value});setAgentPrefs(data.preferences);return true;}
    catch(error){showNotice((error as Error).message);return false;}
    finally{preferenceWrite.current=false;setPrefsSaving(false);}
  }
  function applyMediaPreferences(kind:PreferenceMedia){
    const pref=agentPrefs[kind],choice=preferenceModels[kind].find(m=>m.available&&m.id===pref.model);
    if(choice)setModelIds(old=>({...old,[kind]:choice.id}));
    const target=models[kind].find(m=>modelSelectionId(m)===(choice?.id||modelIds[kind])),caps=target?.capabilities||{};
    const allows=(options:unknown,v:string)=>!Array.isArray(options)||options.length===0||options.some(x=>String(x).toLowerCase()===v.toLowerCase());
    if(pref.ratio&&allows(caps.aspectRatios,pref.ratio))setAspectRatios(old=>({...old,[kind]:pref.ratio}));
    if(pref.resolution&&allows(caps.resolutionOptions,pref.resolution))setResolutions(old=>({...old,[kind]:pref.resolution}));
    if(kind==='video'&&pref.duration&&allows(commerceVideoNativeDurationOptions(caps),pref.duration))setDuration(Number(pref.duration));
    if(kind==='image'&&pref.format&&allows(caps.supportedFormats||caps.outputFormats,pref.format))setFormat(pref.format);
  }
  const pendingChats=useRef(new Set<string>());
  const currentChatSettings=JSON.stringify([tab,helperMode,helperConversationId,helperPrompt,director,scriptDuration,
    scriptLanguage,modelIds.agent,agentSkill?.id,agentSkill?.referenceVersion,prefsLoaded,agentPrefs,
    materialGroups.agent.map(m=>[m.id,m.slot])]);
  const chatSettings=useRef(currentChatSettings);
  useLayoutEffect(()=>{chatSettings.current=currentChatSettings;},[currentChatSettings]);
  async function sendChat(helper=false){
    const expectedSettings=chatSettings.current;
    if(!helper){
      if(agentSkill?.route)return;
      if(routeIssue||writingIssue){showNotice(routeIssue||writingIssue);return;}
      if(directReference||route.tool?.skillId){await followCreationRoute();return;}
    }
    if(needsFactCheck(helper||chatOutputMode(prompt)!=='auto'||/写.*(?:脚本|口播|文案)|拍.*视频/u.test(prompt)))return;
    const thread=helper?helperConversationId:conversationId;
    if(!thread||pendingChats.current.has(thread))return;
    pendingChats.current.add(thread);
    try{
    // Checked parameter images and transcript-only recordings stay out of the
    // model request. The merchant's original attachments remain in the task.
    const exclude=new Set(!helper&&factReady?materialGroups.agent.filter(m=>m.slot===FACTS_ONLY||
      m.type.startsWith('audio/')&&(m.slot!==VIDEO_SOUND_REFERENCE||chatOutputMode(prompt)==='script')).map(m=>m.id):[]);
    const admitted=materialGroups.agent.filter(m=>!exclude.has(m.id));
    if(!helper)assertChatReferenceUse({kind:'agent',purpose:'agent',prompt,skillId:agentSkill?.id,references:admitted},admitted,'agent.chat');
    if(!helper&&agentSkill&&!agentSkill.route&&!isMemberChatSkill(agentSkill.id))throw Error('请选择其他技能。');const selected=models.agent.find(item=>modelSelectionId(item)===modelIds.agent||item.id===modelIds.agent);if(!selected||!modelIds.agent||!modelCatalogs.agent.configurationReady||selected.generationReady!==true)throw Error('对话暂时不可用，请重新连接。');const task=helper?helperPrompt:agentSkill&&!isMemberChatSkill(agentSkill.id)?['使用技能：'+agentSkill.name,agentSkill.detail||agentSkill.description,'根据已提供的素材和要求整理可执行方案；文件制作在该技能工作区完成。',prompt].join('\n'):prompt;const content=[task,!helper&&prefsLoaded?preferenceBrief(agentPrefs,preferenceModels):''].filter(Boolean).join('\n\n');const refs=await references(exclude);
    if(!helper&&(thread!==currentConversation.current||currentTab.current!=='agent'||promptValues.current.agent!==prompt))return;
    const source=helper?undefined:currentChatTask();
    if(source){setCreation(current=>({...current,agent:source}));persistEditor({...editorSnapshot('agent'),creation:source,materials:source.sources});}
    const value=await runtime.submit({kind:'agent',modelId:modelCatalogs.agent.userSelectable&&!helper?modelIds.agent:undefined,prompt:content,conversationId:helper?helperConversationId:conversationId,purpose:helper?'director':'agent',skillId:!helper&&agentSkill&&isMemberChatSkill(agentSkill.id)?agentSkill.id:undefined,director:helper?director:undefined,spokenLanguage:helper?scriptLanguage:undefined,scriptDuration:helper?scriptDuration:undefined,references:refs},
      ()=>expectedSettings===chatSettings.current&&(helper||thread===currentConversation.current&&currentTab.current==='agent'&&promptValues.current.agent===prompt&&chatCheckpoint(prompt,materialRef.current.agent)===source?.chatCheckpoint),
      source?source.id+'/'+(source.revisionId||source.revision):helperConversationId+'/0');
    if(source)writeEditorRecord(chatKey+':job:'+value.id,source.id);
    if(helper)setHelperPrompt(previous=>previous===helperPrompt?'':previous);
    else{
      if(currentConversation.current!==thread)return;
      if(promptValues.current.agent===prompt)setPrompt('');
      if(currentTab.current!=='agent')return;
    }
    setSelectedJobId(value.id);
    }catch(e){if(helper||currentConversation.current===thread)showNotice((e as Error).message);}
    finally{pendingChats.current.delete(thread);}
  }
  const historyIntent=useRef(0);
  const prepareRegion:ApplyRegion=async(assetId,guide,instruction,extras,active)=>{
    if(!active())return;
    const request=regionInstruction(instruction,extras.length);
    const source=runtime.assets.find(a=>a.id===assetId)||{id:assetId,type:'image/png',name:'原图'};
    const id=crypto.randomUUID();
    const items=regionMaterials(source,extras,{id,type:guide.type,name:guide.name});
    const intent=historyIntent.current;
    if(tab!=='image'||runtime.sending||pendingReferences||pasting.current)throw Error('素材准备中，请稍后再试。');
    const signature=submitSignature.current;
    const draft=editorSnapshot('image');
    if(!savedEditorDraft&&!matchesImageJob(selectedJob)&&(prompt.trim()||materials.length)){
      const prior={...linkedEditor('image'),id:crypto.randomUUID()};
      if(!await updateDrafts(list=>{
        if(list.length>=80)throw Error('草稿已满');
        return [{...prior,number:Math.max(0,...list.filter(d=>d.kind==='image').map(d=>d.number||0))+1},...list];
      }))throw Error('未能保留当前草稿，请重试。');
    }
    const current=()=>active()&&currentTab.current==='image'&&intent===historyIntent.current&&signature===submitSignature.current;
    if(!current())throw Error('编辑区内容已变化，请重新选择。');
    await saveMaterial({id,name:guide.name,type:guide.type,size:guide.size,slot:'reference',createdAt:Date.now(),blob:guide});
    if(!current())throw Error('编辑区内容已变化，请重新选择。');
    if(!startEditorRecovery({...draft,id:crypto.randomUUID(),creation:undefined,skillId:'default',title:'局部编辑',prompt:request,materials:items,
      imageReferenceDocument:createImageReferenceDocument(request,imageEditorReferences(items),['reference'])}))throw Error('编辑区恢复失败');
    setSelectedDraft('');setSelectedJobId('editing');setPreviewTab('预览');setShowImageExample(true);
    showNotice('原图、选区和相关参考已带入，可编辑后再生成。');
  };
  const matchesImageJob=(value:UIJob|undefined)=>!!value&&value.input.kind==='image'&&value.input.prompt===prompt&&
    (value.input.skillId||'default')===skillId&&(value.input.references?.length||0)===materials.length&&
    (value.input.references||[]).every((ref,i)=>ref.id===materials[i].serverId&&ref.slot===materials[i].slot)&&
    (!value.input.resolution||value.input.resolution===resolution)&&(!value.input.format||value.input.format===format)&&
    (value.input.requestedAspectRatio||value.input.aspectRatio||aspectRatio)===aspectRatio;
  // A historical job is itself a recovery point. Only an unchanged snapshot
  // from that job may be superseded without saving a separate working draft.
  function replaceableImageHistory(){
    const snapshot=referenceRecovery.current.get('image')?.snapshot;
    if(!snapshot?.imageHistoryId||snapshot.creation)return false;
    const input=runtime.jobs.find(j=>j.id===snapshot.imageHistoryId&&j.input.kind==='image')?.input;
    return !!input&&input.prompt===snapshot.prompt&&(input.skillId||'default')===snapshot.skillId&&
      (input.references?.length||0)===snapshot.materials.length&&
      (input.references||[]).every((ref,i)=>ref.id===snapshot.materials[i].serverId&&ref.slot===snapshot.materials[i].slot)&&
      (!input.resolution||input.resolution===snapshot.resolution)&&
      (!input.format||input.format.toUpperCase().replace(/^JPG$/,'JPEG')===snapshot.format)&&
      (input.requestedAspectRatio||input.aspectRatio||snapshot.aspectRatio)===snapshot.aspectRatio;
  }
  async function openRecent(id:string){
    const intent=++historyIntent.current,item=relevantJobs.find(j=>j.id===id);
    if(!item||pasting.current)return;
    // A read-only history preview is safe even if the current draft is busy
    // or waiting for a missing reference. Never hydrate over that draft.
    const replaceHistory=tab==='image'&&replaceableImageHistory();
    if(runtime.sending||(pendingReferences&&!replaceHistory)){
      setSelectedJobId(id);setPreviewTab('预览');setShowImageExample(false);
      showNotice('正在预览历史结果，当前编辑内容已保留。');
      return;
    }
    if(tab==='image'&&(replaceHistory||!matchesImageJob(item))){
      if(!replaceHistory&&!savedEditorDraft&&!matchesImageJob(selectedJob)&&(prompt.trim()||materials.length)){
        const draft={...linkedEditor('image'),id:crypto.randomUUID(),title:selectedSkill.name};
        const signature=submitSignature.current;
        if(!await updateDrafts(list=>{
          if(list.length>=80)throw Error('草稿已满');
          return [{...draft,number:Math.max(0,...list.filter(d=>d.kind==='image').map(d=>d.number||0))+1},...list];
        })||intent!==historyIntent.current||currentTab.current!=='image'||signature!==submitSignature.current)return;
      }
      if(!await reuseJob(item,true)||intent!==historyIntent.current)return;
    }
    setSelectedJobId(id);setPreviewTab('预览');setShowImageExample(false);
  }
  async function reuseJob(value:UIJob,inPlace=false){
    if(runtime.sending||(!(value.input.kind==='image'&&replaceableImageHistory())&&blockPendingReferences(value.input.kind as RecoveryKind)))return false;
    const kind=value.input.kind as RecoveryKind,snapshot=editorSnapshot(kind),input=value.input;
    snapshot.prompt=input.prompt;snapshot.modelId=input.modelId||'';snapshot.skillId=input.skillId||'default';snapshot.aspectRatio=input.requestedAspectRatio||input.aspectRatio||snapshot.aspectRatio;snapshot.resolution=input.resolution||snapshot.resolution;snapshot.duration=input.duration||snapshot.duration;
    if(kind==='image'){snapshot.imageHistoryId=value.id;snapshot.imageQuality=isDetailImageQuality(input.imageQuality)?input.imageQuality:undefined;const saved=String(input.format||'PNG').toUpperCase();snapshot.format=saved==='JPG'?'JPEG':['PNG','JPEG','WEBP'].includes(saved)?saved:'PNG';}
    if(kind==='video'){snapshot.assistApplication=undefined;snapshot.directorApplication=undefined;snapshot.generateAudio=input.generateAudio!==false;snapshot.scriptSourceJobId=input.parentJobId||'';snapshot.helperMode=false;snapshot.director='default-director';snapshot.helperPrompt='';snapshot.helperConversationId=crypto.randomUUID();}
    snapshot.materials=(input.references||[]).map((ref,index)=>{
      const asset=runtime.assets.find(a=>a.id===ref.id);
      // A removed image no longer appears in the library. Its input contract
      // still identifies it as an image, even in a generic reference slot.
      return {id:kind==='image'?ref.instanceId||crypto.randomUUID():crypto.randomUUID(),serverId:ref.id,
        name:asset?.name||(kind==='image'?'图片 ':'素材 ')+(index+1),type:asset?.type||(kind==='image'?'image/*':''),slot:ref.slot};
    });
    if(kind==='image')snapshot.imageReferenceDocument=input.imageReferenceDocument;
    if(!startEditorRecovery(snapshot))return false;setSelectedDraft('');
    if(kind==='image'){setSelectedJobId(value.id);setShowImageExample(false);}
    if(!inPlace)void navigate(kind);return true;
  }
  async function remixCanvasProduct({kind,sourceId,productId,requestId,isCurrent}:CanvasRemix){
    const location=workspacePath.current,sequence=navigationSequence.current;
    const current=()=>isCurrent()&&currentTab.current==='canvas'&&location===workspacePath.current&&sequence===navigationSequence.current;
    if(!current()||sourceId===productId)throw Error('请选择不同的商品图与参考画面。');
    const refs=[productId,sourceId].map((serverId,index)=>({id:crypto.randomUUID(),serverId,slot:'reference',name:index?'画布参考':'新商品',type:''}));
    const {materials:items,missing}=await recoverMaterials(refs);
    if(!current())return;
    if(missing.length||items.length!==2||items[0].serverId!==productId||items[1].serverId!==sourceId||
      !items[0].type.startsWith('image/')||!items[1].type.startsWith(kind+'/'))throw Error('商品图或原画面已不可用，请重新选择本人素材。');
    if(kind==='video'){
      const result=await api<{session:{id:string}}>('/api/commerce/prompt-assist',{action:'open-reference',approach:'shots',newRequestId:requestId,
        initialInstruction:'参考原片的镜头顺序、动作和节奏。商品只使用新商品图中的外观、配色和包装，不沿用原片商品或文案。',
        initialMedia:{videoAssetId:sourceId,productAssetIds:[productId]}});
      if(current())await navigatePath(referenceRemixPath+'&projectId='+encodeURIComponent(result.session.id));
      return;
    }
    if(blockPendingReferences('image'))return;
    const prior=editorSnapshot('image');
    const prompt='将画面中的商品替换为 @图片1 所示的新商品，准确保留其外形、配色、包装和标识。仅参考 @图片2 的构图、布光和场景，不沿用原商品、文字或品牌。';
    const next=prepareImageSnapshot({...prior,id:requestId,title:'画布换商品',skillId:'default',prompt,createdAt:Date.now(),
      materials:items.map(materialRecord),
      imageReferenceDocument:createImageReferenceDocument(prompt,imageEditorReferences(items),['reference'])});
    const saved=await updateDrafts(list=>{
      if(!current()||list.some(value=>value.id===requestId))return list;
      const additions=[next];
      if((prior.prompt.trim()||prior.materials.length)&&!list.some(value=>value.kind==='image'&&value.prompt===prior.prompt&&value.skillId===prior.skillId&&JSON.stringify(value.materials)===JSON.stringify(prior.materials))){
        additions.push({...prior,id:crypto.randomUUID(),title:'上次图片创作',createdAt:Date.now()});
      }
      if(list.length+additions.length>80)throw Error('草稿已满');
      let number=Math.max(0,...list.filter(value=>value.kind==='image').map(value=>value.number||0));
      for(const draft of [...additions].reverse())draft.number=++number;
      return [...additions,...list];
    });
    if(!saved||!current())return;
    await restoreDraft(next);
    showNotice('新商品是图片1，构图参考是图片2。已保存独立草稿，可修改要求后查看报价。');
  }
  async function applyAsset(asset:UIAsset,target?:'image'|'video'){
    const kind=target??(asset.type.startsWith('image/')?'image':'video');
    if(currentTab.current!=='assets'||transferring.current||runtime.sending)return;
    if(!editorRestored){showNotice('创作草稿还在恢复中，请稍后再试。');return;}
    if(!fileKind(asset.type)||kind==='image'&&!asset.type.startsWith('image/')){
      showNotice('请选择与当前编辑器匹配的素材。');return;
    }
    try{
      // Only the selected output is reused. A canvas result does not carry its
      // node skill, upstream graph or payment into the standalone editor.
      const ref={id:crypto.randomUUID(),serverId:asset.id,name:asset.name,type:asset.type,
        slot:asset.type.startsWith('audio/')?'sound':'reference'};
      const source=reviseCreation(beginCreation(ownerKey,kind,''),kind,[ref]);
      if(await continueInMedia(kind,source,''))await navigatePath(kind==='image'?imagePath:videoPath+'?mode=direct');
    }catch(error){showNotice((error as Error).message||'素材带入失败，请重试。');}
  }
  const videoTransfer=useRef(0);
  const [replyInputs,setReplyInputs]=useState<{owner:string;text:string;assets:{id:string;type:string}[]}|null>(null);
  // This handoff only opens an editor. There is no order, approval or
  // executable script in a creation task. Media settings belong to that editor.
  async function protectDestination(kind:'image'|'video'){
    if(blockPendingReferences(kind))return false;
    const existing=kind==='image'&&imageSkillRef.current!=='default'?imageToolDraft('default'):linkedEditor(kind);
    if(!existing||!existing.prompt.trim()&&!existing.helperPrompt?.trim()&&!existing.materials.length)return true;
    const archived={...existing,id:crypto.randomUUID()};
    const saved=await updateDrafts(current=>{
      if(current.length>=80)throw Error('草稿已满');
      archived.number=1+Math.max(0,...current.filter(v=>v.kind===kind).map(v=>v.number||0));
      return [archived,...current];
    });
    if(saved)showNotice('已将原有内容另存为草稿，可在「最近」里找回。');
    return saved;
  }
  async function continueInMedia(kind:'video'|'image',source:CreationTask,text:string,document?:ImageReferenceDocument,canvasVideo?:CanvasVideoSettings){
    if(transferring.current||runtime.sending||!editorRestored)return false;
    const limit=kind==='video'?12000:imagePromptLimit;
    if(text.length>limit){showNotice('请先将创作要求精简到 '+limit+' 字以内');return false;}
    const epoch=navigationSequence.current,origin=currentTab.current;
    const original=materialRef.current[origin],brief=promptValues.current[origin];
    const target=materialRef.current[kind],targetText=promptValues.current[kind];
    transferring.current=true;setTransferBusy(true);
    try{
      if(source.sources.some(m=>m.slot===FACTS_ONLY)){
        const pictures=source.sources.filter(m=>m.type.startsWith('image/'));
        const verified=await recoverMaterials(pictures);
        try{
          if(verified.missing.length)throw Error('图片暂时不可用，原稿已保留。请重试或重新选择。');
          await assertDistinctImages(verified.materials);
        }finally{
          verified.materials.filter(m=>m.url.startsWith('blob:')).forEach(m=>URL.revokeObjectURL(m.url));
        }
        if(epoch!==navigationSequence.current||materialRef.current[origin]!==original||promptValues.current[origin]!==brief)
          throw Error('原文或素材已变化，请重新选择');
      }
      const {task,materials:refs}=projectCreation(source,kind);
      if(!text.trim()&&!refs.length&&!source.scene)throw Error('请先填写要求或添加可用于制作的素材');
      if(refs.length!==source.sources.length){
        const count=source.sources.length-refs.length;
        if(/@图片\s*\d+/.test(text)&&source.sources.some(r=>r.type.startsWith('image/')&&!task.shown.includes(r.id)))
          throw Error('只读图片会改变图片序号，请先把 @图片 编号改成文字说明，防止引用错误');
        if(!window.confirm('有 '+count+' 份只读或不适用于当前工具的素材将留在对话中。仅带入文案和可用素材，继续编辑？'))return false;
      }
      task.facts=moveFactSheet(task.facts,brief,original,text,refs);
      const draft:Draft={...editorSnapshot(kind),id:crypto.randomUUID(),creation:task,prompt:text,
        skillId:'default',materials:refs,scriptSourceJobId:'',assistApplication:undefined,directorApplication:undefined,
        director:'default-director',helperMode:false,helperPrompt:'',helperConversationId:crypto.randomUUID(),
        imageReferenceDocument:kind==='image'?document:undefined};
      if(origin==='agent'&&kind==='video'&&directReference){
        task.keepVideoModel=true;
        Object.assign(draft,routeSettings,{modelId:preview.choice?.selection||routeSettings.modelId});
      }
      if(origin==='canvas'&&kind==='video'&&canvasVideo){
        // Pin the choice before the destination catalog loads. The standalone
        // editor must report incompatible settings, never pick a cheaper model.
        if(!canvasVideo.modelId?.trim())throw Error('请先在画布选择视频模型。');
        if(!canvasVideo.aspectRatio||!canvasVideo.resolution||!canvasVideo.duration)throw Error('请先在画布确认视频画幅、分辨率和时长。');
        task.keepVideoModel=true;
        // A model-default audio setting must clear a previous draft's mute.
        const {modelId,aspectRatio,resolution,duration,generateAudio}=canvasVideo;
        Object.assign(draft,{modelId,aspectRatio,resolution,duration,generateAudio});
      }
      const next=prepareImageSnapshot(draft);
      if(epoch!==navigationSequence.current||materialRef.current[kind]!==target||promptValues.current[kind]!==targetText)
        throw Error('目标工具的内容已变化，已保留原稿。');
      if(!await protectDestination(kind))return false;
      if(epoch!==navigationSequence.current||origin!==currentTab.current||materialRef.current[origin]!==original||
        promptValues.current[origin]!==brief||materialRef.current[kind]!==target||promptValues.current[kind]!==targetText)
        throw Error('内容已变化，已停止切换。请核对当前草稿。');
      if(!startEditorRecovery(next))return false;
      setSelectedJobId('editing');setSelectedDraft('');setPreviewTab('预览');setEstimate(null);
      if(kind==='video')workspaceInputs.delete(ownerKey+':home-director-brief');
      if(origin==='agent'&&prefsLoaded&&!directReference)applyMediaPreferences(kind);
      return true;
    }catch(error){showNotice((error as Error).message);return false;}
    finally{transferring.current=false;setTransferBusy(false);}
  }
  function currentChatTask(){
    const task=creation.agent||beginCreation(ownerKey,'agent',promptValues.current.agent);
    const refs=materialRef.current.agent;
    return {...reviseCreation(task,'agent',refs),thread:currentConversation.current,skill:agentSkill?.id||task.skill,
      chatSkill:agentSkill?.id,chatSkillVersion:agentSkill?.referenceVersion,chatCheckpoint:chatCheckpoint(promptValues.current.agent,refs)};
  }
  async function editInMedia(kind:'image'|'video'){
    if(blockPendingReferences('agent')||chatOutputMode(prompt)==='script')return;
    if(routeIssue||route.tool?.skillId||directReference&&kind!=='video'){showNotice(routeIssue||'请先核对交付方式。');return;}
    if(needsFactCheck(factFields>0))return;
    try{
      const source=currentChatTask();
      const clean=stripCreationCommand(prompt);
      const text=directReference&&(!clean||detectCreationGoal(clean,route.counts.videos>0)==='clarify')?
        ['参考所选素材拍一条全新的视频。',clean].filter(Boolean).join('\n'):clean;
      if(!await continueInMedia(kind,source,text))return;
      setCreation(current=>({...current,agent:source}));
      persistEditor({...editorSnapshot('agent'),creation:source});
      await navigatePath(kind==='image'?imagePath:videoPath+'?mode=direct');
    }catch(error){showNotice((error as Error).message);}
  }
  function returnToChat(kind:'image'|'video'){
    if(runtime.sending||blockPendingReferences(kind))return;
    try{
      const text=kind==='video'&&helperMode?helperPrompt:promptValues.current[kind];
      const previous=creation[kind]||beginCreation(ownerKey,kind,text);
      const refs=materialRef.current[kind].map(m=>kind==='video'?{...m,slot:directSlot(m)}:m);
      if(kind==='image'&&imageDocumentRef.current.mentions.some(m=>m.status==='missing'||m.status==='unassigned'))
        throw Error('请先核对图片引用，再带回对话');
      const source=reviseCreation({...previous,scene:studioScene||previous.scene,
        skill:kind==='image'&&skillId!=='default'?skillId:previous.skill},kind,refs);
      if(/@图片\s*\d+/.test(text)&&source.sources.some(m=>m.type.startsWith('image/')&&!source.shown.includes(m.id)))
        throw Error('对话中另有只读图片，请先将 @图片 编号改为文字说明，避免图片错位');
      const projected=projectCreation(source,'agent');
      projected.task.facts=moveFactSheet(source.facts,text,materialRef.current[kind],text,projected.materials);
      let thread=source.thread,prior:Draft|undefined;
      if(thread&&!isMemberConversationId(thread))throw Error('原对话编号不可用，请重新打开原任务');
      if(thread){
        const key=chatKey+':'+thread;
        let raw=readEditorRecord(key);
        try{raw=localStorage.getItem(key)??raw;}catch{/* Use this tab's draft in private mode. */}
        const saved=raw?JSON.parse(raw) as Draft:undefined;
        if(saved&&(saved.kind!=='agent'||typeof saved.prompt!=='string'||!Array.isArray(saved.materials)))
          throw Error('原对话草稿暂时无法读取，未覆盖原稿');
        const occupied=saved&&(saved.prompt||saved.materials.length||saved.agent?.confirmed);
        if(occupied&&chatCheckpoint(saved.prompt,saved.materials)!==source.chatCheckpoint){
          if(!window.confirm('原对话已有其他编辑内容。保留原稿，另开一条对话继续？'))return;
          thread=undefined;
        }else prior=saved;
      }
      thread=thread||crypto.randomUUID();
      const checkpoint=chatCheckpoint(text,projected.materials);
      selectChatThread(thread);
      const next:Draft={...editorSnapshot('agent'),modelId:prior?.modelId||modelIds.agent||'',prompt:text,materials:projected.materials,
        creation:{...projected.task,thread,chatCheckpoint:checkpoint},
        agent:prior?.agent?.product&&Array.isArray(prior.agent.panels)?{...prior.agent,confirmed:false}:{scenarioId:'ecommerce',
        product:{name:'',audience:'',sellingPoints:'',specifications:'',language:'简体中文'},panels:[...DETAIL_PANELS],confirmed:false}};
      if(!startEditorRecovery(next))return;
      const linked={...source,thread,chatCheckpoint:checkpoint};
      setCreation(current=>({...current,[kind]:linked}));
      persistEditor({...editorSnapshot(kind),creation:linked});
      const resume=builtinSkills.find(s=>s.id===source.chatSkill&&isMemberChatSkill(s.id)&&!s.route&&s.referenceVersion===source.chatSkillVersion);
      if(resume)openChatSkill(resume,thread);
      else{
        if(source.chatSkill)showNotice('原技能版本已变化或不可用，已将文案带回普通对话，请重新选择。');
        void openMemberChat(thread);
      }
    }catch(error){showNotice((error as Error).message);}
  }
  async function restoreCreativeInput(text:string,ids:string[],kind:'image'|'video'|'canvas',reply?:{jobId?:string},canvasVideo?:CanvasVideoSettings){
    const attempt=++videoTransfer.current,location=workspacePath.current,sourceConversation=conversationId;
    const job=reply?.jobId?runtime.jobs.find(j=>j.id===reply.jobId&&j.input.conversationId===sourceConversation):undefined;
    const stillCurrent=()=>attempt===videoTransfer.current&&location===workspacePath.current&&sourceConversation===currentConversation.current;
    try{
      // Director replies must re-open the exact turn. The chat copy has no
      // slot bindings and is not the generation prompt.
      const sourceHash=kind==='video'&&reply?.jobId&&runtime.conversations.find(c=>c.id===sourceConversation)?.messages.find(
        m=>m.role==='assistant'&&m.jobId===reply.jobId&&m.content===text
      )?.directorScript;
      if(sourceHash&&reply?.jobId){
        if(runtime.sending||!editorRestored||transferring.current||blockPendingReferences('video'))return;
        const edit=editorSnapshot('video');
        const seq=navigationSequence.current;
        const {conversation:page}=await api<{conversation:DirectorPage}>('/api/commerce/director-conversations?'+
          new URLSearchParams({id:sourceConversation,turn:reply.jobId}));
        if(!stillCurrent()||seq!==navigationSequence.current||currentTab.current!=='agent')return;
        if(page.id!==sourceConversation||!page.messages.some(m=>m.role==='assistant'&&m.status==='completed'&&
          m.jobId===reply.jobId&&m.business?.state==='ready'&&m.business.sourceContentHash===sourceHash)){
          throw Error('原脚本已变化，请刷新对话后重新打开。');
        }
        if(edit.prompt.trim()||edit.materials.length||edit.helperPrompt?.trim()){
          const decision=await videoPreflight.ask({kind:'replace'});
          if(!decision||!stillCurrent()||seq!==navigationSequence.current)return;
        }
        if(!directorCards.some(card=>card.key===page.settings.skillKey))throw Error('原编导目前不可用，仍可下载这份脚本。');
        if(!resumeDirectorConversation(page,reply.jobId))throw Error('请先完成当前编辑或等待素材恢复，再打开原稿。');
        return;
      }
      const sounds=kind==='video'&&currentTab.current==='canvas'&&!reply?canvasVideo?.audioReferenceIds:undefined;
      const refs=reply?replyRecords(job,sourceConversation,reply.jobId,ids):
        ids.map((id,i)=>({id:crypto.randomUUID(),serverId:id,slot:sounds?.includes(id)?VIDEO_SOUND_REFERENCE:'reference',type:'',name:'素材 '+(i+1)}));
      const recovered=refs.length?await recoverMaterials(refs):{missing:[],materials:[]};
      if(!stillCurrent())return;
      if(recovered.missing.length)throw Error('原消息中的素材已不可用，请重新选择素材后再创作。');
      if(sounds?.some(id=>!recovered.materials.some(m=>m.serverId===id&&m.type.startsWith('audio/')&&m.slot===VIDEO_SOUND_REFERENCE)))
        throw Error('所选声音与画布素材不一致，请重新确认声音参考。');
      const sourceId=job&&readEditorRecord(chatKey+':job:'+job.id);
      const source=reviseCreation(beginCreation(ownerKey,reply?'reply':'video',job?.input.prompt||text,{
        id:sourceId||undefined,thread:reply?sourceConversation:undefined,sourceJob:job?.id,skill:job?.input.skillId,versions:job?.configuration
      }),'reply',recovered.materials);
      if(kind==='canvas'){
        await assertDistinctImages(recovered.materials);
        if(!stillCurrent())return;
        const usable=projectCreation(source,'video').materials;
        if(!text.trim()&&!usable.length)throw Error('请先选择可用素材或填写要求');
        setReplyInputs({owner:ownerKey,text,assets:usable.map(m=>({id:m.serverId!,type:m.type}))});
        setDetailTemplate(v=>v+1);
        await navigate('canvas');
        return;
      }
      if(await continueInMedia(kind,source,text,undefined,canvasVideo))await navigatePath(kind==='image'?imagePath:videoPath+'?mode=direct');
    }catch(error){if(stillCurrent())showNotice((error as Error).message);}
  }
  function restoreVideoAssets(text:string,ids:string[],settings?:CanvasVideoSettings){return restoreCreativeInput(text,ids,'video',undefined,settings);}
  function applyChat(text:string,kind:'image'|'video'|'canvas',ids:string[]=[],jobId?:string){void restoreCreativeInput(text,ids,kind,{jobId});}
  const selectedAgentModel=models.agent.find(item=>modelSelectionId(item)===modelIds.agent||item.id===modelIds.agent);
  const agentExecutionIssue=!modelCatalogs.agent.configurationReady||selectedAgentModel?.generationReady!==true;
  const agentReadinessText=modelsLoading.agent?'正在连接对话服务…':modelCatalogs.agent.error||(!selectedAgentModel||agentExecutionIssue?'对话暂时不可用，请重试。':'');
  const chatRetry=!modelsLoading.agent&&agentReadinessText?<button type="button" title={agentReadinessText} onClick={retryCatalog}>重新连接</button>:null;
  useEffect(() => { materialRef.current = materialGroups; }, [materialGroups]);
  useEffect(() => () => { Object.values(materialRef.current).flat().forEach(item => URL.revokeObjectURL(item.url)); if (noticeTimer.current) clearTimeout(noticeTimer.current); }, []);
  useEffect(() => {
    let active = true;
    let loading = false;
    const pinned=creation.video?.keepVideoModel===true;
    async function load() {
      if(loading)return;loading=true;
      const endpoints:Record<ModelKind,string> = {
        video:videoQuery,
        image:imageQuery,
        agent:'/api/commerce/models?kind=agent&operationId=agent.chat',
      };
      await Promise.allSettled(Object.entries(endpoints).map(async ([kind, url]) => {
        const modelKind=kind as ModelKind;
        // Agent preferences consume all three catalogs. Other editors only need
        // their own. Home, asset and gallery browsing need no editor catalog.
        if(tab!=='agent' && tab!==modelKind)return;
        if(!editorRestored||(modelKind==='video'&&videoRecovering)||(modelKind==='image'&&imageRecovering))return;
        const previous=loadedModelQueries.current[modelKind];
        if(previous?.url===url&&Date.now()-previous.at<25_000){
          setModelsLoading(current=>current[modelKind]?{...current,[modelKind]:false}:current);
          return;
        }
        if(previous?.url!==url)setModelsLoading(current=>current[modelKind]?current:{...current,[modelKind]:true});
        try {
          // Several editor effects may ask for one identical catalog before it arrives.
          const inflight=pendingModelQueries.current;
          let request=inflight.get(url);
          if(!request){
            request=fetch(url,{cache:'no-store',signal:AbortSignal.timeout(20000)})
              .then(response=>{if(!response.ok)throw Error(response.status===429?'RATE_LIMITED':modelKind);return response.json();})
              .finally(()=>inflight.delete(url));
            inflight.set(url,request);
          }
          const data=await request;
          if(!active)return;
          if(!Array.isArray(data?.models))throw Error('MODEL_DIRECTORY_UNAVAILABLE');
          const values: Model[] = data.models.filter((item: Model) => item && typeof item.id === 'string' && typeof item.displayName === 'string' && item.capabilities && typeof item.capabilities === 'object' &&(modelKind!=='video'||item.memberBilling?.unit==='output_second'&&item.generationReady===true&&item.modeCompatible!==false&&item.selectionCompatible!==false&&canConfigureModel(item)));
          if (!active) return;
          loadedModelQueries.current[modelKind]={url,at:Date.now()};
          if(modelKind==='video'&&data.memberVideoDirectory)for(const item of values){
            for(const id of item.memberChannelIds||[modelSelectionId(item)])videoSkuById.current.set(id,item.displayName);
          }
          setModels(current => ({ ...current, [modelKind]: values }));
          setModelIds(current => {
            // A new query can hide an incompatible deployment. Never substitute a
            // cheaper or similarly named channel in a routed reference draft.
            if(modelKind==='video'&&pinned&&current.video)return current;
            if(modelKind==='video'&&current.video&&data.pausedVideoIds?.includes(current.video))return current;
            const preferred=String(data.defaultCompatibleModelId||data.defaultModelId||'');
            const preferredModel=values.find(item=>item.id===preferred||modelSelectionId(item)===preferred);
            const preferredSelection=preferredModel?modelSelectionId(preferredModel):preferred;
            const selectedSku=modelKind==='video'&&data.memberVideoDirectory?videoSkuById.current.get(current.video):undefined;
            const sameSku=selectedSku?values.find(item=>item.displayName===selectedSku):undefined;
            const next=sameSku?modelSelectionId(sameSku):modelKind==='video'&&!data.memberVideoDirectory?availableModelId(values.map(item=>({...item,id:modelSelectionId(item)})),current[modelKind],preferredSelection):configuredModelId(values,current[modelKind],preferredSelection,modelKind==='video'&&data.userSelectable!==false);
            return {...current,[modelKind]:next};
          });
          setModelCatalogs(current=>({...current,[modelKind]:{pausedVideoIds:modelKind==='video'?data.pausedVideoIds:undefined,settingsOptions:data.settingsOptions,defaultModelId:data.defaultModelId,routeVersion:data.routeVersion,releaseVersion:data.releaseVersion,configurationReady:data.configurationReady===true,userSelectable:data.userSelectable!==false,error:modelKind==='video'&&!values.length&&!data.pausedVideoIds?.length?String(data.configurationMessage||''):''}}));
        } catch (reason) {
          if(active){
            delete loadedModelQueries.current[modelKind];
            const error=reason instanceof Error&&reason.message==='RATE_LIMITED'?'读取过于频繁，请稍后重试。':'模型目录暂时无法读取，请重试。';
            setModelCatalogs(current=>({...current,[modelKind]:{...current[modelKind],configurationReady:false,error}}));
          }
        }
        finally { if (active) setModelsLoading(current => ({ ...current, [modelKind]: false })); }
      }));
      loading=false;
    }
    // Recheck on return from a top-up and on opening the picker. Share any
    // ongoing request and keep the existing selection while refreshing.
    const refreshVideo=()=>{
      if(tab!=='video'||document.hidden)return;
      const previous=loadedModelQueries.current.video;
      if(previous&&Date.now()-previous.at>=5000)previous.at=0;
      void load();
    };
    if(tab==='video'&&modelOpen)refreshVideo();else void load();
    const timer=setInterval(()=>{if(!document.hidden)void load();},30000);
    window.addEventListener('focus',refreshVideo);
    document.addEventListener('visibilitychange',refreshVideo);
    return () => {
      active=false;clearInterval(timer);
      window.removeEventListener('focus',refreshVideo);
      document.removeEventListener('visibilitychange',refreshVideo);
    };
  }, [tab,imageQuery,videoQuery,editorRestored,imageRecovering,videoRecovering,catalogRetry,creation.video?.keepVideoModel,modelOpen]);
  const loadLibrary = useCallback(async () => {
    try { const rows = await listMaterials(); libraryRef.current.forEach(item => URL.revokeObjectURL(item.url)); const next = rows.sort((a, b) => b.createdAt - a.createdAt).map(item => ({ ...item, url: URL.createObjectURL(item.blob) })); libraryRef.current = next; setLibrary(next); }
    catch { showNotice('素材库暂时无法读取，请检查浏览器存储权限。'); }
  }, [showNotice]);
  useEffect(() => { void loadLibrary(); return () => libraryRef.current.forEach(item => URL.revokeObjectURL(item.url)); }, [loadLibrary]);
  function applyImageRailPath(path:string){
    const selected=imageRailSkillFromPath(path);if(!selected||selected.localId===imageSkillRef.current)return;
    const skill=IMAGE_SKILLS.find(value=>value.id===selected.localId&&!value.canvasOnly);if(!skill)throw Error('此图片技能尚不可用，请从 AI 图片页面重新选择');
    // Switching tools is a new creation. Only an explicit draft click or
    // a reload of this tab may hydrate a previous tool's prompt and files.
    if(tab==='image'&&!savedEditorDraft&&(prompt.trim()||materials.length)){
      const draft={...linkedEditor('image'),id:crypto.randomUUID(),title:selectedSkill.name};
      void updateDrafts(list=>{
        draft.number=Math.max(0,...list.filter(item=>item.kind==='image').map(item=>item.number||0))+1;
        return [draft,...list].slice(0,80);
      });
    }
    const snapshot:Draft={
      ...editorSnapshot('image'),creation:undefined,skillId:skill.id,prompt:'',materials:[],imageReferenceDocument:undefined
    };
    if(!startEditorRecovery(snapshot))throw Error('图片技能与草稿尚未保存，仍停留在原入口');
    setPickerSlot(null);setSkillOpen(false);setSelectedDraft('');setSelectedJobId('editing');
  }
  function applyWorkspacePath(path:string,fromBrowser=false){
    setReviewSession(null);setPinnedNav('');setHomeImagePicker(false);
    const internalPath=commerceInternalPath(path);
    applyImageRailPath(internalPath);
    const url=new URL(internalPath,window.location.origin),routes:Record<string,CommerceTab>={'/agent-chat':'agent','/toolbox/video-generation':'video','/toolbox/image-generation':'image','/canvas':'canvas','/assets':'assets'};
    setRequestedDraftId(url.pathname===videoPath?url.searchParams.get('canaryJob')||'':'');
    const market=url.pathname==='/skills'?resolveMarketEntry(url,workspaceInputs.get(ownerKey+':new-skill')):null;
    setSkillView(market?.view??url.searchParams.get('view')??'');
    setSkillService(market?.service??'');
    setSkillDraft(market?.draft??null);
    if(url.pathname==='/agent-chat'){
      selectChatThread(url.searchParams.get('conversation'));
      url.searchParams.set('conversation',currentConversation.current);
      const skill=url.searchParams.get('skill');
      railChat.current=skill&&builtinSkills.some(item=>item.id===skill)
        ?{owner:ownerKey,thread:currentConversation.current,skill}:null;
    }
    setAgentSkillId(url.pathname==='/agent-chat'?url.searchParams.get('skill')||'':'');
    if(url.pathname!==videoPath)workspaceInputs.delete(ownerKey+':home-director-brief');
    setExtraView(['/skills','/characters'].includes(url.pathname)?url.pathname.slice(1):'');
    const videoRoute=videoRouteState(url.searchParams);
    const defaultVideoEntry=url.pathname===videoPath&&videoRoute.direct;
    if(defaultVideoEntry){
      setHelperMode(false);
      if(videoRoute.resetDirector&&!boundVideoApplication&&!referenceRecovery.current.get('video')){
        if(director!=='default-director'){
          setHelperConversationId(directorThreadFor(director,'default-director',helperConversationId));
          setModelIds(current=>({...current,agent:''}));
        }
        setDirector('default-director');
        if(fromBrowser||url.searchParams.get('mode')==='direct')setMaterialsFor('video',current=>current.map(m=>({...m,slot:directSlot(m)})));
      }
    }
    setStudioScene(url.pathname===videoPath?url.searchParams.get('scene')||'':'');
    setLibraryView(url.searchParams.get('tab')||'materials');
    setStudioMode(url.searchParams.get('mode')||(defaultVideoEntry?'direct':''));
    setEditId(url.searchParams.get('editId')||'');
    setStudioGroup(url.searchParams.get('group')||'');setStudioProjectId(url.searchParams.get('projectId')||'');setStudioVersionId(url.searchParams.get('versionId')||'');
    workspacePath.current=commerceBrowserPath(url.pathname+url.search);
    if(fromBrowser&&(market||url.pathname==='/agent-chat')&&window.location.pathname+window.location.search!==workspacePath.current)
      window.history.replaceState(window.history.state,'',workspacePath.current);
    setReferenceProjectOpen((url.pathname===videoPath&&url.searchParams.get('project')==='reference')||(url.pathname==='/toolbox/hot-video-remix'&&url.searchParams.get('mode')!=='batch'&&!!(url.searchParams.get('mode')||url.searchParams.get('projectId'))));
    const tools:Record<string,string>={'/toolbox/video-watermark-remove':'水印擦除','/toolbox/video-subtitle-erase':'字幕擦除','/toolbox/video-quality-enhance':'画质增强','/toolbox/video-face-mosaic':'人脸打码','/toolbox/video-editor':'剪辑台'};
    const nextDepth=url.pathname==='/toolbox/depth-video-clone',nextDetail=url.pathname==='/toolbox/ecommerce-image-set',nextHotRemix=url.pathname==='/toolbox/hot-video-remix',nextVoice=url.pathname==='/toolbox/voice-synthesis',nextUtility=tools[url.pathname]||'';
    const next=nextDepth||nextUtility?'video':nextDetail?'image':routes[url.pathname]||'home';
    const previous=currentTab.current;if(previous!==next&&['image','video','agent'].includes(previous)&&referenceRecovery.current.pause(previous as RecoveryKind))refreshRecovery();currentTab.current=next;
    depthOpenRef.current=nextDepth;detailOpenRef.current=nextDetail;setDepthOpen(nextDepth);setDetailOpen(nextDetail);setHotRemixOpen(nextHotRemix);setVoiceOpen(nextVoice);setDepthSessionId(nextDepth?url.searchParams.get('session')||'':'');setUtility(nextUtility);setUtilityAssetId(nextUtility?url.searchParams.get('assetId')||'':'');setTab(next);
    if(next!=='canvas'){setDetailTemplate(0);setReplyInputs(null);}setModelOpen(false);setDirectorOpen(url.pathname===videoPath&&Object.values(groupKeys).includes(url.searchParams.get('group')||''));setEditorExpanded(false);
    const showImagePicker=url.pathname===imagePath&&url.searchParams.get('skill_panel')==='open'&&!url.searchParams.has('tool');
    setHomeImagePicker(showImagePicker);setSkillOpen(showImagePicker);setSettingsOpen(false);setMentionOpen(false);
    if(url.pathname===videoPath&&url.searchParams.has('group')||url.pathname===imagePath&&url.searchParams.has('tool')){setSelectedJobId('editing');setPreviewTab('预览');}
    if(next==='image'){
      const resume=resumeImageJob.current;
      if(resume)setSelectedJobId(resume);
      setShowImageExample(!resume);setPreviewTab('预览');
    }
    resumeImageJob.current='';
  }
  // A read-only visit to a turn must not become the next direct video's
  // references. Only leave after a changed draft has a durable local copy.
  const directorEditRevision=useRef(0);
  const revisionModel=plainNote?null:modelIds.video;
  const revisionDuration=plainNote?null:duration;
  useLayoutEffect(()=>{directorEditRevision.current++;},[
    helperConversationId,helperMode,helperPrompt,prompts.video,materialGroups.video,
    scriptDuration,scriptLanguage,videoGenerateAudio,revisionModel,director,revisionDuration,
    aspectRatios.video,resolutions.video,ownerKey,scriptSourceJobId
  ]);
  function leaveMediaVisit(path:string,attempt:number):Promise<void>|undefined{
    if((tab!=='video'&&tab!=='image')||studioProjectId||utility||depthOpen||detailOpen||storyboardOpen||groupBuyOpen||hotRemixOpen||voiceOpen)return;
    const kind=tab,target=new URL(commerceInternalPath(path),window.location.origin);
    const pending=referenceRecovery.current.get(kind);
    const destination=pending&&kind==='video'&&target.pathname===videoPath
      ?resolveDirectorRoute(target.searchParams.get('scene')||'',directorCards)?.selection:undefined;
    const changingDirector=leavesDirectorRecovery(target,pending?.snapshot.director,destination);
    if(!leavesMediaVisit(kind,target)&&!changingDirector)return;
    if(assistApplying||addingFiles||pasting.current)throw Error('正在处理素材，请稍后再切换。');
    const leavingOriginal=kind==='video'&&readOnlyRecovery&&pending?.snapshot.helperConversationId===helperConversationId;
    const finish=()=>{
      if(kind==='image'){
        const blank={...editorSnapshot('image'),id:crypto.randomUUID(),skillId:'default',creation:undefined,
          prompt:'',materials:[],imageReferenceDocument:undefined};
        if(!startEditorRecovery(blank))throw Error('图片编辑区未能重置，请重试。');
        setPickerSlot(null);setSelectedJobId('editing');setSelectedDraft('');setPreviewTab('预览');setShowImageExample(true);
      }else{
        if(changingDirector)appliedRouteScene.current='';
        freshVideoInput('',[]);
        setFocusTurn('');setHistoryRevision('');setTurnOrigin(undefined);setScriptView('auto');
      }
    };
    // Keep a read-only history visit out of the draft list. An exited director
    // can still have unsent instructions even when the direct editor is empty.
    const unchanged=kind==='image'?matchesImageJob(selectedJob):showingOriginalTurn&&!prompts.video.trim();
    const empty=!prompts[kind].trim()&&!materialRef.current[kind].length&&
      (kind==='image'||!helperPrompt.trim()&&(!openedTurn||!helperMode));
    if(leavingOriginal||(!pending&&(savedEditorDraft||unchanged||empty))){
      finish();return;
    }
    const revision=directorEditRevision.current,signature=submitSignature.current;
    const changed=()=>signature!==submitSignature.current||(kind==='video'&&revision!==directorEditRevision.current);
    const title=kind==='image'?selectedSkill.name:sceneCard?.name||directorSpec.name;
    const draft:Draft={...(pending?.snapshot??linkedEditor(kind)),id:crypto.randomUUID(),title};
    return updateDrafts(list=>{
      if(attempt!==navigationSequence.current||changed())return list;
      if(kind==='video'&&list.some(item=>sameDirectorNote(item,draft)))return list;
      if(list.length>=80)throw Error('草稿已满');
      draft.number=Math.max(0,...list.filter(item=>item.kind===kind).map(item=>item.number||0))+1;
      return [draft,...list];
    }).then(saved=>{
      if(attempt!==navigationSequence.current)return;
      if(!saved)throw Error('未能保存创作草稿，原稿已保留，请检查草稿数量和浏览器空间。');
      if(changed())throw Error('创作内容已变化，请重新切换。');
      finish();
    });
  }
  const applyBrowserRoute=useEffectEvent(async(path:string,attempt:number)=>{
    const saving=leaveMediaVisit(path,attempt);
    if(saving)await saving;
    if(attempt!==navigationSequence.current)return;
    // Back across a reload can restore a *different* App Router page (the
    // root and catch-all have separate lifetimes). Let its mounted workspace
    // apply that entry. The outgoing page must not create a clickable home.
    const entry=window.history.state?.commerceEntry;
    if(entry&&entry!==nativeEntry.current&&path===COMMERCE_BASE_PATH&&entry===COMMERCE_BASE_PATH)return;
    applyWorkspacePath(path,true);
  });
  useEffect(()=>{
    nativeEntry.current=window.location.pathname;
    if(nativeEntry.current===COMMERCE_BASE_PATH){
      window.history.replaceState({...window.history.state,commerceEntry:nativeEntry.current},'',window.location.href);
    }
    const sync=async()=>{const path=window.location.pathname+window.location.search,oldPath=workspacePath.current;if(path!==oldPath&&groupLeave.current&&!groupLeave.current()){window.history.pushState(null,'',oldPath);return;}const attempt=++navigationSequence.current;const leave=depthOpenRef.current?depthBeforeLeave.current:detailOpenRef.current?detailBeforeLeave.current:null;try{if(leave&&oldPath!==path&&!await leave()){if(attempt===navigationSequence.current)window.history.pushState(null,'',oldPath);return;}if(attempt===navigationSequence.current)await applyBrowserRoute(path,attempt);}catch(error){if(attempt===navigationSequence.current){window.history.pushState(null,'',oldPath);showNotice('当前内容尚未保存：'+(error as Error).message);}}};
    // A browser back after a hard reload may replace the Next page. Commit the
    // visible tab with that transition, never offer a transient home editor
    // whose async completion would push a URL from an unmounted workspace.
    const restore=()=>startTransition(()=>{void sync();});
    void sync();
    window.addEventListener('popstate',restore);
    return()=>{navigationSequence.current++;window.removeEventListener('popstate',restore);};
  },[]);
  async function guardedNavigation(commit:()=>void,destination?:string){
    if(groupLeave.current&&!groupLeave.current())return false;
    const attempt=++navigationSequence.current;
    const leave=depthOpenRef.current?depthBeforeLeave.current:detailOpenRef.current?detailBeforeLeave.current:null;
    try{
      if(leave&&!await leave())return false;
      if(attempt!==navigationSequence.current)return false;
      const saving=destination?leaveMediaVisit(destination,attempt):undefined;
      if(saving)await saving;
      if(attempt!==navigationSequence.current)return false;
      commit();return true;
    }catch(error){showNotice('当前内容尚未保存：'+(error as Error).message);return false;}
  }
  function navigatePath(path:string){
    if(commerceInternalPath(path)==='/characters'){
      const prev=commerceInternalPath(workspacePath.current);
      roleReturn.current=prev.startsWith(videoPath)||prev.startsWith(imagePath)?prev:videoPath;
    }
    return guardedNavigation(()=>{
      applyWorkspacePath(path);
      const browserPath=workspacePath.current;
      if(window.location.pathname+window.location.search!==browserPath)window.history.pushState({commerceEntry:nativeEntry.current},'',browserPath);
    },path);
  }
  function openSkillDraft(text:string){const draft={id:'custom-'+crypto.randomUUID(),text};workspaceInputs.set(ownerKey+':new-skill',JSON.stringify(draft));void navigatePath('/skills?view=save');}
  function forgetChatDraft(thread:string){
    const key=chatKey+':'+thread;
    workspaceInputs.delete(key);
    try{localStorage.removeItem(key);}catch{/* The in-memory draft has been cleared. */}
  }
  function selectChatThread(requested:string|null){
    const last=readEditorRecord(chatKey+':current');
    const thread=requested||currentConversation.current||(isMemberConversationId(last)?last:crypto.randomUUID());
    if(!isMemberConversationId(thread))throw Error('会话编号无效');
    if(currentConversation.current===thread)return;
    // A draft from before thread scoping can only resume in an unaddressed workspace.
    const legacy=!requested&&!last&&!currentConversation.current?readEditorRecord(chatKey):null;
    const saved=readEditorRecord(chatKey+':'+thread)||legacy;
    referenceRecovery.current.cancel('agent');
    currentConversation.current=thread;setConversationId(thread);
    setSelectedDraft('');setPickerSlot(null);
    const blank:Draft={...editorSnapshot('agent'),prompt:'',materials:[],agent:{
      scenarioId:'ecommerce',product:{name:'',audience:'',sellingPoints:'',specifications:'',language:'简体中文'},panels:[...DETAIL_PANELS],confirmed:false
    }};
    let draft=blank;
    if(saved)try{
      const data=JSON.parse(saved);
      if(data?.kind!=='agent'||typeof data.prompt!=='string'||!Array.isArray(data.materials)||data.materials.length>15||
        data.materials.some((ref:MaterialReference)=>!ref||typeof ref.id!=='string'||typeof ref.slot!=='string'||typeof ref.name!=='string'||typeof ref.type!=='string'||ref.serverId!==undefined&&typeof ref.serverId!=='string'))throw Error();
      draft={...blank,creation:readCreationTask(data.creation,ownerKey),prompt:data.prompt,materials:data.materials,modelId:data.modelId||blank.modelId,
        agent:data.agent?.product&&Array.isArray(data.agent.panels)?data.agent:blank.agent};
    }catch{showNotice('这条会话的草稿无法读取，请重新输入');}
    if(!startEditorRecovery(draft)){
      setPrompts(v=>({...v,agent:''}));clearMaterials('agent');
    }
  }
  function openWorkThread(id:string){
    void runtime.refresh();
    void openMemberChat(id);
  }
  async function openMemberChat(id?:string){
    return navigatePath('/agent-chat?conversation='+encodeURIComponent(id||crypto.randomUUID()));
  }
  async function showOriginal(job:UIJob){
    if(job.input.kind==='agent'){
      if(job.input.purpose==='director'){
        if(await navigatePath(videoPath)){setHelperConversationId(job.input.conversationId||'');setHelperMode(true);}
      }else if(job.input.conversationId)await openMemberChat(job.input.conversationId);
      return;
    }
    if(await navigatePath(job.input.kind==='image'?imagePath:videoPath+'?mode=direct')){
      setSelectedJobId(job.id);setPreviewTab('预览');setShowImageExample(false);setQueueOpen(true);
    }
  }
  async function renameMemberChat(id:string,title:string){
    await api('/api/commerce/conversations',{id,title},'PATCH');
    await runtime.refresh();
  }
  async function deleteMemberChat(id:string){
    await api('/api/commerce/conversations',{id},'DELETE');
    forgetChatDraft(id);
    if(currentConversation.current===id){
      if(currentTab.current==='agent')await openMemberChat();
      else selectChatThread(crypto.randomUUID());
    }
    await runtime.refresh();
  }
  function navigate(next: CommerceTab) { const routes={home:'/',agent:'/agent-chat',video:'/toolbox/video-generation',image:'/toolbox/image-generation',canvas:'/canvas',assets:'/assets'};return navigatePath(routes[next]); }
  function navigateRail(next: CommerceTab) {
    const chat=railChat.current;
    if(next==='agent'&&chat&&chat.owner===ownerKey&&chat.thread===currentConversation.current){
      if(currentTab.current==='agent'&&agentSkill?.id===chat.skill)return Promise.resolve(true);
      return navigatePath('/agent-chat?'+new URLSearchParams({conversation:chat.thread,skill:chat.skill}));
    }
    return next==='video'?navigatePath(videoPath+'?mode=direct'):navigate(next);
  }
  function openSkill(skill: CommerceSkill) {
    if(blockPendingReferences('image'))return;
    if(imageSkillRef.current!=='default'&&imageKeys[skill.id]){
      setSkillOpen(false);void navigatePath(imagePath+'?tool='+encodeURIComponent(imageKeys[skill.id]));return;
    }
    // An explicit in-editor choice can use the prompt and references the
    // member just entered in the generic composer.
    setSelectedJobId('editing');setSkillOpen(false);imageSkillRef.current=skill.id;setSkillId(skill.id);
    setMaterialsFor('image',assignOpenImageSlots(materialRef.current.image,getImageInputContract(skill.id).slots));
    setShowImageExample(true);void navigatePath(imageKeys[skill.id]?imagePath+'?tool='+encodeURIComponent(imageKeys[skill.id]):imagePath);setSelectedDraft('');
  }
  function homeInputReady(){
    if(!homeReady)return false;
    if(homeDocument.current.mentions.some(m=>m.status==='missing'||m.status==='unassigned')){showNotice('请删除失效的 @图片 引用并重新选择对应图片');return false;}
    return true;
  }
  async function transferHome(kind:'agent'|'video'|'image',scene?:string,preset=''){
    if(transferring.current||!homeInputReady())return false;
    try{
      const items=materialRef.current.home;
      const home=homeDocument.current;
      const goal=home.text.trim()?home.text:preset;
      const mapping=kind==='agent'&&home.mentions.length?items.flatMap((item,index)=>
        item.type.startsWith('image/')?['@图片'+items.slice(0,index+1).filter(v=>v.type.startsWith('image/')).length+' 对应第 '+(index+1)+' 份参考素材']:[]):[];
      const text=kind==='video'&&home.text.trim()?homeTransferPlan(items,home,'video').text:[goal,...mapping].join('\n');
      const task=reviseCreation(beginCreation(ownerKey,'home',goal,{
        id:homeCreationId.current||undefined,scene,skill:homeSkill?.id
      }),'home',items);
      if(kind==='video'&&items.some(m=>m.type.startsWith('audio/'))){
        if(!window.confirm('将首页所选音频用作视频声音参考？音频不会交给聊天模型听写。'))return false;
        task.sources=task.sources.map(m=>m.type.startsWith('audio/')?{...m,slot:VIDEO_SOUND_REFERENCE}:m);
      }
      if(kind!=='agent')return await continueInMedia(kind,task,text,goal===home.text?home:undefined);
      const next=projectCreation(task,'agent'),thread=crypto.randomUUID();
      selectChatThread(thread);
      return startEditorRecovery({...editorSnapshot('agent'),prompt:text,materials:next.materials,
        creation:{...next.task,thread,chatCheckpoint:chatCheckpoint(text,next.materials)},agent:{
          scenarioId:'ecommerce',product:{name:'',audience:'',sellingPoints:'',specifications:'',language:'简体中文'},
          panels:[...DETAIL_PANELS],confirmed:false}});
    }catch(error){showNotice((error as Error).message);return false;}
  }
  const remixChooser=useRef<HTMLDialogElement>(null);
  function openRemix(){
    if(isStudioHome&&!homeInputReady())return;
    if(!remixChooser.current?.open)remixChooser.current?.showModal();
  }
  const homeTransfer=useRef<{signature:string;requestId:string;busy:boolean}|null>(null);
  async function openCreatorProject(kind:'replicate'|'detail',path:string,instruction:string,source:'home'|'agent'='home',approach:'shots'|'original'|'depth'|'elements'='shots'){
    const readItems=()=>materialRef.current[source];
    const items=readItems(),thread=source==='agent'?currentConversation.current:'';
    const readInput=()=>source==='home'?homeDocument.current.text:promptValues.current.agent;
    const openingText=readInput();
    const isDetail=kind==='detail';
    const isDepth=!isDetail&&path.startsWith('/toolbox/depth-video-clone');
    if(instruction.length>4000){showNotice('创作要求最多 4000 字，请精简后重试');return;}
    const videos=items.filter(item=>item.type.startsWith('video/'));
    const images=items.filter(item=>item.type.startsWith('image/'));
    const audio=items.filter(item=>item.type.startsWith('audio/'));
    if(isDetail&&(items.length>5||items.length!==images.length)){showNotice('商详套图支持最多 5 张商品图片，请调整素材');return;}
    if(isDepth&&(videos.length>1||images.length>9||audio.length>1||videos.length+images.length+audio.length!==items.length)){
      showNotice('请保留最多 1 条参考视频、9 张商品图和 1 条参考音。');return;
    }
    if(!isDetail&&!isDepth&&(videos.length>1||images.length>9||videos.length+images.length!==items.length)){
      showNotice('爆款裂变支持 1 条参考视频和最多 9 张商品图，请移除多余或不支持的素材');return;
    }
    const signatureOf=(values:Material[])=>JSON.stringify([source,thread,kind,approach,instruction,values.map(item=>[item.id,item.serverId,item.type,item.slot])]);
    const signature=signatureOf(items),previous=homeTransfer.current;
    if(previous?.busy&&previous.signature===signature)return;
    const operation={signature,requestId:previous?.signature===signature?previous.requestId:crypto.randomUUID(),busy:true};
    homeTransfer.current=operation;
    const sequence=navigationSequence.current;
    const current=()=>homeTransfer.current===operation&&sequence===navigationSequence.current&&currentTab.current===source&&
      (source!=='agent'||thread===currentConversation.current)&&openingText===readInput()&&signature===signatureOf(readItems());
    try{
      const plan=source==='home'&&(isDetail||isDepth)
        ?homeTransferPlan(items,homeDocument.current,isDetail?'detail':'depth'):null;
      const note=plan&&openingText.trim()?plan.text:instruction;
      if(note.length>4000)throw Error('调整图片编号后超过 4000 字，请精简创作要求。');
      const productAssetIds:string[]=[];
      let videoAssetId:string|undefined;
      let voiceAssetId:string|undefined;
      for(const item of items){
        if(!current())return;
        let id=item.serverId||incomingUploads.current.get(item);
        if(!id){
          id=(await runtime.upload(localMaterialFile(item))).id;
          incomingUploads.current.set(item,id);
        }
        if(item.type.startsWith('video/'))videoAssetId=id;
        else if(item.type.startsWith('audio/'))voiceAssetId=id;
        else productAssetIds.push(id);
      }
      if(!current())return;
      const result=await api<{session:{id:string}}>(isDepth?'/api/commerce/depth-video-clones':isDetail?'/api/commerce/detail-sets':'/api/commerce/prompt-assist',
        isDepth?{action:'open',contextId:operation.requestId,elementMode:approach==='elements',remixMethod:approach==='shots'||approach==='original'?approach:undefined,initial:{
          videoAssetId,instruction:note,references:[...productAssetIds.map((id,i)=>({id,slot:plan?.slots[i]||'product'})),...(voiceAssetId?[{id:voiceAssetId,slot:'voice'}]:[])]
        }}:
        isDetail?{action:'open',contextId:operation.requestId,references:productAssetIds.map((id,i)=>({id,slot:plan?.slots[i]||'reference'})),instruction:note}:
          {action:'open-reference',approach,newRequestId:operation.requestId,initialInstruction:instruction,
            initialMedia:items.length?{videoAssetId,productAssetIds:productAssetIds.length?productAssetIds:undefined}:undefined});
      if(!current())return;
      const destination=new URL(path,window.location.origin);
      destination.searchParams.set(isDepth?'session':'projectId',result.session.id);
      if(await navigatePath(destination.pathname+destination.search)&&homeTransfer.current===operation)homeTransfer.current=null;
    }catch(error){if(current())showNotice((error as Error).message);}
    finally{operation.busy=false;}
  }
  const openCreativeSkill:OpenCreativeSkill=async(skill,choice)=>{
    if(currentTab.current!=='agent'||currentConversation.current!==conversationId||!skill.route)return;
    if(blockPendingReferences('agent'))return;
    const raw=promptValues.current.agent,original=materialRef.current.agent;
    const tool=creationIntake(raw,original,skill.id);
    const referenceSkill=['reverse-video','replicate-video','viral-breakdown'].includes(skill.id);
    // A selected reference skill owns the request. Keep explicit conflicting commands and edits blocked.
    const referenceBrief=referenceSkill&&!raw.trimStart().startsWith('@')&&['script','video','reference'].includes(tool.goal);
    if(tool.issue&&!referenceBrief&&tool.goal!=='auto'&&(raw.trim()||original.length))throw Error(tool.issue);
    const edit=skill.id==='content-clips'||skill.id==='video-mix';
    const request=edit?stripCreationCommand(raw):raw;
    const items=edit?original.filter(item=>item.slot!==FACTS_ONLY):original;
    if(referenceSkill&&items.some(item=>item.slot===FACTS_ONLY))throw Error('参数截图仅用于核对，不能用作视频参考图。请移除参数截图，保留原片和替换素材。');
    if(['segment-picture','content-clips','video-mix'].includes(skill.id)){
      const kind=skill.id==='video-mix'?'mix':skill.id==='segment-picture'?'replace':'clips';
      const videos=items.filter(item=>item.type.startsWith('video/')),audio=items.filter(item=>item.type.startsWith('audio/'));
      if(kind==='mix'){
        if(videos.length>3||audio.length>1||videos.length+audio.length!==items.length)throw Error('混剪支持最多 3 条视频和 1 条背景音乐，请移除多余或不支持的素材。');
      }else if(items.length>1||videos.length!==items.length)throw Error(kind==='replace'?'请只添加一条要修改的原片，替换视频可在剪辑台选择。':'内容切片只接受一条原视频，请先移除其他附件。');
      if(request.length>(kind==='replace'?600:12000))throw Error(kind==='replace'?'片段修改要求最多 600 字':'剪辑要求最多 12000 字');
      if(!items.length&&!request.trim()){await navigatePath(skill.route);return;}
      const sequence=navigationSequence.current;
      const current=()=>sequence===navigationSequence.current&&currentTab.current==='agent'&&currentConversation.current===conversationId&&
        promptValues.current.agent===raw&&materialRef.current.agent.length===original.length&&original.every((m,i)=>{
          const active=materialRef.current.agent[i];
          return active?.id===m.id&&active.slot===m.slot&&active.serverId===m.serverId&&active.type===m.type;
        });
      let settings:Parameters<typeof keepEditBrief>[1]['settings'];
      if(kind==='mix'&&needsFullFrame(request)){
        const frames=await Promise.all(videos.map(originalFrame));
        if(!current())return;
        const aspectRatio=fullFrameRatio(frames,request);
        const total=Math.floor(frames.reduce((sum,frame)=>sum+frame.duration,0)*100)/100;
        if(total<2)throw Error('混剪需要至少 2 秒原片，请补充素材。');
        const length=targetLength(request);
        if(length.issue)throw Error(length.issue);
        if(length.seconds!==undefined&&(length.seconds<2||length.seconds>60||length.seconds>total))
          throw Error('完整保留原片时，请将成片时长设为 2 至 '+Math.min(60,total)+' 秒，或补充原片。');
        settings={aspectRatio,targetDuration:length.seconds??Math.min(30,total),clipMode:'automatic',clipDrafts:[],
          preserveSourceAudio:true,bgmVolume:0.18};
      }
      const sources:string[]=[];
      let music:string|undefined;
      for(const item of items){
        const id=item.serverId||incomingUploads.current.get(item)||(await runtime.upload(localMaterialFile(item))).id;
        incomingUploads.current.set(item,id);
        if(!current())return;
        if(item.type.startsWith('audio/'))music=id;
        else sources.push(id);
      }
      if(new Set(sources).size!==sources.length)throw Error('请只添加一次同一条视频，进入混剪后可重复选取它的不同片段。');
      if(!current())return;
      const editId=await keepEditBrief(ownerKey,{id:crypto.randomUUID(),thread:conversationId,kind,note:request,sources,music,settings});
      if(current())await navigatePath(skill.route+(skill.route.includes('?')?'&':'?')+'editId='+editId);
      return;
    }
    if(skill.id==='detail-set'||referenceSkill){
      const kind=skill.id==='detail-set'?'detail':'replicate';
      const mode=skill.id==='replicate-video'&&typeof choice==='string'?choice:'shots';
      const path=kind==='detail'?scenarioPath.detail:
        skill.id==='replicate-video'?'/toolbox/depth-video-clone'+(mode==='depth'?'':'?mode='+mode):
        '/toolbox/hot-video-remix?mode='+mode;
      if(!items.length&&!request.trim()){await navigatePath(path);return;}
      await openCreatorProject(kind,path,request,'agent',mode);
      return;
    }
    if(skill.id!=='brand-logo'){await navigatePath(skill.route);return;}
    if(!choice||typeof choice!=='object')throw Error('请填写品牌需求');
    const {brand,industry,palette,wordmark}=choice;
    const name=brand.trim();
    if(wordmark&&!name)throw Error('请填写要呈现在标志上的品牌名称');
    if(!name&&!request.trim()&&!industry.trim()&&!items.length)throw Error('请填写品牌、行业或设计要求，也可以添加参考图');
    const maximum=getImageInputContract('default').mediaMaxCount.image;
    if(items.length>maximum||items.some(i=>!i.type.startsWith('image/')))throw Error('品牌设计仅接受图片，最多 '+maximum+' 张');
    const prompt=[
      '为品牌创作一款原创、轮廓清晰、缩小后仍可辨识的平面标志。用纯白底、方形构图、居中留边，只展示一个完整方案。不要样机、包装、界面或水印。',
      name&&'品牌名称为「'+name+'」。',
      industry.trim()&&'业务与受众为'+industry.trim()+'。',
      palette.trim()?'主色与配色为'+palette.trim()+'。':'控制在一至两种主色，并考虑单色印刷。',
      items.length?'结合参考图提取品牌特征，按指定范围精修已有图稿，保持未要求改动的识别特征。':'优先用独特的几何轮廓表达品牌意象。',
      request.trim(),
      wordmark?'文字只保留「'+name+'」，核对文字、顺序和大小写，不添加标语。':'仅绘制图形标记，不出现文字、字母、数字或标语。'
    ].filter(Boolean).join('\n');
    if(prompt.length>imagePromptLimit)throw Error('设计要求过长，请精简文字后重试');
    const sequence=navigationSequence.current;
    const saved=imageToolDraft('default');
    if(saved&&(saved.prompt||saved.materials.length)){
      const prior={...saved,title:'切换品牌设计前的图片',id:crypto.randomUUID()};
      const kept=await updateDrafts(current=>current.some(d=>d.kind==='image'&&d.skillId==='default'&&d.prompt===prior.prompt&&JSON.stringify(d.materials)===JSON.stringify(prior.materials))?current:[prior,...current]);
      if(!kept)return;
    }
    if(sequence!==navigationSequence.current||currentConversation.current!==conversationId||request!==promptValues.current.agent||items!==materialRef.current.agent)return;
    const refs=items.map(({id,name,type,serverId})=>({id,name,type,serverId,slot:'reference'}));
    const snapshot:Draft={...editorSnapshot('image'),id:crypto.randomUUID(),title:'品牌 Logo 设计',skillId:'default',aspectRatio:'1:1',format:'PNG',materials:refs,prompt,
      imageReferenceDocument:createImageReferenceDocument(prompt,imageEditorReferences(refs),['reference'])};
    if(!startEditorRecovery(snapshot))return;
    setSelectedJobId('editing');setSelectedDraft('');setSkillOpen(false);
    await navigatePath(imagePath);
  };
  async function chooseScenario(id:string,method?:'depth'|'elements'|'shots'|'original') {
    const path=scenarioPath[id];if(!path||!homeInputReady())return;
    const scenario=scenarios.find(item=>item.id===id);
    const baselinePrompt=SCENARIOS.find(item=>item.id===id)?.prompt;
    const preset=scenario?.prompt!==baselinePrompt?scenario?.prompt.trim()||'':'';
    const homeText=homeDocument.current.text;
    if(id==='detail'||id==='replicate'){
      // Only explicit history links may resume a project. A blank home entry also gets its own session.
      const note=homeText.trim()?homeText:preset;
      const chooser=id==='replicate'&&!method&&!note&&!materialRef.current.home.length;
      method??='depth';
      const destination=id==='detail'?path:chooser?path+'?choose=1':method==='depth'?path:
        path+'?mode='+method;
      await openCreatorProject(id,destination,note,'home',id==='replicate'?method:'shots');
      return;
    }
    if(path===imagePath||path.startsWith(videoPath)){
      const kind=path===imagePath?'image':'video';
      if(!await transferHome(kind,id,preset))return;
      if(kind==='video'){
        const brief=promptValues.current.video;
        workspaceInputs.set(ownerKey+':home-director-brief',brief||'');
      } else if(!homeText.trim()&&preset&&!promptValues.current.image.trim())setPrompts(current=>({...current,image:preset}));
    }
    void navigatePath(id==='image-create'?path+'?skill_panel=open':path);setSelectedTemplate(null);
  }
  function clearMaterials(kind:CommerceTab=tab) { if(['image','video','agent'].includes(kind)){referenceRecovery.current.cancel(kind as RecoveryKind);if(kind==='video')assistRestorePending.current=false;refreshRecovery();}replaceEditorMaterials(kind,[]); }
  const selectionContext=tab==='video'?[tab,director,helperMode?'director':'direct',helperConversationId].join('|'):tab;
  const [pickerContext,setPickerContext]=useState('');
  function openUpload(slot:MaterialSlot){
    if(blockPendingReferences())return;
    const target=videoPickerSlot(slot);
    inputSlot.current=target;
    setPickerContext(selectionContext);
    setPickerSlot(target);
  }
  const roleMention=useRef<{at:number;prompt:string;owner:string}|null>(null);
  function pickHomeRole(at:number){
    if(!homeReady||tab!=='home'||blockPendingReferences())return;
    if(materialRef.current.home.length>=12){showNotice('最多添加 12 份素材，请先移除一份。');return;}
    roleMention.current={at,prompt:homeDocument.current.text,owner:ownerKey};
    setPickerCollection('roles');
    openUpload({id:'home-role',label:'角色',min:1,max:1,kinds:['image']});
  }
  const pickedActor=tab==='video'&&pickerSlot?.kinds.includes('image')&&(helperMode||directorSceneActive)
    ?(helperMode?directorMaterialSlots:slots).find(item=>item.label==='角色'&&item.kinds.includes('image')):undefined;
  const roleSlot=pickedActor?videoPickerSlot(pickedActor):undefined;
  const availableVoiceSlot=tab==='video'&&(!!roleSlot||pickerSlot?.label==='角色')&&(helperMode||videoCapabilities?.supportsAudioInput)
    ?(helperMode?directorMaterialSlots:slots).find(item=>item.kinds.includes('audio')&&item.max>0):undefined;
  const castVoiceSlot=availableVoiceSlot&&{...availableVoiceSlot,max:Math.min(availableVoiceSlot.max,helperMode?DIRECTOR_MEDIA_LIMITS.audio:Number(videoCapabilities?.maxReferenceAudios??0))};
  const plainImageSlot=helperMode&&tab==='video'&&pickerSlot?.label==='角色'&&productSlot&&productSlot.key!==pickerSlot.id
    ?videoPickerSlot(slotFromObserved(productSlot)):undefined;
  const editLane=tab==='video'&&!!pickerSlot&&(helperMode||directorSceneActive&&!model?.capabilities.showLastFrame);
  function arrangeDirectorFiles(files:Material[]){
    return orderDirectorSelection(files,item=>item.slot===sceneCharacterSlot||item.slot==='character'||item.slot===nativeActor?.key);
  }
  function usePickedAssets(assets:PickedAsset[],discard=new Set<string>()){
    if(pickerSlot?.id==='home-role'){
      const target=roleMention.current,asset=assets[0],items=materialRef.current.home;
      if(!target||target.owner!==ownerKey||tab!=='home'||homeDocument.current.text!==target.prompt||!['@','＠'].includes(target.prompt[target.at])){
        setPickerSlot(null);showNotice('输入内容已变化，请重新输入 @ 选择角色。');return;
      }
      if(assets.length!==1||!asset?.type.startsWith('image/')){showNotice('请选择一张角色图。');return;}
      const images=homeImages(items),existing=images.findIndex(i=>i.assetId===asset.id);
      const token='@图片'+(existing<0?images.length+1:existing+1)+' ';
      const text=target.prompt.slice(0,target.at)+token+target.prompt.slice(target.at+1);
      if(text.length>10000){showNotice('加入角色后超过 10000 字，请先精简文案。');return;}
      setMaterialsFor('home',existing<0?[...items,{id:crypto.randomUUID(),serverId:asset.id,name:asset.name,
        type:asset.type,size:asset.size,url:asset.url,slot:'character'}]:items.map(item=>item.serverId===asset.id?{...item,slot:'character'}:item));
      setPrompts(previous=>({...previous,home:text}));roleMention.current=null;setPickerSlot(null);
      requestAnimationFrame(()=>{const input=document.querySelector<HTMLTextAreaElement>('.cs-home .cs-composer textarea');input?.focus();input?.setSelectionRange(target.at+token.length,target.at+token.length);});
      return;
    }
    if(!pickerSlot||blockPendingReferences())return;
    const target:CommerceTab=extraView==='characters'?(roleReturn.current.startsWith(imagePath)?'image':'video'):tab==='assets'?(assets.every(asset=>asset.type.startsWith('image/'))?'image':'video'):tab;
    if(blockPendingReferences(target))return;
    const limits=target==='video'?(videoReferenceLimits||genericVideoReferenceLimits):undefined;
    const available=keepDirectorSelection(target===tab?pickerMaterials:materialGroups[target],discard);
    const accepted:Material[]=[];
    const add=(asset:UIAsset,to:MaterialSlot,partnerId?:string)=>{
      const message=selectionError(available,accepted,asset,to,limits);
      if(message){showNotice(message);return false;}
      accepted.push({id:crypto.randomUUID(),serverId:asset.id,name:asset.name,type:asset.type,size:asset.size,sha256:asset.sha256,url:asset.url,slot:to.id,partnerId});
      return true;
    };
    for(const asset of assets){
      if(!add(asset,asset.asRole?roleSlot||pickerSlot:plainImageSlot||pickerSlot))return;
      if(asset.pairedVoice){
        if(!castVoiceSlot){showNotice('当前设置不支持角色声音，请重新选择');return;}
        if(!add(asset.pairedVoice,castVoiceSlot,asset.id))return;
      }
    }
    if(accepted.length||discard.size){
      const current=materialRef.current[target];
      const retained=keepDirectorSelection(current,discard);
      const combined=[...retained,...accepted];
      const next=target==='video'&&editLane?arrangeDirectorFiles(combined):combined;
      if(target==='video')syncVideoReferenceOrder(current,next);
      setMaterialsFor(target,next);
      for(const file of current)if(file.blob&&!retained.includes(file)&&!Object.values(materialRef.current).some(list=>list.some(m=>m.url===file.url)))URL.revokeObjectURL(file.url);
    }
    setPickerSlot(null);setPickerCollection('assets');
    if(extraView==='characters')void navigatePath(roleReturn.current);
    else if(tab==='assets')navigate(accepted.every(asset=>asset.type.startsWith('image/'))?'image':'video');
  }
  async function addFiles(files: FileList | File[] | null, slot = inputSlot.current) {
    if (!files||blockPendingReferences()||runtime.sending)return;
    if(pasting.current){showNotice('正在保存上次添加的素材，请稍后再添加。');return;}
    pasting.current=true;setAddingFiles(true);
    try{await saveDroppedFiles(files,slot);}catch(error){showNotice((error as Error).message||'添加素材失败，请重新选择');}
    finally{pasting.current=false;setAddingFiles(false);}
  }
  async function saveDroppedFiles(files: FileList | File[],slot:MaterialSlot){
    const targetTab=tab,epoch=['image','video','agent'].includes(tab)?referenceRecovery.current.epoch(tab as RecoveryKind):0;
    const added: Material[] = [];
    const errors: string[] = [];
    const limits=targetTab==='video'?videoReferenceLimits:undefined;
    for (const file of Array.from(files)) {
      const kind = fileKind(file.type);
      if (!kind || !slot.kinds.includes(kind)) { errors.push(`${file.name} 格式不支持`); continue; }
      const id = crypto.randomUUID();
      const sha256=await imageDigest(file);
      const candidate={id,name:file.name,type:file.type,size:file.size,slot:slot.id,sha256};
      if(await duplicateImage(candidate,pickerMaterials,slot)){errors.push(file.name+' 已添加，已跳过重复图片');continue;}
      const issue=selectionError(pickerMaterials,added,candidate,slot,limits);if(issue){errors.push(`${file.name} ${issue}`);continue;}
      try { await saveMaterial({ id, name: file.name, type: file.type, size: file.size, slot: slot.id, createdAt: Date.now(), blob: file }); }
      catch { errors.push(`${file.name} 保存失败，请检查浏览器空间`); continue; }
      added.push({ id, sha256, name: file.name, blob:file, url: URL.createObjectURL(file), type: file.type, size: file.size, slot: slot.id });
    }
    if(currentTab.current!==targetTab||(['image','video','agent'].includes(targetTab)&&referenceRecovery.current.epoch(targetTab as RecoveryKind)!==epoch)){added.forEach(value=>URL.revokeObjectURL(value.url));return;}if(added.length){const current=materialRef.current[targetTab],combined=[...current,...added];
      const next=targetTab==='video'&&helperMode?arrangeDirectorFiles(combined):combined;
      if(targetTab==='video')syncVideoReferenceOrder(current,next);
      setMaterialsFor(targetTab,next);await loadLibrary();}if(errors.length) showNotice(errors.join('；'));
  }
  function syncVideoReferenceOrder(before:Material[],after:Material[]){
    if(tab!=='video')return;
    const remap=(text:string)=>remapReferenceText(text,before,after,nativeActor?.key);
    setHelperPrompt(remap);
    setPrompts(values=>({...values,video:remap(values.video)}));
  }
  function removeMaterial(id: string) { setMaterials(current => {const source=current.find(item=>item.id===id);const drop=(item:Material)=>item.id===id||!!source?.serverId&&item.partnerId===source.serverId;syncVideoReferenceOrder(current,current.filter(item=>!drop(item)));return current.filter(item => { if (drop(item)) { if(!Object.entries(materialRef.current).some(([key,list])=>key!==tab&&list.some(m=>m.url===item.url)))URL.revokeObjectURL(item.url); return false; } return true; });}); }
  useEffect(()=>{
    const reload=(event:StorageEvent)=>{if(event.key===ownerKey+':drafts')setDrafts(readDrafts(ownerKey));};
    window.addEventListener('storage',reload);return ()=>window.removeEventListener('storage',reload);
  },[ownerKey]);
  async function updateDrafts(change:(current:Draft[])=>Draft[]){
    const key=ownerKey+':drafts';
    const write=()=>{const next=change(readDrafts(ownerKey,true));localStorage.setItem(key,JSON.stringify(next));setDrafts(next);};
    try{if(navigator.locks)await navigator.locks.request(key,write);else write();return true;}
    catch{showNotice('草稿未能写入，请检查本浏览器中的草稿和可用空间。');return false;}
  }
  async function removeDrafts(ids:string[]){
    const chosen=new Set(ids),kind=mediaKind;
    if(!chosen.size)return false;
    if(!await updateDrafts(current=>current.filter(item=>item.kind!==kind||!chosen.has(item.id))))return false;
    {
      if(chosen.has(selectedDraft))setSelectedDraft('');
      showNotice('已移除所选草稿。');
      return true;
    }
  }
  async function saveDraft(kind: Draft['kind'] = mediaKind as Draft['kind']) {
    if (!prompt.trim() && !materials.length && !(kind==='video'&&helperMode) && !(kind === 'agent' && product.name.trim())) { showNotice('请先填写创作要求或添加参考素材。'); return; }
    if(blockPendingReferences(kind))return;
    const title = kind === 'image' ? selectedSkill.name : kind === 'video' ? sceneCard?.name||(directorSpec.default ? '视频创作' : directorSpec.name) : scenario.name;
    const draft: Draft = { creation:creation[kind],id: crypto.randomUUID(), title, kind, prompt, skillId, createdAt: Date.now(), modelId:modelIds[kind]||'', aspectRatio, resolution, format, duration,...(kind==='image'?{imageReferenceDocument:imageDocumentRef.current,imageQuality}:{}), materials: materials.map(materialRecord), ...(kind === 'agent' ? { agent: { scenarioId, product: { ...product }, panels: [...panels], confirmed: planConfirmed } } : {}), ...(kind === 'video' ? { director,scriptSourceJobId,assistApplication:currentAssistApplication||undefined,directorApplication:currentDirectorApplication||undefined,helperConversationId,helperMode,helperPrompt,scriptLanguage,scriptDuration,generateAudio:videoGenerateAudio } : {}) };
    if (await updateDrafts(current=>{draft.number=Math.max(0,...current.filter(item=>item.kind===kind).map(item=>item.number||0))+1;return [draft,...current].slice(0,80);})) { setSelectedDraft(draft.id); showNotice('创作要求与素材引用已保存到带货项目的本浏览器草稿。'); }
  }
  async function restoreDraft(draft:Draft){
    if(runtime.sending||assistApplying||(!(draft.kind==='video'&&readOnlyRecovery)&&blockPendingReferences(draft.kind)))return;
    if(draft.kind==='video'){
      keepUnsentTurn();
      setFocusTurn('');setHistoryRevision('');
    }
    if(!startEditorRecovery(draft))return;
    setSelectedDraft(draft.id);setSelectedJobId('editing');setPreviewTab('预览');setShowImageExample(true);
    if(draft.kind==='video'){
      const route=videoDraftRoute(draft.director,draft.helperMode===true);
      appliedRouteScene.current=route.scene+'||'+route.mode+'|';
      await navigatePath(route.path);
      return;
    }
    if(draft.kind==='image'&&imageKeys[draft.skillId]){await navigatePath(imagePath+'?tool='+encodeURIComponent(imageKeys[draft.skillId]));return;}
    await navigate(draft.kind);
  }
  function exportDraft(draft: Draft) { downloadText(`${draft.title}.json`, JSON.stringify({ ...draft, stage: 'draft', generated: false }, null, 2)); }
  function favorite(id: string) { const next = favoriteIds.includes(id) ? favoriteIds.filter(value => value !== id) : [...favoriteIds, id]; try { localStorage.setItem(`${ownerKey}:favorites`, JSON.stringify(next)); setFavoriteIds(next); } catch { showNotice('收藏保存失败。'); } }
  function goTool(index: number) { if(index===7){void guardedNavigation(()=>{
    // Client navigation from a document that forbids audio cannot change its policy.
    const policy=(document as Document&{featurePolicy?:{allowsFeature:(feature:string)=>boolean}}).featurePolicy;
    if(policy?.allowsFeature('microphone')===false)window.location.assign('/commerce/toolbox/digital-human');
    else router.push('/commerce/toolbox/digital-human');
  });return;} if (index === 0) void navigate('canvas'); else if (index === 6) void navigatePath(imagePath+'?tool='+imageKeys['image-refine']); else { const paths:Record<number,string>={1:'/toolbox/video-editor',2:'/toolbox/video-quality-enhance',3:'/toolbox/video-watermark-remove',4:'/toolbox/video-subtitle-erase',5:'/toolbox/video-face-mosaic',8:referenceRemixPath,9:'/toolbox/voice-synthesis'};void navigatePath(paths[index]); } }
  function toggleDirectorNav(){setPinnedNav('');setDirectorNavCollapsed(current=>!current);}
  async function showMediaNavigation(next:'image'|'video'){
    if(tab===next&&!utility&&!extraView&&!detailOpen&&!depthOpen&&!hotRemixOpen&&!voiceOpen){
      setPinnedNav('');setDirectorNavCollapsed(false);return;
    }
    if(await navigateRail(next))setDirectorNavCollapsed(false);
  }
  async function selectMediaCard(path:string){
    if(await navigatePath(path))setDirectorNavCollapsed(false);
  }
  function homeQuickTool(item:(typeof HOME_QUICK_TOOLS)[number]){if(item.action==='roles'){void navigatePath('/assets?tab=roles');return;}if(item.tool!==undefined)goTool(item.tool);}
  useEffect(()=>()=>{const recognition=voiceRecognition.current;if(recognition){recognition.onresult=null;recognition.stop();}},[tab,helperConversationId,helperMode]);
  function toggleVoiceInput(toDirector=false) { if (voiceRecognition.current) { voiceRecognition.current.stop(); return; } const speech = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }; const Recognition = speech.SpeechRecognition || speech.webkitSpeechRecognition; if (!Recognition) { showNotice('当前浏览器不支持语音输入，请直接输入文字。'); return; } const recognition = new Recognition(); recognition.lang = 'zh-CN'; recognition.interimResults = false; recognition.continuous = false; recognition.onresult = event => { const text = Array.from(event.results).map(result => result[0]?.transcript || '').join(''); if (text) { if(toDirector)setHelperPrompt(current=>(current+text).slice(0,8000));else setPrompt(current=>(current+text).slice(0,tab==='video'?12000:tab==='image'?Math.max(imagePromptLimit,current.length):10000)); } }; recognition.onerror = () => showNotice('语音输入未完成，请重试或直接输入文字。'); recognition.onend = () => { voiceRecognition.current = null; setListening(false); }; voiceRecognition.current = recognition; setListening(true); try { recognition.start(); } catch { voiceRecognition.current = null; setListening(false); showNotice('语音输入未能启动，请直接输入文字。'); } }
  const loadComposerLibrary=()=>api<SkillLibrary>('/api/commerce/studio/skills');
  function uploadComposerFile(){
    if(blockPendingReferences())return;
    inputSlot.current={id:'reference',label:'参考素材',min:0,max:12,kinds:['image','video','audio']};
    materialInput.current?.click();
  }
  function openComposerLibrary(){
    openUpload({id:'reference',label:'参考素材',min:0,max:12,kinds:['image','video','audio']});
  }
  function openConnector(name:string){void navigatePath(marketPath('connectors',name));}
  function openMarket(tab?:'installed-experts'){void navigatePath(marketPath(tab));}
  function closeMarketEntry(){
    // Dismiss a one-off deep link without adding a second Back entry.
    applyWorkspacePath(marketPath(marketTab(skillView)),true);
    requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('.cs-market-bar nav [aria-pressed=true]')?.focus());
  }
  function openChatSkill(skill:MemberSkill,thread=conversationId){
    const query=new URLSearchParams();
    if(thread)query.set('conversation',thread);
    if(!skill.instruction)query.set('skill',skill.id);
    void navigatePath('/agent-chat?'+query.toString()).then(opened=>{
      if(opened&&skill.instruction)setPrompts(v=>({...v,agent:[v.agent,skill.name+'\n'+skill.instruction].filter(Boolean).join('\n\n')}));
    });
  }
  async function prepareHome() {
    if(homeSkill){
      try{
        const sequence=navigationSequence.current;
        const lib=await loadComposerLibrary();
        if(sequence!==navigationSequence.current||currentTab.current!=='home')return;
        const expert=homeSkill.expertId&&[...(lib.experts?.custom??[]),...expertCatalog].find(item=>
          item.id===homeSkill.expertId&&lib.experts?.installed.includes(item.id)&&item.skills.includes(homeSkill.id));
        const skill=homeSkill.expertId?(expert?commerceSkills.find(item=>item.id===homeSkill.id):undefined):
          [...lib.custom,...builtinSkills].find(s=>s.id===homeSkill.id&&lib.installed.includes(s.id));
        if(!skill){showNotice(homeSkill.expertId?'所选专家或关联技能不可用，请重新选择':'所选技能已卸载，请移除后重新选择');return}
        if(!homeInputReady()||!await transferHome('agent'))return;
        if(!prompt.trim())setPrompts(v=>({...v,agent:''}));
        if(!materials.length)clearMaterials('agent');
        openChatSkill(skill,currentConversation.current);
      }catch(e){showNotice((e as Error).message)}
      return;
    }
    if(!prompt.trim()&&!materials.length){showNotice('描述一下你想创作的内容，或先添加参考素材。');return;}
    const intent=detectCreationGoal(prompt,materials.some(item=>item.type.startsWith('video/')));
    const destination=intent==='auto'?homeMode:'agent';
    if(!homeInputReady()||!await transferHome(destination))return;
    if(destination==='video'){setScriptSourceJobId('');setHelperMode(false);setHelperConversationId(crypto.randomUUID());}
    void navigate(destination);
  }
  const pendingReferences=['image','video','agent'].includes(tab)?recoveryRevision[tab as RecoveryKind]:undefined;
  const route=creationIntake(tab==='agent'?prompt:'',tab==='agent'?materials:[],tab==='agent'?agentSkill?.id:undefined);
  const directReference=tab==='agent'&&!agentSkill&&route.goal==='reference';
  const revisiting=!!creation.agent&&creation.agent.id===creation.video?.id;
  const routeSettings=referenceVideoSettings(agentPrefs.video,route.seconds,revisiting?{
    modelId:modelIds.video||'',aspectRatio:aspectRatios.video,resolution:resolutions.video,duration,generateAudio:videoGenerateAudio
  }:undefined);
  const routeUrl=directReference&&!route.issue&&prefsLoaded&&!pendingReferences?videoModelCatalogUrl({
    ...routeSettings,referenceImages:route.counts.images,sourceVideos:route.counts.videos,referenceAudios:route.counts.sounds,
    requireAudioToggle:!routeSettings.generateAudio||videoConstraints(prompt).silent
  })+'&routePreview=1':'';
  const preview=useReferenceRoute(ownerKey,routeUrl,routeSettings.modelId);
  const writingRoute=!agentSkill&&(route.goal==='script'||route.goal==='video');
  const writingIssue=writingRoute?agentReadinessText:'';
  const routeIssue=route.issue||(directReference?(preferenceIssue?'无法核对你选择的视频模型，请重试。':!prefsLoaded?'正在核对视频偏好，请稍候。':
    preview.pending?'正在核对当前素材和计价方式…':preview.error):'');
  const previewModel=preview.choice?.model;
  const routeInfo=directReference?(preview.choice?.issue||
    (previewModel?[previewModel.displayName,routeSettings.duration+' 秒',previewModel.memberPrice,'图片 '+route.counts.images+' · 视频 '+route.counts.videos+
      ' · 声音 '+route.counts.sounds].filter(Boolean).join(' · '):'')):
    '';
  const routeVersion=directReference?preview.catalog:modelCatalogs.agent;
  const editorIntent=tab==='video'&&!helperMode&&standalone?detectCreationGoal(prompt,selectedVideoSourceCount>0):'auto';
  const wrongEditor=creationDispatchIssue(editorIntent,'video.generate')||
    (editorIntent==='reference'&&!selectedVideoImageCount&&!selectedVideoSourceCount?'请先添加要参考的画面。':'')||
    (editorIntent==='reference'?visualRequestIssue(prompt,selectedVideoImageCount,selectedVideoSourceCount):'')||
    (tab==='video'&&standalone&&(selectedVideoImageCount||selectedVideoSourceCount)?outputLengthIssue(prompt,duration):'');
  const routedVideoIssue=tab==='video'&&creation.video?.keepVideoModel&&!helperMode&&videoQueryCurrent?(
    !model?'所选模型与当前素材或设置不匹配，请手动重新选择。':
    !modelCatalogs.video.configurationReady||!model.memberPrice?'所选模型当前无法计价，请先核对设置。':
    !modelCatalogs.video.userSelectable&&modelCatalogs.video.defaultModelId&&model.id!==modelCatalogs.video.defaultModelId?
      '当前入口已绑定其他模型，请重新核对。':''):'';
  async function followCreationRoute(){
    if(transferring.current||runtime.sending||!runtime.ready||blockPendingReferences('agent'))return;
    if(routeIssue){showNotice(routeIssue);return;}
    if(directReference){await editInMedia('video');return;}
    if(factStale){inspectFacts();return;}
    const target=builtinSkills.find(s=>s.id===route.tool?.skillId&&s.route===route.tool.path);
    if(!target?.route||!route.tool?.version){showNotice('当前剪辑入口暂不可用，请先保留草稿。');return;}
    if(!window.confirm('将 '+route.counts.videos+' 条原片交给本站'+target.name+'并保存剪辑草稿？不会生成新画面或扣费。'))return;
    transferring.current=true;setTransferBusy(true);
    try{
      const current=currentChatTask();
      setCreation(value=>({...value,agent:current}));
      persistEditor({...editorSnapshot('agent'),creation:current});
      await openCreativeSkill(target);
    }catch(error){showNotice((error as Error).message);}
    finally{transferring.current=false;setTransferBusy(false);}
  }
  const [reviewSession,setReviewSession]=useState<{kind:RecoveryKind;thread:string;original:string;sheet:FactSheet;changed:boolean}|null>(null);
  const factContext=tab==='agent'&&!agentSkill||tab==='video'||tab==='image';
  const factText=tab==='video'&&helperMode?helperPrompt:prompt;
  const factSheet=activeCreation?.facts;
  const factReady=!!factSheet?.applied&&factCurrent(factSheet,factText,materials);
  // Discard empty legacy review gates only for a plain director brief. Existing
  // fact blocks, explicit sources, and edited claims still require confirmation.
  const emptyDirectorReview=tab==='video'&&helperMode&&factSheet&&!factSheet.notes?.trim()&&
    !Object.keys(factSheet.reads).length&&!/【本次核对的商品事实】/.test(factText)&&
    !directorTextNeedsReview(factText)&&!directorTextNeedsReview(factSheet.original);
  const factStale=!!factSheet&&!factReady&&!emptyDirectorReview;
  const factFields=factContext&&factText.length<20001?new Set(scanFacts(factText).map(v=>v.field)).size:0;
  function inspectFacts(){
    if(!factContext||blockPendingReferences()||runtime.sending||transferring.current)return;
    const kind=tab as RecoveryKind;
    setReviewSession({kind,thread:currentConversation.current,original:factText,
      sheet:factSnapshot(factText,materials,factSheet),changed:!!factSheet&&!factCurrent(factSheet,factText,materials)});
  }
  function saveFactSheet(sheet:FactSheet,apply:boolean){
    if(!reviewSession)return;
    const kind=reviewSession.kind;
    const stale=currentTab.current!==kind||currentConversation.current!==reviewSession.thread||
      (directorReview&&(reviewSession.sheet.refs.length!==materials.length||reviewSession.sheet.refs.some((r,i)=>materials[i]?.id!==r.id||materials[i].slot!==r.slot)))||
      reviewSession.original!==factText||blockPendingReferences(kind);
    if(stale){setReviewSession(null);showNotice('原任务已变化，请回到原稿重新核对。');return;}
    const text=apply?sheet.applied!:factText;
    if(text.length>(kind==='video'&&helperMode?8000:kind==='image'?imagePromptLimit:kind==='video'?12000:20000)){
      showNotice('核对结果超出当前输入上限，请精简内容。');return;
    }
    try{
      const prior=kind==='agent'?currentChatTask():creation[kind]||beginCreation(ownerKey,kind,factText);
      const linked={...prior,revisionId:crypto.randomUUID(),facts:sheet};
      const snapshot={...editorSnapshot(kind),creation:linked};
      if(apply){
        if(kind==='video'&&helperMode){setHelperPrompt(text);snapshot.helperPrompt=text;}
        else{setPrompt(text);snapshot.prompt=text;}
        if(kind==='image')snapshot.imageReferenceDocument=imageDocumentRef.current;
        if(kind==='video'){
          setScriptSourceJobId('');setDirectorApplication(null);setAssistApplication(null);
          snapshot.scriptSourceJobId='';snapshot.directorApplication=undefined;snapshot.assistApplication=undefined;
        }
        if(snapshot.agent)snapshot.agent.confirmed=false;
        setPlanConfirmed(false);setEstimate(null);setReviewSession(null);
      }
      setCreation(current=>({...current,[kind]:linked}));
      persistEditor(snapshot);
      if(apply)showNotice('已更新草稿。请检查创作要求，尚未提交生成。');
    }catch(error){showNotice((error as Error).message);}
  }
  function needsFactCheck(forScript=false){
    if(!factContext)return false;
    const directing=tab==='video'&&helperMode;
    const reviewText=directing?directorTextNeedsReview(factText):factFields>0;
    const reviewSources=materials.some(m=>directorNeedsFactSource(m,directing?directorSlots:[],FACTS_ONLY,VIDEO_SOUND_REFERENCE));
    if(factStale||!factReady&&forScript&&(reviewText||reviewSources)){
      inspectFacts();return true;
    }
    return false;
  }
  const factButton=factContext&&!!(factText.trim()||materials.length||factSheet)&&(
    <button type="button" aria-label="核对商品资料" data-testid="fact-trigger" data-ready={factReady?'yes':'no'}
      title={factReady?'商品资料已核对，查看原始出处':'核对商品资料，查看价格和参数出处'} disabled={runtime.sending||transferBusy||!!pendingReferences}
      onClick={inspectFacts} style={{display:'inline-flex',alignItems:'center',gap:5,fontSize:13,padding:tab==='agent'?'5px 9px':'5px',whiteSpace:'nowrap',flexShrink:0}}>
      <ScanText size={16}/>{(factReady?'资料已核对':factStale?'重新核对':factFields?'核对商品 · '+factFields+' 项':'核对商品资料')}
    </button>
  );
  const directorReview=tab==='video'&&helperMode&&reviewSession?.kind==='video'&&<div className="ca-director-review" role="region" aria-label="核对商品资料">
    <button type="button" onClick={()=>setReviewSession(null)}>返回编辑</button>
    <ProductFactReview owner={ownerKey} files={materials} initial={reviewSession.sheet} changed={reviewSession.changed} save={saveFactSheet}/>
  </div>;
  const factModal=reviewSession&&reviewSession.kind===tab&&!directorReview&&<Modal title="核对商品资料" variant="product" onClose={()=>setReviewSession(null)}>
    <ProductFactReview owner={ownerKey} files={materials} initial={reviewSession.sheet} changed={reviewSession.changed} save={saveFactSheet}/>
  </Modal>;

  const chatHandoff=tab==='agent'&&!agentSkill?.route&&['auto','video'].includes(route.goal)&&!routeIssue&&
    (prompt.trim()||materials.length>0)&&(
      <div role="group" aria-label="继续编辑" data-creation-id={activeCreation?.id||''}
        data-creation-revision={activeCreation?.revision} style={{display:'flex',alignItems:'center',gap:12,padding:'5px 10px',fontSize:13}}>
        <button type="button" disabled={runtime.sending||transferBusy||!!pendingReferences} onClick={()=>void editInMedia('video')}>带到视频</button>
        <button type="button" disabled={runtime.sending||transferBusy||!!pendingReferences} onClick={()=>void editInMedia('image')}>带到图片</button>
        <span style={{opacity:0.78}}>仅编辑，生成前另行确认</span>
      </div>
    );
  const chatMaterialNotice = tab==='agent'&&!agentSkill ? (
    <>
      <CreationRouteBar key={route.goal} route={route} prompt={prompt} disabled={!runtime.ready||runtime.sending||transferBusy||!!pendingReferences}
        blocked={routeIssue||writingIssue} modelText={routeInfo} release={routeVersion?.releaseVersion}
        revision={route.tool?.skillId?undefined:routeVersion?.routeVersion} retry={writingRoute&&modelCatalogs.agent.error?retryCatalog:directReference&&preferenceIssue?()=>setPreferenceRetry(n=>n+1):preview.error?preview.retry:undefined}
        choose={goal=>setPrompt(selectCreationGoal(prompt,goal))} go={()=>void followCreationRoute()}/>
      {materials.some(item=>/^(audio|image)\//.test(item.type))&&(
        <div data-chat-reference-use style={{fontSize:13,lineHeight:1.6,padding:'4px 10px',maxHeight:118,overflow:'auto',overflowWrap:'anywhere'}}>
          {materials.map((item,index)=>{
            const audio=item.type.startsWith('audio/');
            if(!audio&&!item.type.startsWith('image/'))return null;
            const role=audio?VIDEO_SOUND_REFERENCE:FACTS_ONLY;
            return <label key={item.id} style={{display:'flex',gap:7,alignItems:'center'}}>
              <input type="checkbox" checked={item.slot===role}
                onChange={event=>{
                  const slot=event.currentTarget.checked?role:'reference';
                  setMaterialsFor('agent',current=>current.map(v=>v.id===item.id?{...v,slot}:v));
                }}/>
              <span>素材 {index+1}「{item.name}」{audio?'用作视频声音参考':'只读参数，制作时不用这张图'}</span>
            </label>;
          })}
          {materials.some(item=>item.type.startsWith('audio/'))&&<span>聊天不会听写录音。可点「核对商品资料」单独转写。勾选声音参考后才将音频带入视频。</span>}
        </div>
      )}
    </>
  ) : null;
  const renderMaterial = (item: Material) => <div className="ca-material" key={item.id}>{item.type.startsWith('image/') ? <img src={item.url} alt={item.name} /> : item.type.startsWith('video/') ? <Video size={24} /> : <Music size={24} />}<button title={`移除 ${item.name}`} onClick={() => removeMaterial(item.id)}><X size={12} /></button><span title={item.name}>{item.name}</span>{tab==='home'&&item.type.startsWith('image/')&&<b className="ca-image-reference-number">{item.slot==='character'?'角色 · ':''}@图片{homeImages(materials).findIndex(value=>value.instanceId===item.id)+1}</b>}{tab==='agent'&&!agentSkill&&<b className="ca-image-reference-number">素材 {materials.indexOf(item)+1}</b>}{tab==='image'&&<b className="ca-image-reference-number">@图片{imageEditingReferences().findIndex(value=>value.instanceId===item.id)+1}</b>}</div>;
  const inputMaterials = <>{materials.map(renderMaterial)}<button className="ca-attach" title="添加参考素材" onClick={() => openUpload({ id: 'reference', label: '参考素材', min: 0, max: 9, kinds: ['image', 'video', 'audio'] })}><Plus size={25} /></button></>;
  const videoSettingsIssue=tab==='video'&&videoQueryCurrent&&!model&&!modelsLoading.video
    ?videoSelectionIssue:tab==='video'&&videoQueryCurrent&&model?.modeCompatible===false
    ?'当前素材或视频设置与此模型不兼容，请调整设置或选择其他模型。':'';
  const currentModelStatus=videoSettingsIssue||(mediaKind==='image'&&imageExecutionIssue
    ||videoQueryCurrent&&mediaKind==='video'&&model?.generationReady===false?chooseAnotherModel:'');
  let missingInput=wrongEditor||routedVideoIssue;
  if(tab==='image'){try{validateImageInput({skillId,prompt,format,references:materials.map(m=>({id:m.serverId||m.id,slot:m.slot}))},materials.map(m=>({id:m.serverId||m.id,type:m.type})));}catch(error){missingInput=(error as Error).message;}}
  else if(tab==='video'&&composition.pending)missingInput='正在核对参考图构图';
  else if(tab==='video'&&!helperMode&&!directPrompt.trim())missingInput='请添加商品图或填写视频创作要求';
  else if(tab==='video'&&!referenceIssue&&soundPromptIssue)missingInput=soundPromptIssue;
  // Only an estimate for the current editor input may be shown. In particular,
  // network responses from a previous template must never repaint its price.

  const canEstimate=!!model&&!wrongEditor&&!routedVideoIssue&&!factStale&&!missingInput&&!pendingReferences&&materials.every(m=>m.serverId||m.url.startsWith('/api/commerce/assets/'));
  const estimateKey=!canEstimate?''
    :tab==='image'&&imageQueryCurrent&&modelIds.image&&!imageModelCapabilityIssue&&!imageExecutionIssue
      ?JSON.stringify({kind:'image',modelId:modelCatalogs.image.userSelectable?modelIds.image:undefined,prompt,skillId,aspectRatio,resolution,format,imageQuality:effectiveImageQuality,references:materials.map(m=>({id:m.serverId||m.id,slot:m.slot}))})
    :tab==='video'&&!helperMode&&videoQueryCurrent&&modelIds.video&&!applicationCapabilityIssue&&model?.generationReady===true&&model.memberBilling?.unit==='output_second'
      ?JSON.stringify({kind:'video',modelId:modelCatalogs.video.userSelectable?modelIds.video:undefined,prompt:directPrompt,aspectRatio,resolution,duration,generateAudio:videoAudioToggleSupported?outputAudio:undefined,assistApplicationId:currentAssistApplication?.id,directorApplicationId:currentDirectorApplication?.id,parentJobId:scriptSourceJobId||undefined,references:materials.map(m=>({id:m.serverId||m.id,slot:m.slot}))})
    :'';
  const estimateModelId=tab==='video'?modelIds.video:'';
  const visibleEstimate=estimateKey&&estimate?.key===estimateKey&&estimate.revision===creationRevision&&estimate.modelId===estimateModelId?estimate:null;
  const videoPromptIssue=tab==='video'?visibleEstimate?.issue:'';
  const usage=tab==='video'?visibleEstimate?.usage:undefined;
  const promptHint=videoPromptIssue||(usage?'发送 '+usage.characters+' / '+usage.limit+' 字'+(usage.condensed?'，原稿保留':''):'');
  // Keep the estimate input stable when a length error disables submission.
  if(videoPromptIssue)missingInput=videoPromptIssue;
  useEffect(()=>{
    setEstimate(null);
    if(!estimateKey)return;
    let active=true;
    const timer=setTimeout(()=>{
      const request=JSON.parse(estimateKey);
      const scope={key:estimateKey,revision:creationRevision,modelId:estimateModelId};
      api<{quote:{payableTotal:number;videoPromptUsage?:VideoPromptUsage}}>('/api/commerce/quotes?estimate=1',request)
        .then(({quote})=>{
          if(!active||!Number.isFinite(quote.payableTotal))return;
          const u=request.kind==='video'?quote.videoPromptUsage:undefined;
          const usage=u&&Number.isSafeInteger(u.characters)&&Number.isSafeInteger(u.limit)&&u.characters>0&&u.characters<=u.limit&&typeof u.condensed==='boolean'?u:undefined;
          setEstimate({...scope,price:quote.payableTotal,usage});
        })
        .catch(error=>{
          if(!active)return;
          const match=request.kind==='video'&&error instanceof Error
            ?/^当前视频模型最多接收 2000 字，保留分镜、素材和声音要求后仍有 ([1-9]\d{3,5}) 字。请缩短脚本后再生成，本次未创建付费任务。$/u.exec(error.message):null;
          const characters=Number(match?.[1]);
          setEstimate(characters>2000?{...scope,issue:'需发送 '+characters+' / 2000 字，超出 '+(characters-2000)+' 字。原稿已保留，请缩短脚本或更换模型。'}:null);
        });
    },600);
    return()=>{active=false;clearTimeout(timer);};
  },[estimateKey,creationRevision]);
  const modelProblem=wrongEditor||routedVideoIssue||modelCatalogs[mediaKind].error||applicationCapabilityIssue||imageModelCapabilityIssue||currentModelStatus;
  const estimateHint=missingInput||modelProblem?'':estimateCashHint(memberCashBalance,visibleEstimate?.price);
  const modelDetails=modelProblem?<p role="status" className="ca-model-readiness">{modelProblem}</p>:null;
  const modelSelect = <button className="ca-model-select" data-popover-trigger data-testid={`commerce-${mediaKind}-model-trigger`} aria-label={mediaKind==='image'?'选择图片模型':'选择视频模型'} aria-expanded={modelOpen} title={currentModelStatus||undefined} onClick={()=>{if(modelCatalogs[mediaKind].error){retryCatalog();return;}setModelOpen(!modelOpen);setSettingsOpen(false);}}>{mediaKind==='image'&&model?<img width={18} height={18} src={imageModelIcon(model.displayName)} alt=""/>:<VideoTriggerIcon name={model?.displayName}/>}<span>{mediaKind==='image'&&!modelCatalogs[mediaKind].error&&model?.memberPrice?model.memberPrice:'模型'}<strong>{modelCatalogs[mediaKind].error?(modelsLoading[mediaKind]?'正在读取模型…':'重新读取'):model?.displayName||(modelsLoading[mediaKind]?'正在读取模型…':'暂无可选择模型')}</strong></span><ChevronDown size={13}/></button>;
  function renderVideoAttachment(slot:MaterialSlot,selected:Material[],optionalImage:boolean,cover?:string){
    const requiredProduct=tab==='video'&&helperMode&&slot.id===productSlot?.key&&workflowProduct.required;
    const label=requiredProduct?'商品图':slot.label.replace(/^添加/,'').replace('参考图片/视频','图片/视频');
    const add=()=>{setPickerCollection(slot.label==='角色'?'roles':'assets');openUpload(slot);};
    const swap=(a:string,b:string)=>setMaterials(current=>{
      const i=current.findIndex(m=>m.id===a&&selected.some(file=>file.id===m.id));
      const j=current.findIndex(m=>m.id===b&&selected.some(file=>file.id===m.id));
      if(i<0||j<0)return current;
      const next=[...current];
      [next[i],next[j]]=[next[j],next[i]];
      syncVideoReferenceOrder(current,next);
      return next;
    });
    return <div className="ca-director-slot" data-optional-image={optionalImage||undefined} key={slot.id}><div>
      {selected.length?<DirectorAttachments files={selected} label={label} maximum={slot.max} add={add} remove={removeMaterial} swap={swap} disabled={runtime.sending||!!pendingReferences||transferBusy}/>:
      slot.max>0&&<button type="button" className="ca-director-add" aria-label={requiredProduct?'添加商品图（必填）':tab==='image'?'添加参考图片':'添加'+label} title={requiredProduct?'添加商品图（必填）':label==='声音'?'添加声音参考，可指定音色、节奏或环境声':'添加'+label} onClick={add}><span className="ca-director-thumb" aria-hidden="true">
        <img src={slot.label==='角色'?'/commerce/director-role-upload.png':slot.label==='声音'?PUBLIC_UI.sound:cover||PUBLIC_UI.upload} alt=""/>
        <Upload size={11}/>
      </span><span>{label==='声音'?'声音参考':label==='图片/视频'?label:'添加'+label}{requiredProduct?'（必填）':(slot.id===productSlot?.key&&helperMode?optionalImage:slot.min===0)&&<span className="cs-director-optional"> (可选)</span>}</span></button>}
    </div></div>;
  }

  const chooseVideoTag=(tag:string)=>putReference(tag,helperMode,helperMode?helperPrompt:editorText,helperMode?setHelperPrompt:setPrompt);
  // An edit invalidates the signed application. Keep a separate preview of
  // the editable draft using current asset identities, never the saved text.
  const editedScript=tab==='video'&&!helperMode&&!currentDirectorApplication&&
    /^## 镜头\s*\/\s*时间轴/m.test(prompt)&&materials.every(m=>!!m.serverId)&&!referenceIssue;
  const showScript=tab==='video'&&!helperMode&&(!!currentDirectorApplication||editedScript);
  const readingScript=showScript&&scriptView==='preview';
  const richScript=tab==='video'&&!helperMode&&(showScript||scriptView==='edit'||/^## 镜头\s*\/\s*时间轴/m.test(prompt));
  // Project older positional references for editing. The signed source stays
  // byte-identical until the user makes a real edit.
  const namedScript=richScript?resolveAppliedPositions(prompt,videoTags):prompt;
  const editorText=namedScript.length<=12000?namedScript:prompt;
  function toggleScriptView(){
    const editor=document.querySelector<HTMLElement>('.ca-script-reader,.ca-rich-script');
    const fraction=editor?editor.scrollTop/Math.max(1,editor.scrollHeight-editor.clientHeight):0;
    setScriptView(readingScript?'edit':'preview');
    requestAnimationFrame(()=>{
      const next=document.querySelector<HTMLElement>('.ca-script-reader,.ca-rich-script');
      if(next)next.scrollTop=fraction*(next.scrollHeight-next.clientHeight);
    });
  }
  const previewRefs=currentDirectorApplication?.sourceReferences??(editedScript?materials.map((m,i)=>({
    id:m.serverId!,type:m.type,name:m.name,slot:videoTags[i]?.startsWith('@角色')?'character':m.slot
  })):[]);
  // A role's companion recording still travels with the files, but is not
  // another standalone sound in the attachment tray or the mention menu.
  const selectableFile=(file:Material)=>!file.partnerId;
  const selectableTags=videoTags.filter((_,i)=>selectableFile(materials[i]));
  const soundInfo=tab==='video'?videoSoundSummary({
    refs:materials,tags:videoTags,muted:!videoGenerateAudio,
    mutedByText:helperMode?videoConstraints(helperPrompt).silent:promptMuted,
    mode:helperMode?'director':!videoQueryCurrent||!model||model.modeCompatible===false?'pending':videoAudioToggleSupported?'toggle':'default',
  }):null;
  const referenceLine=tab==='video'?<>
    {soundInfo&&<span role="status" className="ca-video-sound-note" title={soundInfo.detail} aria-description={soundInfo.detail}>{soundInfo.summary}</span>}
    <DirectorReferenceLine helper={helperMode} preview={readingScript} requestOpen={!helperMode&&mentionOpen} onOpened={dismissMentionRequest} repair={(helperMode?helperPrompt:prompts.video).includes('【待补引用：')} files={materials.filter(selectableFile)} names={selectableTags} select={chooseVideoTag} disabled={runtime.sending||!!pendingReferences||transferBusy}/>
  </>:null;
  const directorMaterials=directorSlots.map(value=>{
    const slot=videoPickerSlot(slotFromObserved(value)), selected=materials.filter(item=>selectableFile(item)&&directorSeat(item.slot)===slot.id);
    if(!offerActor&&slot.label==='角色'&&!selected.length)return null;
    const optionalImage=slot.id===productSlot?.key&&!workflowProduct.required&&productMinimum===0;
    return renderVideoAttachment(slot,selected,optionalImage,value.cover);
  });

  // While a deep-linked card is loading, never offer the direct tool's
  // attachment picker. Its slots and limits can differ from the card's.
  const wantedDirector=tab==='video'&&studioScene&&studioMode!=='direct'&&!groupDirectorKey
    ?resolveDirectorRoute(studioScene,directorCards):undefined;
  // A group can arrive with @角色 references before the card's slots are ready.
  // Keep recovery errors accessible, but never validate them as direct video slots.
  const openingGroup=tab==='video'&&inlinePicker&&!pendingReferences&&(!editorRestored||!directorCards.length||!!groupDefault&&!helperMode);
  const openingDirector=openingGroup||tab==='video'&&!!studioScene&&studioMode!=='direct'&&!groupDirectorKey
    &&!pendingReferences&&!boundVideoApplication&&!scriptSourceJobId
    &&(!editorRestored||!directorCards.length||!!wantedDirector&&(!helperMode||director!==wantedDirector.selection));
  const isStudioHome=tab==='home'&&!hotRemixOpen&&!voiceOpen&&!extraView;
  const clipEntry=utility!=='剪辑台'&&minimizedClip?minimizedClip:{asset:utilityAssetId,brief:editId,patch:studioMode==='replace',path:commerceInternalPath(workspacePath.current)};

  const recoveryPanel=pendingReferences&&<div className="ca-muted" role={pendingReferences.status==='loading'?'status':'alert'} aria-label="参考素材恢复"><strong>{pendingReferences.status==='loading'?'正在恢复参考素材':pendingReferences.status==='paused'?'素材恢复已暂停':'参考素材恢复失败'}</strong><p>{pendingReferences.error||`已保留 ${pendingReferences.snapshot.materials.length} 个素材引用，恢复完成后可继续生成。`}</p>
    {pendingReferences.status==='failed'&&pendingReferences.missingIndexes&&<ReferenceRepairPanel
      key={pendingReferences.kind+':'+pendingReferences.id} runtime={runtime} refs={pendingReferences.snapshot.materials}
      missing={pendingReferences.missingIndexes} apply={(choices,signal)=>repairEditorReferences(pendingReferences,pendingReferences.missingIndexes!,choices,signal)}/>}
    <div className="ca-actions"><button disabled={pendingReferences.status==='loading'} onClick={()=>retryEditorRecovery(pendingReferences.kind)}>重试恢复素材</button><button onClick={()=>discardEditorRecovery(pendingReferences.kind)} title="清空全部待恢复素材并保留文案">舍弃待恢复素材</button></div></div>;
  return <CommerceRouteContext.Provider value={href=>{void guardedNavigation(()=>router.push(href));}}><div className="commerce-root cs-studio" data-tab={tab} data-testid="commerce-workspace">
    <VersionChecker workspace/>
    {createRoleMethod&&<CharacterCreate method={createRoleMethod} runtime={runtime} close={()=>setCreateRoleMethod(null)} saved={()=>{setCreateRoleMethod(null);setRoleLibraryVersion(v=>v+1);}}/>}
    {pickerSlot&&pickerContext===selectionContext&&!openingDirector&&<AssetPicker editLane={editLane} imageSlot={plainImageSlot} pairedCastOnly={tab==='video'&&!helperMode} runtime={runtime} roleSlot={roleSlot} voiceSlot={castVoiceSlot?.max?castVoiceSlot:undefined} slot={pickerSlot} existing={pickerMaterials} limits={tab==='assets'?genericVideoReferenceLimits:videoReferenceLimits} initialCollection={pickerCollection} composerPicker={tab==='home'||tab==='agent'} directorPicker={tab==='home'||tab==='agent'||tab==='image'||tab==='video'} subtitle={tab==='image'?`${pickerSlot.label}最多添加 ${pickerSlot.max} 个素材；图片最多 ${getImageInputContract(skillId).mediaMaxCount.image} 个`:undefined} libraryVersion={roleLibraryVersion} onCreateRole={setCreateRoleMethod} onSelect={usePickedAssets} onClose={()=>{setPickerCollection('assets');setPickerSlot(null);}}/>}
    {videoPreflight.modal}
    {runtime.confirmation}
    <input ref={materialInput} hidden type="file" multiple={tab==='agent'||tab==='home'} onChange={event => { addFiles(event.target.files); event.target.value = ''; }} />
    <aside className="ca-rail" data-workspace-sidebar hidden={utility==='剪辑台'}><IntentRouteLink className="cs-rail-marketplace" href="/" title="返回应用广场" aria-label="返回自媒体操盘手应用广场" onNavigate={event => {
      event.preventDefault();
      void guardedNavigation(() => { markSecondaryPageReturn(); router.push('/'); });
    }}><ArrowLeft size={18}/></IntentRouteLink><button type="button" className="cs-brand-home" aria-label="带货创作首页" onClick={()=>void navigate('home')}><img src="/brand/platform-logo-display-256.webp" alt="" width={26} height={26}/></button><nav aria-label="带货 Agent 导航">{MENU.map(({ key, name, Icon }) => key==='agent'?<RailNavigationPanel key={key} label={name} panelTitle="Agent" pinned={pinnedNav===key} onPin={()=>setPinnedNav(v=>v===key?'':key)} current={(!extraView&&tab==='agent')||extraView==='skills'} enabled={tab!=='agent'&&!extraView} chat={{current:conversationId,history:runtime.conversations,projects:runtime.projects,apply:runtime.applyProject,onRenameChat:renameMemberChat,onDeleteChat:deleteMemberChat}} go={()=>void navigateRail('agent')} openChat={id=>void openMemberChat(id)} openSkills={openMarket}><Icon size={20}/><span>{name}</span></RailNavigationPanel>:(key==='video'||key==='image')&&(tab!==key||directorNavCollapsed||!!pinnedNav)?<RailNavigationPanel key={key} label={name} panelTitle={key==='image'?'图片':'视频'} enabled current={tab===key&&!utility&&!extraView&&!detailOpen&&!depthOpen&&!hotRemixOpen&&!voiceOpen} pinned={false} onPin={()=>void showMediaNavigation(key)} go={()=>void showMediaNavigation(key)} content={<StudioScenes imageSkills={imageSkills} image={key==='image'} cards={directorCards} active={tab!==key?'':key==='image'?skillId:workflow?.flow.key||sceneCard?.key||directorSpec.key} group="" embedded go={path=>void selectMediaCard(path)} collapse={()=>setPinnedNav('')} error={directorCatalogIssue} retry={()=>setCatalogAttempt(n=>n+1)}/>}>
        <Icon size={20}/><span>{name}</span></RailNavigationPanel>:key==='image'?<ImageRailMenu key={key} skills={imageSkills} active={tab===key&&!utility&&!detailOpen&&!depthOpen&&!hotRemixOpen&&!voiceOpen} routeKey={workspacePath.current} onNavigate={navigatePath} onError={showNotice}><Icon size={20}/><span>{name}</span></ImageRailMenu>:<button key={key} title={name} aria-label={name} className={(!extraView && tab === key) && !utility && !detailOpen && !depthOpen && !hotRemixOpen && !voiceOpen ? 'active' : ''} onClick={() => key==='video'?void showMediaNavigation(key):void navigateRail(key)} aria-current={(!extraView && tab === key) && !utility && !detailOpen && !depthOpen && !hotRemixOpen && !voiceOpen ? 'page' : undefined}><Icon size={20} /><span>{name}</span></button>)}</nav><div className="ca-rail-bottom"><RailMore openSkills={openMarket} toggleScenes={!utility&&!extraView&&!detailOpen&&!depthOpen&&!hotRemixOpen&&!voiceOpen&&['home','video','image'].includes(tab)?()=>tab==='home'?setHomeNav(!homeNav):toggleDirectorNav():undefined}/><RailWallet amount={memberCashBalance}/><RailLogin account={railAccount} /><RailAvatar account={railAccount} amount={memberCashBalance}/></div></aside>{pinnedNav&&<div className="cs-flyout-spacer" aria-hidden="true"/>}
    {!pinnedNav&&!utility&&!extraView&&!detailOpen&&!depthOpen&&!hotRemixOpen&&!voiceOpen&&((tab==='home'&&homeNav)||(tab==='image'||tab==='video')&&!directorNavCollapsed)&&<StudioScenes imageSkills={imageSkills} image={tab==='image'&&!detailOpen} cards={directorCards} active={storyboardOpen?Object.keys(sceneKeys).find(key=>sceneKeys[key]===studioScene)||'':groupBuyOpen?groupBuyScene:tab==='image'?skillId:workflow?.flow.key||sceneCard?.key||directorSpec.key} group={studioGroup} collapse={()=>tab==='home'?setHomeNav(false):toggleDirectorNav()} go={path=>void navigatePath(path)} error={directorCatalogIssue} retry={()=>setCatalogAttempt(n=>n+1)}/>}
    <div className="ca-content">
      <CheckoutRecovery owner={ownerKey} refresh={runtime.refresh} open={showOriginal}/>
      {isStudioHome&&<RemixChoiceDialog chooser={remixChooser} choose={chooseScenario}/>}
      {isStudioHome&&<StudioHome openRemix={openRemix} catalog={homeCatalog} cashBalance={memberCashBalance} ready={homeReady} saveFailed={homeSaveFailed} restoreError={homeLoadError} retry={()=>setHomeAttempt(v=>v+1)} images={materialGroups.home.filter(m=>m.type.startsWith('image/'))} missing={homeDocument.current.mentions.some(m=>m.status==='missing')} prompt={prompt} change={setPrompt} chosen={homeSkill} chooseSkill={setHomeSkill} upload={uploadComposerFile} manage={openMarket} connector={openConnector} loadLibrary={loadComposerLibrary} listening={listening} mic={()=>toggleVoiceInput()} hasAssets={!!materials.length} attachments={materials.map(renderMaterial)} attach={openComposerLibrary} pickRole={pickHomeRole} submit={prepareHome} choose={chooseScenario} quick={homeQuickTool}>
        <DiscoveryGallery runtime={runtime} ownerKey={ownerKey} onApply={applyUserPrompt} onNavigateCanvas={id=>navigatePath('/canvas?open='+encodeURIComponent(id))} onNotice={showNotice}/>
      </StudioHome>}
      {extraView==='skills'&&<SkillDirectory key={ownerKey+':'+skillView+':'+skillService} draft={skillDraft}
        navigation={{tab:marketTab(skillView),service:skillService,changeTab:tab=>void navigatePath(marketPath(tab)),closeEntry:closeMarketEntry}}
        saved={()=>{
          const key=ownerKey+':new-skill';
          if(skillDraft&&workspaceInputs.get(key)===JSON.stringify(skillDraft))workspaceInputs.delete(key);
        }}
        composeExpert={request=>{void navigatePath('/agent-chat?conversation='+crypto.randomUUID()).then(opened=>{
          if(opened)setPrompts(v=>({...v,agent:request}));
        });}}
        startCreation={()=>{void navigatePath('/agent-chat?view=create-skill&conversation='+crypto.randomUUID()).then(opened=>{if(opened){setPrompts(v=>({...v,agent:skillCreationIntro}));}});}} apply={skill=>openChatSkill(skill,crypto.randomUUID())}/>}
      {extraView==='characters'&&<RoleDirectory manage={()=>{setPickerCollection('roles');openUpload({id:roleReturn.current.startsWith(imagePath)?imageSlotOrder()[0]||'reference':'reference',label:'角色',min:0,max:9,kinds:['image']});}} apply={asset=>{const kind=roleReturn.current.startsWith(imagePath)?'image':'video',slot=kind==='image'?imageSlotOrder()[0]||'reference':'reference';if(blockPendingReferences(kind))return;setMaterialsFor(kind,current=>current.some(v=>v.serverId===asset.id&&v.slot===slot)?current:[...current,{id:crypto.randomUUID(),serverId:asset.id,name:asset.name,url:asset.url,type:asset.type,size:asset.size,slot}]);void navigatePath(roleReturn.current);}}/>}
      {storyboardOpen&&isDirectorScene(studioScene)&&<SceneStoryboard key={ownerKey+studioScene} recovery={recoveryPanel} ready={editorRestored&&!pendingReferences} scene={studioScene} ownerKey={ownerKey} go={path=>void navigatePath(path)} useScript={(script,seconds)=>{if(blockPendingReferences('video'))return;void navigatePath(videoPath).then(opened=>{if(!opened)return;exitDirector();setDirectorApplication(null);setAssistApplication(null);setPrompts(old=>({...old,video:script}));setDuration(seconds);setSelectedJobId('editing');setPreviewTab('预览');});}}/>}
      {groupBuyOpen&&<GroupBuyEditor key={studioProjectId+":"+groupEditorVisit} onOpenProject={async path=>{if(await navigatePath(path))setGroupEditorVisit(visit=>visit+1);}} initialId={studioProjectId} initialBrief={prompts.video} leaveGuard={groupLeave} initialImages={materialGroups.video.filter(m=>m.type.startsWith('image/')&&m.serverId).map(m=>m.serverId!)} onNavigate={path=>void navigatePath(path)}/>}
      {referenceProjectOpen&&(!hotRemixOpen||!!studioMode||!!studioProjectId)&&<ReferenceProjectEntry key={studioProjectId+':'+studioMode} approach={studioMode==='original'?'original':'shots'} initialProjectId={studioProjectId} onBatch={()=>void navigatePath('/toolbox/hot-video-remix?mode=batch')} runtime={runtime} onCanvas={id=>void navigatePath('/canvas?open='+encodeURIComponent(id))} onClose={()=>{if(!assistApplying)void navigate(hotRemixOpen?'home':'video');}} onRemix={resumeRemixFromReference} onCreativePack={openCreativePack} onApply={(text,jobId,application)=>void applyAssistScript(text,jobId,application)}/>}
      {assistId&&<PromptAssist id={assistId} runtime={runtime} onCanvas={id=>{setAssistId('');void navigatePath('/canvas?open='+encodeURIComponent(id));}} onClose={()=>{if(!assistApplying)setAssistId('');}} onApply={(text,jobId,application)=>void applyAssistScript(text,jobId,application)}/>}
      {(tab === 'image' || tab === 'video') && !utility && !detailOpen && !depthOpen && !groupBuyOpen && !storyboardOpen && <div className={`ca-studio ${!queueOpen ? 'ca-studio-noqueue' : ''} ${editorExpanded?'ca-editor-expanded':''}`} data-kind={tab} data-mode={helperMode&&tab==='video'?'director':'direct'}>
        <section className="ca-editor">{openingDirector?<div role="status" className="ca-muted">{directorCatalogIssue||'正在打开编导…'}{directorCatalogIssue&&<button type="button" onClick={()=>window.location.reload()}>重新读取</button>}</div>:groupDirectorKey&&(groupHandoff.key!==groupDirectorKey||groupHandoff.error)?<div className="ca-director-service-error" role="status">{groupHandoff.key===groupDirectorKey?groupHandoff.error:'正在读取所选团购资料和分镜…'}<button onClick={()=>void navigatePath(videoPath+'?scene='+groupBuyScene+'&projectId='+encodeURIComponent(studioProjectId))}>返回团购项目</button></div>:<><div className="ca-editor-heading" data-picker-open={inlinePicker||undefined}><button data-popover-trigger onClick={() => tab === 'image' ? setSkillOpen(!skillOpen) : setDirectorOpen(!directorOpen)}><span className="ca-tool-avatar"><img src={tab === 'image' ? imageSpec?.icon||'/commerce/image-icon.png' : groupDefault?.icon||sceneCard?.icon||directorSpec.icon||'/commerce/video-icon.png'} alt=""/></span><span><strong title={tab==='video'&&helperMode?groupDefault?.name||workflow?.flow.name||sceneCard?.name||directorSpec.name:undefined} style={{textWrap:tab==='video'&&helperMode?'nowrap':'balance'}}>{tab === 'image' ? selectedSkill.name : groupDefault?.name||workflow?.flow.name||sceneCard?.name||(directorSpec.default ? '视频创作' : directorSpec.name)}</strong>{(tab==='image'&&skillId!=='default'||tab==='video'&&(helperMode||!directorSpec.default||sceneCard||groupDefault))&&<small title={tab==='video'&&helperMode?groupDefault?.description||workflow?.flow.description||sceneCard?.description||directorSpec.description:undefined}>{tab==='image'?imageSpec?.description||selectedSkill.description:groupDefault?.description||workflow?.flow.description||sceneCard?.description||directorSpec.description}</small>}</span><ChevronRight size={17} /></button>{inlinePicker?<button className="ca-inline-clear" onClick={clearPickerSelection}>清除选择</button>:<>{tab==='video'&&helperMode&&activeDirector&&!studioProjectId&&<DirectorHistory key={ownerKey+'|'+director+'|'+helperConversationId} name={workflow?.flow.name||sceneCard?.name||directorSpec.name} skill={directorSpec.key} scene={sceneTask} workflowKey={workflow?.flow.key} current={helperConversationId} disabled={runtime.sending||(!!pendingReferences&&!readOnlyRecovery)||transferBusy||!!directorReview} onResume={resumeDirectorConversation}/>}<DirectorMore enabled>{tab==='video'&&(helperPrompt.trim()||materials.length>0||prompts.video.trim())&&<button type="button" title="保存当前草稿" aria-label="保存当前草稿" onClick={()=>saveDraft('video')}><Save size={15}/>保存当前草稿</button>}{tab==='image'&&(prompt.trim()||materials.length>0)&&<button type="button" className="ca-save-image-draft" aria-label="保存草稿" title="保存待执行草稿" onClick={()=>saveDraft('image')}><Save size={15}/>保存当前草稿</button>}{factButton}{((tab==='video'&&helperMode?helperPrompt:prompt).trim()||materials.length>0)&&
            <button className="ca-new" type="button" data-creation-id={activeCreation?.id||''}
              data-creation-revision={activeCreation?.revision} disabled={runtime.sending||!!pendingReferences||transferBusy}
              title="带着当前文案和素材进入通用聊天，不发送消息。返回原编导请点超级编导" onClick={()=>returnToChat(tab)}>带回对话</button>}
            {activeCreation?.thread&&<button className="ca-new" type="button" onClick={()=>openWorkThread(activeCreation.thread!)} title="查看这个对话的作品，保留当前草稿">回原对话</button>}
            </DirectorMore><button type="button" className="ca-new" onClick={newEditor}>＋ 新建</button></>}</div>
          {recoveryPanel}
          {skillOpen&&tab==='image'&&<CreationPicker kind="image" inline={inlinePicker} selected={skillId} onClear={clearPickerSelection} onClose={()=>setSkillOpen(false)} items={imagePickerSkills} onPick={id=>openSkill(imageSkills.find(i=>i.id===id)!)}/>}
          {directorOpen&&tab==='video'&&<CreationPicker kind="video" inline={inlinePicker} initialCategory={pickerGroupName} selected={groupDefault?.key||(helperMode||directorSceneActive?workflow?.flow.key||sceneCard?.key||directorSpec.key:undefined)} onClear={clearPickerSelection} onClose={()=>setDirectorOpen(false)} items={studioVideoMenu(directorCards).map((card,i)=>({id:card.key,...card,order:i}))} onPick={key=>{setDirectorOpen(false);void navigatePath(directorCardPath(key));}}/>}
          {helperMode&&tab==='video'&&!activeDirector?<p role="status">当前编导暂不可用，请从侧栏选择已启用的编导。</p>:helperMode&&tab==='video'?<DirectorPanel creativeWorkflow={workflow?.flow} creativeTags={videoTags} focusTurn={focusTurn} onNewTurn={()=>setFocusTurn('')} onHistoryChange={setHistoryRevision} onTurnSnapshot={rememberTurn} onPasteImages={productSlot?(images)=>void addFiles(images,slotFromObserved(productSlot)):undefined} review={directorReview} key={director+'|'+helperConversationId} directorIcon={sceneCard?.icon||directorSpec.icon} production={{
              seconds:authoredSeconds,pending:directorCatalogPending,segments:directorSegments,
              current:directorChoice?modelSelectionId(directorChoice):'',
            }} runtime={runtime} onAudioChange={setVideoGenerateAudio} sceneTask={sceneTask} referenceLine={referenceLine} referenceIssue={directorRequirement||referenceProblem(helperPrompt,videoTags)} referenceSignature={JSON.stringify(materials.map(m=>[m.id,m.slot]))} onMic={()=>toggleVoiceInput(true)} listening={listening} sceneTools={studioScene===groupBuyScene?<div className="cs-scene-actions"><button type="button" onClick={()=>void navigatePath(videoPath+'?scene='+groupBuyScene)}>填写团购资料</button></div>:undefined} directorName={directorSpec.key} directorSpec={directorSpec} getReferences={videoRecovering?undefined:async()=>{if(needsFactCheck(true))throw Error('请先核对商品资料');const instances=materials.map(item=>item.id);return (await references()).map((ref,index)=>({...ref,...(actorSlot&&(directorSeat(ref.slot)===sceneCharacterSlot||directorSeat(ref.slot)===nativeActor?.key)?{slot:actorSlot.key,sceneRole:'character' as const}:{}),instanceId:instances[index]}));}} videoSettings={{aspectRatio:aspectRatios.video,resolution:resolutions.video,duration:scriptDuration,generateAudio:videoGenerateAudio}} onApplied={application=>void applyDirectorScript(application)} conversationId={helperConversationId} prompt={helperPrompt} setPrompt={setHelperPrompt} onSend={()=>void sendChat(true)} onExit={exitDirector} onUse={(text,jobId)=>{setHelperMode(false);setScriptSourceJobId(jobId||'');setPrompt(text);setMaterials(current=>current.map(m=>({...m,slot:m.type.startsWith('audio/')?'sound':'reference'})));setDuration(authoredSeconds);if(!directorSegments)showNotice('已保留脚本总时长，请选择匹配的视频模型。');}} materials={directorMaterials} hasMaterials={materials.length>0} language={scriptLanguage} setLanguage={setScriptLanguage} duration={scriptDuration} setDuration={setScriptDuration}/>:<>
          <div className="ca-prompt-box" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); addFiles(event.dataTransfer.files, slots[0]); }}><div className="ca-input-toolbar"><span>{materials.filter(item => slots.some(slot => slot.id === sceneSeat(item))).length} / {tab === 'image' ? getImageInputContract(skillId).mediaMaxCount.image : 15}</span>
            {tab==='image'&&<CaseComposer key={'image-'+skillId} kind="image" name={selectedSkill.name} skill={skillId} purpose={selectedSkill.description}
              hasProduct={!!materials.length} disabled={!imageEditorRestored||!!pendingReferences} value={prompt} onApply={value=>setPrompt(value)}/>}
            <div><UserPromptLibrary ownerKey={ownerKey} saveDisabled={!prompt.trim()||!!pendingReferences} capture={captureUserPrompt} onApply={applyUserPrompt} onNotice={showNotice} toolbarIcons={{save:<ImageEditorIcon kind="save"/>,library:<ImageEditorIcon kind="library"/>}}/>{showScript&&<button type="button" aria-label={readingScript?'编辑脚本':'图文预览'} title={readingScript?'编辑脚本':'图文预览'} onClick={toggleScriptView}>{readingScript?<Pencil size={14}/>:<Eye size={14}/>}</button>}{tab!=='image'&&<><button type="button" title="引用素材" aria-label="引用素材" aria-haspopup="listbox" disabled={runtime.sending||!!pendingReferences||transferBusy} onMouseDown={e=>e.preventDefault()} onClick={()=>{if(showScript)setScriptView('edit');setMentionOpen(true);}}>＠</button></>}<button title={editorExpanded?"收起编辑区":"展开编辑区"} onClick={() => setEditorExpanded(!editorExpanded)}><ImageEditorIcon kind="expand"/></button></div></div>
            {tab==='video'?<div className="ca-director-attachments ca-direct-attachments" aria-label="视频素材">
              {slots.map(slot=>renderVideoAttachment(videoPickerSlot(slot),slotMaterials(slot).filter(selectableFile),false))}
            </div>:skillId==='default'&&slots.length===1?<div className="ca-director-attachments ca-direct-attachments ca-image-attachments" aria-label="图片素材">
              {renderVideoAttachment({...slots[0],label:'图片'},slotMaterials(slots[0]),true,imageSpec?.slots[0]?.cover)}
            </div>:<div className="ca-slots">{slots.map(slot => <div key={slot.id} className="ca-slot" data-slot={slot.id}><div className="ca-slot-files">{slotMaterials(slot).map(renderMaterial)}{slotMaterials(slot).length < slot.max && <button className="ca-slot-upload" title={`添加${slot.label}`} onClick={() => {openUpload(slot);}}><img src={imageSpec?.slots[slots.indexOf(slot)]?.cover||PUBLIC_UI.upload} alt=""/><Upload size={12} /><span className="cs-upload-caption">添加{(tab==='image'?imageSpec?.slots[slots.indexOf(slot)]?.label||'图片':slot.label).replace(/^添加/,'')}</span></button>}</div><span>{tab==='image'?'添加'+(imageSpec?.slots[slots.indexOf(slot)]?.label||'图片')+(slot.min===0?'（可选）':''):(slot.label.startsWith('添加')?slot.label:'添加'+slot.label)+(slot.min>0?'':' (可选)')}</span><small>最多 {slot.max} 个</small></div>)}</div>}
            {referenceLine}
            {referenceIssue&&<small role="status">{referenceIssue}</small>}
            {materials.some(item => !slots.some(slot => slot.id === sceneSeat(item))) && <div className="ca-unassigned"><span>分配参考素材：</span>{materials.filter(item => !slots.some(slot => slot.id === sceneSeat(item))).map(item => <label key={item.id}>{item.name}<select aria-label={`分配${item.name}角色`} value="" onChange={event => { const target = slots.find(slot => slot.id === event.target.value); if (!target) return; if (materials.filter(value => value.slot === target.id).length >= target.max || !target.kinds.includes(fileKind(item.type) as 'image' | 'video' | 'audio')) { showNotice('该角色已满或不支持此素材类型。'); return; } setMaterials(current => current.map(value => value.id === item.id ? { ...value, slot: target.id } : value)); }}><option value="">选择角色</option>{slots.map(slot => <option key={slot.id} value={slot.id}>{slot.label}</option>)}</select></label>)}</div>}
            {tab==='video'&&canaryJobId&&<button type="button" disabled={!editorRestored||assistApplying} onClick={()=>void importCanaryDraft()}>导入脚本和参考素材</button>}

            {readingScript?<div className="ca-script-reader" role="region" aria-label={currentDirectorApplication?"已应用脚本图文预览":"编辑稿图文预览"} tabIndex={0}><ScriptContent text={currentDirectorApplication?.displayText||currentDirectorApplication?.script||prompt} references={previewRefs}/></div>:richScript?<ScriptEditor key={helperConversationId} onNotice={showNotice} onMention={()=>setMentionOpen(true)} value={editorText} onChange={value=>{setScriptView('edit');setPrompt(value);}} names={videoTags} files={materials}/>:<ImagePromptLine enabled={tab==='image'} skill={tab==='image'&&skillId!=='default'?<button className="ca-skill-chip" onClick={()=>setSkillOpen(true)}><ImageIcon size={14}/>{selectedSkill.name}</button>:undefined}>
            <textarea ref={tab==='image'?imageTextarea:undefined} onPaste={pasteImagePrompt} aria-label={tab === 'image' ? '图片创作要求' : '视频创作要求'} value={prompt} onChange={event => { setPrompt(event.target.value); if (event.target.value.endsWith('/')) setSkillOpen(tab === 'image'); if (tab==='image'&&event.target.value.endsWith('@')) setMentionOpen(true); }} maxLength={tab === 'image' ? imagePromptLimit : 12000} placeholder={tab === 'image' ? imageSpec?.hint||selectedSkill.description : (directPrompt&&!prompt.trim()?'已添加商品图，可直接生成，也可以补充拍摄要求。':'输入视频提示词，使用 @ 指定参考素材')} /></ImagePromptLine>}
            {tab==='image'&&<ImageReferenceControls document={imageDocument} references={imageEditingReferences()} slots={getImageInputContract(skillId).slots} showMenu={mentionOpen} textarea={imageTextarea.current} onChange={commitImageEditorEdit} onClose={()=>setMentionOpen(false)} onError={showNotice}/>}
            <div className="ca-prompt-bottom"><span>{editorText.length} / {tab === 'image' ? imagePromptLimit : 12000}</span>{tab === 'image' && <button type="button" className="ca-image-mic" aria-label={listening?'停止语音输入':'语音输入'} aria-pressed={listening} onClick={()=>toggleVoiceInput()}><Mic size={16}/></button>}{tab === 'video' && <div className="ca-video-helper-actions"><button type="button" aria-label={listening?'停止语音输入':'语音输入'} aria-pressed={listening} onClick={()=>toggleVoiceInput()}><Mic size={16}/></button><button onClick={openVideoDirector}><Sparkles size={13} />超级编导</button></div>}</div></div>
          {modelProblem&&<button type="button" className="cs-model-issue" title={modelProblem} onClick={()=>{if(modelCatalogs[mediaKind].error){retryCatalog();return;}setSettingsOpen(false);setModelOpen(true);}}>{modelProblem}</button>}
          <div className="ca-settings-row">{modelOpen&&<div className="ca-model-popover-host" data-testid={`commerce-${mediaKind}-model-list`}><ModelPopover imagePicker={mediaKind==='image'} routeOrder={mediaKind==='video'} items={mediaKind==='video'&&!videoQueryCurrent?[]:pickerModels(models[mediaKind],mediaKind as ModelKind)} selected={modelIds[mediaKind]} onSelect={id=>setModelIds(current=>({...current,[mediaKind]:id}))} onClose={()=>setModelOpen(false)}>{modelDetails}</ModelPopover></div>}<div className="ca-parameter-anchor" data-testid={`commerce-${mediaKind}-model-picker`}>{modelSelect}</div><div className="ca-parameter-anchor">{settingsOpen&&<MediaSettings kind={tab==='video'?'video':'image'} capabilities={tab==='video'&&modelCatalogs.video.settingsOptions?.resolutionOptions.length
      ?{...model?.capabilities,...modelCatalogs.video.settingsOptions}
      :model?.capabilities||{}} memberBilling={tab==='video'&&!videoQueryCurrent?undefined:model?.memberBilling} compatibilityIssue={tab==='video'?applicationCapabilityIssue:undefined} aspectRatio={aspectRatio} resolution={resolution} format={format} duration={duration} generateAudio={outputAudio} onGenerateAudio={value=>{if(value&&promptMuted){showNotice('创作要求指定了静音，请先修改文字再开启声音。');return;}setVideoGenerateAudio(value);}} onRatio={setAspectRatio} onResolution={setResolution} onFormat={setFormat} imageQuality={effectiveImageQuality} onImageQuality={setImageQuality} onDuration={setDuration} onClose={()=>setSettingsOpen(false)}/>}<button data-popover-trigger data-testid={`commerce-${mediaKind}-settings-trigger`} aria-expanded={settingsOpen} onClick={() => {setSettingsOpen(!settingsOpen);setModelOpen(false);}}><SlidersHorizontal size={18} /><span>{tab === 'image' ? '图片设置' : '视频设置'}<strong>{aspectRatio} · {tab==='video'?resolution.toUpperCase():resolution} · {tab === 'image' ? [imageQualityLabel,nativeImageSize?`${nativeImageSize.width}×${nativeImageSize.height}`:null,format].filter(Boolean).join(' · ') : `${duration}s`}</strong></span><ChevronDown size={13} /></button></div></div>
          {tab==='video'&&videoQueryCurrent&&!applicationCapabilityIssue&&model?.modeCompatible!==false&&model?.generationReady&&videoDurationPlan&&!videoDurationPlan.native&&<small className="ca-production-summary" style={{display:'block',fontSize:12,lineHeight:1.55,margin:'6px 2px'}}>{duration} 秒成片 · {videoSegmentSummary(videoDurationPlan.segments)} · 逐段续接后合成一条视频</small>}
          {estimateHint&&<small role="status" className="ca-production-summary" style={{display:'block',fontSize:12,lineHeight:1.55,margin:'6px 2px'}}>{estimateHint}</small>}
          {promptHint&&<small role="status" className="ca-production-summary" style={{display:'block',fontSize:12,lineHeight:1.55,margin:'6px 2px'}}>{promptHint}</small>}
          <div className="ca-generate-row"><button className="ca-primary" title={missingInput||modelProblem||undefined} disabled={addingFiles||!!missingInput||!runtime.ready||runtime.sending||assistApplying||!!referenceRecovery.current.get(mediaKind as RecoveryKind)||!!applicationCapabilityIssue||(tab==='image'&&(!imageQueryCurrent||!model||!canConfigureModel(model)||!!imageModelCapabilityIssue||!!imageExecutionIssue))||(tab==='video'&&(!videoQueryCurrent||!model||model.modeCompatible===false||model.capabilities.available===false||model.generationReady===false))} onClick={()=>void generate()}>{runtime.sending?'提交中…':tab === 'image' ? (matchesImageJob(selectedJob)&&selectedJob?.status==='succeeded'?'再次生成图片':'立即生成图片') : '立即生成视频'}<span>{missingInput||modelProblem?'预计 -- 元':visibleEstimate?.price!=null?'预计 ¥'+visibleEstimate.price.toFixed(2):'生成前确认'}</span></button></div></>}
        </>}</section>
        <section className="ca-preview"><div className="ca-tabs">{['预览','收藏'].map(label=>{const name=label;return <button key={name} className={previewTab===name?'selected':''} onClick={()=>{setPreviewTab(name);}}>{label==='预览'&&!selectedJob&&(tab==='video'||showImageExample)?'参考示例':label}</button>;})}{!queueOpen&&<button className="ca-open-queue" onClick={()=>setQueueOpen(true)}>任务列表 <ChevronRight size={14}/></button>}</div>{previewTab==='预览'?(tab==='image'&&showImageExample&&!selectedJob?<ImageExample name={canonicalImageSkill.name}/>:!selectedJob&&tab==='video'?<VideoStoryStart director={helperMode} onBreakdown={mode=>void navigatePath('/toolbox/hot-video-remix?mode='+mode)} cardKey={workflow?.flow.key||sceneCard?.key||directorSpec.key} icon={sceneCard?.icon||directorSpec.icon} guide={workflow?.flow.guide||activeDirector?.chatGuide} suggestions={workflow?undefined:activeDirector?.openingSuggestions} scene={sceneTask} name={workflow?.flow.name||sceneCard?.name||(!directorSpec.default?directorSpec.name:undefined)} description={workflow?.flow.description||sceneCard?.description||(!directorSpec.default?directorSpec.description:undefined)}/>:<TaskPreview runtime={runtime} assets={runtime.assets} onRegion={prepareRegion} onNotice={showNotice} onImageToVideo={id=>void restoreVideoAssets('',[id])} favorite={!!selectedJob&&favoriteIds.includes('job:'+selectedJob.id)} onFavorite={()=>selectedJob&&toggleJobFavorite(selectedJob.id)} job={selectedJob} onReuse={reuseJob} onRetry={()=>{if(selectedJob)void api('/api/commerce/jobs',{action:'retry-save',id:selectedJob.id}).then(()=>runtime.refresh()).catch(e=>showNotice(e.message));}}/>):<div className="cs-workspace-favorites">{(favoriteJobs.length>0||favoriteScenes.length>0)&&<div className="ca-reference-grid">{favoriteJobs.map(item=><button key={item.id} onClick={()=>void openRecent(item.id)}>{tab==='image'&&item.assetIds[0]?<img src={'/api/commerce/assets/'+item.assetIds[0]} alt=""/>:<Video size={28}/>}<span>{item.input.prompt.slice(0,42)||'创作结果'}</span></button>)}{favoriteScenes.map(item=><button key={item.id} onClick={()=>setSelectedTemplate(item)}><img src={item.image} alt=""/><span>{item.name}</span></button>)}</div>}<DiscoveryGallery runtime={runtime} ownerKey={ownerKey} favoritesOnly fixedKind={tab==='image'?'image':'video'} hasOtherFavorites={!!(favoriteJobs.length||favoriteScenes.length)} onApply={applyUserPrompt} onNavigateCanvas={id=>navigatePath('/canvas?open='+encodeURIComponent(id))} onNotice={showNotice}/></div>}</section>
        <TaskQueue compact={!queueOpen} directing={helperMode||!!currentDirectorApplication} recent={tab==='video'?<DirectorRecent key={ownerKey} scope={[director,helperConversationId,selectedDraft,selectedJobId,helperMode].join('|')} revision={historyRevision} current={viewingScript&&!selectedJob?helperConversationId:''} focusTurn={currentDirectorApplication?.jobId||focusTurn||openedTurn?.jobId||''} disabled={(!!pendingReferences&&!readOnlyRecovery)||transferBusy||!!directorReview||runtime.sending} name={row=>row.scene&&isDirectorScene(row.scene)?DIRECTORS.find(d=>d.key===directorScenes[row.scene! as keyof typeof directorScenes].cardKey)?.name||'场景脚本':activeWorkflow(row.workflowKey||'',directorCards)?.flow.name||directorCards.find(d=>d.key===row.skill)?.name||'历史脚本'} resume={resumeDirectorConversation}/>:undefined} onRemoveJob={async id=>{await runtime.removeRecent(id);setSelectedJobId(value=>value===id?'editing':value);}} selectedDraft={selectedJob?undefined:savedEditorDraft?.id} onRemoveDrafts={removeDrafts} favoriteIds={favoriteIds} onFavorite={toggleJobFavorite} drafts={drafts.filter(draft=>draft.kind===mediaKind)} onSelectDraft={id=>{const draft=drafts.find(value=>value.id===id);if(draft)void restoreDraft(draft);}} editing={!viewingScript&&!savedEditorDraft&&!matchesImageJob(selectedJob)&&(prompt.trim()||materials.length||helperMode&&helperPrompt.trim())?{selected:!selectedJob,onSelect:()=>{setSelectedJobId('editing');setPreviewTab('预览');setShowImageExample(true);}}:undefined} jobs={relevantJobs} selected={selectedJob?.id||''} onSelect={id=>void openRecent(id)} onClose={()=>setQueueOpen(v=>!v)}/>
      </div>}

      {factModal}
      {tab === 'agent' && recoveryPanel}
      {tab === 'agent' && <ChatPanel directorAccess={{ready:editorRestored&&directorCards.length>0,issue:directorCards.length?'':directorCatalogIssue,retry:()=>{setDirectorCatalogIssue('');setCatalogAttempt(n=>n+1);}}} onRenameChat={renameMemberChat} onDeleteChat={deleteMemberChat} workOwner={ownerKey} sendBlocked={writingRoute&&!!(routeIssue||writingIssue)} sendAction={agentSkill||route.goal==='auto'?undefined:writingRoute?route.tool?.action:null} referenceNotice={<>{skillView==='create-skill'&&<div className="cs-save-skill"><span>可直接填写创作指令，也可以先和助手讨论。</span><button type="button" onClick={()=>openSkillDraft(prompts.agent===skillCreationIntro?'':prompts.agent)}>填写并保存技能</button></div>}{chatMaterialNotice}{factButton}{chatHandoff}</>} soundInputs={materialGroups.agent} selectedSkill={agentSkill} removeSkill={()=>void navigate('agent')} openSkillWorkspace={openCreativeSkill} onSkills={openMarket} onConnectors={openConnector} chooseSkill={openChatSkill} loadLibrary={loadComposerLibrary} onAttach={openComposerLibrary} onUpload={uploadComposerFile} onMic={()=>toggleVoiceInput()} listening={listening} onSaveSkill={openSkillDraft} runtime={runtime} prompt={prompt} setPrompt={setPrompt} modelSelect={<><AgentPreferencePanel preferences={agentPrefs} models={preferenceModels} ready={prefsLoaded} pending={prefsSaving} onChange={changeAgentPreference}/>{chatRetry}</>} onSend={()=>void sendChat()} materials={materials.map(renderMaterial)} onNew={()=>void openMemberChat()} conversationId={conversationId} setConversationId={id=>void openMemberChat(id)} onUse={applyChat}/>}

      {tab === 'canvas' && <CommerceCanvas onVideo={restoreVideoAssets} onRemix={remixCanvasProduct} onWorkspaceNavigate={navigatePath} runtime={runtime} ownerKey={ownerKey} detailTemplate={detailTemplate} replyInputs={replyInputs?.owner===ownerKey?replyInputs:undefined} panelTitles={panels} onReferenceProject={()=>void navigatePath(referenceRemixPath)} onNotice={showNotice} />}

      {tab === 'assets' && <StudioLibrary view={libraryView} runtime={runtime} favorites={favoriteIds} useAsset={applyAsset} go={path=>void navigatePath(path)} discovery={<DiscoveryGallery runtime={runtime} favoritesOnly ownerKey={ownerKey} onApply={applyUserPrompt} onNavigateCanvas={id=>navigatePath('/canvas?open='+encodeURIComponent(id))} onNotice={showNotice}/>} materials={<MemberAssets key={libraryView==='generated'?'outputs':'library'} generated={libraryView==='generated'} runtime={runtime} roles={libraryView==='roles'} onUse={applyAsset} onNotice={showNotice} go={path=>void navigatePath(path)} manage={roles=>{setPickerCollection(roles?'roles':'assets');openUpload({id:'reference',label:roles?'角色':'参考素材',min:0,max:9,kinds:roles?['image']:['image','video','audio']});}}/>}/>}

      {detailOpen && <DetailSetStudio runtime={runtime} onBeforeLeaveReady={registerDetailLeave} onClose={()=>navigate('home')} onNotice={showNotice}/>}
      {depthOpen && <DepthVideoCloneStudio key={studioMode+':'+depthSessionId} elementMode={studioMode==='elements'} remixMethod={studioMode==='shots'||studioMode==='original'?studioMode:undefined} ownerKey={ownerKey} go={path=>void navigatePath(path)} runtime={runtime} initialSessionId={depthSessionId||undefined} onBeforeLeaveReady={registerDepthLeave} onNotice={showNotice} onBack={()=>void navigate('home')} onOpenEditor={assetId=>void navigatePath('/toolbox/video-editor?assetId='+encodeURIComponent(assetId))}/>}
      {hotRemixOpen && !referenceProjectOpen && <EditEntry key={editId+':'+editVisit} id={editId} kind="mix" ownerKey={ownerKey} back={()=>void navigate('home')}>
       {draft=><HotVideoRemixStudio runtime={runtime} ownerKey={ownerKey} initial={draft} openThread={openWorkThread} onNotice={showNotice} onBack={()=>void navigate('home')}
         openDraft={id=>{if(id===editId)setEditVisit(n=>n+1);else void navigatePath('/toolbox/hot-video-remix?mode=batch&editId='+encodeURIComponent(id));}}/>}
      </EditEntry>}
      {voiceOpen && <VoiceSynthesisStudio onNotice={showNotice} onBack={()=>void navigate('home')}/>}
      {(utility==='剪辑台'||minimizedClip!==null)&&<div className="cs-clip-window" hidden={utility!=='剪辑台'}>
        <EditEntry key={clipEntry.brief+':'+clipEntry.asset+':'+clipEntry.patch} id={clipEntry.brief} kind={clipEntry.patch?'replace':'clips'} ownerKey={ownerKey}
          back={()=>{setMinimizedClip(null);void navigate('home');}}>
        {draft=><MediaTools ownerKey={ownerKey} origin={draft?.thread?{id:draft.id,open:()=>openWorkThread(draft.thread!)}:undefined} name="剪辑台" runtime={runtime} patchMode={clipEntry.patch} initialNote={draft?.note} initialAssetId={draft?.sources[0]||clipEntry.asset||undefined} onNotice={showNotice}
          onBack={()=>{void navigate('home').then(moved=>{if(moved)setMinimizedClip(null);});}}
          onMinimize={()=>{setMinimizedClip(clipEntry);void navigate('home');}}/>}
        </EditEntry>
      </div>}
      {tab==='home'&&minimizedClip!==null&&<button type="button" className="cs-clip-resume" onClick={()=>void navigatePath(minimizedClip.path)}><Scissors size={16}/>展开剪辑台</button>}
      {utility&&utility!=='剪辑台'&&<MediaTools ownerKey={ownerKey} key={utility+':'+utilityAssetId} name={utility} runtime={runtime} initialAssetId={utilityAssetId||undefined} onNotice={showNotice} onBack={()=>navigate('home')}/>}
    </div>

    {selectedTemplate && <Modal title={selectedTemplate.name} onClose={() => setSelectedTemplate(null)}><img className="ca-template-preview" src={selectedTemplate.image} alt={`${selectedTemplate.name}模板示意`} /><p>{selectedTemplate.description}</p><ol className="ca-template-stages">{selectedTemplate.stages.map(stage => <li key={stage}>{stage}</li>)}</ol><p className="ca-muted">这里是创作结构示意，尚未展示本次生成结果。</p><button className="ca-primary" onClick={() => chooseScenario(selectedTemplate.id)}>使用这个创作结构</button></Modal>}
    {notice && <div className="ca-notice" role="status"><Check size={16} /><span>{notice}</span><button title="关闭提示" onClick={() => setNotice('')}><X size={14} /></button></div>}
  </div></CommerceRouteContext.Provider>;
}

function Modal({ title, children, onClose, variant = 'standard' }: { title: string; children: React.ReactNode; onClose: () => void; variant?: 'standard' | 'skill' | 'settings' | 'product' }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input,button,select,textarea')?.focus();
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); }
      if (event.key === 'Tab') { const nodes = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,textarea,[tabindex="0"]') || [])]; const first = nodes[0], last = nodes[nodes.length - 1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } }
    }
    document.addEventListener('keydown', keydown); return () => { document.removeEventListener('keydown', keydown); previous?.focus(); };
  }, []);
  return <div className={`ca-modal-overlay ca-modal-overlay-${variant}`} onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div className={variant==='product'?'ca-modal '+factStyles.modal:'ca-modal'} ref={ref} role="dialog" aria-modal="true" aria-label={title}><div className="ca-modal-header"><h2>{title}</h2><button onClick={onClose} aria-label="关闭弹窗"><X size={20} /></button></div><div className="ca-modal-content">{children}</div></div></div>;
}
function Empty({ title, text, icon = 'image' }: { title: string; text: string; icon?: string }) { const Icon = icon === 'video' ? Video : icon === 'file' ? FileText : ImageIcon; return <div className="ca-empty"><Icon size={43} strokeWidth={1.3} /><h3>{title}</h3><p>{text}</p></div>; }
function readStringArray(key: string): string[] { try { const value = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(value) ? value.filter(item => typeof item === 'string') : []; } catch { return []; } }
function readDrafts(key:string,strict=false):Draft[]{
  try{
    const value:unknown=JSON.parse(localStorage.getItem(key+':drafts')||'[]');
    if(!Array.isArray(value))throw Error('草稿格式无效');
    const items:Draft[]=value.filter(item=>item&&typeof item.id==='string'&&typeof item.title==='string'&&typeof item.prompt==='string'&&['image','video','agent'].includes(item.kind)&&Array.isArray(item.materials)).slice(0,80);
    if(strict&&items.length!==value.length)throw Error('草稿包含无法识别的记录');
    const numbers=new Map<string,number>();for(const d of [...items].reverse()){
      const previous=numbers.get(d.kind)||0;
      if(!Number.isSafeInteger(d.number)||Number(d.number)<1)d.number=previous+1;
      numbers.set(d.kind,Math.max(previous,d.number!));
    }
    return items;
  }catch(error){if(strict)throw error;return [];}
}
function downloadText(name: string, text: string) { const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' })); const link = document.createElement('a'); link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
