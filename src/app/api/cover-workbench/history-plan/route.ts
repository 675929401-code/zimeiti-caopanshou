import { NextRequest } from "next/server";
import { z } from "zod";
import { authorizeCurrentApiUser } from "@/lib/current-api-user";
import { readCoverHistoryPlan } from "@/lib/server/cover-history-plan";
import { coverReviewFailure, coverReviewJson } from "@/lib/server/cover-review-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({ assetId: z.string().uuid(), historyRecordId: z.string().uuid() }).strict();

export async function GET(request: NextRequest) {
  const auth = await authorizeCurrentApiUser(request);
  if (!auth.ok) return auth.response;
  try {
    const { assetId, historyRecordId } = schema.parse(Object.fromEntries(request.nextUrl.searchParams));
    const plan = await readCoverHistoryPlan(auth.user.userId, assetId, historyRecordId);
    return coverReviewJson({ plan });
  } catch (error) { return coverReviewFailure(error); }
}
