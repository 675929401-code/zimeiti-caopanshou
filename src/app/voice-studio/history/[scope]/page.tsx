import { notFound } from "next/navigation";
import VoiceHistoryArchive from "./voice-history-archive";

export default async function Page({ params }: { params: Promise<{ scope: string }> }) {
  const { scope } = await params;
  if (scope !== "legacy" && scope !== "digital-human") notFound();
  return <VoiceHistoryArchive scope={scope} />;
}
