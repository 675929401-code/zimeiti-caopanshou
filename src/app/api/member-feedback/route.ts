import type { NextRequest } from "next/server";
import { memberFeedback } from "@/lib/server/member-feedback";

export function GET(request: NextRequest) { return memberFeedback(request, false); }
export function POST(request: NextRequest) { return memberFeedback(request, false); }
