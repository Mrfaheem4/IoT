import { GraduationCap, Building2, Users, Undo2, CircleX, Check, TriangleAlert, Clock } from 'lucide-react';
import { useStore, stageSlots } from '../lib/store.js';
import { papers } from '../lib/core.js';
import { Count, Result, fmtG, fmtTime, icon } from './ui.jsx';

const ICON = { hall: GraduationCap, office_in: Building2, faculty: Users, office_out: Undo2 };

/* The four handovers of one bundle, with the link where papers were lost marked by colour, a cross and words. */
export default function Handover({ bundle }) {
  const types = useStore((s) => s.types);
  const slots = stageSlots(bundle);
  const lost = slots.find((s) => s.drop);
  const last = [...slots].reverse().find((s) => s.record);
  const word = lost ? papers.noun(types, lost.record.paper_type, lost.drop.n, lost.record.mode) : '';
  // Only claim what the weighings support: a CHECK cannot be compared, and one weighing has nothing to compare with.
  const weighed = slots.filter((s) => s.record).map((s) => s.record);
  const [Icon, text] = weighed.some((r) => r.result === 'CHECK') ? [TriangleAlert, 'A weighing needs a recount before the handovers can be compared']
    : weighed.length < 2 ? [Clock, 'Weigh the next handover to compare the two'] : [Check, 'No loss found between the handovers weighed so far'];
  return (
    <div>
      <ol className="grid grid-cols-4">
        {slots.map((s, i) => {
          const I = ICON[s.stage], r = s.record;
          return (
            <li key={s.stage} className="relative min-w-0 pr-3">
              {i > 0 && <span aria-hidden="true" className={`absolute right-full top-[19px] w-[calc(100%-40px)] ${s.drop ? 'border-t-2 border-missing' : r ? 'border-t-2 border-fg3' : 'border-t-2 border-dashed border-line-strong'}`} />}
              {s.drop && <span className="absolute right-full top-[7px] mr-[calc(50%-20px)] flex translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-md border border-missing bg-surface px-1.5 text-[13px] leading-6 text-missing"><CircleX {...icon} />{s.drop.approx ? '~' : ''}{s.drop.n} lost</span>}
              <span className={`flex size-10 items-center justify-center rounded-full border ${r ? 'border-transparent bg-raised-hover text-fg' : 'border-dashed border-line-strong text-fg3'} ${last === s ? 'picked' : ''}`}><I {...icon} size={18} /></span>
              <p className={`mt-3 truncate ${r ? 'font-semibold' : 'text-fg3'}`}>{s.label}</p>
              {r ? (<><p className="mt-0.5"><Count r={r} /></p><p className="text-[13px] text-fg3">{fmtG(r.net_g)} at {fmtTime(r.ts)}</p><Result v={{ ...r, k: r.missing }} className="mt-1 text-[13px]" /></>)
                : <p className="mt-0.5 text-[13px] text-fg3">Not weighed yet</p>}
            </li>
          );
        })}
      </ol>
      {bundle && (
        <p className={`mt-5 flex items-start gap-2 rounded-control px-3 py-3 ${lost ? 'border border-missing/50 text-fg' : 'bg-deep text-fg2'}`} data-testid="handover-summary">
          {lost ? <><CircleX {...icon} className="mt-0.5 flex-none text-missing" /><span><b>{lost.drop.approx ? 'About ' : ''}{lost.drop.n} {word} lost between {lost.from} and {lost.label}.</b> Recount by hand, then escalate.</span></>
            : <><Icon {...icon} className="mt-0.5 flex-none" />{text}</>}
        </p>
      )}
    </div>
  );
}
