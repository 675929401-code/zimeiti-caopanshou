import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api-middleware';
import { tts3Voices } from '@/lib/vs/tts3-voices';
import { listAdvancedVoiceModels } from '@/lib/server/advanced-voice-access';

export async function GET(request: Request) {
  return withAuth(request, async user => {
    const modelIds = await listAdvancedVoiceModels(user.role);
    return NextResponse.json({
      success: true,
      // Public samples are independent of authorization for paid synthesis.
      data: { modelIds, tts3Voices },
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  });
}
