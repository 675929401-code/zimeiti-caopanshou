"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  APP_DIALOG_CLAIMED_EVENT,
  claimAppDialog,
  currentAppDialogOwner,
  releaseAppDialog,
} from "@/lib/client-dialog-queue";

const description = "此功能还在开发，开放后可以从应用广场进入。";
const actionClass = "h-11 rounded-[10px] motion-reduce:transition-none motion-reduce:active:scale-100";

function AvailabilityIcon() {
  return (
    <span aria-hidden="true" className="grid size-10 place-items-center rounded-[12px] bg-[var(--primary)]/12 text-[var(--primary)]">
      <Sparkles className="size-5" strokeWidth={1.7} />
    </span>
  );
}

export function FeatureComingSoonPage({ title }: { title: string }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-[var(--background)] px-4 py-10" data-testid="feature-coming-soon">
      <section aria-labelledby="feature-availability-title" className="w-full max-w-sm rounded-[18px] border border-[var(--border)] bg-[var(--card)] p-6 shadow-sm sm:p-7">
        <AvailabilityIcon />
        <h1 id="feature-availability-title" className="mt-4 text-xl font-semibold tracking-tight text-[var(--foreground)]">{title} 正在开发中</h1>
        <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">{description}</p>
        <Button asChild className={`mt-5 ${actionClass}`}>
          <Link href="/?view=marketplace" replace>
            <ArrowLeft aria-hidden="true" />返回应用广场
          </Link>
        </Button>
      </section>
    </main>
  );
}

export function FeatureComingSoonOverlay({ title, onClose }: { title: string; onClose: () => void }) {
  const [claimed, setClaimed] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement ? active : null;
    if (!claimAppDialog("feature-availability")) {
      onClose();
      return;
    }
    const onClaimed = () => {
      if (currentAppDialogOwner() !== "feature-availability") onClose();
    };
    window.addEventListener(APP_DIALOG_CLAIMED_EVENT, onClaimed);
    setClaimed(true);
    return () => {
      window.removeEventListener(APP_DIALOG_CLAIMED_EVENT, onClaimed);
      releaseAppDialog("feature-availability");
    };
  }, [onClose]);

  return (
    <Dialog open={claimed} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        data-testid="feature-coming-soon"
        showCloseButton={false}
        className="gap-0 rounded-[18px] p-6 sm:max-w-sm motion-reduce:animate-none!"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!currentAppDialogOwner() && opener.current?.isConnected) opener.current.focus();
        }}
      >
        <AvailabilityIcon />
        <DialogTitle className="mt-4">{title} 正在开发中</DialogTitle>
        <DialogDescription className="mt-2">{description}</DialogDescription>
        <Button className={`mt-5 justify-self-start ${actionClass}`} type="button" onClick={onClose}>关闭提示</Button>
      </DialogContent>
    </Dialog>
  );
}
