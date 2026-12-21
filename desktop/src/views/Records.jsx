import { useEffect, useMemo, useState } from 'react';
import { GraduationCap, Building2, Users, Download, Check, ArrowUpRight, Eye, RotateCcw, ShieldCheck, CircleX, TriangleAlert } from 'lucide-react';
import { Tile, ResultChip, tone, fmtG, fmtTime, shortHash } from '../components/ui.jsx';
import { useStore, stageSlots, toCSV, setAlertStatus, selectBundle, verifyBundle } from '../lib/store.js';
import { STAGE_LABELS } from '../lib/core.js';

const STAGE_ICON = { hall: GraduationCap, office_in: Building2, faculty: Users, office_out: Building2 };

function useSelectedBundle() {
  const { bundles, selected } = useStore((s) => s);
  return selected ? bundles[selected] : null;
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function RecordsTable({ records }) {
  return (
    <div className="overflow-x-auto rounded-xl">
      <table className="thin-table w-full min-w-[760px]">
        <thead className="bg-ink/60"><tr><th>seq</th><th>Time</th><th>Stage</th><th>Scale</th><th>Net</th><th>Count</th><th>Result</th><th>prev_hash</th><th>hash</th></tr></thead>
        <tbody>
          {records.map((r) => (
            <tr key={r.scale_id + r.seq} className={r.result === 'MISSING' ? 'bg-rose/15' : ''}>
              <td className="font-mono text-xs">{r.seq}</td><td>{new Date(r.ts).toLocaleString('en-GB')}</td><td>{STAGE_LABELS[r.stage]}</td>
              <td className="font-mono text-xs">{r.scale_id}</td><td>{fmtG(r.net_g)}</td><td>{r.count ?? '—'} / {r.expected}</td>
              <td><ResultChip result={r.result} /></td><td className="font-mono text-xs">{shortHash(r.prev_hash)}</td><td className="font-mono text-xs">{shortHash(r.hash)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Timeline() {
  const b = useSelectedBundle();
  const slots = stageSlots(b);
  let drop = -1;
  for (let i = 1; i < slots.length; i++) {
    const a = slots[i - 1].record, c = slots[i].record;
    if (a && c && typeof a.count === 'number' && typeof c.count === 'number' && c.count < a.count) { drop = i; break; }
  }
  return (
    <div className="space-y-4">
      <Tile title="Custody timeline" right={b && <button className="btn-dark" onClick={() => download(`${b.id}.csv`, toCSV(b.records))}><Download size={15} />CSV export</button>}>
        <p className="-mt-2 mb-4 text-sm muted">Hall → exam office → faculty → exam office. A rose link marks the handover where the count fell.</p>
        {!b ? <p className="muted">No bundle selected.</p> : (
          <>
            <ol className="grid grid-cols-2 gap-y-6 md:grid-cols-4">
              {slots.map((sl, i) => {
                const I = STAGE_ICON[sl.stage];
                const r = sl.record;
                const linkBad = i === drop;
                return (
                  <li key={sl.stage} className="relative flex flex-col items-center text-center">
                    {i > 0 && <span className={`absolute right-1/2 top-6 hidden h-1 w-full md:block ${linkBad ? 'bg-rose' : r ? 'bg-white/50' : 'border-t-2 border-dashed border-white/30 bg-transparent'}`} />}
                    {linkBad && <span className="absolute -left-2 top-1 hidden rounded-full bg-rose px-2 py-0.5 text-[0.7rem] font-bold text-ink md:block">−{slots[i - 1].record.count - r.count} here</span>}
                    <span className={`relative z-10 flex size-12 items-center justify-center rounded-full ${r ? (linkBad || r.result === 'MISSING' ? 'bg-rose text-ink' : 'bg-white text-ink') : 'border-2 border-dashed border-white/50'}`}><I size={20} /></span>
                    <span className="mt-2 font-semibold">{sl.label}</span>
                    {r ? (<>
                      <span className="text-2xl font-bold">{r.count ?? '—'}<span className="text-sm font-normal muted"> / {r.expected}</span></span>
                      <span className="text-xs muted">{fmtG(r.net_g)} · {fmtTime(r.ts)} · seq {r.seq}</span>
                      <span className="mt-1"><ResultChip result={r.result} /></span>
                    </>) : <span className="text-xs muted">not yet weighed</span>}
                  </li>
                );
              })}
            </ol>
            <p className={`mt-5 flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm ${drop > 0 ? 'border border-rose/60 bg-rose/20' : 'bg-black/25'}`}>
              {drop > 0 ? <><CircleX size={16} className="text-rose" /><b>{slots[drop - 1].record.count - slots[drop].record.count} booklet lost between {slots[drop - 1].label} and {slots[drop].label}.</b> Recount by hand, then escalate.</>
                : <><Check size={16} />No count drop between handovers so far.</>}
            </p>
          </>
        )}
      </Tile>
      {b && <Tile title="Records of this bundle" right={<span className="text-xs muted">{b.id} · {b.records.length} records</span>}><RecordsTable records={b.records} /></Tile>}
    </div>
  );
}

export function Alerts({ go }) {
  const alerts = useStore((s) => s.alerts);
  const [filter, setFilter] = useState('open');
  const list = alerts.filter((a) => filter === 'all' || a.status === filter);
  return (
    <Tile title="Alerts" right={<div className="flex gap-1.5">{['open', 'acknowledged', 'escalated', 'all'].map((f) => (
      <button key={f} className="pill !py-1 text-xs capitalize" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>))}</div>}>
      <ul className="space-y-2">
        {list.map((a) => {
          const t = tone(a.level);
          return (
            <li key={a.id} className={`flex flex-wrap items-center gap-3 rounded-xl border-l-4 bg-ink/70 px-4 py-3 ${t.border}`}>
              <t.Icon size={20} className={t.fg} />
              <div className="min-w-0 flex-1"><div className="font-semibold">{a.title}</div><div className="text-xs muted">{fmtTime(a.ts)} · {a.detail}{a.bundle_id ? ` · ${a.bundle_id}` : ''} · {a.status}</div></div>
              {a.bundle_id && <button className="pill !py-1 text-xs" onClick={() => { selectBundle(a.bundle_id); go('timeline'); }}><Eye size={13} />View</button>}
              {a.status === 'open' && <>
                <button className="pill !py-1 text-xs" onClick={() => setAlertStatus(a.id, 'acknowledged')}><Check size={13} />Acknowledge</button>
                <button className="pill !py-1 text-xs" onClick={() => setAlertStatus(a.id, 'escalated')}><ArrowUpRight size={13} />Escalate</button>
              </>}
            </li>
          );
        })}
        {!list.length && <li className="py-6 text-center muted">No {filter === 'all' ? '' : filter} alerts.</li>}
      </ul>
    </Tile>
  );
}

/* Edit a weight on a copy and watch that link and every later one fail. The stored records never change. */
export function Chain() {
  const b = useSelectedBundle();
  const rejected = useStore((s) => s.rejected);
  const [copy, setCopy] = useState([]);
  const [res, setRes] = useState([]);
  useEffect(() => { setCopy(b ? b.records.map((r) => ({ ...r })) : []); }, [b]);
  useEffect(() => { let c = false; verifyBundle(copy).then((r) => { if (!c) setRes(r); }); return () => { c = true; }; }, [copy]);
  const edited = useMemo(() => b && copy.some((r, i) => r.net_g !== b.records[i].net_g || r.count !== b.records[i].count), [b, copy]);
  const edit = (i, k, v) => setCopy((cs) => cs.map((r, j) => (j === i ? { ...r, [k]: v === '' ? null : Number(v) } : r)));
  return (
    <div className="space-y-4">
      <Tile title="Hash-chain verifier" right={<button className="pill" disabled={!edited} onClick={() => setCopy(b.records.map((r) => ({ ...r })))}><RotateCcw size={14} />Restore</button>}>
        <p className="-mt-2 mb-3 text-sm muted">Each record's <code className="rounded bg-black/30 px-1">hash = SHA-256(canonical record + prev_hash)</code>. Change a weight below (a what-if copy) and that link and every later link fail.</p>
        {!b ? <p className="muted">No bundle selected.</p> : (
          <div className="overflow-x-auto rounded-xl">
            <table className="thin-table w-full min-w-[720px]">
              <thead className="bg-ink/60"><tr><th>#</th><th>Stage</th><th>seq</th><th>Net (g)</th><th>Count</th><th>hash</th><th>Status</th></tr></thead>
              <tbody>
                {copy.map((r, i) => {
                  const v = res[i];
                  const st = !v ? null : v.ok ? 'ok' : v.afterBreak ? 'after' : 'bad';
                  return (
                    <tr key={r.scale_id + r.seq} className={st === 'bad' ? 'bg-rose/15' : st === 'after' ? 'bg-sand/10' : ''}>
                      <td>{i + 1}</td><td>{STAGE_LABELS[r.stage]}</td><td className="font-mono text-xs">{r.seq}</td>
                      <td><input className="field !w-24 !text-left" type="number" step="0.1" value={r.net_g ?? ''} onChange={(e) => edit(i, 'net_g', e.target.value)} aria-label={`Net weight of record ${i + 1}`} /></td>
                      <td><input className="field !w-16" type="number" value={r.count ?? ''} onChange={(e) => edit(i, 'count', e.target.value)} aria-label={`Count of record ${i + 1}`} /></td>
                      <td className="font-mono text-xs">{shortHash(r.hash)}</td>
                      <td className="text-sm">{st === 'ok' && <span className="inline-flex items-center gap-1 text-sage"><ShieldCheck size={15} />valid</span>}
                        {st === 'bad' && <span className="inline-flex items-center gap-1 text-rose"><CircleX size={15} />{v.reason}</span>}
                        {st === 'after' && <span className="inline-flex items-center gap-1 text-sand"><TriangleAlert size={15} />after a broken link</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Tile>
      <Tile title="Rejected at ingest" right={<span className="text-xs muted">replay = old seq · spoof = bad HMAC</span>}>
        <ul className="space-y-2">
          {rejected.map((x, i) => (
            <li key={i} className="rounded-xl border-l-4 border-clay bg-ink/70 px-4 py-2.5">
              <div className="font-semibold">{x.reason}</div>
              <div className="text-xs muted">{x.record && x.record.bundle_id} · seq {x.record && x.record.seq} · via {x.via} · {fmtTime(x.ts)}</div>
            </li>
          ))}
          {!rejected.length && <li className="muted">Nothing rejected. Try Replay or Spoof on the overview.</li>}
        </ul>
      </Tile>
    </div>
  );
}
