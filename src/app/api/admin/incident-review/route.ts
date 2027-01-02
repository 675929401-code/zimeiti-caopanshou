import type { NextRequest } from "next/server";
import { review, resolveIncident } from "@/lib/server/operating-review-service";
import { observedOperation } from "@/lib/server/observed-operation";

export async function POST(request: NextRequest) {
  return observedOperation(request,"admin.incidents",req=>review(req,"incidents"));
}

export async function PATCH(request: NextRequest) {
  return observedOperation(request,"admin.resolve",resolveIncident);
}
