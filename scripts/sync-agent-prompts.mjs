#!/usr/bin/env node
// Compatibility entrypoint. Old launchers must never send a direct PATCH or overwrite a draft.
import { readFormalLocal, PRODUCTION_ORIGIN } from './agent-catalog-release-readers.mjs';
import { withCatalogOwner, readCatalogProductionVersion } from './agent-catalog-release-owner.mjs';
import { readProductionIndex } from './agent-catalog-release-gate.mjs';
import { bytesHash } from './agent-catalog-release-core.mjs';

async function compare(args) {
  if(args.some(a => a === '--apply' || a.startsWith('--apply='))) {
    throw Error('LEGACY_WRITE_DISABLED: node scripts/agent-prompt-sync-cli.mjs plan --id <stable-id>');
  }
  if(!args.length || !args.every(a => /^--(?:mode=(?:pull|push|auto)|agent=[a-zA-Z0-9_-]{2,160}|dry-run)$/u.test(a))) {
    throw Error('READ_ONLY_USAGE: node scripts/sync-agent-prompts.mjs --dry-run [--agent=<stable-id>]');
  }
  const id=args.find(a=>a.startsWith('--agent='))?.slice(8);
  const local=await readFormalLocal();
  const authority={origin:PRODUCTION_ORIGIN,profileId:'formal-production-owner-v1',version:await readCatalogProductionVersion()};
  return withCatalogOwner({mode:'read',scopeIds:[],authority},async request=>{
    const {index}=await readProductionIndex({request,authority});
    const l=new Map(local.cards.map(c=>[c.id,c])),r=new Map(index.entries.map(c=>[c.id,c]));
    const rows=[];
    for(const key of new Set([...l.keys(), ...r.keys()])){
      if(id&&key!==id)continue;
      const a=l.get(key),b=r.get(key);
      rows.push({id:key,status:!a?'production-only':!b?'local-only':a.deleted!==b.deleted?'lifecycle-review':
        a.deleted?'retired':bytesHash(a.fields.system_prompt??'')!==b.promptHash?'prompt-review':
        a.sourceHash!==b.sourceHash?'configuration-review':'same'});
    }
    if(!rows.length)throw Error('AGENT_NOT_FOUND');
    return {readOnly:true,writes:0,rows};
  });
}
compare(process.argv.slice(2)).then(result=>console.log(JSON.stringify(result))).catch(e=>{
  console.error(/^(?:LEGACY_WRITE_DISABLED|READ_ONLY_USAGE):/.test(e.message)?e.message:'CATALOG_READ_FAILED');
  process.exitCode=1;
});
