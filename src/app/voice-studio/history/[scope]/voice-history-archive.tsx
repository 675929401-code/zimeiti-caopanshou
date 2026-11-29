"use client";

import { useApp } from "@/contexts/app-context";
import { resolveWorkbenchIdentity } from "@/lib/workbench-user-storage";
import VoiceGenerationHistory from "@/components/vs/VoiceGenerationHistory";

export default function VoiceHistoryArchive({ scope }: { scope: "legacy" | "digital-human" }) {
  const { state } = useApp();
  const identity = resolveWorkbenchIdentity(state.auth);
  const legacy = scope === "legacy";

  return <div className="mx-auto w-full max-w-5xl space-y-4 px-6 py-8">
    <div>
      <h1 className="text-xl font-semibold text-[var(--vs-text)]">{legacy ? "旧语音记录" : "数字人语音记录"}</h1>
      {legacy && <p className="mt-2 text-sm text-[var(--vs-text-muted)]">这里保留入口无法确认的旧语音，可播放或下载已交付的音频。</p>}
    </div>
    <VoiceGenerationHistory key={scope} token={identity?.token} scope={scope} initiallyOpen />
  </div>;
}
