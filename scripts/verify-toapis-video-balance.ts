import assert from 'node:assert/strict';
import {toApisVideoBalanceInsufficient as blocked,toApisVideoFundingStatus as status} from '../src/lib/toapis-video-balance';
import {TOAPIS_VIDEO_ENDPOINT} from '../src/lib/toapis-video-contract';

const cfg={protocol_type:'toapis_video',api_endpoint:TOAPIS_VIDEO_ENDPOINT,api_key:'fixture',
  api_protocol_config:{price_cny_per_usd:7}};
const limit=(remain_balance:number)=>({success:true,unlimited_quota:false,remain_balance});
const unlimited={...limit(-1),unlimited_quota:true};
const original=globalThis.fetch;
async function main(){
  let account:unknown=limit(0.02214),token:unknown=unlimited,calls=0;
  globalThis.fetch=async(url,init)=>{
    calls++;
    const address=String(url);
    assert.ok(['https://toapis.com/v1/balance','https://toapis.com/v1/user/balance'].includes(address));
    assert.equal(init?.redirect,'error');
    assert.equal(init?.method,'GET');
    const data=address.endsWith('/user/balance')?account:token;
    if(data instanceof Error)throw data;
    return Response.json(data);
  };
  try {
    for(const channel of [{...cfg,protocol_type:'other'},{...cfg,api_endpoint:cfg.api_endpoint+'/other'},
      {...cfg,api_endpoint:'https://other.invalid'}, {...cfg,api_protocol_config:{}},{...cfg,api_key:''}]){
      assert.equal(await blocked(channel,1),false);
    }
    for(const cost of [0,NaN,null,-1])assert.equal(await blocked(cfg,cost),false);
    assert.equal(calls,0);
    assert.deepEqual(await Promise.all([blocked(cfg,7.203),blocked(cfg,0.01)]),[true,false]);
    assert.equal(calls,2);
    account=limit(2);
    assert.equal(await blocked(cfg,7.203),false);
    assert.equal(calls,4);
    token=limit(1);
    assert.equal(await blocked(cfg,7),false);
    assert.equal(await blocked(cfg,7.203),true);
    account=unlimited;
    assert.equal(await blocked(cfg,7.203),true);
    token=unlimited;
    assert.equal(await blocked(cfg,7.203),false);
    account=new Error('timeout');
    token={...limit(0),success:false};
    assert.equal(await blocked(cfg,7.203),false);
    token=limit(0);
    assert.equal(await blocked(cfg,7.203),true);
    assert.equal(await status(cfg,7.203),'insufficient');
    token=unlimited;assert.equal(await status(cfg,7.203),'unknown');
    account=limit(2);assert.equal(await status(cfg,7.203),'sufficient');
    account=unlimited;assert.equal(await status(cfg,7.203),'sufficient');
    token=new Error('timeout');assert.equal(await status(cfg,7.203),'unknown');
    console.log('PASS ToAPIs user balance, key limit, currency, concurrent checks, recovery and outage');
  } finally {globalThis.fetch=original;}
}
main().catch(err=>{console.error(err);process.exitCode=1;});
