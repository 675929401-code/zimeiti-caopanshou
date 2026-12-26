"use client";

import { useState, useRef } from "react";
import { inputCls, labelCls, cardCls, btnPrimary } from "./admin-panel-shared";

// ============ Coze 工作空间导入 Tab ============
export default function CozeImportTab({ token, categories, onImportComplete }: { token: string | null; categories: string[]; onImportComplete: () => void }) {
  const operationInFlight = useRef(false);
  const [workspaceId, setWorkspaceId] = useState("");
  const [botNames, setBotNames] = useState("");
  const [targetCategory, setTargetCategory] = useState("");
  const [defaultModel, setDefaultModel] = useState("deepseek-v4-flash");
  const [defaultCost, setDefaultCost] = useState(10);
  const [previewBots, setPreviewBots] = useState<Array<{ bot_id: string; bot_name: string; description: string; icon_url: string; already_imported: boolean; selected?: boolean }>>([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    success: boolean;
    summary: { total: number; created: number; skipped: number; errors: number };
    results: Array<{ name: string; status: string; error?: string }>;
  } | null>(null);
  const [error, setError] = useState("");

  // 预览工作空间中的智能体列表
  const handlePreview = async () => {
    if (operationInFlight.current) return;
    if (!workspaceId.trim()) {
      setError("请输入 Coze 工作空间 ID");
      return;
    }
    operationInFlight.current = true;
    setPreviewLoading(true);
    setError("");
    setImportResult(null);
    setPreviewBots([]);
    try {
      const resp = await fetch(`/api/admin/coze-import?workspace_id=${encodeURIComponent(workspaceId.trim())}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await resp.json();
      if (!resp.ok || data.error) {
        setError(data.error || "获取列表失败");
      } else {
        setPreviewBots((data.bots || []).map((b: { bot_id: string; bot_name: string; description: string; icon_url: string; already_imported: boolean }) => ({
          ...b,
          selected: !b.already_imported, // 默认选中未导入的
        })));
        if (data.bots?.length === 0) {
          setError("该工作空间中没有找到智能体");
        }
      }
    } catch (err) {
      setError(`请求失败: ${String(err)}`);
    } finally {
      operationInFlight.current = false;
      setPreviewLoading(false);
    }
  };

  // 切换智能体选择
  const toggleBot = (botId: string) => {
    setPreviewBots(prev => prev.map(b => b.bot_id === botId ? { ...b, selected: !b.selected } : b));
  };

  // 全选/取消全选
  const toggleAll = () => {
    const allSelected = previewBots.filter(b => !b.already_imported).every(b => b.selected);
    setPreviewBots(prev => prev.map(b => b.already_imported ? b : { ...b, selected: !allSelected }));
  };

  // 开始导入
  const handleImport = async () => {
    if (operationInFlight.current) return;
    if (!workspaceId.trim() || !categories.includes(targetCategory)) { setError("请填写工作空间 ID 并选择导入分类。"); return; }
    const selectedBots = previewBots.filter(b => b.selected && !b.already_imported);
    const nameList = botNames.trim() ? botNames.trim().split(/[,，\n]+/).map(s => s.trim()).filter(Boolean) : [];

    if (selectedBots.length === 0 && nameList.length === 0) {
      setError("请选择要导入的智能体或输入智能体名称");
      return;
    }

    operationInFlight.current = true;
    setImporting(true);
    setError("");
    setImportResult(null);
    try {
      const resp = await fetch("/api/admin/coze-import", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          workspace_id: workspaceId.trim(),
          ...(nameList.length > 0 ? { bot_names: nameList } : { bot_ids: selectedBots.map(bot => bot.bot_id) }),
          category: targetCategory,
          model: defaultModel,
          cost_per_message: defaultCost,
          is_active: false,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || data.error) {
        setError(data.error || "导入失败");
      } else {
        setImportResult(data);
        if (data.summary?.created > 0) {
          onImportComplete();
        }
      }
    } catch (err) {
      setError(`请求失败: ${String(err)}`);
    } finally {
      operationInFlight.current = false;
      setImporting(false);
    }
  };

  return (
    <div className={cardCls}>
      <h3 className="text-lg font-bold text-[var(--foreground)] mb-1">Coze 工作空间导入</h3>
      <p className="text-xs text-[var(--muted-foreground)] mb-6">预览工作空间并选择智能体。导入后先停用，请检查模型、计费和提示词再启用。</p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <div className="md:col-span-2">
          <label htmlFor="coze-import-workspace" className={labelCls}>Coze 工作空间 ID</label>
          <div className="flex gap-2">
            <input className={inputCls} id="coze-import-workspace" value={workspaceId} disabled={previewLoading || importing}
              onChange={event => { setWorkspaceId(event.target.value); setPreviewBots([]); setBotNames(""); setImportResult(null); setError(""); }} placeholder="例如: 7617638254287913001（从 code.coze.cn/w/xxx 地址中提取）" />
            <button onClick={handlePreview} disabled={previewLoading || importing} className={`${btnPrimary} shrink-0 ${previewLoading ? 'opacity-50 cursor-not-allowed' : ''}`}>
              {previewLoading ? "加载中..." : "预览"}
            </button>
          </div>
        </div>
        <div className="md:col-span-2">
          <label className={labelCls}>指定智能体名称（可选，逗号或换行分隔，不填则导入预览中勾选的）</label>
          <textarea className={inputCls + " min-h-[80px] resize-y"} value={botNames} onChange={e => setBotNames(e.target.value)} placeholder={"例如:\n文生视频3D风格8秒版\n文生视频2D风格10秒\n宠物科普动画导演10秒"} />
        </div>
        <div>
          <label className={labelCls}>导入到分类</label>
          <select className={inputCls} value={targetCategory} onChange={e => setTargetCategory(e.target.value)}>
            <option value="">选择分类</option>
            {categories.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls}>默认模型</label>
          <input className={inputCls} value={defaultModel} onChange={e => setDefaultModel(e.target.value)} placeholder="glm-5.1" />
        </div>
        <div>
          <label className={labelCls}>每次对话积分消耗</label>
          <input className={inputCls} type="number" value={defaultCost} onChange={e => setDefaultCost(Number(e.target.value))} min={0} />
        </div>
      </div>

      {/* 预览列表 */}
      {previewBots.length > 0 && (
        <div className="mb-6">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-semibold text-[var(--foreground)]">工作空间智能体列表（共 {previewBots.length} 个）</h4>
            <button onClick={toggleAll} className="text-xs text-[var(--primary)] hover:underline">
              {previewBots.filter(b => !b.already_imported).every(b => b.selected) ? "取消全选" : "全选"}
            </button>
          </div>
          <div className="max-h-[400px] overflow-y-auto rounded-xl border border-[var(--border)]">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-[var(--card)]">
                <tr className="border-b border-[var(--border)]">
                  <th className="py-2 px-3 text-left w-10"></th>
                  <th className="py-2 px-3 text-left text-[var(--muted-foreground)]">智能体名称</th>
                  <th className="py-2 px-3 text-left text-[var(--muted-foreground)]">描述</th>
                  <th className="py-2 px-3 text-left text-[var(--muted-foreground)]">状态</th>
                </tr>
              </thead>
              <tbody>
                {previewBots.map((bot) => (
                  <tr key={bot.bot_id} className={`border-b border-[var(--border)]/50 ${bot.already_imported ? 'opacity-50' : ''}`}>
                    <td className="py-2 px-3">
                      <input
                        type="checkbox"
                        checked={bot.selected || false}
                        disabled={bot.already_imported}
                        onChange={() => toggleBot(bot.bot_id)}
                        className="rounded"
                      />
                    </td>
                    <td className="py-2 px-3 text-[var(--foreground)] font-medium">{bot.bot_name}</td>
                    <td className="py-2 px-3 text-[var(--muted-foreground)] text-xs max-w-[200px] truncate">{bot.description || '-'}</td>
                    <td className="py-2 px-3">
                      {bot.already_imported
                        ? <span className="text-amber-400 text-xs">已导入</span>
                        : <span className="text-emerald-400 text-xs">待导入</span>
                      }
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex gap-3 mb-6">
        <button onClick={handleImport} disabled={importing || previewLoading || !token} className={`${btnPrimary} ${importing ? 'opacity-50 cursor-not-allowed' : ''}`}>
          {importing ? (
            <span className="flex items-center gap-2">
              <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
              正在导入...
            </span>
          ) : `导入选中的智能体为 LLM 类型`}
        </button>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl mb-4">
          <p className="text-sm text-red-400">{error}</p>
        </div>
      )}

      {importResult && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-4">
            <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-emerald-400">{importResult.summary.created}</div>
              <div className="text-xs text-emerald-400/70 mt-1">成功导入</div>
            </div>
            <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-amber-400">{importResult.summary.skipped}</div>
              <div className="text-xs text-amber-400/70 mt-1">跳过</div>
            </div>
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-red-400">{importResult.summary.errors}</div>
              <div className="text-xs text-red-400/70 mt-1">失败</div>
            </div>
          </div>

          {importResult.results && importResult.results.length > 0 && (
            <div>
              <h4 className="text-sm font-semibold text-[var(--foreground)] mb-2">导入明细</h4>
              <div className="max-h-[400px] overflow-y-auto rounded-xl border border-[var(--border)]">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-[var(--card)]">
                    <tr className="border-b border-[var(--border)]">
                      <th className="py-2 px-3 text-left text-[var(--muted-foreground)]">智能体名称</th>
                      <th className="py-2 px-3 text-left text-[var(--muted-foreground)]">状态</th>
                      <th className="py-2 px-3 text-left text-[var(--muted-foreground)]">说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importResult.results.map((r: { name: string; status: string; error?: string }, i: number) => (
                      <tr key={i} className="border-b border-[var(--border)]/50">
                        <td className="py-2 px-3 text-[var(--foreground)]">{r.name}</td>
                        <td className="py-2 px-3">
                          {r.status === 'created' && <span className="text-emerald-400">已导入</span>}
                          {r.status === 'skipped' && <span className="text-amber-400">已跳过</span>}
                          {r.status === 'error' && <span className="text-red-400">失败</span>}
                        </td>
                        <td className="py-2 px-3 text-[var(--muted-foreground)] text-xs">{r.error || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-6 p-4 bg-[var(--border)]/30 rounded-xl">
        <h4 className="text-sm font-semibold text-[var(--foreground)] mb-2">导入说明</h4>
        <ul className="text-xs text-[var(--muted-foreground)] space-y-1.5">
          <li>1. 输入目标 Coze 工作空间 ID（从 code.coze.cn/w/xxx 地址中的数字部分获取）</li>
          <li>2. 点击"预览"查看工作空间中的所有智能体</li>
          <li>3. 勾选要导入的智能体，或在文本框中输入指定名称（逗号或换行分隔）</li>
          <li>4. 导入的智能体将以 <strong>LLM 类型</strong> 创建，提取原 Coze 智能体的 system_prompt</li>
          <li>5. 导入后可在"智能体管理"中逐个调整模型、计费等细节配置</li>
          <li>6. 需要先在“模型与外部服务”中配置好 Coze API Token</li>
        </ul>
      </div>
    </div>
  );
}
