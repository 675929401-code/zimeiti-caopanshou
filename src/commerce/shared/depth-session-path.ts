// The API sends jobs newest first. Never select a result from the previous workspace.
export function depthInitialSelection(session:{
  activeJobId?:string;activeJob?:{id:string};jobs:readonly {id:string}[];
},hasDraft:boolean) {
  const active=session.activeJobId;
  if(active&&(session.activeJob?.id===active||session.jobs.some(job=>job.id===active)))return active;
  return hasDraft?'editing':session.jobs[0]?.id||'editing';
}

// Keep only the server-owned workspace id in the address. Never persist draft
// text, reference ids or a quote in browser storage.
export function depthSessionPath(current:string,id:string,elements:boolean,method?:'shots'|'original') {
  if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))return;
  const url=new URL(current);
  if(!/^\/(?:commerce\/)?toolbox\/depth-video-clone\/?$/.test(url.pathname))return;
  if((url.searchParams.get('mode')||'depth')!==(elements?'elements':method||'depth'))return;
  const before=url.pathname+url.search+url.hash;
  url.searchParams.set('session',id);
  url.searchParams.delete('choose');
  url.searchParams.delete('pickSource');
  const after=url.pathname+url.search+url.hash;
  return after===before?undefined:after;
}
