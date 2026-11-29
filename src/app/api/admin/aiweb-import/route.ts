import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseClient } from '@/storage/database/supabase-client';
import { authorizeAdminCapability } from '@/lib/server/admin-governance-authority';
import { persistAvatar } from '@/lib/storage';
import { randomUUID } from 'crypto';
import { safeFetchJsonPost } from '@/lib/safe-fetch';
import { fetchAgentImportJson } from '@/lib/server/agent-import-network';
import { visibleAdminCategoryRows } from '@/lib/admin-agent-catalog-visibility';
import { invalidateBotsCache } from '@/lib/bots-cache';

// AIWeb preset field format → our PresetField format
function convertAIWebPreset(aiwebPreset: Array<{ type: string; title: string; placeholder?: string; options?: string[] }>) {
  if (!Array.isArray(aiwebPreset)) return [];
  return aiwebPreset
    .filter((f: { type?: string; title?: string }) => f.title) // 过滤掉空标题
    .map((field: { type: string; title: string; placeholder?: string; options?: string[] }, index: number) => ({
      id: randomUUID(),
      label: field.title || '',
      type: field.type === 'input' ? 'text' : (field.type === 'select' ? 'select' : (field.type === 'textarea' ? 'textarea' : 'text')),
      placeholder: field.placeholder || '',
      required: false,
      options: field.type === 'select' ? (field.options || []).filter((o: string) => o) : [],
      order: index + 1,
      contentPrefix: '',
      sendLabel: true,
      description: '',
    }));
}

// AIWeb model name → our model mapping (by model family, not specific version)
function mapModelFamily(aiwebModel: string): string {
  const m = (aiwebModel || '').trim().toLowerCase();
  if (m.includes('deepseek') || m.includes('dpc')) return 'deepseek';
  if (m.includes('claude')) return 'claude';
  if (m.includes('gpt') || m.includes('o1') || m.includes('o3') || m.includes('o4')) return 'gpt';
  if (m.includes('glm') || m.includes('chatglm')) return 'glm';
  if (m.includes('qwen') || m.includes('tongyi')) return 'qwen';
  if (m.includes('gemini')) return 'gemini';
  if (m.includes('llama')) return 'llama';
  if (m.includes('mistral')) return 'mistral';
  if (m.includes('yi')) return 'yi';
  // Keep original if no mapping found
  return aiwebModel || 'deepseek';
}

// AIWeb deductType → our cost_per_message mapping
function mapDeductToCost(deductType: number, deduct: number): number {
  // AIWeb: deductType 1=普通积分, 2=高级积分, 3=绘画积分
  // Simple mapping: 高级模型(2) costs more
  if (deductType === 2) return Math.max(deduct * 2, 10); // 高级模型翻倍，最低10
  return Math.max(deduct, 5); // 普通模型最低5
}

// POST - Import agents from AIWeb platform
export async function POST(request: NextRequest) {
  const agentAccess = await authorizeAdminCapability(request, 'agents.manage', {
    requireStepUp: true,
    operation: 'aiweb_agent_import',
  });
  if (!agentAccess.ok) return agentAccess.response;
  for (const permission of ['prompts.edit', 'models.manage'] as const) {
    const access = await authorizeAdminCapability(request, permission, { requireStepUp: true, operation: 'aiweb_agent_import' });
    if (!access.ok) return access.response;
  }

  try {
    const body = await request.json();
    const { aiwebUrl, aiwebUsername, aiwebPassword, targetCategory, importOptions } = body;

    if (typeof aiwebUrl !== 'string' || aiwebUrl.length > 512
      || typeof aiwebUsername !== 'string' || !aiwebUsername.trim() || aiwebUsername.length > 240
      || typeof aiwebPassword !== 'string' || !aiwebPassword || aiwebPassword.length > 1024) {
      return NextResponse.json({ error: '请提供有效的 AIWeb 平台地址、用户名和密码。' }, { status: 400 });
    }
    let baseUrl: string;
    try {
      const url = new URL(aiwebUrl.trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error();
      baseUrl = url.href.replace(/\/+$/, '');
    } catch {
      return NextResponse.json({ error: '请填写提供 HTTPS 的 AIWeb 平台地址。' }, { status: 400 });
    }

    const login = await safeFetchJsonPost<{ code?: number; data?: unknown }>(
      `${baseUrl}/api/auth/login`, JSON.stringify({ username: aiwebUsername.trim(), password: aiwebPassword }),
      { maxBytes: 128 * 1024, maxRequestBytes: 4096, timeoutMs: 10_000, signal: request.signal },
    );
    const token = login.json.data;
    if (login.json.code !== 200 || typeof token !== 'string' || !token) {
      return NextResponse.json({ error: 'AIWeb 登录失败，请核对用户名和密码。' }, { status: 400 });
    }

    const categoryPayload = await fetchAgentImportJson<{ data?: { rows?: unknown[] } | unknown[] }>(`${baseUrl}/api/app/queryAppCats`, token, request.signal);
    const categories = Array.isArray(categoryPayload.data) ? categoryPayload.data : categoryPayload.data?.rows || [];

    const allApps: Record<string, unknown>[] = [];
    const pageSize = 50;
    let complete = false;
    for (let page = 1; page <= 20; page++) {
      const payload = await fetchAgentImportJson<{ data?: { rows?: Record<string, unknown>[]; count?: number } | Record<string, unknown>[] }>(
        `${baseUrl}/api/app/queryApp?page=${page}&size=${pageSize}`, token, request.signal,
      );
      const data = payload.data;
      const rows = Array.isArray(data) ? data : data?.rows;
      if (!Array.isArray(rows) || rows.length > pageSize) throw new Error('AIWEB_LIST_INVALID');
      allApps.push(...rows);
      const count = Array.isArray(data) ? NaN : Number(data?.count);
      if ((Number.isSafeInteger(count) && allApps.length >= count) || (!Number.isSafeInteger(count) && rows.length < pageSize)) {
        complete = true;
        break;
      }
      if (!rows.length) break;
    }
    if (!complete) return NextResponse.json({ error: '远端列表未能完整读取，请缩小导入范围后重试。' }, { status: 502 });

    console.log(`[aiweb-import] Found ${allApps.length} apps in ${categories.length} categories`);

    // Step 4: Import apps to our database
    const client = getSupabaseClient();
    const results: { name: string; status: 'created' | 'skipped' | 'error'; error?: string }[] = [];
    const skipExisting = importOptions?.skipExisting !== false; // default true

    // Resolve target category
    const targetCategoryName = targetCategory || '文案/撰写';
    let { data: catData, error: categoryError } = await client.from('categories').select('id,name,visibility,is_active').eq('name', targetCategoryName).maybeSingle();
    if (categoryError) return NextResponse.json({ error: '目标分类暂时无法读取。' }, { status: 503 });
    if (!catData || visibleAdminCategoryRows([catData], false).length === 0) {
      const categoryAccess = await authorizeAdminCapability(request, 'internal_tools.manage', {
        requireStepUp: true,
        operation: 'aiweb_import_category_create',
      });
      if (!categoryAccess.ok) return categoryAccess.response;

    }

    if (!catData) {
      const catId = randomUUID();
      const { data: newCat } = await client.from('categories').insert({
        id: catId,
        name: targetCategoryName,
        icon: '✍️',
        sort_order: 300,
        is_active: true,
      }).select().single();
      catData = newCat;
    }
    const categoryId = catData?.id;

    if (!categoryId) {
      return NextResponse.json({ error: '无法创建或找到目标分类' }, { status: 500 });
    }

    for (const app of allApps) {
      try {
        const appName = (app.name as string) || '未命名';
        const appDes = (app.des as string) || '';
        const appStatus = (app.status as number) ?? 1;
        const appOrder = (app.order as number) || 0;
        const appCoverImg = (app.coverImg as string) || '';
        const appModel = (app.appModel as string) || (app.model as string) || '';
        const appPrompt = (app.prompt as string) || '';
        const appPreset = (app.preset as string) || '';
        const isGPTs = (app.isGPTs as number) || (app.isGpts as number) || 0;
        const gizmoID = (app.gizmoID as string) || (app.gizmoId as string) || '';
        const isFixedModel = (app.isFixedModel as number) || 0;
        const deductType = (app.deductType as number) || 1;
        const deduct = (app.deduct as number) || 1;
        const demoData = (app.demoData as string) || '';
        const isFlowith = (app.isFlowith as number) || 0;
        const deepThinkingType = (app.deepThinkingType as number) || 0;
        const maxRounds = (app.maxRounds as number) || 30;
        const maxTokens = (app.maxTokens as number) || (app.maxModelTokens as number) || 0;
        const maxReplyTokens = (app.max_tokens as number) || 16384;
        const isNetworkSearch = (app.isNetworkSearch as boolean) || false;
        const systemPrompt = (app.systemPrompt as string) || '';
        const systemPromptType = (app.systemPromptType as number) || 0;

        // Check if agent with same name already exists
        if (skipExisting) {
          const { data: existing } = await client.from('agents').select('id').eq('name', appName).is('deleted_at', null).maybeSingle();
          if (existing) {
            results.push({ name: appName, status: 'skipped', error: '已存在同名智能体' });
            continue;
          }
        }

        // Parse AIWeb preset JSON (prompt field contains template fields)
        let presetFields: unknown[] = [];
        if (appPrompt) {
          try {
            const parsed = JSON.parse(appPrompt);
            if (Array.isArray(parsed)) {
              presetFields = convertAIWebPreset(parsed);
            }
          } catch {
            // Not JSON - it's a plain text prompt, use as system_prompt supplement
          }
        }

        // Build system_prompt: combine preset text + system prompt
        let finalSystemPrompt = '';
        if (appPreset) {
          finalSystemPrompt += appPreset;
        }
        if (systemPrompt && systemPromptType === 1) {
          // systemPromptType 1 = append to preset
          finalSystemPrompt += (finalSystemPrompt ? '\n\n' : '') + systemPrompt;
        } else if (systemPrompt && !appPreset) {
          finalSystemPrompt = systemPrompt;
        }

        // Map model
        const mappedModel = isFixedModel && appModel ? appModel : mapModelFamily(appModel);

        // Determine source
        let source = 'llm';
        if (isGPTs === 1 || isFlowith === 1) {
          source = 'coze'; // Treat GPTs/Flowith as Coze-type
        }

        // Store avatar if it's an external URL
        let avatar = appCoverImg || '';
        if (avatar && (avatar.startsWith('http://') || avatar.startsWith('https://'))) {
          try {
            avatar = await persistAvatar(avatar, `aiweb-${appName}`);
          } catch {
            // Keep original URL as fallback
          }
        }

        const agentId = `agent-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        const { error } = await client.from('agents').insert({
          id: agentId,
          name: appName,
          description: appDes,
          avatar,
          category: targetCategoryName,
          source,
          bot_id: gizmoID || '',
          model: mappedModel,
          system_prompt: finalSystemPrompt,
          cost_per_message: mapDeductToCost(deductType, deduct),
          sort_order: appOrder,
          is_active: importOptions?.activate === true && appStatus === 1,
          preset_fields: presetFields,
          deep_thinking_type: deepThinkingType,
          max_context_rounds: maxRounds,
          max_context_tokens: maxTokens,
          max_reply_tokens: maxReplyTokens,
          enable_web_search: isNetworkSearch,
          timeout: 300,
          user_access: 'available',
          // Store original AIWeb model info for reference
          cover_url: demoData || null,
          // Token billing defaults (can be configured later per agent)
          token_billing_enabled: false,
          token_rounding_unit: 0,
        });

        if (error) {
          results.push({ name: appName, status: 'error', error: error.message });
        } else {
          results.push({ name: appName, status: 'created' });
        }
      } catch (err) {
        const name = (app as Record<string, unknown>).name as string || '未知';
        results.push({ name, status: 'error', error: String(err) });
      }
    }

    const created = results.filter(r => r.status === 'created').length;
    const skipped = results.filter(r => r.status === 'skipped').length;
    const errors = results.filter(r => r.status === 'error').length;
    if (created > 0) invalidateBotsCache();

    console.log(`[aiweb-import] Done: ${created} created, ${skipped} skipped, ${errors} errors`);

    return NextResponse.json({
      success: true,
      summary: { total: allApps.length, created, skipped, errors },
      categories: categories.flatMap(category => category && typeof category === 'object' && 'id' in category && 'name' in category ? [{ id: category.id, name: category.name }] : []),
      results,
    });
  } catch (err) {
    console.warn('[aiweb-import] request failed', { name: err instanceof Error ? err.name : 'unknown' });
    return NextResponse.json({ error: 'AIWeb 导入未完成。请核对 HTTPS 地址、远端服务及导入记录。' }, { status: 502 });
  }
}
