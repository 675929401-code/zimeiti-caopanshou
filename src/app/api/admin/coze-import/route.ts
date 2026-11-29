import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseClient } from '@/storage/database/supabase-client';
import { authorizeAdminCapability } from '@/lib/server/admin-governance-authority';
import { persistAvatar } from '@/lib/storage';
import { randomUUID } from 'crypto';
import { fetchAgentImportJson } from '@/lib/server/agent-import-network';
import { visibleAdminCategoryRows } from '@/lib/admin-agent-catalog-visibility';
import { invalidateBotsCache } from '@/lib/bots-cache';

type CozeBot = Record<string, unknown>;
type CozeBotList = { data?: CozeBot[] | { items?: CozeBot[] } };
const workspacePattern = /^[A-Za-z0-9_-]{1,128}$/u;

/**
 * POST /api/admin/coze-import
 * 
 * 从指定的 Coze 工作空间导入智能体为 LLM 类型
 * 
 * 流程：
 * 1. 使用 Coze API Token + 目标 workspace_id 列出该工作空间的所有 Bot
 * 2. 按名称筛选用户指定的 Bot
 * 3. 获取每个 Bot 的详情（含 system_prompt / prompt_info）
 * 4. 创建为 source=llm 的智能体（使用平台的 LLM API 调用，而非 Coze 代理）
 * 
 * Body: {
 *   workspace_id: string,        // 目标 Coze 工作空间 ID
 *   bot_names?: string[],        // 指定导入的 Bot 名称（不传则导入全部）
 *   category?: string,           // 目标分类名称
 *   model?: string,              // 默认模型名称
 *   cost_per_message?: number,   // 默认每次消息积分消耗
 *   is_active?: boolean,         // 是否启用
 * }
 */
export async function POST(request: NextRequest) {
  const agentAccess = await authorizeAdminCapability(request, 'agents.manage', {
    requireStepUp: true,
    operation: 'coze_agent_import',
  });
  if (!agentAccess.ok) return agentAccess.response;
  for (const permission of ['prompts.edit', 'models.manage'] as const) {
    const access = await authorizeAdminCapability(request, permission, { requireStepUp: true, operation: 'coze_agent_import' });
    if (!access.ok) return access.response;
  }

  try {
    const body = await request.json();
    const { workspace_id, bot_names, bot_ids, category, model, cost_per_message, is_active } = body;

    if (typeof workspace_id !== 'string' || !workspacePattern.test(workspace_id)
      || (bot_ids !== undefined && (!Array.isArray(bot_ids) || bot_ids.length > 100 || bot_ids.some(id => typeof id !== 'string' || !workspacePattern.test(id))))
      || (bot_names !== undefined && (!Array.isArray(bot_names) || bot_names.length > 100 || bot_names.some(name => typeof name !== 'string' || !name.trim() || name.length > 240)))) {
      return NextResponse.json({ error: '请核对工作空间 ID 和要导入的智能体。' }, { status: 400 });
    }

    // 读取 Coze API 配置（从数据库或环境变量）
    const supabase = getSupabaseClient();
    let apiBase = process.env.COZE_API_BASE_URL || 'https://api.coze.cn';
    let apiToken = process.env.COZE_WORKLOAD_API_TOKEN || '';

    try {
      const { data: settings } = await supabase
        .from('platform_settings')
        .select('setting_key, setting_value')
        .in('setting_key', ['coze_api_base_url', 'coze_api_token']);

      if (settings && settings.length > 0) {
        for (const row of settings) {
          if (row.setting_key === 'coze_api_base_url' && row.setting_value) apiBase = row.setting_value;
          if (row.setting_key === 'coze_api_token' && row.setting_value) apiToken = row.setting_value;
        }
      }
    } catch {
      // use env vars
    }

    if (!apiToken) {
      return NextResponse.json({ error: '请先在平台连接中配置 Coze API Token' }, { status: 400 });
    }

    // Step 1: 列出目标工作空间的所有 Bot
    console.log(`[coze-import] Listing bots from workspace ${workspace_id}...`);
    const listUrl = `${apiBase.replace(/\/+$/, '')}/v1/bots?page_num=1&page_size=100&workspace_id=${encodeURIComponent(workspace_id)}`;
    const listData = await fetchAgentImportJson<CozeBotList>(listUrl, apiToken, request.signal);
    const botList = Array.isArray(listData.data) ? listData.data : listData.data?.items || [];
    if (!Array.isArray(botList)) throw new Error('COZE_LIST_INVALID');

    if (botList.length === 0) {
      return NextResponse.json({ error: '该工作空间中没有找到智能体' }, { status: 404 });
    }

    console.log(`[coze-import] Found ${botList.length} bots in workspace`);

    // Step 2: 按名称筛选
    const targetIds = new Set<string>(bot_ids ?? []);
    const targetNames = new Set<string>((bot_names ?? []).map((name: string) => name.trim()));
    const filteredBots = botList.filter(bot => targetIds.size > 0
      ? targetIds.has(String(bot.bot_id || ''))
      : targetNames.size === 0 || targetNames.has(String(bot.bot_name || '').trim()));
    if (filteredBots.length === 0 || (targetIds.size > 0 && filteredBots.length !== targetIds.size)
      || (targetIds.size === 0 && targetNames.size > 0 && new Set(filteredBots.map(bot => String(bot.bot_name || '').trim())).size !== targetNames.size)) {
      return NextResponse.json({ error: '部分智能体不在当前工作空间，请重新预览并选择。' }, { status: 400 });
    }

    // Step 3: 获取或创建目标分类
    const targetCategoryName = category || '视频生成';
    let { data: catData, error: categoryError } = await supabase.from('categories').select('id,name,visibility,is_active').eq('name', targetCategoryName).maybeSingle();
    if (categoryError) return NextResponse.json({ error: '目标分类暂时无法读取。' }, { status: 503 });
    if (!catData || visibleAdminCategoryRows([catData], false).length === 0) {
      const categoryAccess = await authorizeAdminCapability(request, 'internal_tools.manage', {
        requireStepUp: true,
        operation: 'coze_import_category_create',
      });
      if (!categoryAccess.ok) return categoryAccess.response;
    }
    if (!catData) {
      const catId = randomUUID();
      const { data: newCat } = await supabase.from('categories').insert({
        id: catId,
        name: targetCategoryName,
        icon: '🎬',
        sort_order: 200,
        is_active: true,
      }).select().single();
      catData = newCat;
    }
    if (!catData) return NextResponse.json({ error: '目标分类未保存，导入尚未开始。' }, { status: 503 });

    // Step 4: 获取已有的 bot_id 列表用于去重
    const { data: existingAgents, error: existingError } = await supabase
      .from('agents').select('id,bot_id,name,sort_order').is('deleted_at', null);
    if (existingError) return NextResponse.json({ error: '现有智能体暂时无法核对，导入尚未开始。' }, { status: 503 });
    
    const existingBotIds = new Set<string>();
    const existingNames = new Set<string>();
    (existingAgents || []).forEach((a: Record<string, unknown>) => {
      if (a.bot_id) existingBotIds.add(a.bot_id as string);
      if (a.name) existingNames.add(a.name as string);
    });

    // Step 5: 逐个获取详情并导入
    const defaultModel = model || 'deepseek-v4-flash';
    const defaultCost = cost_per_message ?? 10;
    if (typeof defaultCost !== 'number' || !Number.isFinite(defaultCost) || defaultCost < 0) {
      return NextResponse.json({ error: '每次对话积分必须为非负金额。' }, { status: 400 });
    }
    const defaultActive = is_active === true;

    const results: Array<{ name: string; status: 'created' | 'skipped' | 'error'; error?: string }> = [];
    let sortOrder = (existingAgents || []).length > 0 
      ? Math.max(...(existingAgents || []).map((a: Record<string, unknown>) => (a as { sort_order?: number }).sort_order || 0)) + 10
      : 10;

    for (const bot of filteredBots) {
      const botId = bot.bot_id as string;
      const botName = (bot.bot_name as string) || '';

      try {
        // 检查是否已存在
        if (existingBotIds.has(botId)) {
          results.push({ name: botName, status: 'skipped', error: 'bot_id 已存在' });
          continue;
        }
        if (existingNames.has(botName)) {
          results.push({ name: botName, status: 'skipped', error: '同名智能体已存在' });
          continue;
        }

        // 获取 Bot 详情（含 prompt_info）
        console.log(`[coze-import] Fetching detail for bot: ${botName} (${botId})`);
        if (!workspacePattern.test(botId)) throw new Error('COZE_BOT_ID_INVALID');
        const detailUrl = `${apiBase.replace(/\/+$/, '')}/v1/bots/${encodeURIComponent(botId)}`;
        const detail = await fetchAgentImportJson<{ data?: CozeBot } & CozeBot>(detailUrl, apiToken, request.signal);
        const botDetail = detail.data ?? detail;

        // 提取字段
        const name = ((botDetail.bot_name as string) || botName || '').trim();
        const description = ((botDetail.description as string) || (bot.description as string) || '').trim();
        const iconUrl = (botDetail.icon_url as string) || (bot.icon_url as string) || '';

        // 提取 system_prompt — Coze API 返回在 prompt_info 字段
        let systemPrompt = '';
        const promptInfo = botDetail.prompt_info;
        if (typeof promptInfo === 'string') {
          systemPrompt = promptInfo;
        } else if (promptInfo && typeof promptInfo === 'object') {
          systemPrompt = (promptInfo as Record<string, unknown>).prompt as string || '';
        }

        // 持久化头像
        let avatar = iconUrl;
        if (avatar && (avatar.startsWith('http://') || avatar.startsWith('https://'))) {
          try {
            avatar = await persistAvatar(avatar, `coze-import-${botId}`);
          } catch {
            // Keep original URL
          }
        }

        // 创建为 LLM 类型的智能体
        const agentId = `agent-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const { error } = await supabase.from('agents').insert({
          id: agentId,
          name,
          description,
          avatar,
          category: targetCategoryName,
          source: 'llm',            // 关键：创建为 LLM 类型
          bot_id: botId,             // 保留原始 bot_id 用于关联
          model: defaultModel,
          system_prompt: systemPrompt,
          cost_per_message: defaultCost,
          sort_order: sortOrder,
          is_active: defaultActive,
          preset_fields: [],
          deep_thinking_type: 0,
          max_context_rounds: 30,
          max_context_tokens: 0,
          max_reply_tokens: 16384,
          enable_web_search: false,
          timeout: 300,
          user_access: 'available',
          token_billing_enabled: false,
          token_rounding_unit: 0,
          frequency_limit: 50,
          image_parsing: 'none',
          file_parsing: 'none',
        });

        if (error) {
          results.push({ name, status: 'error', error: error.message });
        } else {
          existingBotIds.add(botId);
          existingNames.add(name);
          sortOrder += 10;
          results.push({ name, status: 'created' });
        }

        // 避免 API 限流
        await new Promise(resolve => setTimeout(resolve, 300));

      } catch (err) {
        const errMsg = err instanceof Error ? err.message : '未知错误';
        results.push({ name: botName || botId, status: 'error', error: errMsg });
      }
    }

    const created = results.filter(r => r.status === 'created').length;
    const skipped = results.filter(r => r.status === 'skipped').length;
    const errors = results.filter(r => r.status === 'error').length;
    if (created > 0) invalidateBotsCache();

    console.log(`[coze-import] Done: created=${created}, skipped=${skipped}, errors=${errors}`);

    return NextResponse.json({
      success: true,
      summary: { total: filteredBots.length, created, skipped, errors },
      results,
    });

  } catch (err) {
    console.warn('[coze-import] request failed', { name: err instanceof Error ? err.name : 'unknown' });
    return NextResponse.json({ error: '导入未完成，请核对工作空间和平台连接后重新读取。' }, { status: 502 });
  }
}

/**
 * GET /api/admin/coze-import?workspace_id=xxx
 * 
 * 列出指定 Coze 工作空间的所有 Bot（预览模式，不导入）
 */
export async function GET(request: NextRequest) {
  const agentAccess = await authorizeAdminCapability(request, 'agents.manage', {
    requireStepUp: true,
    operation: 'coze_agent_import_preview',
  });
  if (!agentAccess.ok) return agentAccess.response;

  try {
    const { searchParams } = new URL(request.url);
    const workspaceId = searchParams.get('workspace_id');

    if (!workspaceId || !workspacePattern.test(workspaceId)) {
      return NextResponse.json({ error: '请提供 workspace_id 参数' }, { status: 400 });
    }

    // 读取 Coze API 配置
    const supabase = getSupabaseClient();
    let apiBase = process.env.COZE_API_BASE_URL || 'https://api.coze.cn';
    let apiToken = process.env.COZE_WORKLOAD_API_TOKEN || '';

    try {
      const { data: settings } = await supabase
        .from('platform_settings')
        .select('setting_key, setting_value')
        .in('setting_key', ['coze_api_base_url', 'coze_api_token']);

      if (settings && settings.length > 0) {
        for (const row of settings) {
          if (row.setting_key === 'coze_api_base_url' && row.setting_value) apiBase = row.setting_value;
          if (row.setting_key === 'coze_api_token' && row.setting_value) apiToken = row.setting_value;
        }
      }
    } catch {
      // use env vars
    }

    if (!apiToken) {
      return NextResponse.json({ error: '请先在平台连接中配置 Coze API Token' }, { status: 400 });
    }

    // 列出 Bot
    const listUrl = `${apiBase.replace(/\/+$/, '')}/v1/bots?page_num=1&page_size=100&workspace_id=${encodeURIComponent(workspaceId)}`;
    const listData = await fetchAgentImportJson<CozeBotList>(listUrl, apiToken, request.signal);
    const botList = Array.isArray(listData.data) ? listData.data : listData.data?.items || [];
    if (!Array.isArray(botList)) throw new Error('COZE_LIST_INVALID');

    // 获取本地已有 bot_id 用于标记
    const { data: existingAgents } = await supabase
      .from('agents')
      .select('bot_id, name')
      .is('deleted_at', null);
    const existingBotIds = new Set<string>();
    (existingAgents || []).forEach((a: Record<string, unknown>) => {
      if (a.bot_id) existingBotIds.add(a.bot_id as string);
    });

    const bots = botList.map((bot) => ({
      bot_id: bot.bot_id as string,
      bot_name: (bot.bot_name as string) || '',
      description: (bot.description as string) || '',
      icon_url: (bot.icon_url as string) || '',
      already_imported: existingBotIds.has(bot.bot_id as string),
    }));

    return NextResponse.json({
      success: true,
      workspace_id: workspaceId,
      total: bots.length,
      bots,
    });

  } catch (err) {
    console.warn('[coze-import] preview failed', { name: err instanceof Error ? err.name : 'unknown' });
    return NextResponse.json({ error: '无法读取工作空间，请核对 ID 和平台连接。' }, { status: 502 });
  }
}
