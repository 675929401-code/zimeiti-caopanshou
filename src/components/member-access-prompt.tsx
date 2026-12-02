"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Info, KeyRound, RefreshCw, Sparkle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import styles from "./member-access-prompt.module.css";
import {
  APP_DIALOG_CLAIMED_EVENT,
  APP_DIALOG_RELEASED_EVENT,
  claimAppDialog,
  currentAppDialogOwner,
  releaseAppDialog,
} from "@/lib/client-dialog-queue";

const MARKETPLACE = "/?view=marketplace";
const MEMBERSHIP = "/profile#profile-membership";

export function MemberAccessDialog({
  name, onClose, route = false, open = true, restoreFocus,
}: {
  name: string;
  onClose: () => void;
  route?: boolean;
  open?: boolean;
  restoreFocus?: HTMLElement | null;
}) {
  const [claimed, setClaimed] = useState(false);
  useEffect(() => {
    if (!open) return;
    const owner = "feature-availability";
    const claim = () => setClaimed(claimAppDialog(owner));
    const onClaimed = () => {
      if (currentAppDialogOwner() !== owner) setClaimed(false);
    };
    window.addEventListener(APP_DIALOG_CLAIMED_EVENT, onClaimed);
    window.addEventListener(APP_DIALOG_RELEASED_EVENT, claim);
    claim();
    return () => {
      window.removeEventListener(APP_DIALOG_CLAIMED_EVENT, onClaimed);
      window.removeEventListener(APP_DIALOG_RELEASED_EVENT, claim);
      releaseAppDialog(owner);
    };
  }, [open]);

  return (
    <Dialog open={open && claimed} onOpenChange={value => { if (!value) onClose(); }}>
      <DialogContent
        className={`${styles.dialog} gap-3 px-5 pt-5 pb-4 sm:max-w-[416px] motion-reduce:animate-none!`}
        overlayClassName={styles.backdrop}
        data-testid="member-access-dialog"
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (!currentAppDialogOwner() && restoreFocus?.isConnected) restoreFocus.focus();
        }}
      >
        <div className="flex items-center gap-2.5 pr-7">
          <span className={styles.sticker} aria-hidden="true">
            <span className={styles.stickerPass}>
              <KeyRound className="size-3.5" strokeWidth={1.8} />
            </span>
            <Sparkle className={styles.stickerStar} strokeWidth={1.7} />
          </span>
          <DialogTitle className="leading-snug">{name}尚未开通</DialogTitle>
        </div>
        <DialogDescription className="text-sm">
          {route ? "查看会员权益，或联系管理员为你的账号开通。"
            : "你可以继续查看简介。如需使用，请联系管理员。"}
        </DialogDescription>
        <div className="flex items-center justify-end gap-2">
          {route ? <>
            <Button variant="ghost" size="sm" type="button" onClick={onClose}>继续了解</Button>
            <Button size="sm" asChild><Link href={MEMBERSHIP} onClick={onClose}>查看会员权益</Link></Button>
          </> : <Button size="sm" type="button" onClick={onClose}>知道了</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function MemberWorkspaceAccess({ name, description, unavailable = false }: {
  name: string;
  description: string;
  unavailable?: boolean;
}) {
  const [open, setOpen] = useState(!unavailable);
  const detailButton = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => detailButton.current?.focus());
  }, []);
  return (
    <main className="min-h-dvh bg-[var(--background)] text-[var(--foreground)]" data-testid="member-feature-access-denied">
      <header className="border-b border-[var(--border)] bg-[var(--card)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-5 px-6">
          <Link href={MARKETPLACE} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium hover:bg-[var(--accent)]">
            <ArrowLeft className="size-4" aria-hidden="true" />应用广场
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-6 pt-16 pb-12">
        <section className="max-w-2xl" aria-labelledby="workspace-access-title">
          <h1 id="workspace-access-title" className="text-4xl font-semibold tracking-tight">{name}</h1>
          <p className="mt-4 text-lg leading-8 text-[var(--muted-foreground)]">{description}</p>
          <p className="mt-7 flex items-center gap-2 text-sm text-[var(--muted-foreground)]">
            <Info className="size-4" aria-hidden="true" />
            {unavailable ? "暂时无法验证权限，请稍后重新检查。" : "当前账号尚未开通此栏目"}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {!unavailable && <Button ref={detailButton} type="button" onClick={() => setOpen(true)}>查看开通说明</Button>}
            <Button type="button" variant="outline" onClick={() => window.location.reload()}>
              <RefreshCw aria-hidden="true" />重新检查权限
            </Button>
          </div>
        </section>
      </div>
      {!unavailable && <MemberAccessDialog name={name} open={open} onClose={close} route />}
    </main>
  );
}
