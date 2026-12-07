import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api-middleware';
import { TTS3_MODEL } from '@/lib/vs/advanced-voice-config';
import { tts3Voices } from '@/lib/vs/tts3-voices';
import { listAdvancedVoiceModels } from '@/lib/server/advanced-voice-access';

export async function GET(request: Request) {
  return withAuth(request, async user => {
    const modelIds = await listAdvancedVoiceModels(user.role);
    return NextResponse.json({
      success: true,
      data: { modelIds, tts3Voices: modelIds.includes(TTS3_MODEL) ? tts3Voices : [] },
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  });
}
