// Restrict discovery, keeping stored memberships, past conversations and role bindings intact.
const unrelatedTools = new Set(['site-design','sheet-analysis']);

export function showCommerceTool(id:string){
  return !unrelatedTools.has(id);
}

export function isCommerceRoleTarget(entry:{key:string;alternate?:boolean}){
  return !entry.alternate && (!entry.key.startsWith('agent.') || showCommerceTool(entry.key.slice(6)));
}
