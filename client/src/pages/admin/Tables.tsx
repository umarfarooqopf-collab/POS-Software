import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type DiningTable } from '../../lib/db';
import { useOccupiedTables } from '../../lib/hooks';
import { money } from '../../lib/util';
import { Badge, Btn, Empty, Field, Modal, inputCls, toast, useBusy } from '../../components/ui';
import { adminSave } from './Menu';

export function TablesAdmin() {
  const tables = useLiveQuery(() => db.dining_tables.toArray(), [], []);
  const occupied = useOccupiedTables();
  const [edit, setEdit] = useState<Partial<DiningTable> | null>(null);
  const [busy, run] = useBusy();
  const list = tables.filter((t) => !t.deleted_at).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const free = list.filter((t) => t.active && !occupied.has(t.id)).length;
  return (
    <div className="mx-auto max-w-4xl p-3">
      <div className="mb-3 flex items-center gap-3">
        <Btn kind="primary" onClick={() => setEdit({ name: `Table ${list.length + 1}`, area: list[list.length - 1]?.area || 'Hall', seats: 4, sort_order: list.length + 1, active: 1 })}>+ Add table</Btn>
        <span className="text-slate-600"><Badge color="green">{free} free</Badge> <Badge color="red">{occupied.size} occupied</Badge></span>
      </div>
      {list.length === 0 ? <Empty>No tables yet.</Empty> : (
        <div className="overflow-hidden rounded-xl bg-white shadow-sm">
          {list.map((t) => {
            const occ = occupied.get(t.id);
            return (
              <div key={t.id} className="flex items-center gap-3 border-b px-3 py-2 last:border-0">
                <div className="flex-1">
                  <div className="font-bold">{t.name} {!t.active && <Badge color="slate">disabled</Badge>}</div>
                  <div className="text-sm text-slate-500">{t.area || 'No area'} · {t.seats} seats</div>
                </div>
                {occ ? <Badge color="red">occupied · {occ.order_no} · {money(occ.total)}</Badge> : <Badge color="green">free</Badge>}
                <Btn onClick={() => setEdit(t)}>Edit</Btn>
                <Btn kind="danger" disabled={busy || !!occ} onClick={() => confirm(`Delete ${t.name}?`) && run(async () => { await adminSave(`/admin/tables/${t.id}`, 'DELETE'); toast('Deleted'); })}>Delete</Btn>
              </div>
            );
          })}
        </div>
      )}
      {edit && <TableForm initial={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function TableForm({ initial, onClose }: { initial: Partial<DiningTable>; onClose: () => void }) {
  const [f, setF] = useState(initial);
  const [busy, run] = useBusy();
  return (
    <Modal title={f.id ? 'Edit table' : 'New table'} onClose={onClose}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={busy} onClick={() => run(async () => {
        await adminSave(f.id ? `/admin/tables/${f.id}` : '/admin/tables', f.id ? 'PUT' : 'POST', f);
        toast('Saved', 'success');
        onClose();
      })}>Save</Btn></>}>
      <Field label="Name / number"><input className={inputCls} value={f.name || ''} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
      <Field label="Area" hint="e.g. Hall, Family, Roof"><input className={inputCls} value={f.area || ''} onChange={(e) => setF({ ...f, area: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Seats"><input className={inputCls} inputMode="numeric" value={f.seats ?? 4} onChange={(e) => setF({ ...f, seats: Number(e.target.value) || 1 })} /></Field>
        <Field label="Sort order"><input className={inputCls} inputMode="numeric" value={f.sort_order ?? 0} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) || 0 })} /></Field>
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked ? 1 : 0 })} /> In use</label>
    </Modal>
  );
}
