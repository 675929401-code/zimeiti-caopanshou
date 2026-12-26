import { buildCurrentChatStoryboardPromptDetail } from '../src/lib/chat-storyboard-prompt-draft';
import { parseStoryboardCanvasImport } from '../src/lib/storyboard-canvas-bridge';
import { buildChatVideoPromptTransfer } from '../src/lib/chat-video-prompt-transfer';
import { resolveAgentPromptPushTarget } from '../src/lib/storyboard-prompt-push-capability';

export async function main() {
  const origin = process.env.LOCAL_NAV_ORIGIN;
  if (origin !== 'http://127.0.0.1:5000' || !process.env.LOCAL_NAV_ADMIN_TOKEN) throw Error('Local admin read session required');
  const read = async (path: string) => {
    const r = await fetch(origin + path, {headers: {Authorization: 'Bearer ' + process.env.LOCAL_NAV_ADMIN_TOKEN}});
    if (!r.ok) throw Error('HTTP ' + r.status);
    return r.json();
  };
  const catalog = await read('/api/bots?shape=agents');
  const history = await read('/api/conversations/history');
  for (const agent of (catalog.agents || catalog.bots || []).filter((a: {name: string}) => /3D故事导演|爆梗分镜导演|[23]D文案影像架构师/u.test(a.name))) {
    const style = agent.output_style ?? agent.outputStyle;
    const target = resolveAgentPromptPushTarget(agent.id, style);
    const samples = [];
    for (const row of (history.conversations || []).filter((r: {agent_id: string}) => r.agent_id === agent.id).slice(0, 5)) {
      const data = await read('/api/conversations/history?id=' + encodeURIComponent(row.id));
      const messages = data.conversation.messages.map((m: {created_at:string}) => ({...m, timestamp: Date.parse(m.created_at)}));
      for (const m of messages.filter((v: {role:string}) => v.role === 'assistant').slice(-1)) {
        const detail = target === 'storyboard-workbench' && buildCurrentChatStoryboardPromptDetail(m, messages, agent.id, style);
        const plan = detail && parseStoryboardCanvasImport(detail, {assetVerification:'preview',allowQualityWarnings:true});
        const video = target === 'video' && buildChatVideoPromptTransfer(m.content, undefined, undefined, agent.id);
        samples.push({chars:m.content.length, numbered:(m.content.match(/(?:段落|分段)\s*\d+/gu)||[]).length, mode:plan && plan.executionMode, cards:(plan && plan.segments.length) || (video && video.items.length) || 0, assets:plan && plan.visualAssetPlan?.assets.length});
      }
    }
    console.log(JSON.stringify({id:agent.id,name:agent.name,target,samples}));
  }
}
