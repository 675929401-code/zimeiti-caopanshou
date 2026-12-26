'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { UserRound, PawPrint, Trees, Package, Plus, Images, Upload, X, Search, ArrowLeft, ChevronLeft, ChevronRight, Check, RefreshCw, Sparkles, Maximize2 } from 'lucide-react';
import { drawerAssetMatchesSearch, parseDrawerAssetMetadata, visualAssetCaption } from '@/lib/storyboard-asset-drawer-state';
import { visibleStoryboardReference } from '@/lib/storyboard-initial-reference-adoption';
import { type StoryboardVisualAssetDraft } from '@/lib/storyboard-visual-asset-workspace';
import { storyboardFirstThreeViewInput, type StoryboardPetIdentityState, type StoryboardThreeViewInput } from '@/lib/storyboard-visual-asset-three-view';
import { sameStoryboardVisualAssetIdentity } from '@/lib/storyboard-visual-asset-binding';
import './storyboard-visual-assets-drawer.css';

export type DrawerVisualAssetRole = 'character' | 'pet' | 'environment' | 'prop';
export type DrawerVisualAsset = {
  assetId: string;
  planId: string;
  previewUrl: string;
  name: string;
  prompt?: string;
  role: DrawerVisualAssetRole;
  historyRecordId?: string;
  storageKey?: string;
  modelId?: string;
  modelName?: string;
  quotedPrice?: number;
  createdAt?: string;
  projectId?: string;
  saved: boolean;
  tags?: string[];
  customCategory?: string;
  presetId?: string;
  presetRevision?: number;
  source?: 'personal' | 'platform-preset';
  sceneId?: string;
  sceneZone?: string;
  cameraCoverage?: 'wide' | 'front' | 'side' | 'reverse' | 'detail';
  fixedAnchors?: string[];
  allowedSegmentKinds?: string[];
  derivedFromAssetId?: string;
  identityState?: StoryboardPetIdentityState;
};

export type DrawerVisualAssetMutation = { type: 'upsert'; slotId: string; asset: DrawerVisualAsset } | { type: 'remove'; slotId: string };

export type DrawerVisualAssetInput = { role: DrawerVisualAssetRole; name: string; prompt: string; planId: string; tags?: string[]; customCategory?: string; threeView?: StoryboardThreeViewInput };

export interface StoryboardVisualAssetsDrawerProps {
  open: boolean;
  presentation?: 'inline' | 'page';
  legacyTurnaround?: boolean;
  modelControls?: ReactNode;
  targetSlotId?: string;
  targetPlan?: { id: string; name: string; role: DrawerVisualAssetRole };
  onOpenLibrary?: (slotId?: string, drafts?: AssetDraft[]) => void | Promise<void>;
  onLoadImportImages?: (offset: number) => Promise<{ assets: ImportReferenceImage[]; nextOffset: number | null }>;
  onImportImage?: (image: ImportReferenceImage, input: DrawerVisualAssetInput) => Promise<DrawerVisualAsset | null>;
  onSavePrivateFile?: (file: File, role: DrawerVisualAssetRole) => Promise<void>;
  onUploadReference?: (file: File | undefined, input: DrawerVisualAssetInput) => Promise<DrawerVisualAsset | null>;
  pendingUploads?: Array<{ planId: string; canRead: boolean; unknown: boolean }>;
  canGenerate?: boolean;
  generationIssue?: string;
  canApply?: boolean;
  onReturn?: () => void;
  initialDrafts?: AssetDraft[];
  onVisibleCandidatesChange?: (projectId: string, ids: Record<string, string>) => void;
  onDraftsChange?: (drafts: AssetDraft[]) => void;
  onDeleteDraft?: (planId: string) => Promise<boolean>;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  taskCount: number;
  resolvingAssets?: boolean;
  assetUsageCounts?: Record<string, number>;
  assetUsageSegments?: Record<string, number[]>;
  referenceLimit: number;
  modelName: string;
  priceLabel: string;
  candidates: DrawerVisualAsset[];
  selectedAssets: DrawerVisualAsset[];
  selectedSlotIds?: string[];
  requiresExplicitAdoption?: boolean;
  continuesInWorkbench?: boolean;
  loading: boolean;
  generating: boolean;
  saving: boolean;
  error: string;
  pendingRecoveryCount?: number;
  onRecoverPending?: () => Promise<void>;
  onReload: () => Promise<void>;
  hasMore?: boolean;
  onLoadMore?: () => Promise<void>;
  onGenerate: (input: DrawerVisualAssetInput) => Promise<DrawerVisualAsset | null>;
  onGenerateBatch?: (inputs: DrawerVisualAssetInput[]) => Promise<(DrawerVisualAsset | null)[]>;
  onUpdateAsset?: (asset: DrawerVisualAsset) => Promise<boolean>;
  onSaveSelected?: (assets: DrawerVisualAsset[]) => Promise<DrawerVisualAsset[]>;
  presetAssets?: DrawerVisualAsset[];
  presetsLoading?: boolean;
  onReloadPresets?: () => void | Promise<void>;
  canManagePresets?: boolean;
  onPublishPreset?: (asset: DrawerVisualAsset) => Promise<boolean>;
  onDisablePreset?: (asset: DrawerVisualAsset) => Promise<boolean>;
  onApply: (mutation: DrawerVisualAssetMutation, saveToLibrary: boolean) => Promise<boolean>;
}

export type ImportReferenceImage = { assetId: string; storageKey: string; previewUrl: string; name: string };
export type AssetDraft = StoryboardVisualAssetDraft;
const roles: { value: DrawerVisualAssetRole; label: string }[] = [
  { value: 'character', label: '人物' }, { value: 'pet', label: '宠物' },
  { value: 'environment', label: '场景' }, { value: 'prop', label: '物品' },
];
const slotRoles = ['character', 'pet', 'prop'] as const;
const roleLabel = (role: DrawerVisualAssetRole) => roles.find(item => item.value === role)?.label || '参考';
const createDraft = (role: DrawerVisualAssetRole): AssetDraft => ({ planId: `asset_${crypto.randomUUID()}`, role, name: roleLabel(role), prompt: '', tagsText: '', customCategory: '' });
const roleIcon = (role: DrawerVisualAssetRole) => role === 'character' ? <UserRound className="svad-role-icon" /> : role === 'pet' ? <PawPrint className="svad-role-icon" /> : role === 'environment' ? <Trees className="svad-role-icon" /> : <Package className="svad-role-icon" />;

export function StoryboardVisualAssetsDrawer(props: StoryboardVisualAssetsDrawerProps) {
  const page = props.presentation === 'page';
  const scope = props.projectId + ':' + (props.targetSlotId || '');
  const activeScope = useRef(scope);
  const initializedScope = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const lock = useRef(false);
  const draftsRef = useRef<AssetDraft[]>([]);
  const [mounted, setMounted] = useState(false);
  const [drafts, setDrafts] = useState<AssetDraft[]>([]);
  const [generated, setGenerated] = useState<DrawerVisualAsset[]>([]);
  const [creatorId, setCreatorId] = useState<string | null>(null);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [useIdentityReferences, setUseIdentityReferences] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState('');
  const [source, setSource] = useState<'personal' | 'platform'>('platform');
  const [filter, setFilter] = useState<DrawerVisualAssetRole | 'all'>('all');
  const [search, setSearch] = useState('');
  const [facet, setFacet] = useState('');
  const shelfRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const [metadataEdits, setMetadataEdits] = useState<Record<string, Partial<DrawerVisualAsset>>>({});
  const [preview, setPreview] = useState<{ previewUrl: string; name: string; libraryId?: string } | null>(null);
  const previewRef = useRef<HTMLDialogElement>(null);
  // Signing a URL does not guarantee the original is still available.
  const [previewStates, setPreviewStates] = useState<Record<string, 'ready' | 'failed'>>({});
  const markPreview = (url: string, state: 'ready' | 'failed') => {
    setPreviewStates(previous => previous[url] === state ? previous : { ...previous, [url]: state });
    if (state === 'failed') {
      setPreview(current => current?.previewUrl === url ? null : current);
      setImportImage(current => current?.previewUrl === url ? null : current);
    }
  };
  const [importOpen, setImportOpen] = useState(false);
  const [importImages, setImportImages] = useState<ImportReferenceImage[]>([]);
  const [importOffset, setImportOffset] = useState<number | null>(null);
  const [importImage, setImportImage] = useState<ImportReferenceImage | null>(null);
  const target = drafts.find(item => item.planId === props.targetSlotId);
  const planTarget = props.targetPlan?.id === props.targetSlotId ? props.targetPlan : undefined;
  const importRole = target?.role || planTarget?.role || (filter === 'all' ? 'prop' : filter);
  const [importName, setImportName] = useState('');
  const [importPrompt, setImportPrompt] = useState('');
  const titleId = useId();
  const previewTitleId = useId();
  const busy = props.generating || props.saving || actionBusy || Boolean(busyPlan);
  const pending = props.pendingRecoveryCount || 0;
  const editable = props.canGenerate !== false && !busy;
  const sameScope = (requested: string) => mountedRef.current && activeScope.current === requested;
  useEffect(() => { mountedRef.current = true; setMounted(true); return () => { mountedRef.current = false; }; }, []);
  useEffect(() => {
    activeScope.current = scope;
    if (props.canGenerate === false || initializedScope.current === scope) return;
    initializedScope.current = scope;
    const restored = structuredClone(props.initialDrafts || []);
    draftsRef.current = restored; setDrafts(restored); setGenerated([]); setCreatorId(null);
    setLocalError(''); setNotice(''); setImportOpen(false); setImportImages([]); setImportImage(null);
    setFilter('all'); setSource('platform'); setSearch(''); setFacet(''); setMetadataEdits({}); setPreviewStates({}); setPreview(null);
     setUseIdentityReferences({});
    // Parent draft updates acknowledge edits; only a context change reinitializes them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, props.canGenerate]);
  useEffect(() => {
    if (page && (props.error || localError)) errorRef.current?.scrollIntoView({ block: 'nearest' });
  }, [page, props.error, localError]);
  const previewOpen = Boolean(preview);
  useEffect(() => {
    const dialog = previewRef.current;
    if (!dialog) return;
    if (!previewOpen || !props.open) { dialog.close(); return; }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    return () => { dialog.close(); previous?.focus({ preventScroll: true }); };
  }, [previewOpen, props.open, mounted]);
  const changeDrafts = (update: (current: AssetDraft[]) => AssetDraft[]) => {
    if (!editable) return;
    const next = update(draftsRef.current);
    if (next.length > 32) { setLocalError('最多保留32项参考草稿。'); return; }
    draftsRef.current = next; setDrafts(next); props.onDraftsChange?.(structuredClone(next));
  };
  const updateDraft = (id: string, patch: Partial<AssetDraft>) => changeDrafts(items => items.map(item => item.planId === id ? { ...item, ...patch } : item));
  const inputOf = (draft: AssetDraft): DrawerVisualAssetInput => ({ role: draft.role, prompt: draft.prompt, planId: draft.planId, ...parseDrawerAssetMetadata(draft.name.trim() || roleLabel(draft.role), draft.tagsText, draft.customCategory) });
  const { candidates: visibleCandidates, selectedAssets: visibleSelectedAssets, projectId: visibleProjectId, onVisibleCandidatesChange } = props;
  useEffect(() => {
    const ids = Object.fromEntries(drafts.flatMap(draft => {
      const candidate = visibleStoryboardReference(draft.planId, visibleProjectId, generated, visibleCandidates, visibleSelectedAssets);
      return candidate ? [[draft.planId, candidate.assetId]] : [];
    }));
    onVisibleCandidatesChange?.(visibleProjectId, ids);
  }, [drafts, generated, visibleCandidates, visibleSelectedAssets, visibleProjectId, onVisibleCandidatesChange]);
  const allAssets = [...new Map([...props.candidates, ...generated, ...props.selectedAssets, ...(props.presetAssets || []).map(asset => ({ ...asset, source: 'platform-preset' as const }))].map(asset => [asset.assetId, asset])).values()];
  const remember = (assets: DrawerVisualAsset[]) => setGenerated(items => [...items.filter(item => !assets.some(asset => asset.planId === item.planId)), ...assets]);
  const perform = async (operation: () => Promise<void>) => {
    if (lock.current || busy) return;
    lock.current = true; setActionBusy(true); setLocalError(''); setNotice('');
    const requested = scope;
    try { await operation(); }
    catch (error) {
      if (!sameScope(requested)) return;
      // 用户取消不是失败：明确告知未提交、未扣费，避免误以为出错
      if (error instanceof Error && error.message === "USER_CANCELLED") setNotice('已取消，本次未生成、未扣费。');
      else setLocalError(error instanceof Error ? error.message : '操作未确认，原内容已保留。');
    }
    finally { lock.current = false; if (sameScope(requested)) { setActionBusy(false); setBusyPlan(null); } }
  };
  const generate = (draft: AssetDraft) => {
    if (!editable || props.generationIssue || pending || props.pendingUploads?.some(item => item.planId === draft.planId) || !draft.prompt.trim()) return;
    const requested = scope;
    void perform(async () => {
      setBusyPlan(draft.planId);
      const applied = props.selectedAssets.find(asset => asset.planId === draft.planId);
      const result = await props.onGenerate(storyboardFirstThreeViewInput(inputOf(draft), undefined,
        useIdentityReferences[draft.planId] ? applied?.assetId : undefined));
      if (!sameScope(requested)) return;
      if (!result?.previewUrl) throw new Error('结果尚未确认，候选保留。请查询原请求。');
      remember([result]); setNotice('参考图已生成。');
    });
  };
  const upload = (draft: AssetDraft, file?: File) => {
    if (!editable || !props.onUploadReference) return;
    const requested = scope;
    // Register stable default slots before the parent freezes the upload context.
    props.onDraftsChange?.(structuredClone(draftsRef.current));
    void perform(async () => {
      setBusyPlan(draft.planId);
      const result = await props.onUploadReference!(file, inputOf(draft));
      if (!sameScope(requested)) return;
      if (!result) throw new Error('上传图尚未登记为候选；原上传记录已保留，请核对提示。');
      remember([result]); if (!props.requiresExplicitAdoption && !props.selectedSlotIds?.includes(draft.planId)) setCreatorId(null);
    });
  };
  const save = (asset: DrawerVisualAsset) => {
    if (!props.onSaveSelected || asset.saved || pending) return;
    const requested = scope;
    void perform(async () => {
      const receipts = await props.onSaveSelected!([asset]);
      if (!sameScope(requested)) return;
      const confirmed = receipts.find(item => item.planId === asset.planId && item.saved);
      if (!confirmed) throw new Error('图库保存未确认，原候选已保留。');
      remember([confirmed]); setNotice('已保存到图库。');
    });
  };
  const applyAsset = (asset: DrawerVisualAsset, slotId: string) => {
    if (props.canApply === false || !slotId) return;
    const requested = scope;
    void perform(async () => {
      if (!await props.onApply({ type: 'upsert', slotId, asset: { ...asset, planId: slotId, role: draftsRef.current.find(item => item.planId === slotId)?.role || asset.role } }, false)) throw new Error('引用未保存确认，请核对工作台提示，候选仍保留。');
      if (sameScope(requested)) setNotice('已使用这张参考图。');
    });
  };
  const removeBinding = (slotId: string) => {
    if (props.canApply === false) return;
    const requested = scope;
    void perform(async () => {
      if (!await props.onApply({ type: 'remove', slotId }, false)) throw new Error('移除未保存确认，请核对工作台提示。');
      if (sameScope(requested)) setNotice('已移除此项引用，其他参考图保留。');
    });
  };
  const deleteDraft = (draft: AssetDraft) => {
    if (!editable || props.pendingUploads?.some(item => item.planId === draft.planId)) return;
    const requested = scope;
    void perform(async () => {
      setBusyPlan(draft.planId);
      if (props.onDeleteDraft) {
        if (!await props.onDeleteDraft(draft.planId)) throw new Error('参考卡删除未保存确认，原卡片已保留。');
      } else if (props.selectedSlotIds?.includes(draft.planId) || props.selectedAssets.some(asset => asset.planId === draft.planId)) {
        throw new Error('此参考卡仍被项目引用，请返回分镜工作台删除。');
      }
      if (!sameScope(requested)) return;
      changeDrafts(items => items.filter(item => item.planId !== draft.planId));
      setGenerated(items => items.filter(item => item.planId !== draft.planId));
      if (creatorId === draft.planId) setCreatorId(null);
      setNotice('已删除参考卡，图库原图保留。');
    });
  };
  const loadImport = (offset = 0) => {
    if (!props.onLoadImportImages) return;
    const requested = scope;
    void perform(async () => {
      const result = await props.onLoadImportImages!(offset);
      if (!sameScope(requested)) return;
      if (!offset) { setImportImage(null); setImportName(''); setImportPrompt(''); }
      setImportImages(items => offset ? [...new Map([...items, ...result.assets].map(item => [item.assetId, item])).values()] : result.assets);
      setImportOffset(result.nextOffset); setImportOpen(true);
    });
  };
  const confirmImport = () => {
    if (!importImage || !importRole || !importName.trim() || !props.onImportImage || props.canGenerate === false) return;
    const requested = scope;
    void perform(async () => {
      const slot = drafts.find(item => item.planId === props.targetSlotId);
      const planId = slot?.planId || planTarget?.id || createDraft(importRole).planId;
      if (!slot && draftsRef.current.length >= 32) throw new Error('最多保留32项参考草稿。');
      if (!slot) changeDrafts(items => [...items, { ...createDraft(importRole), planId, name: planTarget?.name || importName.trim(), prompt: importPrompt }]);
      const candidate = await props.onImportImage!(importImage, { role: importRole, name: importName.trim(), prompt: importPrompt, planId });
      if (!sameScope(requested)) return;
      if (!candidate) throw new Error('导入未保存，原选择保留。');
      remember([candidate]); setImportOpen(false); setNotice('参考图已添加；图片下方显示实际采用与分段关联状态。');
      setCreatorId(planId);
    });
  };
  const usageLabel = (planId: string) => {
    const segments = props.assetUsageSegments?.[planId];
    if (segments) return segments.length ? `已关联 ${segments.length} 段` : props.resolvingAssets ? '读取中…' : '未关联分段';
    return `已应用 ${props.assetUsageCounts?.[planId] || 0} 段`;
  };
  const renderDraft = (draft: AssetDraft) => {
    const result = visibleStoryboardReference(draft.planId, props.projectId, generated, props.candidates, props.selectedAssets);
    const applied = props.selectedAssets.find(asset => asset.planId === draft.planId);
    const resultApplied = sameStoryboardVisualAssetIdentity(applied, result, props.projectId);
    const selectedSlot = props.selectedSlotIds?.includes(draft.planId) || Boolean(applied);
    const uploadPending = props.pendingUploads?.find(item => item.planId === draft.planId);
    const cardEditable = editable && !uploadPending;
    const prompt = <label className="svad-prompt-label">参考图提示词<textarea aria-label={`${roleLabel(draft.role)}参考提示词`} rows={3} value={draft.prompt} disabled={!cardEditable} placeholder={`粘贴${roleLabel(draft.role)}参考提示词…`} onChange={event => updateDraft(draft.planId, { prompt: event.target.value })} /></label>;
    return <section className="svad-reference-slot" key={draft.planId} data-plan-id={draft.planId} data-role={draft.role} aria-label={`${roleLabel(draft.role)}参考接收卡`}>
      <div className="svad-draft-heading">
        {!page && <button type="button" aria-label="收起参考编辑" className="svad-editor-close" onClick={() => setCreatorId(null)}><X size={16} /></button>}<strong>{roleIcon(draft.role)}{draft.name || roleLabel(draft.role)}<small>{resultApplied ? usageLabel(draft.planId) : ''}</small></strong>
        <button type="button" className="svad-text-button svad-delete-draft" aria-label={`删除${draft.name || roleLabel(draft.role)}参考卡`} disabled={!cardEditable || Boolean(uploadPending) || (!props.onDeleteDraft && Boolean(selectedSlot))} onClick={() => deleteDraft(draft)}>删除</button>
        <details className="svad-draft-options"><summary aria-label={`${roleLabel(draft.role)}参考设置`}>设置</summary><div className="svad-metadata-fields">
          <label>名称（选填）<input aria-label="名称" value={draft.name} maxLength={100} disabled={!cardEditable} onChange={event => updateDraft(draft.planId, { name: event.target.value })} /></label>
          <label>图库标签（选填）<input value={draft.tagsText} disabled={!cardEditable} onChange={event => updateDraft(draft.planId, { tagsText: event.target.value })} /></label>
          <label>自定义分类<input value={draft.customCategory} maxLength={40} disabled={!cardEditable} onChange={event => updateDraft(draft.planId, { customCategory: event.target.value })} /></label>

        </div></details>
      </div>
      {result ? <><div className="svad-slot-result" data-asset-id={result.assetId}><button type="button" className="svad-image-button" aria-label={`放大查看${result.name}`} onClick={() => setPreview(result)}><img src={result.previewUrl} alt={`${result.name}参考图`} /><span>放大预览</span></button><small>{resultApplied ? usageLabel(draft.planId) : applied ? '替换候选 · 当前参考仍生效，确认替换后更新关联' : '候选 · 尚未采用，点击“使用这张”后关联分镜'} · {result.saved ? '已存图库' : '项目图片（未存图库）'}</small></div>{prompt}</> : prompt}
      {selectedSlot && !applied && <small role="status">项目已选择此参考，当前来源暂不可读取；可以重新选择图片或移除引用。</small>}
      <div className="svad-slot-actions">
        {result && <>{Boolean(props.projectId) && !resultApplied && <button type="button" className="svad-primary" disabled={busy || Boolean(uploadPending) || props.canApply === false} onClick={() => applyAsset(result, draft.planId)}>{applied ? '替换当前参考' : '使用这张'}</button>}{!result.saved && <button type="button" className="svad-secondary" disabled={busy || result.saved || !props.onSaveSelected} onClick={() => { try { save({ ...result, ...inputOf(draft) }); } catch (error) { setLocalError(error instanceof Error ? error.message : "请核对参考信息。"); } }}>保存到图库</button>}</>}
        <button type="button" className="svad-primary" disabled={!cardEditable || Boolean(props.generationIssue) || pending > 0 || !props.modelName || !draft.prompt.trim()} onClick={() => generate(draft)}>{busyPlan === draft.planId ? '生成中…' : props.legacyTurnaround && (draft.role === 'character' || draft.role === 'pet') ? result ? '重新生成三视图' : '生成三视图' : result ? '重新生成参考图' : '生成参考图'}</button>
        {(draft.role === 'character' || draft.role === 'pet') && <>
          {applied && <label title={draft.role === 'character' && !props.legacyTurnaround ? '直接使用会沿用图中穿搭。换装时勾选此项，重新生成并采用新图。' : undefined}><input type="checkbox" checked={Boolean(useIdentityReferences[draft.planId])} disabled={!cardEditable} onChange={event => setUseIdentityReferences(values => ({ ...values, [draft.planId]: event.target.checked }))} /> {props.legacyTurnaround ? '保留当前形象' : draft.role === 'character' ? '沿用脸和发型，按描述换装' : '沿用当前宠物特征'}</label>}
        </>}
        {applied?.derivedFromAssetId && <small role="status">已采用新参考图，原图仍保留。</small>}
        {props.onUploadReference && <><input type="file" accept="image/png,image/jpeg,image/webp" data-testid="reference-native-upload" aria-label={`上传${roleLabel(draft.role)}参考图`} className="hidden" disabled={!cardEditable || Boolean(uploadPending)} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload(draft, file); }} />
          <button type="button" className="svad-text-button" disabled={!cardEditable || Boolean(uploadPending)} onClick={event => (event.currentTarget.previousElementSibling as HTMLInputElement | null)?.click()}>上传参考图</button></>}
        {uploadPending?.canRead && <button type="button" className="svad-text-button" data-testid="reference-upload-read" disabled={!editable} onClick={() => upload(draft)}>重新读取上传图</button>}
        {uploadPending?.unknown && <small role="status">上传结果待确认，请到我的图片核对原图，勿重复上传。</small>}
        {!page && <button type="button" className="svad-text-button" disabled={busy || props.canApply === false} onClick={() => void props.onOpenLibrary?.(draft.planId, structuredClone(draftsRef.current))}>从图库选择</button>}

        {selectedSlot && <button type="button" className="svad-text-button" disabled={busy || props.canApply === false} onClick={() => removeBinding(draft.planId)}>移除引用</button>}
      </div>
    </section>;
  };
  if (!mounted) return null;
  const collection = source === 'platform' ? (props.presetAssets || []) : allAssets.filter(asset => asset.saved && asset.source !== 'platform-preset');
  const searched = collection.filter(asset => drawerAssetMatchesSearch(asset, search));
  const matches = searched.filter(asset => (filter === 'all' || asset.role === filter)
    && (!facet || asset.tags?.includes(facet) || asset.customCategory === facet));
  const library = matches.filter(asset => previewStates[asset.previewUrl] !== 'failed');
  const availableImages = importImages.filter(image => previewStates[image.previewUrl] !== 'failed');
  const targetName = target?.name || planTarget?.name;
  const currentChoice = props.targetSlotId ? props.selectedAssets.find(item => item.planId === props.targetSlotId) : undefined;
  const replacing = Boolean(currentChoice || (props.targetSlotId && props.selectedSlotIds?.includes(props.targetSlotId)));
  const isCurrent = (asset: DrawerVisualAsset) => sameStoryboardVisualAssetIdentity(currentChoice, asset, props.projectId || '')
    && currentChoice?.presetRevision === asset.presetRevision;
  const filtered = Boolean(search.trim() || facet || filter !== 'all');
  const fetching = source === 'platform' ? props.presetsLoading : props.loading;
  const shortcuts = source !== 'platform' ? [] : (filter === 'pet' ? ['狗狗', '猫咪']
    : filter === 'character' ? ['女性', '男性', '学生', '旅行', '阳光'] : filter === 'all' ? ['阳光', '学生', '狗狗', '猫咪'] : [])
    .filter(tag => tag === facet || collection.some(asset => (filter === 'all' || filter === asset.role)
      && (asset.tags?.includes(tag) || asset.customCategory === tag)));
  const resetScroll = () => {
    const shelf = shelfRef.current;
    const results = resultsRef.current;
    if (shelf && results && results.getBoundingClientRect().top < shelf.getBoundingClientRect().bottom) {
      shelf.parentElement?.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  };
  const resetFilters = () => { resetScroll(); setFilter('all'); setFacet(''); setSearch(''); };
  const switchSource = (next: typeof source) => {
    if (next === source && !importOpen) return;
    resetFilters(); setSource(next); setImportOpen(false);
  };
  const ensureSlot = (role: DrawerVisualAssetRole, extra = false): AssetDraft | undefined => {
    if (!editable) return;
    const list = draftsRef.current;
    const existing = !extra && list.find(item => item.role === role);
    if (existing) return existing;
    if (list.length >= 32) { setLocalError('最多保留32项参考草稿。'); return; }
    const draft = createDraft(role);
    changeDrafts(items => [...items, draft]);
    return draft;
  };
  const studioSlot = () => {
    if (target) return target;
    if (!planTarget) return ensureSlot(filter === 'all' ? 'character' : filter);
    if (!editable || draftsRef.current.length >= 32) { setLocalError('最多保留32项参考草稿。'); return; }
    const draft = { ...createDraft(planTarget.role), planId: planTarget.id, name: planTarget.name };
    changeDrafts(items => [...items, draft]);
    return draft;
  };
  const showLibraryPreview = (asset: DrawerVisualAsset) => setPreview({
    libraryId: asset.assetId, previewUrl: asset.previewUrl, name: asset.name,
  });
  const previewIndex = preview?.libraryId ? library.findIndex(item => item.assetId === preview.libraryId && item.previewUrl === preview.previewUrl) : -1;
  const previewAsset = library[previewIndex];
  const stepPreview = (step: number) => {
    const next = library[previewIndex + step];
    if (previewAsset && next && !busy) showLibraryPreview(next);
  };
  const canUse = (asset: DrawerVisualAsset) => Boolean(props.projectId && editable && props.canApply !== false
    && previewStates[asset.previewUrl] === 'ready' && !isCurrent(asset));
  const applyFromLibrary = (asset: DrawerVisualAsset) => {
    if (!canUse(asset) || lock.current) return;
    setPreview(null);
    // A restored plan can precede the editor draft. Never create an unrelated slot for that target.
    const slotId = props.targetSlotId || ensureSlot(asset.role, true)?.planId;
    if (slotId) applyAsset(asset, slotId);
  };
  const editSlot = (draft?: AssetDraft) => {
    if (draft) { setCreatorId(draft.planId === creatorId ? null : draft.planId); setNotice(''); }
  };
  const renderTile = (role: DrawerVisualAssetRole, draft?: AssetDraft) => {
    const id = draft?.planId;
    const active = id ? props.selectedAssets.find(item => item.planId === id) : undefined;
    const candidate = id ? visibleStoryboardReference(id, props.projectId, generated, props.candidates, props.selectedAssets) : undefined;
    const picture = active || candidate;
    const disabled = !editable || Boolean(id && props.pendingUploads?.some(item => item.planId === id));
    const name = draft?.name || roleLabel(role);
    return <section className="svad-tile" data-open={Boolean(id && creatorId === id)} key={id || role} aria-label={name + '参考'}>
      <button type="button" className="svad-thumb" disabled={!picture && !editable} aria-label={picture ? '预览' + name : '添加' + name + '参考'} onClick={() => picture ? setPreview(picture) : editSlot(draft || ensureSlot(role))}>
        {picture ? <img src={picture.previewUrl} alt={name} /> : <>{roleIcon(role)}<Plus size={14} /></>}
      </button>
      <div className="svad-tile-body">
        <button type="button" className="svad-tile-name" disabled={!editable} aria-expanded={Boolean(id && creatorId === id)} onClick={() => editSlot(draft || ensureSlot(role))}>
          <strong>{name}</strong><small>{id && busyPlan === id ? '处理中…' : id && active ? (candidate && candidate.assetId !== active.assetId ? '待替换' : usageLabel(id)) : candidate ? '待采用' : draft?.prompt.trim() ? '已填提示词' : ''}</small>
        </button>
        <div className="svad-tile-links">
          <button type="button" disabled={!editable} onClick={() => editSlot(draft || ensureSlot(role))}>{candidate && !active ? '待采用' : candidate ? '管理' : '生成'}</button>
          <input type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label={'本地上传' + name} disabled={disabled} onChange={event => {
            const file = event.target.files?.[0]; event.target.value = '';
            if (!file) return;
            const slot = draft || ensureSlot(role);
            if (slot) { setCreatorId(slot.planId); upload(slot, file); }
          }} />
          <button type="button" disabled={disabled} onClick={event => (event.currentTarget.previousElementSibling as HTMLInputElement).click()}>上传</button>
          <button type="button" disabled={disabled || props.canApply === false} onClick={() => {
            const slot = draft || ensureSlot(role);
            if (slot) void props.onOpenLibrary?.(slot.planId, structuredClone(draftsRef.current));
          }}>图库</button>
        </div>
      </div>
    </section>;
  };
  const ingestFile = (file: File) => {
    if (!editable || !props.onSavePrivateFile) return;
    const requested = scope;
    void perform(async () => {
      await props.onSavePrivateFile!(file, filter === 'all' ? target?.role || planTarget?.role || 'prop' : filter);
      if (!sameScope(requested)) return;
      setSource('personal'); setImportOpen(false); resetFilters(); setNotice('已存入我的图库，仅自己可见。');
    });
  };
  const creator = drafts.find(item => item.planId === creatorId);
  return <><section className={`svad-surface ${page ? 'svad-page' : 'svad-inline'}`} aria-labelledby={titleId}>
    {page ? <header className="svad-gallery-head">
      <button type="button" className="svad-back" disabled={busy} onClick={props.onReturn} aria-label="返回分镜工作台">
        <ArrowLeft size={16} />分镜工作台
      </button>
      <h2 id={titleId}>{creator ? '制作参考图' : importOpen ? '从我的图片导入' : targetName
        ? <>{replacing ? '更换' : '选择'}<strong title={targetName}>「{targetName}」</strong>参考图</>
        : props.projectId ? '选择项目参考图' : '浏览参考图'}</h2>
      {!creator && !importOpen && replacing && props.targetSlotId && <>
        <span className="svad-assigned">{usageLabel(props.targetSlotId)}</span>
        {currentChoice?.previewUrl && previewStates[currentChoice.previewUrl] !== 'failed' &&
          <button type="button" className="svad-current" aria-label="查看当前参考图" onClick={() => setPreview(currentChoice)}>
            <img alt="" src={currentChoice.previewUrl} onError={() => markPreview(currentChoice.previewUrl, 'failed')} />查看原图
          </button>}
      </>}
      <div className="svad-tools">
        {creator || importOpen ? <button type="button" className="svad-secondary" disabled={busy}
          onClick={() => {setCreatorId(null); setImportOpen(false);}}>返回图库</button> : <>
          {source === 'personal' && props.onLoadImportImages && <button type="button" className="svad-secondary" data-testid="reference-import-open" disabled={busy} onClick={() => loadImport()}><Images size={15} />从我的图片导入</button>}
          <input type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label="上传私有素材" disabled={!editable} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) ingestFile(file); }} />
          <button type="button" className="svad-secondary" disabled={!editable || !props.onSavePrivateFile} onClick={event => (event.currentTarget.previousElementSibling as HTMLInputElement).click()}><Upload size={15} />上传到我的图库</button>
          <button type="button" className="svad-primary" disabled={!editable} onClick={() => editSlot(studioSlot())}><Sparkles size={15} />制作参考图</button>
        </>}
      </div>
    </header> : <header className="svad-header">
      <div className="svad-header-row"><h2 id={titleId}>角色参考</h2></div>
      <p className="svad-context-line">{props.requiresExplicitAdoption ? '逐张确认后用于分镜' : '自动关联分镜，可逐段调整'}</p>
    </header>}
    {page && props.targetSlotId && !target && !planTarget && props.canApply === false && !busy &&
      <p className="svad-error" role="alert">原参考位置已失效，请返回分镜工作台重新选择。</p>}
    {(props.error || localError) && <div className="svad-error" ref={errorRef} role="alert">{props.error || localError}</div>}
    {notice && <p role="status" className="svad-batch-status">{notice}</p>}
    {(!page || creator) && props.generationIssue && <p role="status" className="svad-context-line">{props.generationIssue}</p>}
    {pending > 0 && <div className="svad-recovery"><span>有{pending}个原请求待确认</span><button type="button" disabled={busy} onClick={() => void perform(async () => { await props.onRecoverPending?.(); })}>查询原请求</button></div>}
    {!page && <>
      <div className="svad-strip">
        {slotRoles.map(role => renderTile(role, drafts.find(item => item.role === role)))}
        {drafts.filter(item => item.role === 'environment' || drafts.find(other => other.role === item.role) !== item).map(item => renderTile(item.role, item))}
        <button type="button" className="svad-extra" aria-label="添加更多参考图" title="添加更多参考图" disabled={!editable || drafts.length >= 32} onClick={() => editSlot(ensureSlot('character', true))}><Plus size={18} /></button>
      </div>
      {creator && <div className="svad-editor">{renderDraft(creator)}</div>}
    </>}
    {page && (creator ? <section className="svad-single-creator" aria-label="制作参考图">{props.modelControls}{renderDraft(creator)}</section> : <>
      {!importOpen && <>
        <div className="svad-shelf" ref={shelfRef}>
          <div className="svad-source" role="group" aria-label="图库来源">
            <button type="button" aria-pressed={source === 'platform'} onClick={() => switchSource('platform')}>公共素材</button>
            <button type="button" aria-pressed={source === 'personal'} onClick={() => switchSource('personal')}>我的图库</button>
          </div>
          <div className="svad-filters" role="group" aria-label="筛选素材">
            <button type="button" aria-pressed={filter === 'all' && !facet} onClick={() => { resetScroll(); setFilter('all'); setFacet(''); }}>全部</button>
            {roles.filter(item => filter === item.value || (source === 'personal' && item.value !== 'environment')
              || collection.some(asset => asset.role === item.value)).map(item =>
              <button type="button" key={item.value} aria-pressed={filter === item.value} onClick={() => {
                resetScroll(); setFilter(item.value); setFacet('');
              }}>{item.label}</button>)}
          </div>
          {shortcuts.length > 0 && <div className="svad-quick" role="group" aria-label="常用标签">
            {shortcuts.map(tag => <button type="button" key={tag} aria-pressed={facet === tag}
              onClick={() => { resetScroll(); setFacet(facet === tag ? '' : tag); }}>{tag}</button>)}
          </div>}
          <label className="svad-find"><Search size={16} /><input aria-label="搜索参考图库" type="search" placeholder="搜索名称、发型、品种…" value={search}
            onChange={event => { resetScroll(); setSearch(event.target.value); }} /></label>
          <span className="svad-total" role="status">{fetching ? '读取中' : `${library.length}${source === 'personal' && props.hasMore ? '+' : ''} 张`}</span>
          <button type="button" className="svad-refresh" aria-label="刷新" title="刷新图库" disabled={busy || props.loading || props.presetsLoading}
            onClick={() => void perform(async () => { await props.onReload(); await props.onReloadPresets?.(); setPreviewStates(prev => Object.fromEntries(Object.entries(prev).filter(([, value]) => value === 'ready'))); })}><RefreshCw size={15} /></button>
        </div>
        <div className="svad-assets svad-results" ref={resultsRef} aria-busy={Boolean(fetching)}>
          {library.map(asset => <article className="svad-asset" data-asset-id={asset.assetId} key={asset.assetId} data-current={isCurrent(asset)}>
            <button type="button" className="svad-image-button" aria-label={`放大查看${asset.name}`} disabled={previewStates[asset.previewUrl] !== 'ready'} onClick={() => showLibraryPreview(asset)}>
              <img src={asset.previewUrl} alt={asset.name} loading="lazy" decoding="async" onLoad={() => markPreview(asset.previewUrl, 'ready')} onError={() => markPreview(asset.previewUrl, 'failed')} />
              <Maximize2 className="svad-expand" size={16} aria-hidden="true" />
            </button>
            <div className="svad-caption">
              <strong title={asset.name}>{asset.name}</strong>
              <span title={visualAssetCaption(asset)}>{visualAssetCaption(asset)}</span>
              {props.projectId && <button type="button" className="svad-use" disabled={!canUse(asset)}
                aria-label={isCurrent(asset) ? '已选用' : replacing ? '替换当前参考' : '使用这张'}
                title={targetName ? `${replacing ? '替换' : '用于'}「${targetName}」` : '用于当前项目'} onClick={() => applyFromLibrary(asset)}>
                {isCurrent(asset) ? <><Check size={13} />已用</> : replacing ? '替换' : '选用'}
              </button>}
            </div>
            {asset.source !== 'platform-preset' && props.onUpdateAsset && <details className="svad-draft-options"><summary>编辑参考信息</summary><div className="svad-metadata-fields"><label>名称<input aria-label="图库参考名称" value={metadataEdits[asset.assetId]?.name ?? asset.name} maxLength={120} disabled={busy} onChange={event => setMetadataEdits(items => ({ ...items, [asset.assetId]: { ...items[asset.assetId], name: event.target.value } }))} /></label><label>自定义分类<input aria-label="图库自定义分类" value={metadataEdits[asset.assetId]?.customCategory ?? asset.customCategory ?? ''} maxLength={40} disabled={busy} onChange={event => setMetadataEdits(items => ({ ...items, [asset.assetId]: { ...items[asset.assetId], customCategory: event.target.value } }))} /></label><label>标签<input aria-label="图库参考标签" value={(metadataEdits[asset.assetId]?.tags ?? asset.tags ?? []).join('，')} disabled={busy} onChange={event => setMetadataEdits(items => ({ ...items, [asset.assetId]: { ...items[asset.assetId], tags: event.target.value.split(/[，,]/u).map(tag => tag.trim()).filter(Boolean) } }))} /></label><button type="button" className="svad-secondary" disabled={busy} onClick={() => void perform(async () => { const updated = { ...asset, ...metadataEdits[asset.assetId] }; if (!await props.onUpdateAsset!(updated)) throw new Error('参考信息保存未确认，编辑内容保留。'); })}>保存参考信息</button></div></details>}
          </article>)}
        </div>
        {!library.length && fetching && <p className="svad-empty" role="status">正在读取图库…</p>}
        {!library.length && !fetching && !props.error && <div className="svad-empty" role="status">
          <Images size={28} strokeWidth={1.4} aria-hidden="true" />
          {matches.length ? '图片暂时无法读取，请刷新图库重试。' : filtered ? '没有匹配的参考图' : source === 'platform' ? '暂无已发布的公共素材' : '上传到我的图库后，可在不同项目中复用，仅自己可见。'}
          {filtered && <button type="button" className="svad-secondary" onClick={resetFilters}>清空筛选</button>}
        </div>}
        {source === "personal" && props.hasMore && <button type="button" className="svad-secondary svad-more" disabled={busy} onClick={() => void perform(async () => { await props.onLoadMore?.(); })}>加载更多</button>}
      </>}
      {importOpen && <section className="svad-import" aria-label="从我的图片导入"><div className="svad-assets">{availableImages.map(image => <article className="svad-asset" data-import-asset-id={image.assetId} key={image.assetId}><button type="button" className="svad-image-button" disabled={previewStates[image.previewUrl] !== 'ready'} onClick={() => setPreview(image)}><img src={image.previewUrl} alt={image.name} loading="lazy" onLoad={() => markPreview(image.previewUrl, 'ready')} onError={() => markPreview(image.previewUrl, 'failed')} /></button><label><input type="radio" name="import-reference" aria-label={`选择图片库图片 ${image.name}`} checked={importImage?.assetId === image.assetId} disabled={busy || previewStates[image.previewUrl] !== 'ready'} onChange={() => { setImportImage(image); setImportName(image.name); }} />{image.name}</label></article>)}</div>{!availableImages.length && <p className="svad-muted">本页暂无可导入的图片。</p>}{importOffset !== null && <button type="button" disabled={busy} onClick={() => loadImport(importOffset)}>加载更多图片</button>}<label>名称<input aria-label="导入图片名称" value={importName} maxLength={100} disabled={busy} onChange={event => setImportName(event.target.value)} /></label><label>提示词（可选）<textarea aria-label="导入图片提示词（可选）" value={importPrompt} disabled={busy} onChange={event => setImportPrompt(event.target.value)} /></label><button type="button" data-testid="reference-import-confirm" className="svad-primary" disabled={busy || !importImage || !importRole || !importName.trim() || props.canGenerate === false} onClick={confirmImport}>添加为候选</button></section>}
      {!importOpen && (drafts.length > 0 || allAssets.some(asset => !asset.saved)) && <details className="svad-existing" aria-label="继续制作"><summary>继续编辑项目参考</summary>{drafts.map(draft => <button type="button" className="svad-secondary" key={draft.planId} data-draft-plan-id={draft.planId} disabled={busy} onClick={() => setCreatorId(draft.planId)}>{draft.name} · {allAssets.some(asset => asset.planId === draft.planId && !asset.saved) ? '查看候选' : '继续编辑'}</button>)}{allAssets.filter(asset => !asset.saved && !drafts.some(draft => draft.planId === asset.planId)).map(asset => <button type="button" className="svad-secondary" key={asset.assetId} data-asset-id={asset.assetId} disabled={!editable} onClick={() => { const draft = { planId: asset.planId, role: asset.role, name: asset.name, prompt: asset.prompt || '', tagsText: (asset.tags || []).join('，'), customCategory: asset.customCategory || '' }; changeDrafts(items => [...items, draft]); setCreatorId(draft.planId); }}>{asset.name} · 查看候选</button>)}</details>}
    </>)}
  </section>{createPortal(<dialog ref={previewRef} className="svad-preview" aria-labelledby={previewTitleId}
    onCancel={event => { event.preventDefault(); setPreview(null); }}
    onKeyDown={event => {
      if (!previewAsset || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault(); stepPreview(event.key === 'ArrowLeft' ? -1 : 1);
      }
    }}>
    <header>
      <h2 id={previewTitleId} aria-live="polite" title={preview?.name}>{preview?.name || '参考图预览'}</h2>
      {previewAsset && <span className="svad-counter">{previewIndex + 1} / {library.length}</span>}
      <button type="button" className="svad-icon-button" aria-label="关闭大图预览" onClick={() => setPreview(null)}><X size={18} /></button>
    </header>
    {preview && <div className="svad-stage">
      <img key={preview.previewUrl} onLoad={() => markPreview(preview.previewUrl, 'ready')}
        onError={() => { markPreview(preview.previewUrl, 'failed'); setLocalError('图片暂时无法读取，请刷新后重试。'); }}
        src={preview.previewUrl} alt={`${preview.name}完整参考图`} />
      {previewAsset && library.length > 1 && <>
        <button type="button" aria-label="上一张" title="上一张（←）" disabled={busy || previewIndex === 0} onClick={() => stepPreview(-1)}><ChevronLeft size={22} /></button>
        <button type="button" aria-label="下一张" title="下一张（→）" disabled={busy || previewIndex === library.length - 1} onClick={() => stepPreview(1)}><ChevronRight size={22} /></button>
      </>}
    </div>}
    {previewAsset && <footer>
      <div><strong>{targetName ? `${replacing ? '更换' : '用于'}「${targetName}」${replacing && props.targetSlotId ? ' · ' + usageLabel(props.targetSlotId) : ''}` : visualAssetCaption(previewAsset)}</strong>
        <small>{props.projectId ? '只参考主体外形，画幅按分镜设置' : '从分镜工作台的参考位置进入，即可选用'}</small></div>
      {props.projectId && <button type="button" disabled={!canUse(previewAsset)} onClick={() => applyFromLibrary(previewAsset)}>
        {isCurrent(previewAsset) ? '当前参考图' : replacing ? '替换当前参考' : '使用这张'}</button>}
    </footer>}
  </dialog>, document.body)}</>;
}
