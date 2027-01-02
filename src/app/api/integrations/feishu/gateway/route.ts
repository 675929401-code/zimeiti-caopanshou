import { NextRequest } from 'next/server';
import { dispatchBridge, bridgeReply, bridgeError, bridgeRequestBody } from '@/lib/server/feishu-bridge';
export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest) { try {
    return bridgeReply(await dispatchBridge((await bridgeRequestBody(request,2100000)).envelope));
}
catch (e) {
    return bridgeError(e);
} }
