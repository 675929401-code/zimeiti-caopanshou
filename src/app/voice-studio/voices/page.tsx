'use client';

import React, { useState, useEffect, useRef } from 'react';
import './library.css';
import { useApp } from '@/contexts/app-context';
import { resolveWorkbenchIdentity } from '@/lib/workbench-user-storage';
import { useVoiceFavorites } from '@/hooks/use-voice-favorites';
import {RECOMMENDED_VOICE_IDS,WEEKLY_VOICE_IDS,VOICE_CURATION_DATE} from '@/lib/vs/voice-curation';
import FeaturedVoiceCard from '@/components/vs/FeaturedVoiceCard';
import VoiceStudioArtwork from '@/components/vs/VoiceStudioArtwork';
import type { UserVoiceDto } from '@/lib/vs/user-voice-dto';
import { AudioWaveform, BadgeCheck, Drama, Grid2X2, Heart, Mic2, Search, Sparkles, UserRound, Video, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { clearCachedPreview } from '@/lib/vs/preview-cache';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface Voice {
  id: string;
  recordId?: string;
  speakerId: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  styleTags?: string[];
  isRecommended?: boolean;
  gender: string;
  type?: string;
  userId?: string;
  engine?: string;
  language?: string;
  authorizationStatus?: UserVoiceDto['authorizationStatus'];
}

let sharedPublicCatalog: { expiresAt: number; promise: Promise<{ voices: Voice[]; total: number }> } | null = null;
function readPublicCatalog() {
  if (!sharedPublicCatalog || sharedPublicCatalog.expiresAt <= Date.now()) {
    const promise = fetch('/api/voice/list?page=1&limit=1000', { cache: 'no-store' })
      .then(async response => {
        const result = await response.json();
        if (!response.ok || !result?.success || !Array.isArray(result.data?.voices)) throw new Error('音色暂时无法读取，请重试');
        return { voices: result.data.voices as Voice[], total: Number(result.data.total || result.data.voices.length) };
      })
      .catch(error => {
        if (sharedPublicCatalog?.promise === promise) sharedPublicCatalog = null;
        throw error;
      });
    sharedPublicCatalog = { expiresAt: Date.now() + 30_000, promise };
  }
  return sharedPublicCatalog.promise;
}

function invalidatePublicCatalog() {
  sharedPublicCatalog = null;
}

// ===== 分类定义（按使用频率排序）=====
// 1. 全部（不过滤）2. 我的收藏（个性化高频）
// 3. 模拟真人/角色动漫/情感治愈/短视频配音（按用户场景频率）4. 我的定制（自建音色）
// 注：🔥推荐 / ⚡热门 仅在页面顶部区块展示，不作为分类标签（避免重复）
const CATEGORIES = [
  { value: '全部', label: '全部', icon: Grid2X2, color: 'slate' },
  { value: '⭐我的收藏', label: '我的收藏', icon: Heart, color: 'rose' },
  { value: '最佳音色', label: 'TTS 2.0 最佳音色', icon: BadgeCheck, color: 'cyan' },
  { value: '多情感', label: '丰富的多情感音色', icon: AudioWaveform, color: 'violet' },
  { value: '模拟真人', label: '模拟真人', icon: UserRound, color: 'amber' },
  { value: '角色动漫', label: '角色动漫', icon: Drama, color: 'violet' },
  { value: '情感治愈', label: '情感治愈', icon: Sparkles, color: 'pink' },
  { value: '短视频配音', label: '短视频配音', icon: Video, color: 'cyan' },
  { value: '我的定制', label: '我的定制', icon: Mic2, color: 'indigo' },
] as const;

type CategoryValue = typeof CATEGORIES[number]['value'];

const GENDERS = [
  { value: '全部', label: '全部' },
  { value: 'female', label: '女声' },
  { value: 'male', label: '男声' },
];

export default function VoicesPage() {
 const { state } = useApp(); const identity=resolveWorkbenchIdentity(state.auth);
 return <VoicesLibrary key={identity?.userId || 'guest'} userId={identity?.userId || ''} token={state.auth.token} />;
}
function VoicesLibrary({userId,token}:{userId:string;token?:string|null}) {
  const router = useRouter();
  const [activeCategory, setActiveCategory] = useState<CategoryValue>('全部');
  const [voices, setVoices] = useState<Voice[]>([]);
  const { favorites, favoriteVoices, favoriteError, toggleFavorite: saveFavorite } = useVoiceFavorites(userId,token);
  const [search, setSearch] = useState('');
  const [gender, setGender] = useState('全部');
  const searchInput = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(true);
  const [listError,setListError]=useState('');
  const [listRevision, setListRevision] = useState(0);
  const personalTab = useRef<HTMLButtonElement>(null);
  const removalTrigger = useRef<HTMLButtonElement | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Voice | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const [removeStatus, setRemoveStatus] = useState('');
  const [searchQuery,setSearchQuery]=useState('');
  useEffect(()=>{const timer=setTimeout(()=>{setSearchQuery(search.trim());setPage(1);},250);return()=>clearTimeout(timer);},[search]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const pageSize = 60;
  // Favorite hydration changes Set/array identities several times during mount.
  // The ordinary catalog does not depend on those values, so only make them an
  // effect dependency while the user is actually viewing the favorites tab.
  const favoriteDataKey = activeCategory === '⭐我的收藏'
    ? `${[...favorites].sort().join('|')}::${favoriteVoices.map(voice => voice.speakerId).sort().join('|')}`
    : '';
  const favoritesRef = useRef(favorites);
  const favoriteVoicesRef = useRef(favoriteVoices);
  const tokenRef = useRef(token);
  favoritesRef.current = favorites;
  favoriteVoicesRef.current = favoriteVoices;
  tokenRef.current = token;
  const privateAuthKey = activeCategory === '我的定制' ? String(token || '') : '';

  // 顶部"🔥推荐"+"⚡热门"区块专用：从目录按明确音色 ID 匹配
  // 与官方页面的推荐及热门名单对齐
  const [topVoices, setTopVoices] = useState<Voice[]>([]);
  const [topLoading, setTopLoading] = useState(true);
  const [topError, setTopError] = useState('');

  // 顶部"🎭 模拟真人"区块专用：拉取 category='模拟真人' 的所有情感级真人音色
  // 数据源：sync API 写入数据库的 emotionSupport=true + language=zh 的音色


  // 检查登录状态
  useEffect(() => {
    setIsLoggedIn(Boolean(userId));
  }, [userId]);

  // 推荐与热门共享同一份目录，重试时一并恢复。
  useEffect(() => {
    let cancelled = false;
    setTopLoading(true);
    setTopError('');
    (async () => {
      try {
        const data = await readPublicCatalog();
        if (!cancelled) setTopVoices(data.voices.map((v: Voice) => ({ ...v, tags: v.styleTags || v.tags || [] })));
      } catch {
        if (!cancelled) setTopError('推荐音色暂时无法读取');
      } finally {
        if (!cancelled) setTopLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // readPublicCatalog is deliberately shared by the two catalog consumers.
    // listRevision is the single explicit invalidation key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listRevision]);

  useEffect(() => {
    const controller=new AbortController();
    setLoading(true);setListError('');
    (async()=>{
      try {
        let list:Voice[]=[];let count=0;
        const read=async(url:string,privateData=false)=>{const activeToken=tokenRef.current;const response=await fetch(url,{signal:controller.signal,cache:'no-store',headers:privateData&&activeToken?{Authorization:'Bearer '+activeToken}:{}});const result=await response.json();if(!response.ok||!result.success)throw new Error('音色暂时无法读取，请重试');return result.data;};
        if(activeCategory==='⭐我的收藏'){
          const favoriteIds = favoritesRef.current;
          const savedVoices = favoriteVoicesRef.current;
          if(favoriteIds.size){const data=await readPublicCatalog();list=[...favoriteIds].map(id=>data.voices.find((v:Voice)=>v.speakerId===id)||(()=>{const saved=savedVoices.find(v=>v.speakerId===id);return saved?{...saved,id,category:'我的收藏',tags:[],description:'已保存的音色',gender:saved.gender||''}:null;})()).filter(Boolean) as Voice[];}
          if(searchQuery)list=list.filter(v=>(v.name+' '+v.speakerId).toLowerCase().includes(searchQuery.toLowerCase()));
          if(gender!=='全部')list=list.filter(v=>v.gender===gender);count=list.length;
        } else if(activeCategory==='我的定制'){
          if(tokenRef.current){const activeToken=tokenRef.current;const response=await fetch('/api/voice/user-voices',{signal:controller.signal,cache:'no-store',headers:{Authorization:'Bearer '+activeToken}});const result=await response.json();if(!response.ok||result?.success!==true||!Array.isArray(result.voices))throw new Error('我的定制音色暂时无法读取，请重试');list=(result.voices as UserVoiceDto[]);if(searchQuery)list=list.filter(v=>(v.name+' '+v.speakerId).toLowerCase().includes(searchQuery.toLowerCase()));}
          if (gender !== '全部') list = list.filter(v => v.gender === gender);
          count = list.length;
        }else{
          const isDefaultFirstPage=activeCategory==='全部'&&page===1&&!searchQuery&&gender==='全部';
          if(isDefaultFirstPage){const data=await readPublicCatalog();list=data.voices.slice(0,pageSize);count=data.total;}
          else {const query=new URLSearchParams({page:String(page),limit:String(pageSize)});
            if(activeCategory==='最佳音色')query.set('collection','best');else if(activeCategory==='多情感')query.set('collection','emotional');else if(activeCategory!=='全部')query.set('category',activeCategory);
            if(searchQuery)query.set('keyword',searchQuery);if(gender!=='全部')query.set('gender',gender);
            const data=await read('/api/voice/list?'+query);list=data.voices||[];count=data.total||0;}
        }
        if(!controller.signal.aborted){setVoices(list);setTotal(count);}
      }catch(error){if(!controller.signal.aborted){setVoices([]);setTotal(0);setListError(error instanceof Error?error.message:'音色暂时无法读取，请重试');}}
      finally{if(!controller.signal.aborted)setLoading(false);}
    })();return()=>controller.abort();
    // readPublicCatalog is shared with the recommendation effect and is
    // invalidated only by listRevision; privateAuthKey changes for private data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[activeCategory,page,gender,favoriteDataKey,searchQuery,privateAuthKey,listRevision]);
  const handleSearch=(event:React.FormEvent)=>{event.preventDefault();setSearchQuery(search.trim());setPage(1);};

  const toggleFavorite = (voiceId:string) => {
    const voice=[...voices,...topVoices,...favoriteVoices].find(v=>v.speakerId===voiceId);
    if(voice)void saveFavorite({ ...voice, name:voice.name || voiceId });
  };

  async function removePersonalVoice() {
    if (!token || !removeTarget?.recordId || removing) return;
    setRemoving(true);
    setRemoveError('');
    try {
      const response = await fetch('/api/voice/user-voices?id=' + encodeURIComponent(removeTarget.recordId), {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + token },
        signal: AbortSignal.timeout(15_000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.success !== true) throw new Error(result?.error || '音色暂时无法移除');
      void clearCachedPreview(removeTarget.speakerId, userId);
      setVoices(previous => previous.filter(voice => voice.recordId !== removeTarget.recordId));
      setTotal(previous => Math.max(0, previous - 1));
      setRemoveStatus(`已移除${removeTarget.name}`);
      setRemoveTarget(null);
      setListRevision(revision => revision + 1);
    } catch (error) {
      setRemoveError(error instanceof Error ? error.message : '音色暂时无法移除，请重试');
    } finally {
      setRemoving(false);
    }
  }

  const filteredVoices = voices;
  const showCollections = activeCategory === '全部' && page === 1 && gender === '全部' && !searchQuery;
  const categoryLabel = CATEGORIES.find(c => c.value === activeCategory)?.label || activeCategory;

  const totalPages = Math.ceil(total / pageSize);
  const recommended = [
    ...RECOMMENDED_VOICE_IDS.map(id => topVoices.find(v => v.speakerId === id && v.isRecommended !== false)),
    ...topVoices.filter(v => v.isRecommended && !RECOMMENDED_VOICE_IDS.includes(v.speakerId)),
  ].filter((voice): voice is Voice => !!voice);
  const weekly = WEEKLY_VOICE_IDS.map(id => topVoices.find(v => v.speakerId === id))
    .filter((voice): voice is Voice => !!voice);

  return (
    <div className="vs-page-container" data-voice-library>
      {removeStatus && <p role="status" className="mb-4 text-sm text-[var(--vs-text)]">{removeStatus}</p>}
      {favoriteError && <p role="alert" className="mb-4 rounded-lg border border-amber-400/40 p-3 text-amber-200">{favoriteError}</p>}
      <div className="vl-header">
        <div className="vl-title">
          <h1>音色管理</h1>
          <VoiceStudioArtwork variant="library" />
        </div>
        <form onSubmit={handleSearch} className="vl-search" role="search">
          <Search size={17} strokeWidth={1.65} aria-hidden="true" />
          <input type="text" aria-label="搜索音色" ref={searchInput} placeholder="搜索音色名称或 ID"
            value={search} onChange={event => setSearch(event.target.value)} />
          {search && <button type="button" aria-label="清空搜索" onClick={() => {
            setSearch(''); setSearchQuery(''); setPage(1); searchInput.current?.focus();
          }}><X size={16} /></button>}
        </form>
        <div className="vl-gender" role="group" aria-label="性别筛选">
          {GENDERS.map(g => (
            <button type="button" key={g.value} aria-pressed={gender === g.value}
              onClick={() => { setGender(g.value); setPage(1); }}>
              {g.label}
            </button>
          ))}
        </div>
      </div>

      <div className="vl-categories" role="group" aria-label="场景分类">
        {CATEGORIES.map(({ icon: Icon, value, label }) => (
          <button type="button" key={value} ref={value === '我的定制' ? personalTab : undefined}
            onClick={() => { setActiveCategory(value); setPage(1); }}
            aria-pressed={activeCategory === value}>
            <Icon size={16} strokeWidth={1.65} aria-hidden="true" />
            {label}
            {value === '⭐我的收藏' && favorites.size > 0 && <small>{favorites.size}</small>}
            {value === '我的定制' && !isLoggedIn && <small>需登录</small>}
          </button>
        ))}
      </div>

      {showCollections && (
        <section aria-label="精选合集音色">
          {topError ? (
            <div role="alert" className="vl-retry">
              <p>{topError}</p>
              <button type="button" onClick={() => { invalidatePublicCatalog(); setListRevision(v => v + 1); }}>重新加载推荐</button>
            </div>
          ) : [
            { title: '推荐音色', list: recommended, compact: false },
            { title: '精选音色', list: weekly, compact: true },
          ].map(({ title, list, compact }) => (topLoading || list.length > 0) && (
            <section className="vl-section" key={title}>
              <h2 title={VOICE_CURATION_DATE + ' 官方音色选集'}>
                {title}{compact && !topLoading ? ` · ${list.length}个` : ''}
              </h2>
              <div className="vl-grid">
                {topLoading
                  ? Array.from({length: 4}, (_, i) => <div key={i} className="skeleton" />)
                  : list.map(voice => (
                    <FeaturedVoiceCard key={voice.speakerId} voice={voice}
                      isFavorite={favorites.has(voice.speakerId)}
                      onToggleFavorite={() => toggleFavorite(voice.speakerId)}
                      onUseInWorkspace={() => router.push(`/voice-studio/workspace?speaker=${encodeURIComponent(voice.speakerId)}&preload=true`)}
                      compact={compact} />
                  ))}
              </div>
            </section>
          ))}
        </section>
      )}
      <div className="vl-result-title">
        <h2>{activeCategory === '全部' ? (searchQuery ? '搜索结果' : '全部音色') : categoryLabel}</h2>
        <span role="status">{loading ? '加载中' : listError ? '暂不可用' : `${total} 个音色`}</span>
      </div>

      {/* 音色网格 */}
      {loading ? (
        <div role="status" aria-label="音色列表加载中" className="vl-grid">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="skeleton h-24 rounded-2xl" />
          ))}
        </div>
      ) : listError ? (
        <div role="alert" className="rounded-2xl border border-amber-400/40 p-6 text-center">
          <p>{listError}</p>
          <button type="button" className="mt-4 rounded-lg border border-[var(--vs-border)] px-4 py-2" onClick={() => { invalidatePublicCatalog(); setListRevision(value => value + 1); }}>重新加载音色</button>
        </div>
      ) : filteredVoices.length === 0 ? (
        <div className="text-center py-20 rounded-2xl border border-[var(--vs-border)] bg-[var(--vs-surface)]/30">
          <svg className="w-20 h-20 mx-auto text-[var(--vs-text-muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <p className="mt-5 text-base font-medium text-[var(--vs-text)]">
            {(searchQuery || gender !== '全部') && (activeCategory !== '我的定制' || isLoggedIn) ? '没有找到匹配的音色' :
             activeCategory === '⭐我的收藏' ? '还没有收藏的音色' :
             activeCategory === '我的定制' ? (isLoggedIn ? '还没有保存的个人音色' : '请先登录后查看') :
             '没有找到匹配的音色'}
          </p>
          <p className="mt-2 text-sm text-[var(--vs-text-muted)]">
            {(searchQuery || gender !== '全部') && (activeCategory !== '我的定制' || isLoggedIn)
              ? <button type="button" onClick={() => { setSearch(''); setSearchQuery(''); setGender('全部'); setPage(1); }}>清除筛选</button>
              : activeCategory === '⭐我的收藏' ? '点击音色卡片的心形图标即可收藏' :
             activeCategory === '我的定制' && !isLoggedIn ? '登录后可查看已有的个人音色' : ''}
          </p>
        </div>
      ) : (
        <>
          <div className="vl-grid">
            {filteredVoices.map((voice) => (
              <FeaturedVoiceCard
                key={voice.speakerId}
                voice={{
                  speakerId: voice.speakerId,
                  name: voice.name,
                  tags: voice.tags,
                  description: voice.authorizationStatus === 'unavailable' ? '音色授权不可用'
                    : voice.authorizationStatus === 'unknown' ? '音色授权状态暂时无法核对' : voice.description,
                  gender: voice.gender,
                }}
                previewDisabled={voice.authorizationStatus === 'unavailable'}
                isFavorite={favorites.has(voice.speakerId)}
                onToggleFavorite={() => toggleFavorite(voice.speakerId)}
                onRemove={activeCategory === '我的定制' && voice.recordId
                  ? event => {
                    removalTrigger.current = event.currentTarget;
                    setRemoveStatus('');
                    setRemoveError('');
                    setRemoveTarget(voice);
                  }
                  : undefined}
                onUseInWorkspace={voice.authorizationStatus !== 'unavailable'
                  ? () => router.push(`/voice-studio/workspace?speaker=${encodeURIComponent(voice.speakerId)}&preload=true`) : undefined}
                actionLabel="合成"
                compact
              />
            ))}
          </div>

          {/* 分页 */}
          {totalPages > 1 && activeCategory !== '我的定制' && activeCategory !== '⭐我的收藏' && (
            <div className="flex items-center justify-center gap-2 mt-7">
              {Array.from({ length: totalPages }).map((_, i) => (
                <button
                  key={i}
                  data-workbench-control="choice"
                  aria-pressed={page === i + 1}
                  onClick={() => setPage(i + 1)}
                  className="vl-pagination"
                >
                  {i + 1}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <AlertDialog open={Boolean(removeTarget)} onOpenChange={open => { if (!open && !removing) setRemoveTarget(null); }}>
        <AlertDialogContent onCloseAutoFocus={event => {
          event.preventDefault();
          const originalControl = removalTrigger.current;
          (originalControl?.isConnected ? originalControl : personalTab.current)?.focus();
        }}>
          <AlertDialogHeader>
            <AlertDialogTitle>移除个人音色</AlertDialogTitle>
            <AlertDialogDescription>移除「{removeTarget?.name}」后，新的试听和合成将停用。已生成的作品仍可在历史记录中查看。</AlertDialogDescription>
          </AlertDialogHeader>
          {removeError && <p role="alert" className="text-sm text-destructive">{removeError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>取消</AlertDialogCancel>
            <AlertDialogAction disabled={removing} onClick={event => { event.preventDefault(); void removePersonalVoice(); }}>
              {removing ? '正在移除…' : '确认移除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
