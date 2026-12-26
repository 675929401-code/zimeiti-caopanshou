// A new draft may reuse the check definitions, never the previous verdict.
export function recommendedCardChecks(executor:unknown) {
  const kinds=[
    ['minimum','最少输入'],['standard','常规创作'],['maximum','素材与字段上限'],
    ['invalid','拒绝无效输入'],...(executor==='director'?[['revision','局部改稿']]:[])
  ];
  return kinds.map(([kind,name])=>({id:'check-'+kind,kind,name}));
}
export function cleanCardChecks(checks:unknown) {
  if(!Array.isArray(checks))throw Error('检查项需要使用列表格式');
  return checks.map(value=>{
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error('检查项格式无效');
    const {id,kind,name,input}=value;
    return {id,kind,name,...(input===undefined?{}:{input})};
  });
}

type Row=Record<string,unknown>;
export function retainDraftSettings(raw:Row,source:Row){
  const before=(source.display||{}) as Row;
  const fields=(raw.display||{}) as Row;
  if(raw.executorType!==source.executor_type)throw Error('请使用相同的执行器。更换创作类型请从卡片中心新建。');
  return {...raw,display:{...before,name:fields.name,description:fields.description,category:fields.category,icon:fields.icon},
    knowledgeDocumentIds:source.knowledge_document_ids,modelPolicy:source.model_policy,videoDefaults:source.video_defaults,
    testCases:cleanCardChecks(raw.testCases)};
}
