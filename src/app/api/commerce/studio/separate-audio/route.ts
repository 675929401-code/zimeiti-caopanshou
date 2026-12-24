import { requireIdentity, sameOrigin } from '@/commerce/server/auth';
import { authorizeCurrentCommerceIdentity } from '@/commerce/server/main-account-access';
import { VOICE_MEDIA_LIMIT } from '@/lib/vs/voice-workspace-limits';
import { extractSoundSource, separateAudio } from '@/commerce/server/separate-audio';
import { errorResponse, json } from '@/commerce/server/http';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = requireIdentity(request);
    await authorizeCurrentCommerceIdentity(user);
    if(new URL(request.url).searchParams.get('track')==='voice'){
      const size=Number(request.headers.get('content-length'));
      if(!Number.isSafeInteger(size)||size<=0||size>VOICE_MEDIA_LIMIT+1024*1024)
        return json({error:'请先缩短素材或压缩文件。'},413);
      const file=(await request.formData()).get('file');
      if(!(file instanceof File)||!file.size||file.size>VOICE_MEDIA_LIMIT)return json({error:'声音素材无效或过大'},400);
      const bytes=await extractSoundSource(Buffer.from(await file.arrayBuffer()),file.type);
      return new Response(new Uint8Array(bytes),{headers:{'Content-Type':'audio/mpeg','Cache-Control':'private, no-store'}});
    }
    const { assetId, format = 'mp4' } = await request.json();
    if (format !== 'mp4' && format !== 'mkv') return json({error:'请选择 MP4 或 MKV 视频格式'},400);
    return json(await separateAudio(user.id, String(assetId || ''), format));
  } catch (error) { return errorResponse(error); }
}
