import {requireIdentity,sameOrigin} from '../../../../commerce/server/auth';
import {json,errorResponse} from '../../../../commerce/server/http';
import {applyDirector,directorBillingView,directorHistory,recentDirectorTurns,stopDirectorTurn,directorPage,directorTurnPage,openDirector,prepareDirectorScene,quoteDirectorTurn,readDirector} from '../../../../commerce/server/director-conversation';
import {primePublishedCommerceConfiguration} from '../../../../commerce/server/configuration-platform';
import {DirectorConflict} from '../../../../commerce/server/director-turn-claim';
import {checkDirectorReceipt} from '../../../../commerce/server/jobs';
export const runtime='nodejs';export const dynamic='force-dynamic';export const maxDuration=300;
function failure(error:unknown){return error instanceof DirectorConflict?json({error:error.message,code:error.code},error.status):errorResponse(error);}
export async function GET(request:Request){try{const owner=requireIdentity(request).id,url=new URL(request.url);
  if(url.searchParams.has('recent'))return json(recentDirectorTurns(owner,Number(url.searchParams.get('offset')||0)));
  if(url.searchParams.has('history'))return json(directorHistory(owner,url.searchParams.get('skill')||'',url.searchParams.get('scene')||'',Number(url.searchParams.get('offset')||0),url.searchParams.get('workflow')||''));
  const conversation=readDirector(owner,url.searchParams.get('id')||'');
  const turn=url.searchParams.get('turn');
  const page=turn?directorTurnPage(conversation,turn):directorPage(conversation,url.searchParams.get('beforeMessageId'),Number(url.searchParams.get('limit')||20));
  return json({conversation:{...page,...directorBillingView(owner,conversation)}});}catch(error){return failure(error);}}
export async function POST(request:Request){try{sameOrigin(request);const owner=requireIdentity(request).id,body=await request.json();
  if(['open','prepare','quote'].includes(String(body.action))) await primePublishedCommerceConfiguration({required:false,verifyCurrent:true});
  if(body.action==='open'){
    const conversation=openDirector(owner,body.id,body.settings);
    return json({conversation:{...directorPage(conversation),...directorBillingView(owner,conversation)}});
  }
  if(body.action==='check'){
    const id=String(body.id||''),jobId=String(body.jobId||'');
    const before=readDirector(owner,id);
    if(jobId&&before.activeJobId===jobId)await checkDirectorReceipt(owner,id,jobId);
    const conversation=readDirector(owner,id);
    return json({conversation:{...directorPage(conversation),...directorBillingView(owner,conversation)}});
  }
  if(body.action==='prepare')return json({preparation:prepareDirectorScene(owner,body)});
  if(body.action==='quote')return json({quote:await quoteDirectorTurn(owner,body)},201);
  if(body.action==='turn')throw new DirectorConflict('请先查看并确认本轮编导费用','DIRECTOR_QUOTE_REQUIRED',409);
  if(body.action==='stop')return json(stopDirectorTurn(owner,String(body.id||''),String(body.jobId||'')));
  if(body.action==='apply')return json({application:applyDirector(owner,body)});
  throw new DirectorConflict('编导操作无效','DIRECTOR_ACTION_INVALID',400);
}catch(error){return failure(error);}}
