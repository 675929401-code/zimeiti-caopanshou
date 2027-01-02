import { NextRequest } from 'next/server';
import { downloadExport, bridgeError } from '@/lib/server/feishu-bridge';
export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest, context: {
    params: Promise<{
        id: string;
    }>;
}) { try {
    return await downloadExport(request, (await context.params).id);
}
catch (e) {
    return bridgeError(e);
} }
