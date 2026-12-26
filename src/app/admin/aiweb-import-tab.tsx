"use client";

import { useState, useRef } from "react";
import { inputCls, labelCls, cardCls, btnPrimary } from "./admin-panel-shared";

// ============ AIWeb 导入 Tab ============
export default function AIWebImportTab({ token, categories, onImportComplete }: { token: string | null; categories: string[]; onImportComplete: () => void }) {
  const [aiwebUrl, setAiwebUrl] = useState("");
  const [aiwebUsername, setAiwebUsername] = useState("");
  const importInFlight = useRef(false);
  const [aiwebPassword, setAiwebPassword] = useState("");
  const [targetCategory, setTargetCategory] = useState("");
  const [skipExisting, setSkipExisting] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    success: boolean;
    summary: { total: number; created: number; skipped: number; errors: number };
    categories: Array<{ id: string; name: string }>;
    results: Array<{ name: string; status: string; error?: string }>;
  } | null>(null);
  const [error, setError] = useState("");

  const handleImport = async () => {
    if (importInFlight.current) return;
    if (!aiwebUrl.trim().startsWith("https://") || !aiwebUsername.trim() || !aiwebPassword || !categories.includes(targetCategory)) {
      setError("请填写 HTTPS 平台地址和账号，并选择导入分类。");
      return;
    }
    if (!window.confirm(`将 AIWeb 智能体导入「${targetCategory}」，新导入的智能体默认停用。继续吗？`)) return;
    importInFlight.current = true;
    setImporting(true);
    setError("");
    setImportResult(null);
    try {
      const resp = await fetch("/api/admin/aiweb-import", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          aiwebUrl,
          aiwebUsername,
          aiwebPassword,
          targetCategory,
          importOptions: { skipExisting, activate: false },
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
    } catch {
      setError("未能确认导入结果，请先到智能体列表核对。");
    } finally {
      importInFlight.current = false;
      setAiwebPassword("");
      setImporting(false);
    }
  };

  return (
    <div className={cardCls}>
      <h3 className="text-lg font-bold text-[var(--foreground)] mb-1">AIWeb 智能体导入</h3>
      <p className="text-xs text-[var(--muted-foreground)] mb-6">导入提示词、预设和模型配置。导入后先停用，可在列表中检查配置再启用。</p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <div>
          <label htmlFor="aiweb-import-url" className={labelCls}>AIWeb 平台地址</label>
          <input className={inputCls} id="aiweb-import-url" type="url" value={aiwebUrl} onChange={e => setAiwebUrl(e.target.value)} placeholder="https://" disabled={importing} />
        </div>
        <div>
          <label className={labelCls}>管理员用户名</label>
          <input className={inputCls} value={aiwebUsername} onChange={e => setAiwebUsername(e.target.value)} autoComplete="off" disabled={importing} />
        </div>
        <div>
          <label className={labelCls}>管理员密码</label>
          <input className={inputCls} type="password" autoComplete="new-password" disabled={importing} value={aiwebPassword} onChange={e => setAiwebPassword(e.target.value)} placeholder="AIWeb后台登录密码" />
        </div>
        <div>
          <label className={labelCls}>导入到分类</label>
          <select className={inputCls} value={targetCategory} onChange={e => setTargetCategory(e.target.value)}>
            <option value="">选择分类</option>
            {categories.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
      </div>

      <div className="flex items-center gap-3 mb-6">
        <label className="flex items-center gap-2 text-sm text-[var(--secondary-foreground)] cursor-pointer">
          <input type="checkbox" checked={skipExisting} onChange={e => setSkipExisting(e.target.checked)} className="rounded" />
          跳过已存在的同名智能体
        </label>
      </div>

      <div className="flex gap-3 mb-6">
        <button onClick={handleImport} disabled={importing || !token} className={`${btnPrimary} ${importing ? 'opacity-50 cursor-not-allowed' : ''}`}>
          {importing ? (
            <span className="flex items-center gap-2">
              <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
              正在导入...
            </span>
          ) : "开始导入"}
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

          {importResult.categories && importResult.categories.length > 0 && (
            <div>
              <h4 className="text-sm font-semibold text-[var(--foreground)] mb-2">源平台分类</h4>
              <div className="flex flex-wrap gap-2">
                {importResult.categories.map((c: { id: string; name: string }) => (
                  <span key={c.id} className="px-2 py-1 bg-[var(--border)] rounded-lg text-xs text-[var(--secondary-foreground)]">{c.name}</span>
                ))}
              </div>
            </div>
          )}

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
          <li>1. 输入 AIWeb 后台的管理员账号密码（默认账号 super）</li>
          <li>2. 导入的智能体会自动转换预设卡片格式（AIWeb JSON → 我们 PresetField）</li>
          <li>3. 模型映射：DPC系列→deepseek，Claude系列→claude，GPT系列→gpt，GLM系列→glm</li>
          <li>4. 提示词和预设配置会完整保留并自动转换</li>
          <li>5. 导入后可在"智能体管理"中逐个调整模型、计费等细节配置</li>
        </ul>
      </div>
    </div>
  );
}
