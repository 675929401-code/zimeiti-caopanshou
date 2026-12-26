"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { GalleryVerticalEnd, LayoutGrid, List, Sparkles } from "lucide-react";
import { validHome, type HomeLayout } from "@/lib/home-selection";
import "./home-catalog.css";

export function requestedHome() {
  const params = new URLSearchParams(window.location.search);
  return params.has("login") ? undefined : validHome(params.get("home"));
}

class CatalogMemory {
  private position = { category: "all", query: "", top: 0 };
  constructor(readonly owner?: string) {}
  get() { return this.position; }
  scroll(top: number) { this.position.top = top; }
  filter(category: string, query: string) { this.position = { category, query, top: 0 }; }
}

// The navigation slot is replaced on logout, account switch or a new grant.
// Keep the reading position across client-side routes only, never on disk.
const catalogPositions = new WeakMap<object, CatalogMemory>();

export function useDesktopHome(owner: string | undefined, slot: object) {
  const [choice, setChoice] = useState<{ owner: string; layout: HomeLayout }>();
  const memory = useMemo(() => {
    const saved = catalogPositions.get(slot);
    return saved && saved.owner === owner ? saved : new CatalogMemory(owner);
  }, [owner, slot]);
  useEffect(() => {
    if (!owner) return;
    catalogPositions.set(slot, memory);
    const key = "desktop.home." + owner;
    let layout = requestedHome();
    try {
      if (layout) sessionStorage.setItem(key, layout);
      else layout = validHome(sessionStorage.getItem(key)) ?? validHome(localStorage.getItem(key));
    } catch {}
    setChoice({ owner, layout: layout ?? "studio" });
  }, [owner, memory, slot]);
  // The desktop shell must be available on the first authenticated render.
  // Waiting for storage here would mount and measure the legacy gallery first.
  if (!owner) return;
  return {
    layout: choice?.owner === owner ? choice.layout : "studio" as const, memory,
    select(layout: HomeLayout) {
      setChoice({ owner, layout });
      try { sessionStorage.setItem("desktop.home." + owner, layout); } catch {}
      try { localStorage.setItem("desktop.home." + owner, layout); } catch {}
      const url = new URL(window.location.href);
      url.searchParams.set("home", layout);
      window.history.replaceState(window.history.state, "", url);
    },
  };
}

export type DesktopHome = NonNullable<ReturnType<typeof useDesktopHome>>;

export function HomeSwitch({ home }: { home: DesktopHome }) {
  return <div className="home-switch" role="group" aria-label="首页布局">
    <button type="button" title="显示最近使用和精选助手" aria-pressed={home.layout === "studio"} onClick={() => home.select("studio")}>
      <LayoutGrid size={15} />精选
    </button>
    <button type="button" title="按分类浏览完整目录" aria-pressed={home.layout === "library"} onClick={() => home.select("library")}>
      <List size={16} />目录
    </button>
  </div>;
}

export function HomeHeading({ layout, search, suggestions, choose }: {
  layout: HomeLayout; search: ReactNode; suggestions: string[]; choose: (query: string) => void;
}) {
  const studio = layout === "studio";
  return <div className="home-heading">
    {studio ? <Sky /> : <span className="home-library-icon"><GalleryVerticalEnd size={24}/></span>}
    <h1>{studio ? <>今天想创作什么<span>？</span></> : "应用广场"}</h1>
    {search}
    {studio && suggestions.length > 0 && <div className="home-examples">
      <Sparkles size={14} aria-hidden="true"/>试试
      {suggestions.map(term => <button type="button" key={term} onClick={() => choose(term)}>{term}</button>)}
    </div>}
  </div>;
}

// Original layered landscape. The horizon extends beyond the banner so the
// illustration can scale independently from the heading and keyboard controls.
function Sky() {
  return <svg className="home-sky" viewBox="0 0 860 220" aria-hidden="true" focusable="false" preserveAspectRatio="none">
    <defs>
      <linearGradient id="home-haze" x1="0" y1="0" x2=".15" y2="1">
        <stop stopColor="#98c5ff"/><stop offset=".48" stopColor="#d9dbff"/><stop offset=".77" stopColor="#ffe1cc"/><stop offset="1" stopColor="#ffd2bc"/>
      </linearGradient>
      <linearGradient id="home-ridge" x2="0" y2="1"><stop stopColor="#b6acef"/><stop offset="1" stopColor="#f6d7ed"/></linearGradient>
      <linearGradient id="home-wave"><stop stopColor="#e2e1ff"/><stop offset=".6" stopColor="#9999ed"/><stop offset="1" stopColor="#6585df"/></linearGradient>
      <linearGradient id="home-bank"><stop stopColor="#d2d5ff"/><stop offset="1" stopColor="#525ec9"/></linearGradient>
      <linearGradient id="home-paper" x2=".6" y2="1"><stop stopColor="white"/><stop offset=".55" stopColor="#f6fbff"/><stop offset="1" stopColor="#b5c7ff"/></linearGradient>
    </defs>
    <path fill="url(#home-haze)" d="M0 0h860v220H0z" />
    <circle cx="574" cy="136" r="53" fill="#fff9e7"/>
    <path fill="white" opacity=".52" d="M234 92q80-8 100-11q15-10 30-6q32-29 66-2q15-1 24 8l46 4zm443 13q35-4 43-12q12-11 24-6q33-31 59-4q18-6 30 6l28 6z"/>
    <path fill="url(#home-ridge)" d="M0 175Q132 90 282 132T448 137L487 123Q501 114 520 130L585 166Q640 151 712 124T860 104V220H0Z"/>
    <path fill="#ffe2d4" d="M360 153H744L606 212H425Z"/>
    <path fill="#fff9e9" d="M520 154h97l-59 3h41l-38 3 31 3-74 1 58-4-44-1 22-3z"/>
    <path fill="url(#home-wave)" d="M0 110Q171 86 326 135T592 173Q646 164 733 131T860 100V220H0Z"/>
    <path fill="url(#home-bank)" d="M0 132Q212 107 385 164T720 174Q809 132 860 142V220H0Z"/>
    <path fill="#fff" opacity=".56" d="M0 164Q120 121 363 190T722 211L860 172V220H0Z"/>
    <path className="home-trail" d="M272 162C385 145 464 29 512 61S403 116 484 97Q577 76 637 54" stroke="white" strokeWidth="2.4" strokeDasharray="6 8" fill="none" strokeLinecap="round"/>
    <g className="home-plane">
      <path fill="url(#home-paper)" d="M616 37L760 17L692 110L660 65Z"/>
      <path fill="#889ce0" d="M660 65L760 17L676 72L653 91Z"/>
      <path fill="#656fc1" d="M653 91L676 72L684 82Z"/>
      <path fill="white" d="M616 37L760 17L660 65Z"/>
      <path fill="url(#home-paper)" d="M676 72L760 17L704 110Z"/>
    </g>
    <path fill="white" d="M555 20l3 9 9 3-9 3-3 9-3-9-9-3 9-3zm244 17 2 6 6 2-6 2-2 6-2-6-6-2 6-2zm-376 65 2 7 7 2-7 2-2 7-2-7-7-2 7-2z"/>
  </svg>;
}
