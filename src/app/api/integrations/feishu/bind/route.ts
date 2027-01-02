import { NextRequest } from 'next/server';
import { bindAccount, bridgeReply, bridgeError, websiteActor, previewBinding, bridgeRequestBody } from '@/lib/server/feishu-bridge';
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) { try {
    const actor = await websiteActor(request);
    const db = getSupabaseAdminClient();
    const { data, error } = await db.from('feishu_account_bindings').select('id,expires_at,revoked_at,updated_at').eq('user_id', actor.userId);
    if (error)
        throw Error('BRIDGE_UNAVAILABLE');
    const { data: jobs, error: je } = await db.from('feishu_export_jobs').select('id,dataset,state,row_count,expires_at,criteria').eq('user_id', actor.userId).order('created_at', { ascending: false }).limit(30);
    if (je)
        throw Error('BRIDGE_UNAVAILABLE');
    return bridgeReply({ ok: true, bindings: data, jobs });
}
catch (e) {
    return bridgeError(e);
} }
export async function POST(request: NextRequest) { try {
    await websiteActor(request);
    const body = await bridgeRequestBody(request, 6000);
    return bridgeReply(body.preview === true ? await previewBinding(request,body.challenge) : await bindAccount(request, body.challenge));
}
catch (e) {
    return bridgeError(e);
} }
export async function DELETE(request: NextRequest) { try {
    const actor = await websiteActor(request);
    const { error } = await getSupabaseAdminClient().from('feishu_account_bindings').update({ revoked_at: new Date().toISOString(), step_up_hash: null }).eq('user_id', actor.userId);
    if (error)
        throw Error('BRIDGE_UNAVAILABLE');
    return bridgeReply({ ok: true });
}
catch (e) {
    return bridgeError(e);
} }
