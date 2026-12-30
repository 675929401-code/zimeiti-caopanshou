import assert from 'node:assert/strict';
export async function main(){
 const {LOCAL_NAV_ORIGIN:origin,R267_CUSTOMER_TOKEN:token,LOCAL_NAV_READONLY_CUSTOMER:person}=process.env;
 assert.equal(origin,'http://127.0.0.1:5000');assert.equal(JSON.parse(person).role,'student');assert.ok(token);
 const response=await fetch(origin+'/api/bots?shape=agents',{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(20000)});
 assert.equal(response.status,200);const data=await response.json();const list=data.agents||data.bots||data.data?.items;
 assert(Array.isArray(list));const ids=["agent-1787079707230-h0sdiq","agent-1787158020109-cj3wnh","agent-1787163731976-5xntwm","agent-1787160182534-uk29g4","agent-bip-script-2","agent-1780923067268-063x5v","agent-1787160183236-5fi3w8","agent-1787160184111-bj5hi3"];
 const summary=ids.map(id=>{const row=list.find(r=>r.id===id);return !row?'absent':row.is_active===false?'inactive':row.user_access||'available'});
 assert(!list.some(x=>x.system_prompt||x.coze_coding_api_token));
 console.log(JSON.stringify({role:'student',order:'position,home,compare,plan,draft,publish,replies,review',catalog:summary}));
}
