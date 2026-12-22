import { ChevronLeft, ChevronRight } from 'lucide-react';
import { icon } from './ui.jsx';
import { useStore, selectBundle } from '../lib/store.js';

/* Which bundle the page is about. Newest first. */
export default function BundlePicker() {
  const { order, selected } = useStore();
  const i = order.indexOf(selected);
  if (!order.length) return null;
  return (
    <div className="flex items-center gap-1">
      <button className="icon-btn" disabled={i >= order.length - 1} onClick={() => selectBundle(order[i + 1])} aria-label="Older bundle"><ChevronLeft {...icon} /></button>
      <select className="input !w-52" value={selected || ''} onChange={(e) => selectBundle(e.target.value)} aria-label="Bundle">{order.map((id) => <option key={id}>{id}</option>)}</select>
      <button className="icon-btn" disabled={i <= 0} onClick={() => selectBundle(order[i - 1])} aria-label="Newer bundle"><ChevronRight {...icon} /></button>
    </div>
  );
}
