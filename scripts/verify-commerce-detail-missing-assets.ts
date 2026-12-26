import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {detailVersionState} from '../src/commerce/shared/detail-render-versions';

async function main() {
  process.env.COMMERCE_DATA_DIR=await mkdtemp(join(tmpdir(),'commerce-detail-missing-'));
  process.env.SHARED_CONFIGURATION_ENABLED='0';
  const store=await import('../src/commerce/server/store');
  const detail=await import('../src/commerce/server/detail-sets');
  const {blankDetailRow}=await import('../src/commerce/server/detail-set-schema');
  const owner='owner',input='removed-input';
  store.put('assets',input,owner,{id:input,owner,name:'product',type:'image/png'});
  const session=detail.openDetailSet(owner,{
    contextId:'60331738-aa53-4524-b6b4-bbdbe712ac07',references:[{id:input,slot:'reference'}],
  });
  session.rows=[1,2].map(index=>blankDetailRow(index,session.references));
  session.analysisJobId='analysis';
  session.runIds=['old','current'];
  store.put('detail-sets',session.id,owner,session);
  for(const id of session.runIds){
    const rows=session.rows.map((row,i)=>{
      const jobId=id+'-'+i;
      const assetId=jobId+'-output';
      store.put('jobs',jobId,owner,{
        id:jobId,status:'succeeded',assetIds:[assetId],owner,model:{displayName:'测试',kind:'image'},
        input:{kind:'image',resolution:session.config.resolution,format:session.config.output_format},
      });
      if(id==='current')store.put('assets',assetId,owner,{id:assetId,owner,type:'image/png'});
      return {row,jobId,requestId:jobId};
    });
    store.put('detail-set-runs',id,owner,{id,owner,status:'completed',rows,sourceAnalysisJobId:'analysis'});
  }
  store.remove('assets',input,owner);
  store.put('assets','old-0-output','other',{id:'old-0-output',owner:'other',type:'image/png'});
  store.put('detail-favorites',session.id,owner,['old-0-output','current-0-output']);
  const before=JSON.stringify(session);
  const view=detail.publicDetailSet(session);
  assert.equal(view.assets[0].missing,true);
  assert.equal(view.assets[0].url,undefined);
  assert.deepEqual(view.favoriteAssets,['current-0-output']);
  assert.throws(()=>detail.favoriteDetailAsset(owner,session.id,'old-0-output',true),/不可用/);
  for(const [i,row] of session.rows.entries()){
    const versions=view.runs.map(run=>({...run.rows[i],runId:run.id,runStatus:run.status}));
    const old=detailVersionState(versions,row,session.config,'old');
    assert.equal(old.selected.job?.status,'succeeded');
    assert.equal(old.missingOutput,true);
    assert.equal(old.exportId,undefined);
    assert.equal(old.matchingRunId,'current');
    assert.equal(detailVersionState(versions,row,session.config).exportId,'current-'+i+'-output');
    assert.deepEqual(store.get<{assetIds:string[]}>('jobs','old-'+i,owner)?.assetIds,['old-'+i+'-output']);
  }
  store.put('pending-asset-deletions','current-0-output',owner,{pending:true});
  store.remove('assets','current-1-output',owner);
  const deleted=detail.publicDetailSet(session);
  assert.deepEqual(deleted.favoriteAssets,[]);
  assert(deleted.runs.every(run=>run.rows.every(row=>!row.job?.assetIds.length)));
  assert.equal(JSON.stringify(session),before);
  assert.equal(store.get('assets',input,owner),undefined);
  assert.equal(store.get('assets','old-0-output',owner),undefined);
  assert.deepEqual(store.get('detail-sets',session.id,owner),session);
  console.log('PASS deleted input, missing results, pending deletion, owner isolation, current render and immutable history');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
