"use client";

import { useWorkspaceIntent } from "./workspace-route";
import Image from "next/image";
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowRight, Heart, LayoutGrid, MessageCircle, PawPrint, Search } from "lucide-react";
import { PET, isBusinessTab,
  type SquareCatalog, type SquareSelection } from "@/lib/square-agent-catalog";
import "./square-category-bar.css";
import { useApp } from "@/contexts/app-context";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { conversationTitle, searchAliases, defaultPosters, isHistoryRow, type AppLink, type Square } from "./square-navigation";

const posterOptions: Record<string, [string, string, string?]> = {
  storyboard_workbench: ["把文案拆成镜头", "开始编排"],
  clone: ["用参考视频做带货短片", "开始复刻"],
  voice: ["给文案配上声音", "开始配音"],
  create: ["从文字或图片制作视频", "开始创作", "/short-drama/previews/film-studio-promo-bg-v3.webp"],
  cover: ["设计视频与图文封面", "设计封面", "/short-drama/previews/hero-dream-floral-v2.webp"],
  youcai: ["把故事变成连续画面", "创作漫剧", "/short-drama/previews/inspiration-paper-fox-v1.webp"],
  commerce_agent: ["制作商品图和带货视频", "选择任务", "/commerce/brand.jpg"],
  detail: ["从商品图制作详情页", "制作套图", "/commerce/detail.jpg"],
  product: ["为商品设计展示图", "制作图片", "/commerce/ecommerce.jpg"],
};
const name = (item: AppLink) => item.key === "voice" && item.label === "声音制作" ? "智音工坊" : item.label;

function Poster({ item, onClick }: { item: AppLink; onClick: () => void }) {
  const intent = useWorkspaceIntent();
  const [description, cta, src] = posterOptions[item.key];
  const art = item.key === "storyboard_workbench" ? "board" : item.key;
  const illustration = art === "board" ? "/square/board.svg?v=3" : "/square/" + art + ".svg?v=2";
  return <button className={"poster pos-" + art + (src ? " photo-poster" : "")} data-poster={item.key} {...intent(item)} onClick={onClick}>
    <span className="poster-copy"><strong title={name(item)}>{name(item)}</strong><span>{description}</span>
      <b>{cta}<ArrowRight className="ic"/></b></span>
    {src ? <Image src={src} unoptimized width={560} height={280} alt="" className="scene"/> : art === "clone" ?
      <span className="duo" aria-hidden="true">
        <span className="still"><Image alt="" src="/commerce/replicate.jpg" unoptimized width={240} height={240}/></span>
        <span className="still"><Image alt="" src="/commerce/replicate.jpg" unoptimized width={240} height={240}/></span>
        <span className="transfer"><ArrowRight className="ic"/></span>
      </span> : <picture className="contents">
        <source media="(prefers-reduced-motion: reduce)" srcSet={illustration + "#still"}/>
        <Image unoptimized width={370} height={216} src={illustration} alt="" className={art === "board" ? "slate-art" : "mic-art"}/>
      </picture>}
  </button>;
}

export function SquareHeading({ square, search, categories, active, select, favorites, catalog, selection }: {
  square: Square; search: ReactNode; categories: { key: string; label: string }[];
  active: string; select: (id: string) => void; favorites?: number;
  catalog?: SquareCatalog; selection: SquareSelection;
}) {
  const selected = defaultPosters.flatMap(key => square.directory.filter(item => item.key === key));
  const personal = (key: string) => key === "all" || key === "favorites";
  const tabs = catalog ? [
    ...categories.filter(c => personal(c.key)),
    ...catalog.categories,
    ...categories.filter(c => !personal(c.key) && !isBusinessTab(c.key)),
  ] : categories;
  const current = selection?.tab.key ?? active;
  const row = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const bar = row.current;
    const next = bar?.querySelector<HTMLElement>('button[aria-pressed="true"]');
    if (!next || !bar) return;
    const old = previous.current;
    previous.current = next;
    if (old === next || (!old && next === bar.firstElementChild)) return;
    const rect = next.getBoundingClientRect();
    const bounds = bar.getBoundingClientRect();
    const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (old?.isConnected && motion && rect.width && Math.abs(old.getBoundingClientRect().top - rect.top) < 5) {
      const from = old.getBoundingClientRect();
      next.querySelector(".sq-line")?.animate([
        { transform: "translateX(" + (from.left - rect.left) + "px) scaleX(" + from.width / rect.width + ")" },
        { transform: "none" },
      ], { duration: 200, easing: "cubic-bezier(.22,.8,.22,1)" });
    }
    const dx = Math.min(0, rect.left - bounds.left) || Math.max(0, rect.right - bounds.right);
    if (dx) bar.scrollBy({ left: dx, behavior: motion ? "smooth" : "instant" });
  }, [active, tabs.length]);
  return <>
    {selected.length > 0 &&
      <div className="promos" style={{ gridTemplateColumns: "repeat(" + selected.length + ",minmax(0,1fr))" }}>
        {selected.map(item => <Poster key={item.key} item={item} onClick={() => square.go(item)}/>)}
      </div>}
    <div className="sq-toolbar">
    <div className="sq-heading">
      <div className="sq-title-group">
        <h1>智能体广场</h1>
        {catalog?.tracks.map(t => <button key={t.key} type="button" className="sq-pet" aria-pressed={current === t.key}
          onClick={() => select(t.key)}>{t.key===PET ? <PawPrint size={16} aria-hidden="true"/> : <LayoutGrid size={15} aria-hidden="true"/>}{t.label}</button>)}
      </div>{search}
    </div>
    <div className="sq-categories" role="group" aria-label="智能体分类" ref={row}>
      {tabs.map(c => <button key={c.key} type="button" data-agent-category={c.key} aria-pressed={c.key === current}
        onClick={() => select(c.key)}>{c.key === "favorites" && <Heart size={16}/>}{c.label}
        {c.key === "favorites" && favorites != null && <small>{favorites}</small>}
        {c.key === current && <span className="sq-line" aria-hidden="true"/>}</button>)}
    </div>

    </div>
  </>;
}

export function SquareFinder({ square, agents, openAgent }: {
  square: Square; agents: { id: string; name: string; description: string }[]; openAgent: (id: string) => void;
}) {
  const { state, selectConversation, composerDraftsRef } = useApp();
  const drafts = useSyncExternalStore(composerDraftsRef.subscribe, composerDraftsRef.getIndex, composerDraftsRef.getIndex);
  const [query, setQuery] = useState("");
  const match = (value: string) => value.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  const links = square.directory.filter(i => match([i.label, name(i), searchAliases[i.key], posterOptions[i.key]?.[0]].join(" ")));
  const bots = agents.filter(a => match(a.name + " " + a.description));
  const history = state.conversations.filter(c => isHistoryRow(c, drafts) && match(conversationTitle(c) + " " + c.agentName + " " + c.lastMessage))
    .sort((a,b) => b.updatedAt - a.updatedAt);
  const close = () => square.setPanel(null);
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="sq-dialog" aria-describedby={undefined}>
      <DialogTitle>搜索应用、智能体和对话</DialogTitle>
      <label className="sq-query"><Search size={17}/><input autoFocus type="search" value={query}
        placeholder="输入应用名、智能体或对话关键词" onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing)
          e.currentTarget.closest('[role="dialog"]')?.querySelector<HTMLButtonElement>(".sq-results button")?.click(); }}/></label>
      <div className="sq-results" key={query}>
        {!!links.length && <><h3>应用</h3><div className="sq-add">{links.map(i =>
          <button key={i.key} onClick={() => square.go(i)}>{name(i)}</button>)}</div></>}
        {!!history.length && <><h3>对话历史</h3>{history.slice(0, query ? history.length : 4).map(c =>
          <button key={c.id} onClick={() => { close(); selectConversation(c.id); }}><MessageCircle size={16}/>
            <span>{conversationTitle(c)}</span><small>{c.agentName}</small></button>)}</>}
        {!!bots.length && <><h3>智能体</h3>{bots.map(a =>
          <button key={a.id} onClick={() => { close(); openAgent(a.id); }}><LayoutGrid size={16}/>{a.name}</button>)}</>}
        {!links.length && !bots.length && !history.length && <p>没有匹配结果，换个关键词试试。</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
