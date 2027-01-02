import type { NextRequest } from "next/server";
import { review } from "@/lib/server/operating-review-service";
import { observedOperation } from "@/lib/server/observed-operation";

export async function POST(request: NextRequest) {
  return observedOperation(request,"admin.dashboard",req=>review(req,"dashboard"));
}
