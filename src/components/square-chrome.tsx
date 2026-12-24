"use client";

import type { ReactNode } from "react";
import { Bell, CornerDownRight, CircleHelp, ExternalLink, Gift, Headset, LayoutGrid, Search } from "lucide-react";
import { ApplicationRail, LinkGroup, icons } from "./application-rail";
import { useApp } from "@/contexts/app-context";
import { BrandContactButton } from "./brand-contact-panel";
import { UserThemeSwitcher } from "./user-theme-switcher";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import type { Square } from "./square-navigation";

export function SquareChrome({ square, brand, count, notify }: {
  square: Square; brand: ReactNode; count: number; notify: () => void;
}) {
  const { state } = useApp();
  const { chat, items, setPanel } = square;
  const canBrowse = items.some(i => i.key === "marketplace");
  const conv = state.conversations.find(c => c.id === state.activeConversationId);
  return <>
      <header className="sq-top">
        {brand}
        {chat ? conv && <button className="sq-find" title={conv.lastMessage ? "在独立窗口打开对话" : "对话保存后可在独立窗口继续"}
          aria-label="在独立窗口打开对话" disabled={!conv.lastMessage}
          onClick={() => window.open("/?home=library#conversation=" + encodeURIComponent(conv.id), "_blank", "noopener,noreferrer")}>
          <ExternalLink size={16}/>独立窗口
        </button> : <button className="sq-find" title={canBrowse ? "搜索应用、智能体和对话" : "切换应用"}
          aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k" onClick={() => setPanel(canBrowse ? "search" : "switch")}>
          {canBrowse ? <Search size={16}/> : <CornerDownRight size={16}/>}<span>{canBrowse ? "快速查找" : "切换应用"}</span><kbd>Ctrl K</kbd>
        </button>}
        <div className="sq-services">
          <UserThemeSwitcher labeled label="切换主题"/>
          <button className="sq-bell" onClick={notify} title="消息中心" aria-label="消息中心">
            <Bell size={17}/>{count > 0 && <sup>{count > 99 ? "99+" : count}</sup>}
          </button>
          <a href="/help" aria-label="帮助中心" title="帮助中心" target="_blank" rel="noopener noreferrer"><CircleHelp size={18}/></a>
          <i/>
          <BrandContactButton className="sq-contact"><Headset size={18}/>联系客服</BrandContactButton>
          <a className="sq-invite" href="/profile?tab=invitation"><Gift size={17}/>邀请有礼</a>
        </div>
      </header>
      <ApplicationRail square={square} activeKey={chat ? undefined : 'marketplace'}/>
    <Dialog open={square.panel === "switch"} onOpenChange={open => { if (!open) setPanel(null); }}>
      <DialogContent className="sq-dialog" aria-describedby={undefined}>
        <DialogTitle>切换应用</DialogTitle>
        <div className="sq-switch-list">
          {items.map(item => {
            const Icon = icons[item.key] || LayoutGrid;
            return <section key={item.key}><button onClick={() => square.go(item)}><Icon size={18}/>{item.label}</button>
              {item.children && <LinkGroup item={item} square={square}/>}</section>;
          })}
          {!items.length && <p>暂无可切换的应用</p>}
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
