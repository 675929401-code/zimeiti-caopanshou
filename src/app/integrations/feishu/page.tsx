'use client';
import { useCallback, useEffect, useState, useRef } from 'react';
import { useApp } from '@/contexts/app-context';
import Link from 'next/link';
type Binding = {
    id: string;
    expires_at: string;
    revoked_at: string | null;
};
type Job = {
    id: string;
    dataset: string;
    state: string;
    row_count: number | null;
    expires_at: string;
    criteria: {
        start: string;
        end: string;
    };
};
const labels: Record<string, string> = { members: '会员清单', transactions: '钱包流水', revenue: '成本收益明细', company_cash: '公司收支明细', voucher_index: '凭证索引', models: '模型配置快照', prompts: '内部提示词快照', summary: '经营概览', pending: '等待处理', running: '生成中', completed: '可领取', failed: '需要续办', expired: '领取已到期' };
export default function FeishuWorkspace() {
    const { state } = useApp(), token = state.auth.token;
    const challengeRef=useRef('');
    const [linkRevision,setLinkRevision]=useState(0);
    const tokenRef=useRef(token);
    useEffect(()=>{tokenRef.current=token;},[token]);
    const [now,setNow]=useState(()=>Date.now());
    useEffect(()=>{
        const update=()=>setNow(Date.now());
        const timer=window.setInterval(update,15000);
        window.addEventListener('focus',update);
        return ()=>{window.clearInterval(timer);window.removeEventListener('focus',update);};
    },[]);
    const [challenge, setChallenge] = useState(''), [preview, setPreview] = useState<{
        actorSuffix: string;
        websiteName: string;
    } | null>(null);
    const [bindings, setBindings] = useState<Binding[]>([]), [jobs, setJobs] = useState<Job[]>([]), [message, setMessage] = useState('正在核对本人账户…'), [busy, setBusy] = useState(false);
    const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) };
    useEffect(()=>{
        const changed=()=>{
            const code=new URLSearchParams(window.location.hash.slice(1)).get('challenge');
            if(code&&code!==challengeRef.current){challengeRef.current=code;setLinkRevision(v=>v+1);}
        };
        window.addEventListener('hashchange',changed);
        return ()=>window.removeEventListener('hashchange',changed);
    },[]);
    const refresh=useCallback(async (expected=token,signal?:AbortSignal) => {
        if(!expected)return;
        const r = await fetch('/api/integrations/feishu/bind', { headers:{Authorization:'Bearer '+expected}, cache: 'no-store',signal });
        const d = await r.json();
        if(signal?.aborted||tokenRef.current!==expected)return;
        if (!r.ok)throw Error(d.error ?? '暂时无法读取');
        setBindings(d.bindings);setJobs(d.jobs ?? []);setMessage('账户和导出任务已刷新。');
    },[token]);
    useEffect(() => {
        setPreview(null);setBindings([]);setJobs([]);
        if (!token) { setBindings([]); setJobs([]); return; }
        const controller = new AbortController();
        const code = new URLSearchParams(window.location.hash.slice(1)).get('challenge') || challengeRef.current;
        challengeRef.current = code;
        setChallenge(code);
        if (code) {
            history.replaceState(null, '', window.location.pathname + window.location.search);
            void fetch('/api/integrations/feishu/bind', {
                method:'POST', headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
                body:JSON.stringify({challenge:code,preview:true}),signal:controller.signal,cache:'no-store',
            }).then(async r=>{
                const d=await r.json(); if(!r.ok)throw Error(d.error);
                if(!controller.signal.aborted){setPreview(d);setMessage('请核对下方网站账户与飞书身份，确认后建立绑定。');}
            }).catch(e=>{if(!controller.signal.aborted)setMessage(e.message);});
        } else void refresh(token,controller.signal).catch(e=>{if(!controller.signal.aborted)setMessage(e.message);});
        return ()=>controller.abort();
    },[token,linkRevision,refresh]);
    async function bind() { setBusy(true); try {
        const r = await fetch('/api/integrations/feishu/bind', { method: 'POST', headers, body: JSON.stringify({ challenge }) });
        const d = await r.json();
        if (!r.ok)
            throw Error(d.error);
        challengeRef.current='';
        setChallenge('');
        setPreview(null);
        await refresh();
        if(tokenRef.current===token)setMessage(d.note);
    }
    catch (e) {
        setMessage(e instanceof Error ? e.message : '绑定失败，请重新获取本人链接。');
    }
    finally {
        setBusy(false);
    } }
    async function revoke() { if (!window.confirm('解除本人的飞书绑定？后续查询和未领取导出会立即停止授权。'))
        return; setBusy(true); try {
        const r = await fetch('/api/integrations/feishu/bind', { method: 'DELETE', headers });
        if (!r.ok)
            throw Error('解绑未成功，请重试。');
        await refresh();
    }
    catch (e) {
        setMessage((e as Error).message);
    }
    finally {
        setBusy(false);
    } }
    async function download(job: Job) { setBusy(true); try {
        const r = await fetch('/api/integrations/feishu/exports/' + job.id, { headers, cache: 'no-store' });
        if (!r.ok)
            throw Error((await r.json()).error);
        const url = URL.createObjectURL(await r.blob());
        const a = document.createElement('a');
        a.href = url;
        a.download = `${job.dataset}-${job.criteria.start}-${job.criteria.end}.csv`;
        if(tokenRef.current!==token){URL.revokeObjectURL(url);return;}
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setMessage('导出已交给浏览器下载。请保存在有权限的位置。');
    }
    catch (e) {
        setMessage((e as Error).message);
    }
    finally {
        setBusy(false);
    } }
    async function copyRetry(job:Job){
        try{await navigator.clipboard.writeText('重试导出 '+job.id);setMessage('续办口令已复制，请粘贴到本人机器人私聊。会核对并继续原任务。');}
        catch{setMessage('请在本人机器人私聊发送：重试导出 '+job.id);}
    }
    return <main data-feishu-workspace className="min-h-screen bg-[#f6f8fc] px-4 py-8 text-slate-900 sm:px-8"><div className="mx-auto max-w-5xl space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-xs font-semibold tracking-widest text-blue-600">安哥智营中心</p><h1 className="mt-2 text-2xl font-semibold">我的飞书工作台</h1><p className="mt-2 text-sm text-slate-500">连接本人账户，查看办理结果，安全领取导出。</p></div><nav className="flex flex-wrap gap-2" aria-label="飞书工作台导航">{state.auth.user?.role==='admin'&&<Link prefetch={false} href="/integrations/feishu/operations" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-800">返回经营工作台</Link>}<Link prefetch={false} href="/" className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm">返回创作平台</Link></nav></header>
    <div role="status" aria-live="polite" className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900">{!token ? '请先在创作平台登录本人账户，再重新打开机器人发来的绑定链接。' : message}</div>
    {preview && <section className="rounded-2xl border border-blue-200 bg-white p-6"><h2 className="text-lg font-semibold">确认本人账户绑定</h2><dl className="mt-4 grid gap-3 text-sm"><div>网站账户：{preview.websiteName}</div><div>飞书身份尾号：{preview.actorSuffix}</div></dl><p className="mt-4 text-sm leading-6 text-slate-500">仅确认自己私聊中收到的链接。机器人每次办理会重新检查当前权限；查询会员资金或导出前，需要在网站管理员后台完成敏感权限验证，再获取新的绑定链接刷新授权。</p><button disabled={busy} onClick={() => void bind()} className="mt-5 rounded-xl bg-blue-600 px-5 py-3 text-sm text-white disabled:opacity-50">确认并绑定本人账户</button></section>}
    <section className="rounded-2xl border border-slate-200 bg-white p-6"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">账户连接</h2><div className="flex gap-3"><button disabled={!token || busy} onClick={() => void refresh().catch(e => setMessage(e.message))} className="text-sm text-blue-600">刷新</button><button disabled={!token || busy || !bindings.length} onClick={() => void revoke()} className="text-sm text-slate-500">解除本人绑定</button></div></div><div className="mt-4 space-y-3">{bindings.length ? bindings.map(b => <div key={b.id} className="flex flex-wrap justify-between gap-2 rounded-xl bg-slate-50 p-4 text-sm"><span>{b.revoked_at ? '已解绑' : !(Date.parse(b.expires_at)>now) ? '需要重新绑定' : '已连接'}</span><span className="text-slate-500">有效期至 {new Date(b.expires_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}</span></div>) : <p className="text-sm text-slate-500">尚无本人绑定。请私聊运营助手说“绑定网站账户”。</p>}</div></section>
    <section className="rounded-2xl border border-slate-200 bg-white p-6"><h2 className="text-lg font-semibold">我的导出任务</h2><p className="mt-2 text-sm text-slate-500">领取有效期为24小时；每次领取仍检查本人身份、当前业务权限与敏感授权。</p><div className="mt-5 space-y-3">{jobs.length ? jobs.map(j => <article key={j.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-100 p-4"><div><h3 className="font-medium">{labels[j.dataset] ?? '业务导出'}</h3><p className="mt-1 text-sm text-slate-500">{j.criteria.start} — {j.criteria.end} · {j.row_count == null ? '条数待核对' : j.row_count + '条'}</p><p className="mt-1 text-xs text-slate-400">任务 {j.id.slice(0, 8)} · {!(Date.parse(j.expires_at)>now) ? '领取已到期' : labels[j.state] ?? '需要核实'}</p></div><button disabled={busy || j.state !== 'completed' || !(Date.parse(j.expires_at)>now)} onClick={() => void download(j)} className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white disabled:bg-slate-100 disabled:text-slate-400">领取文件</button>{j.state === 'failed' && <button disabled={busy} onClick={() => void copyRetry(j)} className="rounded-lg border border-blue-200 px-4 py-2 text-sm text-blue-600">复制续办口令</button>}</article>) : <p className="text-sm text-slate-500">暂无本人导出。可在机器人私聊中说“导出上月网站账务”。</p>}</div></section>
    <footer className="text-xs leading-6 text-slate-500">普通成员办理本人费用；管理员按网站现有权限查询。公司收支、网站钱包与成本收益分别统计。解除绑定或撤销权限后，旧链接不能继续领取。这里不会发起付款或执行删除。</footer>
  </div></main>;
}
