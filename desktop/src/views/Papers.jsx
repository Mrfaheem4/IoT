import { useMemo, useState } from 'react';
import { Plus, Download, Search, Scale, Pencil, X, RotateCcw } from 'lucide-react';
import { Page, Segment, Field, NumInput, Dialog, Result, Count, icon, fmtG, fmtUnit, fmtDate } from '../components/ui.jsx';
import { useStore, can, openForm, closeForm, saveRecord, deleteRecord, saveType, deleteType, recordForReading, toast, go } from '../lib/store.js';
import { papers, STAGES, STAGE_LABELS, scaleName } from '../lib/core.js';
import { saveCsv } from '../lib/native.js';

const asVerdict = (r) => ({ ...r, k: r.missing, extra: r.result === 'EXTRA' && r.count ? r.count - r.expected : 0 });

/* ---------- the record form ---------- */
function RecordForm({ draft, id }) {
  const { types, lastRecord, records } = useStore();
  const [d, setD] = useState(draft);
  const [tried, setTried] = useState(false);
  const [sure, setSure] = useState(false);
  const type = papers.findType(types, d.paper_type);
  const check = papers.validateDraft(d, types);
  const err = (k) => (tried ? check.errors[k] : null);
  const v = type && check.ok ? papers.judge(d, type) : null;
  // Changing what the scale measured means the numbers are no longer the scale's.
  const measured = (patch) => setD((x) => ({ ...x, ...patch, reading: null }));
  const usable = lastRecord && !papers.sameReading(lastRecord, d.reading) && !recordForReading(records, lastRecord) ? lastRecord : null;
  const submit = (e) => { e.preventDefault(); setTried(true); if (check.ok) saveRecord(d, id); };
  const inv = (k) => ({ 'aria-invalid': !!err(k), 'aria-describedby': err(k) ? `r-${k}-err` : undefined });
  return (
    <Dialog title={id ? `Edit ${records.find((r) => r.id === id)?.code || 'record'}` : 'New paper record'} onClose={closeForm}>
      <form onSubmit={submit} noValidate className="space-y-5" data-testid="record-form">
        {d.reading ? (
          <p className="flex items-center gap-2 rounded-control bg-deep px-3 py-2.5 text-fg2"><Scale {...icon} className="flex-none" /><span className="flex-1">Weighed on {scaleName(d.reading.scale_id)}, {fmtDate(d.reading.ts)} (simulated)</span><button type="button" className="icon-btn !size-6" onClick={() => measured({})} aria-label="Detach the scale reading"><X {...icon} /></button></p>
        ) : usable && (
          <button type="button" className="btn w-full" onClick={() => setD({ ...papers.draftFromReading(usable, types), note: d.note })}><Scale {...icon} />Use the latest reading, {fmtG(usable.net_g)} of {usable.bundle_id}</button>
        )}
        <div className="grid grid-cols-2 gap-x-5 gap-y-5">
          <Field label="Paper type" id="r-paper_type" error={err('paper_type')} hint={type && (type.counting === 'estimate' ? `Loose sheets, ${fmtUnit(type.unit_g)} each. The count is an estimate` : `${fmtUnit(type.unit_g)} each, counted exactly`)}>
            <select id="r-paper_type" className="input" value={d.paper_type} {...inv('paper_type')} onChange={(e) => { const t = papers.findType(types, e.target.value); measured({ paper_type: t.slug, expected: t.expected }); }}>
              {!type && <option value="">Choose</option>}{types.map((t) => <option key={t.slug} value={t.slug}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="Bundle ID" id="r-bundle_id" error={err('bundle_id')} hint="A code for the bundle, such as DEMO-0007">
            <input id="r-bundle_id" className="input" autoFocus={!d.reading} value={d.bundle_id} {...inv('bundle_id')} onChange={(e) => measured({ bundle_id: e.target.value.trim() })} />
          </Field>
          <Field label="Handover" id="r-stage" error={err('stage')}><select id="r-stage" className="input" value={d.stage} onChange={(e) => measured({ stage: e.target.value })}>{STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}</select></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Expected count" id="r-expected" error={err('expected')}><NumInput id="r-expected" min="1" value={d.expected} {...inv('expected')} onChange={(x) => measured({ expected: x })} /></Field>
            <Field label="Weight (g)" id="r-net_g" error={err('net_g')}><NumInput id="r-net_g" min="0" step="0.1" value={d.net_g} {...inv('net_g')} onChange={(x) => measured({ net_g: x })} /></Field>
          </div>
        </div>
        <Field label="Note" id="r-note" error={err('note')} hint="Optional. Never enter student names or roll numbers"><input id="r-note" className="input" maxLength={240} value={d.note} {...inv('note')} onChange={(e) => setD({ ...d, note: e.target.value })} /></Field>
        <div className="flex min-h-6 items-center gap-3 border-t border-line pt-5" aria-live="polite" data-testid="form-verdict">
          <span className="text-fg3">Result</span>{v ? <><Result v={v} /><Count r={v} /></> : <span className="text-fg2">{d.net_g === null ? 'Not weighed. You can add the weight later' : 'Fill in the fields above'}</span>}
        </div>
        <div className="flex items-center gap-2">
          {id && (sure ? <button type="button" className="btn text-missing" onClick={() => deleteRecord(id)}>Delete for good</button> : <button type="button" className="btn btn-quiet" onClick={() => setSure(true)}>Delete</button>)}
          <button type="button" className="btn ml-auto" onClick={closeForm}>Cancel</button><button className="btn btn-primary">Save record</button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- paper types ---------- */
function TypeForm({ initial, onClose }) {
  const types = useStore((s) => s.types);
  const [t, setT] = useState(initial);
  const [tried, setTried] = useState(false);
  const isNew = !initial.slug;
  const slug = t.slug || papers.slugify(t.label);
  const check = papers.validateType(t, types.filter((x) => x.slug !== initial.slug));
  const err = (k) => (tried ? check.errors[k] : null);
  const loose = initial.builtin && initial.counting === 'estimate';
  const std = initial.builtin && papers.findType(papers.defaultTypes(), initial.slug);
  return (
    <Dialog title={isNew ? 'New paper type' : initial.label} onClose={onClose}>
      <form noValidate className="space-y-5" data-testid="type-form" onSubmit={(e) => { e.preventDefault(); setTried(true); if (check.ok) { saveType(t, initial.slug); onClose(); } }}>
        <Field label="Name" id="t-label" error={err('label')} hint={slug ? `Sent by scales as ${slug}` : undefined}><input id="t-label" className="input" autoFocus disabled={initial.builtin} value={t.label} onChange={(e) => setT({ ...t, label: e.target.value })} /></Field>
        <fieldset disabled={loose}><legend className="label">Counting</legend>
          <div className="grid grid-cols-2 gap-3">{[['exact', 'Exact count', 'Booklets and stapled papers, up to 99'], ['estimate', 'Estimate', 'Loose sheets, shown with ± uncertainty']].map(([k, a, b]) => (
            <label key={k} className={`rounded-control border border-line p-3 ${t.counting === k ? 'picked bg-raised' : ''} ${loose && k === 'exact' ? 'opacity-50' : ''}`}><input type="radio" name="counting" className="sr-only" checked={t.counting === k} onChange={() => setT({ ...t, counting: k })} /><span className="block font-semibold">{a}</span><span className="text-[13px] text-fg3">{b}</span></label>))}</div>
          {err('counting') && <p className="err">{err('counting')}</p>}
        </fieldset>
        <div className="grid grid-cols-3 gap-4">
          <Field label="Weight of one (g)" id="t-unit_g" error={err('unit_g')}><NumInput id="t-unit_g" min="0.5" step="0.01" value={t.unit_g} onChange={(x) => setT({ ...t, unit_g: x })} /></Field>
          <Field label="Usual count" id="t-expected" error={err('expected')}><NumInput id="t-expected" min="1" value={t.expected} onChange={(x) => setT({ ...t, expected: x })} /></Field>
          {t.counting === 'estimate' && <Field label="Sample size" id="t-n_sample" error={err('n_sample')}><NumInput id="t-n_sample" min="10" value={t.n_sample} onChange={(x) => setT({ ...t, n_sample: x })} /></Field>}
        </div>
        <p className="hint">Weigh your own stock on the Calibration page to set this weight. Records already saved keep the weight they were made with</p>
        <div className="flex gap-2">
          {!initial.builtin && !isNew && <button type="button" className="btn btn-quiet" onClick={() => { deleteType(initial.slug); toast(`${initial.label} removed`); onClose(); }}>Remove type</button>}
          {std && <button type="button" className="btn btn-quiet" onClick={() => setT(std)}><RotateCcw {...icon} />Standard values</button>}
          <button type="button" className="btn ml-auto" onClick={onClose}>Cancel</button><button className="btn btn-primary">Save type</button>
        </div>
      </form>
    </Dialog>
  );
}

function Types() {
  const { types, role, records } = useStore();
  const [edit, setEdit] = useState(null);
  const allowed = can(role, 'record');
  return (
    <>
      <section className="card !p-0"><div className="overflow-x-auto"><table className="table min-w-[760px]">
        <thead><tr><th className="!pl-5">Paper type</th><th>Counting</th><th className="num">Weight of one</th><th className="num">Usual count</th><th className="num">Sample</th><th className="num">Records</th><th className="w-14" /></tr></thead>
        <tbody>{types.map((t) => (
          <tr key={t.slug}><td className="!pl-5"><span className="font-semibold">{t.label}</span>{!t.builtin && <span className="ml-2 text-[13px] text-fg3">custom</span>}</td><td className="text-fg2">{t.counting === 'exact' ? 'Exact' : 'Estimate ±'}</td>
            <td className="num">{fmtUnit(t.unit_g)}</td><td className="num">{t.expected}</td><td className="num">{t.counting === 'estimate' ? `${t.n_sample} sheets` : '–'}</td><td className="num">{records.filter((r) => r.paper_type === t.slug).length}</td>
            <td><button className="icon-btn" disabled={!allowed} onClick={() => setEdit(t)} aria-label={`Edit ${t.label}`}><Pencil {...icon} /></button></td></tr>
        ))}</tbody>
      </table></div></section>
      <div><button className="btn" disabled={!allowed} onClick={() => setEdit({ label: '', unit_g: null, expected: 30, counting: 'exact', n_sample: 20, builtin: false })} data-testid="new-type"><Plus {...icon} />New paper type</button></div>
      {edit && <TypeForm initial={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

/* ---------- the list ---------- */
const NONE = { q: '', type: '', stage: '', result: '', period: '' };
function since(p) {
  if (!p) return null;
  const d = new Date(); d.setHours(0, 0, 0, 0);
  if (p === 'week') d.setDate(d.getDate() - 6);
  return d.toISOString();
}

function Records() {
  const { records, types, role } = useStore();
  const [f, setF] = useState(NONE);
  const on = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const list = useMemo(() => papers.filterRecords(records, { ...f, since: since(f.period) }), [records, f]);
  const filtered = Object.values(f).some(Boolean);
  // Types that were removed can still be filtered if records use them.
  const typeOptions = [...new Map([...types.map((t) => [t.slug, t.label]), ...records.map((r) => [r.paper_type, r.type_label])]).entries()];
  const csv = async () => { const r = await saveCsv(`paper-records-${new Date().toISOString().slice(0, 10)}.csv`, papers.toCSV(list)); if (r.ok) toast(`${list.length} ${list.length === 1 ? 'record' : 'records'} saved to ${r.path}`); };
  const allowed = can(role, 'record');

  if (!records.length) {
    return (
      <section className="card flex flex-col items-center gap-4 py-16 text-center">
        <p className="max-w-[46ch] text-fg2">Record each bundle of papers at every handover, with its type, expected count and weight. Records stay on this computer</p>
        <div className="flex gap-2"><button className="btn btn-primary" disabled={!allowed} onClick={() => openForm()} data-testid="new-record"><Plus {...icon} />New record</button><button className="btn" onClick={() => go('sensor')}>Weigh a bundle</button></div>
      </section>
    );
  }
  return (
    <>
      <div className="no-print flex flex-wrap items-center gap-2" role="search">
        <div className="relative min-w-52 flex-1"><Search {...icon} className="pointer-events-none absolute left-3 top-2.5 text-fg3" /><input className="input !pl-9" type="search" placeholder="Search" aria-label="Search records" value={f.q} onChange={on('q')} /></div>
        <select className="input !w-44" aria-label="Paper type" value={f.type} onChange={on('type')}><option value="">All paper types</option>{typeOptions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select className="input !w-44" aria-label="Handover" value={f.stage} onChange={on('stage')}><option value="">All handovers</option>{STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}</select>
        <select className="input !w-40" aria-label="Result" value={f.result} onChange={on('result')}><option value="">All results</option><option value="OK">OK</option><option value="WITHIN">Within tolerance</option><option value="MISSING">Missing</option><option value="EXTRA">Extra</option><option value="CHECK">Check</option><option value="none">Not weighed</option></select>
        <select className="input !w-32" aria-label="Period" value={f.period} onChange={on('period')}><option value="">Any date</option><option value="today">Today</option><option value="week">Last 7 days</option></select>
        <button className="btn" disabled={!can(role, 'export') || !list.length} onClick={csv} data-testid="export"><Download {...icon} />Export {filtered ? list.length : 'CSV'}</button>
        <button className="btn btn-primary" disabled={!allowed} onClick={() => openForm()} data-testid="new-record"><Plus {...icon} />New record</button>
      </div>
      <section className="card !p-0">
        {list.length ? (
          <div className="overflow-x-auto"><table className="table min-w-[980px]" data-testid="records">
            <thead><tr><th className="!pl-5">Record</th><th>Saved</th><th>Bundle</th><th>Paper type</th><th>Handover</th><th className="num">Weight</th><th className="num">Count</th><th>Result</th><th>Weighed</th><th className="w-14" /></tr></thead>
            <tbody>{list.map((r) => (
              <tr key={r.id} className="hover:bg-raised"><td className="!pl-5 font-semibold">{r.code}</td><td className="whitespace-nowrap text-fg2">{fmtDate(r.created_at)}</td>
                <td className="max-w-56"><span className="block truncate">{r.bundle_id}</span>{r.note && <span className="block truncate text-[13px] text-fg3" title={r.note}>{r.note}</span>}</td><td>{r.type_label}</td><td>{STAGE_LABELS[r.stage]}</td>
                <td className="num">{fmtG(r.net_g)}</td><td className="num"><Count r={r} /></td><td><Result v={asVerdict(r)} /></td><td className="whitespace-nowrap text-fg3">{r.reading ? scaleName(r.reading.scale_id) : r.net_g === null ? '–' : 'By hand'}</td>
                <td><button className="icon-btn" disabled={!allowed} aria-label={`Edit ${r.code}`} onClick={() => openForm({ paper_type: papers.findType(types, r.paper_type) ? r.paper_type : '', bundle_id: r.bundle_id, stage: r.stage, expected: r.expected, net_g: r.net_g, note: r.note, reading: r.reading }, r.id)}><Pencil {...icon} /></button></td></tr>
            ))}</tbody>
          </table></div>
        ) : <p className="px-5 py-12 text-center text-fg3">No record matches. <button className="text-fg underline underline-offset-4" onClick={() => setF(NONE)}>Clear the filters</button></p>}
      </section>
      <p className="hint">{list.length} of {records.length} records. Loose sheets are weighed, so their count is always an estimate with ±</p>
    </>
  );
}

export default function Papers() {
  const editing = useStore((s) => s.editing);
  const [tab, setTab] = useState('records');
  return (
    <Page title="Papers" actions={<Segment label="Show" value={tab} onChange={setTab} options={[['records', 'Records'], ['types', 'Paper types']]} />}>
      {tab === 'records' ? <Records /> : <Types />}
      {editing && <RecordForm key={editing.id || 'new'} {...editing} />}
    </Page>
  );
}
