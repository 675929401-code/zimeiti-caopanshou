import Link from 'next/link';
import {headers} from "next/headers";
import {redirect} from "next/navigation";
import {authorizeToken,getTokenFromHeaders} from "@/lib/auth";
import {operatorSites} from "@/lib/server/white-label-program";
import PartnerWorkspace from "./workspace";
export const dynamic="force-dynamic";
export default async function PartnerPage(){
  const token=getTokenFromHeaders(await headers());
  if(!token)redirect("/login?redirect=%2Fpartner");
  const auth=await authorizeToken(token);
  if(!auth.ok)redirect("/login?redirect=%2Fpartner");
  const sites=auth.actor.role==="student"?await operatorSites(auth.actor.userId):[];
  if(!sites.length)return <main className="wlc-denied"><h1>当前账号没有代理工作台权限</h1><Link href="/">返回会员工作台</Link></main>;
  return <PartnerWorkspace rows={sites}/>;
}
