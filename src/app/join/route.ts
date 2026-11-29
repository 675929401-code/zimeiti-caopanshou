import { NextRequest, NextResponse } from "next/server";
import { registrationSource } from "@/lib/server/white-label-registration";

export function GET(request:NextRequest) {
  const ticket=request.nextUrl.searchParams.get("wl");
  if (!ticket || !registrationSource(ticket)) return new NextResponse("注册入口已过期，请返回品牌站重新进入。",{status:400,headers:{"Cache-Control":"no-store"}});
  const code=request.nextUrl.searchParams.get("invite") || "";
  const invite=/^[A-Z0-9]{8}$/.test(code)?"&invite="+code:"";
  const response=new NextResponse(null,{status:303,headers:{Location:"/register?wl="+encodeURIComponent(ticket)+invite,"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}});
  response.cookies.set("wl_acquisition",ticket,{httpOnly:true,sameSite:"lax",secure:request.nextUrl.protocol==="https:",maxAge:1800,path:"/api/auth/register"});
  return response;
}
