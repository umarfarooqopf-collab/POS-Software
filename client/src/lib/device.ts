import { db, getMeta, setMeta } from './db';
import { uuid } from './util';

let deviceId = '';
let prefix = '';

/** Called once before the app renders. */
export async function initDevice() {
  deviceId = await getMeta<string>('device_id', '');
  if (!deviceId) {
    deviceId = localStorage.getItem('pos_device_id') || uuid();
    await setMeta('device_id', deviceId);
  }
  localStorage.setItem('pos_device_id', deviceId);
  prefix = await getMeta<string>('device_prefix', '');
}

export const getDeviceId = () => deviceId;
export const getPrefix = () => prefix;
export async function setPrefix(p: string) {
  prefix = p;
  await setMeta('device_prefix', p);
}

/** Next invoice number for this terminal, e.g. T2-00057. Runs in a transaction so two tabs never share a number. */
export async function nextOrderNo(): Promise<string> {
  const n = await db.transaction('rw', db.meta, async () => {
    const cur = await getMeta<number>('invoice_counter', 0);
    await setMeta('invoice_counter', cur + 1);
    return cur + 1;
  });
  return `${prefix || 'T0'}-${String(n).padStart(5, '0')}`;
}
