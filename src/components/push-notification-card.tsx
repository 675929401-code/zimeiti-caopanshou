"use client";

import { rechargeTimeLabel } from "@/lib/recharge-notice-client";
import type { ReactNode } from "react";
import { Pin, X, type LucideIcon } from "lucide-react";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { CORNER_NOTIFICATION_NAME, safeAnnouncementUrl, type AnnouncementRecord } from "@/lib/announcement-domain";

type NoticeTone = "normal" | "important" | "urgent";

export function focusPushNotificationTitle(event: Event) {
  if (!(event.target instanceof HTMLElement)) return;
  const messageTitle = event.target.querySelector<HTMLElement>(".notice-article h2")
    || event.target.querySelector<HTMLElement>('[data-slot="dialog-title"]');
  if (!messageTitle) return;
  event.preventDefault();
  messageTitle.focus({ preventScroll: true });
}

export function PushNotificationHeader({ label, unreadCount, icon: Icon, tone, closeLabel, onClose }: {
  label: string;
  unreadCount: number;
  icon: LucideIcon;
  tone?: NoticeTone;
  closeLabel: string;
  onClose: () => void;
}) {
  return (
    <header className="notice-reader-header">
      <span className="notice-icon" data-tone={tone}><Icon size={18} aria-hidden="true" /></span>
      <DialogTitle tabIndex={-1}>{label}</DialogTitle>
      {unreadCount > 0 && <span className="notice-unread">{unreadCount} 条未读</span>}
      <DialogDescription className="sr-only">查看通知内容。</DialogDescription>
      <button type="button" className="notice-close" aria-label={closeLabel} title={closeLabel} onClick={onClose}><X size={18} aria-hidden="true" /></button>
    </header>
  );
}

export function PushNotificationReminder({ testId, surface, label, title, description, icon: Icon, tone, onOpen, onDismiss, receipt }: {
  testId: string;
  surface: "announcement-toast" | "account-toast";
  label: string;
  title: string;
  description: string;
  icon: LucideIcon;
  tone?: NoticeTone;
  onOpen: () => void;
  onDismiss: () => void;
  receipt?: { saving: boolean; error: string; time: string; onLater: () => void };
}) {
  return (
    <aside data-testid={testId} data-platform-popup={surface} data-tone={tone || "normal"} className="push-notification-surface push-notification-reminder" aria-label={CORNER_NOTIFICATION_NAME}>
      <span className="notice-icon" data-tone={tone}><Icon size={17} aria-hidden="true" /></span>
      <button type="button" className="notice-close notice-reminder-close" aria-label={receipt ? "已阅读并关闭" : "暂时关闭站内信"} title={receipt ? "已阅读并关闭" : "暂时关闭站内信"} disabled={receipt?.saving} onClick={onDismiss}><X size={16} aria-hidden="true" /></button>
      <div className="notice-reminder-content">
        <div className="announcement-toast-body" role="status" aria-live="polite" aria-atomic="true">
          <div className="notice-meta">
            <span>{CORNER_NOTIFICATION_NAME}</span>
            <span className="notice-category" data-tone={tone}>{label}</span>
          </div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {receipt && <time className="mt-1 block text-xs tabular-nums opacity-75">{receipt.time}</time>}
        {receipt?.error && <p role="alert" className="mt-2 text-xs text-rose-600">{receipt.error}</p>}
        <div className="notice-reminder-actions">
          {receipt?.error
            ? <button type="button" className="notice-button notice-button-quiet" onClick={receipt.onLater}>稍后处理</button>
            : <button type="button" className="notice-button notice-button-accent" disabled={receipt?.saving} onClick={onOpen}>查看详情</button>}
          {receipt && <button type="button" disabled={receipt.saving} className="notice-button notice-button-primary" onClick={onDismiss}>
            {receipt.saving ? "保存中…" : receipt.error ? "重试保存已读" : "已阅读"}
          </button>}
        </div>
      </div>
    </aside>
  );
}

export function RechargeMessage({title, content, creditedAt, notifiedAt}: {
  title: string; content: string; creditedAt?: string | null; notifiedAt?: string;
}) {
  return <>
    <div className="notice-meta">
      <span className="notice-category">资产到账</span>
      <time dateTime={creditedAt || notifiedAt}>{rechargeTimeLabel(creditedAt, notifiedAt)}</time>
    </div>
    <h2 tabIndex={-1}>{title}</h2>
    <p className="notice-copy">{content}</p>
  </>;
}

export function AnnouncementArticle({ announcement, timeLabel, formatDate, linkAction }: {
  announcement: Pick<AnnouncementRecord, "title" | "summary" | "content" | "priority" | "is_pinned" | "image_url">
    & Partial<Pick<AnnouncementRecord, "created_at" | "last_pushed_at">>;
  timeLabel?: string;
  formatDate?: (value: string) => string;
  linkAction?: ReactNode;
}) {
  const time = announcement.last_pushed_at || announcement.created_at;
  const category = announcement.priority === "urgent" ? "紧急公告" : announcement.priority === "important" ? "重要公告" : "";
  const image = safeAnnouncementUrl(announcement.image_url);
  const summary = announcement.summary?.trim();
  return (
    <article className="notice-article">
      {(category || (time && formatDate) || announcement.is_pinned) && (
        <div className="notice-meta">
          {category && <span className="notice-category" data-tone={announcement.priority}>{category}</span>}
          {time && formatDate && <time dateTime={time}>{timeLabel}{formatDate(time)}</time>}
          {announcement.is_pinned && <span><Pin size={13} aria-hidden="true" />置顶</span>}
        </div>
      )}
      <h2 tabIndex={-1}>{announcement.title}</h2>
      {summary && summary !== announcement.content.trim() && <p className="notice-summary">{summary}</p>}
      {image && <img src={image} alt="" className="notice-image" loading="lazy" />}
      <p className="notice-copy">{announcement.content}</p>
      {linkAction}
    </article>
  );
}
