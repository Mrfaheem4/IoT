import { useEffect, useState } from 'react';
import { Download, Printer, Check, ArrowUpRight, RotateCcw, ShieldCheck, CircleX, TriangleAlert } from 'lucide-react';
import Handover from '../components/Handover.jsx';
import BundlePicker from '../components/BundlePicker.jsx';
import { Card, Page, Segment, Result, Count, tone, icon, fmtG, fmtTime, fmtDate, shortHash } from '../components/ui.jsx';
import { useStore, custodyCSV, setAlertStatus, selectBundle, verifyBundle, can, go, toast, ingestRecord } from '../lib/store.js';
import { hashchain, STAGE_LABELS, scaleName, papers } from '../lib/core.js';
import { saveCsv, savePdf } from '../lib/native.js';

const useBundle = () => { const { bundles, selected } = useStore(); return selected ? bundles[selected] : null; };
const Empty = () => <p className="text-fg3">No bundle has been weighed yet. Start on the Sensor page</p>;

export function Timeline() {
  const b = useBundle();
  const { role, types } = useStore();
  const csv = async () => { const r = await saveCsv(`${b.id}-simulated.csv`, custodyCSV(b.records)); if (r.ok) toast(`Saved to ${r.path}`); };
  const pdf = async () => { const r = await savePdf(`${b.id}-simulated.pdf`); if (r.ok) toast(`Saved to ${r.path}`); };
  return (
    <Page title="Timeline" sub={b && b.id} actions={<><BundlePicker />{b && can(role, 'export') && <><button className="btn" onClick={csv}><Download {...icon} />Export CSV</button><button className="btn" onClick={pdf}><Printer {...icon} />Save PDF</button></>}</>}>
      <Card title="Handovers">{b ? <Handover bundle={b} /> : <Empty />}</Card>
      {b && (
        <Card title="Weighings of this bundle">
          <div className="overflow-x-auto"><table className="table min-w-[900px]">
            <thead><tr><th>Time</th><th>Handover</th><th>Scale</th><th>Paper type</th><th className="num">Weight</th><th className="num">Count</th><th>Result</th><th>Previous hash</th><th>Hash</th></tr></thead>
            <tbody>{b.records.map((r) => {
              const t = papers.findType(types, r.paper_type);
              return (
                <tr key={r.scale_id + r.seq} data-seq={r.seq} data-result={r.result}><td className="whitespace-nowrap">{fmtDate(r.ts)}</td><td>{STAGE_LABELS[r.stage]}</td><td>{scaleName(r.scale_id)}</td><td>{t ? t.label : r.paper_type || (r.mode === 'sheet' ? 'Sheets' : 'Booklets')}</td>
                  <td className="num">{fmtG(r.net_g)}</td><td className="num"><Count r={r} /></td><td><Result v={{ ...r, k: r.missing }} /></td>
                  <td title={r.prev_hash}><span className="font-mono text-[12px] text-fg3">{shortHash(r.prev_hash)}</span></td><td title={r.hash}><span className="font-mono text-[12px] text-fg3">{shortHash(r.hash)}</span></td></tr>
              );
            })}</tbody>
          </table></div>
        </Card>
      )}
    </Page>
  );
}

export function Alerts() {
  const { alerts, role, bundles } = useStore();
  const [filter, setFilter] = useState('open');
  const list = alerts.filter((a) => filter === 'all' || a.status === filter);
  const n = (s) => alerts.filter((a) => a.status === s).length;
  return (
    <Page title="Alerts" actions={<Segment label="Show" value={filter} onChange={setFilter} options={[['open', `Open ${n('open')}`], ['acknowledged', `Acknowledged ${n('acknowledged')}`], ['escalated', `Escalated ${n('escalated')}`], ['all', 'All']]} />}>
      <section className="card !p-0">
        <ul className="divide-y divide-line">
          {list.map((a) => {
            const t = tone(a.level);
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                <t.Icon size={20} strokeWidth={1.5} className={`flex-none ${t.fg}`} aria-label={t.word} />
                <div className="min-w-0 flex-1"><p className="font-semibold first-letter:uppercase">{a.title}</p><p className="text-[13px] text-fg3">{fmtDate(a.ts)}, {a.detail}{a.by ? `. ${a.status === 'escalated' ? 'Escalated' : 'Acknowledged'} by ${a.by}` : ''}</p></div>
                {a.bundle_id && bundles[a.bundle_id] && <button className="btn btn-quiet" onClick={() => { selectBundle(a.bundle_id); go(a.level === 'sec' ? 'integrity' : 'timeline'); }}>{a.bundle_id}</button>}
                {a.status === 'open' && can(role, 'ack') && <button className="btn" onClick={() => setAlertStatus(a.id, 'acknowledged')}><Check {...icon} />Acknowledge</button>}
                {a.status !== 'escalated' && can(role, 'escalate') && <button className="btn" onClick={() => setAlertStatus(a.id, 'escalated')}><ArrowUpRight {...icon} />Escalate</button>}
              </li>
            );
          })}
          {!list.length && <li className="px-5 py-10 text-center text-fg3">{filter === 'open' ? 'No open alerts' : 'Nothing here'}</li>}
        </ul>
      </section>
      <p className="hint">Acknowledge when someone is recounting by hand. Escalate to mark it for the Controller of Examinations. Nothing is sent outside this app</p>
    </Page>
  );
}

function PasteRecord() {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    let ok = 0, refused = 0, bad = 0;
    for (const l of text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
      const m = l.match(/\{.*\}/);
      try { const r = await ingestRecord(JSON.parse(m ? m[0] : l), 'paste'); if (r && r.accepted) ok++; else refused++; } catch { bad++; }
    }
    setMsg(`${ok} accepted, ${refused} rejected${bad ? `, ${bad} not JSON` : ''}`);
  };
  return (
    <Card title="Check a pasted record">
      <form onSubmit={submit}>
        <label className="label" htmlFor="paste">One JSON record per line, for example from the Serial Monitor</label>
        <textarea id="paste" className="input !h-24 py-2 font-mono text-[12px]" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="mt-3 flex items-center gap-3"><button className="btn" disabled={!text.trim()}>Check records</button><span className="text-fg2" role="status">{msg}</span></div>
      </form>
    </Card>
  );
}

/* Edit a weight on a copy and watch that link and every later one fail. The stored records never change. */
export function Integrity() {
  const b = useBundle();
  const { rejected, role } = useStore();
  const [copy, setCopy] = useState([]);
  const [res, setRes] = useState([]);
  const reset = () => setCopy(b ? b.records.map((r) => ({ ...r })) : []);
  useEffect(reset, [b]);
  useEffect(() => { let off = false; verifyBundle(copy).then((r) => { if (!off) setRes(r); }); return () => { off = true; }; }, [copy]);
  const edited = b && copy.some((r, i) => b.records[i] && r.net_g !== b.records[i].net_g);
  const failed = res.filter((x) => !x.ok).length;
  return (
    <Page title="Integrity" sub={b && b.id} actions={<BundlePicker />}>
      <Card title="Hash chain" right={<button className="btn" disabled={!edited} onClick={reset}><RotateCcw {...icon} />Undo changes</button>}>
        {!b ? <Empty /> : (
          <>
            <p className="mb-4 max-w-[90ch] text-fg2">Each weighing is signed and linked to the one before it. Change a weight here to see that link and every later one fail. This edits a copy, never the stored record. {failed ? `${failed} of ${res.length} links fail now.` : `All ${res.length} links hold.`}</p>
            <div className="overflow-x-auto"><table className="table min-w-[720px]">
              <thead><tr><th>Handover</th><th>Time</th><th className="num">Count</th><th>Weight (g)</th><th>Hash</th><th>Check</th></tr></thead>
              <tbody>{copy.map((r, i) => {
                const v = res[i];
                return (
                  <tr key={r.scale_id + r.seq}><td>{STAGE_LABELS[r.stage]}</td><td className="text-fg3">{fmtTime(r.ts)}</td><td className="num"><Count r={r} /></td>
                    <td><input className="input !w-28" type="number" step="0.1" disabled={!can(role, 'tamper')} value={r.net_g ?? ''} aria-label={`Weight of weighing ${i + 1}`} onChange={(e) => setCopy((c) => c.map((x, j) => (j === i ? { ...x, net_g: e.target.value === '' ? null : Number(e.target.value) } : x)))} /></td>
                    <td><span className="font-mono text-[12px] text-fg3">{shortHash(r.hash)}</span></td>
                    <td>{!v ? null : v.ok ? <span className="inline-flex items-center gap-2 align-top text-ok"><ShieldCheck {...icon} />Valid</span>
                      : v.selfOk ? <span className="inline-flex items-center gap-2 align-top text-check"><TriangleAlert {...icon} />After a broken link</span>
                        : <span className="inline-flex items-center gap-2 align-top text-missing"><CircleX {...icon} className="flex-none" />{!v.hashOk ? 'Content was changed' : !v.linkOk ? 'Link is broken' : 'Signature does not match'}</span>}</td></tr>
                );
              })}</tbody>
            </table></div>
          </>
        )}
      </Card>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[3fr_2fr]">
        <Card title="Rejected records">
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {rejected.map((x, i) => <li key={i} className="py-3"><p>{x.reason}</p><p className="text-[13px] text-fg3">{fmtDate(x.ts)}{x.record && x.record.bundle_id ? `, ${String(x.record.bundle_id)}` : ''}, sequence {x.record ? String(x.record.seq) : '–'}</p></li>)}
            {!rejected.length && <li className="text-fg3">Nothing has been rejected. The Security cases on the Sensor page show how it works</li>}
          </ul>
        </Card>
        <PasteRecord />
      </div>
      <p className="hint">SHA-256 runs in {hashchain.activeEngine() === 'subtle' ? 'Web Crypto' : 'the built-in JavaScript version'}. The signing key is a public demo key and protects nothing. In the proposed design the server makes these checks</p>
    </Page>
  );
}
