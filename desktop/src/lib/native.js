/* The bridge to the Electron main process. In a plain browser (vite on its own) the data
   files fall back to localStorage and the Velxio panel is unavailable. */
const d = typeof window !== 'undefined' ? window.desktop : null;
export const hasDesktop = !!(d && d.isDesktop);
const KEY = (n) => 'ecs-data-' + n;

export async function loadData(name) {
  if (hasDesktop) return d.loadData(name);
  try { return { data: JSON.parse(localStorage.getItem(KEY(name))), recovered: false }; } catch { return { data: null, recovered: true }; }
}

export async function saveData(name, data) {
  if (hasDesktop) return d.saveData(name, data);
  localStorage.setItem(KEY(name), JSON.stringify(data));
  return { ok: true };
}

export function saveDataNow(name, data) {
  if (hasDesktop) return d.saveDataNow(name, data);
  localStorage.setItem(KEY(name), JSON.stringify(data));
  return true;
}

/* CSV files start with a BOM so that Excel reads the ± sign correctly. */
export async function saveCsv(name, text) {
  const body = '\ufeff' + text;
  if (hasDesktop) return d.saveFile({ name, text: body, filter: { name: 'CSV', extensions: ['csv'] } });
  const url = URL.createObjectURL(new Blob([body], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { ok: true, path: name };
}

export async function savePdf(name) {
  if (hasDesktop) return d.savePdf(name);
  window.print();
  return { ok: false };
}

export const velxioApi = hasDesktop ? d : null;
export const appInfo = () => (hasDesktop ? d.info() : Promise.resolve({ version: 'browser preview', dataDir: 'this browser' }));
