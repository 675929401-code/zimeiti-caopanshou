import { NextRequest } from "next/server";
import { z } from "zod";
import { authorizeCurrentApiUser } from "@/lib/current-api-user";
import { readCoverRequestJson } from "@/lib/server/cover-request-body";
import { prepareCoverReviewOperation } from "@/lib/server/cover-review-operations";
import { parseCoverPrepareInput } from "@/lib/cover-workbench-contract";
import { buildCoverPreparation } from "@/lib/server/cover-prepare-service";
import { projectCoverEstimate } from "@/lib/server/cover-review-projection";
import { coverReviewFailure, coverReviewJson } from "@/lib/server/cover-review-http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({ materials: z.unknown(), quoteOnly: z.literal(true).optional() }).strict();
export async function POST(request: NextRequest) {
  const auth = await authorizeCurrentApiUser(request); if (!auth.ok) return auth.response;
  try { const body = schema.parse(await readCoverRequestJson(request, 100_000));
    // Typing checks the same pricing and reuse rules, without persisting an
    // operation, reserving funds or dispatching a model.
    if (body.quoteOnly) {
      const snapshot = await buildCoverPreparation(request.url, auth.user.userId, parseCoverPrepareInput(body.materials), { workflowVersion: 3 });
      return coverReviewJson({ quote: projectCoverEstimate(snapshot.quote) });
    }
    return coverReviewJson(await prepareCoverReviewOperation(request, auth.user.userId, body.materials));
  } catch (error) { return coverReviewFailure(error); }
}
