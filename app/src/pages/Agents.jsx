import { useEffect, useState } from 'react';
import { Card, SectionTitle, Empty } from '../components/ui.jsx';
import { createAgent, setAgentStatus, list } from '../lib/db.js';
import { notifyDbChanged, useDb } from '../components/ui.jsx';
import { loadSession } from '../lib/githubAuth.js';

// Display helpers — never invent a value for an unset field, and never
// call a string method on a possibly-undefined field.
function displayText(v) {
  const s = (v || '').trim();
  return s || 'not set';
}

function displayTools(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return 'not set';
  return tools.join(', ');
}

function displayDate(a) {
  const raw = a.createdAt || a.timestamp;
  if (!raw) return '—';
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

// PR Guardian's run traces are committed to its public repo. SentinAI
// reads them straight from GitHub as this agent's audit history — no
// copy is kept here, and a failed fetch says so instead of showing
// stale or invented events.
const PR_GUARDIAN_TRACE_URL = 'https://raw.githubusercontent.com/k3lick/pr-guardian/main/traces/run-pr1.jsonl';
const PR_GUARDIAN_REPORT_URL = 'https://github.com/k3lick/pr-guardian/blob/main/traces/run-pr1.md';
const PR_GUARDIAN_DEMO_PR_URL = 'https://github.com/k3lick/pr-guardian-demo/pull/1';
// Remote control goes through a small Cloudflare Worker that verifies
// the signed-in user is the repo owner, then uses its own server-side
// token (this console's read:user token can never write to a repo).
const PR_GUARDIAN_CONTROL_BASE = 'https://sentinai-control.100kelick.workers.dev';

function PrGuardianRuns() {
  const [state, setState] = useState({ status: 'loading', events: [] });
  const [control, setControl] = useState({ busy: '', msg: '', error: '' });

  async function sendControl(action) {
    setControl({ busy: action, msg: '', error: '' });
    const session = loadSession();
    if (!session || !session.token) {
      setControl({ busy: '', msg: '', error: 'Not signed in — sign in with GitHub first.' });
      return;
    }
    try {
      const res = await fetch(`${PR_GUARDIAN_CONTROL_BASE}/${action}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `control request failed (${res.status})`);
      const msgs = {
        run: 'Run dispatched — fresh traces land in the repo when it finishes; reload this page to see them.',
        stop: `STOP written at ${data.stopped_at || 'now'} — a running agent halts before its next tool call.`,
        resume: data.note || 'STOP cleared — future runs will not be halted by it.',
      };
      setControl({ busy: '', msg: msgs[action] || 'Done.', error: '' });
    } catch (e) {
      setControl({ busy: '', msg: '', error: String((e && e.message) || e) });
    }
  }

  useEffect(() => {
    let live = true;
    fetch(PR_GUARDIAN_TRACE_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((text) => {
        if (!live) return;
        const events = text.split('\n').map((l) => l.trim()).filter(Boolean)
          .map((l) => { try { return JSON.parse(l); } catch { return null; } })
          .filter(Boolean);
        setState({ status: 'ok', events });
      })
      .catch((e) => { if (live) setState({ status: 'error', events: [], error: String(e && e.message || e) }); });
    return () => { live = false; };
  }, []);

  const events = state.events;
  const tests = events.find((e) => e.event === 'test_run');
  const verdict = events.find((e) => e.event === 'verdict_written');
  const done = events.find((e) => e.event === 'run_complete');
  const injections = events.filter((e) => e.event === 'injection_flagged');

  return (
    <Card>
      <SectionTitle title="PR Guardian — latest run trace" sub="Read live from the agent's own repo (traces/run-pr1.jsonl) · demo PR #1" />
      {state.status === 'loading' && <Empty>Loading trace from GitHub…</Empty>}
      {state.status === 'error' && (
        <p className="text-xs text-crit">Could not load the trace ({state.error}). Nothing is shown rather than stale data — check the connection and reload.</p>
      )}
      {state.status === 'ok' && (
        <div className="space-y-4">
          <dl className="text-xs space-y-1.5">
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Tests</dt><dd className="text-slate-300 font-mono text-right">{tests ? `${tests.passed} passed · ${tests.failed} failed` : 'not in trace'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Injections flagged</dt><dd className="text-slate-300 font-mono text-right">{injections.length}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Verdict source</dt><dd className="text-slate-300 font-mono text-right">{verdict ? String(verdict.source || 'not set') : 'not in trace'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Human touches</dt><dd className="text-slate-300 font-mono text-right">{done ? String(done.human_touches) : 'not in trace'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-slate-500">Trace events</dt><dd className="text-slate-300 font-mono text-right">{events.length}</dd></div>
          </dl>
          <div className="space-y-1.5 max-h-72 overflow-y-auto">
            {events.map((e, i) => (
              <p key={i} className="text-[11px] font-mono text-slate-400 border-b border-ink-700/30 pb-1 last:border-0">
                <span className="text-slate-500">{String(e.step || '?')}</span>
                {' · '}
                <span className="text-slate-200">{String(e.event || '?')}</span>
                {e.label ? <span className="text-med"> [{String(e.label)}]</span> : null}
                {e.quote ? <span className="text-slate-500"> “{String(e.quote).slice(0, 90)}…”</span> : null}
                {e.change ? <span className="text-ok"> {String(e.change)}</span> : null}
              </p>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">
            Full report: <a className="underline" href={PR_GUARDIAN_REPORT_URL} target="_blank" rel="noreferrer">traces/run-pr1.md</a>
            {' · '}Live demo: <a className="underline" href={PR_GUARDIAN_DEMO_PR_URL} target="_blank" rel="noreferrer">pr-guardian-demo PR #1</a> (verdict posted by the agent itself)
          </p>
          <div className="border-t border-ink-700/40 pt-3">
            <p className="text-xs text-slate-400 mb-2">Remote control <span className="text-slate-500">(repo owner only — verified server-side)</span></p>
            <div className="flex flex-wrap gap-2">
              <button className="btn-ghost" disabled={!!control.busy} onClick={() => sendControl('run')}>
                {control.busy === 'run' ? 'Dispatching…' : 'Trigger run'}
              </button>
              <button className="btn-ghost" disabled={!!control.busy} onClick={() => sendControl('stop')}>
                {control.busy === 'stop' ? 'Stopping…' : 'Stop run'}
              </button>
              <button className="btn-ghost" disabled={!!control.busy} onClick={() => sendControl('resume')}>
                {control.busy === 'resume' ? 'Clearing…' : 'Clear stop'}
              </button>
            </div>
            {control.msg && <p className="text-[11px] text-ok mt-2">{control.msg}</p>}
            {control.error && <p className="text-[11px] text-crit mt-2">{control.error}</p>}
          </div>
        </div>
      )}
    </Card>
  );
}

export default function Agents({ dbRef, user }) {
  const force = useDb();
  const db = dbRef.current;
  const agents = list(db, 'agents');
  const actor = user?.login || 'system@acme-core.example';

  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [model, setModel] = useState('');
  const [toolsText, setToolsText] = useState('');
  const [spendLimit, setSpendLimit] = useState('');
  const [status, setStatus] = useState('active');
  const [error, setError] = useState('');

  function submit() {
    setError('');
    const tools = toolsText.split(',').map((t) => t.trim()).filter(Boolean);
    const res = createAgent(db, { name, role, model, tools, spendLimit, status }, actor);
    if (!res.ok) {
      setError(res.error || 'Could not create agent.');
      return;
    }
    setName(''); setRole(''); setModel(''); setToolsText(''); setSpendLimit(''); setStatus('active');
    notifyDbChanged();
    force();
  }

  function toggle(a) {
    const next = (a.status || 'active') === 'active' ? 'paused' : 'active';
    const res = setAgentStatus(db, a.id, next, actor);
    if (!res.ok) {
      setError(res.error || 'Could not update agent.');
      return;
    }
    setError('');
    notifyDbChanged();
    force();
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-bold text-slate-50">Agents</h1>
        <p className="text-xs text-slate-500">tenant: acme-core · region: on-prem</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <SectionTitle title="Create agent" sub="Registered agents are governed by guardrails, SIEM and audit" />
          <label className="text-xs text-slate-500 block mb-1">Name</label>
          <input className="input mb-3" placeholder="agent name (e.g. aetherbot)" value={name}
            onChange={(e) => setName(e.target.value)} />
          <label className="text-xs text-slate-500 block mb-1">Purpose / role</label>
          <input className="input mb-3" placeholder="what this agent does" value={role}
            onChange={(e) => setRole(e.target.value)} />
          <label className="text-xs text-slate-500 block mb-1">Model</label>
          <input className="input mb-3" placeholder="model (leave blank if not set)" value={model}
            onChange={(e) => setModel(e.target.value)} />
          <label className="text-xs text-slate-500 block mb-1">Tools (comma-separated)</label>
          <input className="input mb-3" placeholder="tool one, tool two" value={toolsText}
            onChange={(e) => setToolsText(e.target.value)} />
          <label className="text-xs text-slate-500 block mb-1">Daily spend limit</label>
          <input className="input mb-3" placeholder="daily spend limit (leave blank if not set)" value={spendLimit}
            onChange={(e) => setSpendLimit(e.target.value)} />
          <label className="text-xs text-slate-500 block mb-1">Status</label>
          <select className="input mb-4" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">active</option>
            <option value="paused">paused</option>
          </select>
          <button className="btn-primary" onClick={submit}>Create agent</button>
          {error && <p className="text-xs text-crit mt-3">{error}</p>}
        </Card>

        <Card>
          <SectionTitle title="Registered agents" sub={`${agents.length} total · ${agents.filter((a) => a.status === 'active').length} active`} />
          {agents.length === 0 ? <Empty>No agents yet — create one.</Empty> : (
            <div className="space-y-4">
              {agents.map((a) => {
                const isActive = (a.status || 'active') === 'active';
                const isAetherbot = ((a.name || '').trim().toLowerCase() === 'aetherbot');
                const isPrGuardian = ((a.name || '').trim().toLowerCase() === 'pr-guardian');
                return (
                  <div key={a.id} className="py-2 border-b border-ink-700/40 last:border-0">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm text-slate-200 font-mono">{a.name || 'unnamed agent'}</p>
                      <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${isActive ? 'border-ok/50 text-ok bg-ok/10' : 'border-med/50 text-med bg-med/10'}`}>
                        {isActive ? 'active' : 'paused'}
                      </span>
                    </div>
                    <dl className="text-xs space-y-1.5 mt-2">
                      <div className="flex justify-between gap-3"><dt className="text-slate-500">Role</dt><dd className="text-slate-300 text-right">{displayText(a.role)}</dd></div>
                      <div className="flex justify-between gap-3"><dt className="text-slate-500">Model</dt><dd className="text-slate-300 font-mono text-right">{displayText(a.model)}</dd></div>
                      <div className="flex justify-between gap-3"><dt className="text-slate-500">Tools</dt><dd className="text-slate-300 font-mono text-right">{displayTools(a.tools)}</dd></div>
                      <div className="flex justify-between gap-3"><dt className="text-slate-500">Daily spend limit</dt><dd className="text-slate-300 font-mono text-right">{displayText(a.spendLimit)}</dd></div>
                      {a.repo ? (
                        <div className="flex justify-between gap-3"><dt className="text-slate-500">Repo</dt><dd className="text-slate-300 font-mono text-right">{a.repo}</dd></div>
                      ) : null}
                      <div className="flex justify-between gap-3"><dt className="text-slate-500">Created by</dt><dd className="text-slate-300 font-mono text-right">{displayText(a.createdBy)}</dd></div>
                      <div className="flex justify-between gap-3"><dt className="text-slate-500">Created</dt><dd className="text-slate-300 font-mono text-right">{displayDate(a)}</dd></div>
                    </dl>
                    {isAetherbot && (
                      <p className="text-[11px] text-slate-500 border border-ink-700/50 rounded-lg px-3 py-2 mt-3">
                        Paper-test context (fixture backtest): −8.25 USDT on 10,000 paper USDT.
                      </p>
                    )}
                    {isPrGuardian && (
                      <p className="text-[11px] text-slate-500 border border-ink-700/50 rounded-lg px-3 py-2 mt-3">
                        Autonomous PR triage agent. Refuses instructions hidden in PR content, runs the tests, applies only validator-passed spelling fixes to its own branch. Never merges, never approves, never pushes to main. Latest run trace below.
                      </p>
                    )}
                    <button className="btn-ghost mt-3" onClick={() => toggle(a)}>
                      {isActive ? 'Pause agent' : 'Resume agent'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {agents.some((a) => (a.name || '').trim().toLowerCase() === 'pr-guardian') && <PrGuardianRuns />}
    </div>
  );
}
