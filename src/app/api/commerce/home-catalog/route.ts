import { NextResponse } from 'next/server';
import { primePublishedCommerceConfiguration } from '@/commerce/server/configuration-platform';
import { primePublishedHomeCatalog } from '@/commerce/server/home-catalog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [home,configuration]=await Promise.all([primePublishedHomeCatalog(),primePublishedCommerceConfiguration({required:false})]);
    // Keep the home editor's labels, sort order and disabled entries. Only published
    // member cards can supply an uploaded avatar to an existing image tool.
    const avatars=new Map((configuration?.cards||[]).filter(c=>c.executorType==='image_skill'&&
      c.status==='published'&&c.display.visibility==='members'&&c.display.icon?.startsWith('/api/commerce/shared-media/'))
      .map(c=>[c.stableKey,c.display.icon]));
    const catalog={...home,imageSkills:home.imageSkills.map(skill=>{
      const cardIcon=avatars.get('image.'+skill.id);
      return cardIcon?{...skill,cardIcon}:skill;
    })};
    return NextResponse.json({ ok: true, catalog }, { headers: { 'Cache-Control': 'public, max-age=15' } });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : '读取失败' }, { status: 503 });
  }
}
