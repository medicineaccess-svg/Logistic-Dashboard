import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Download, FileSpreadsheet, Pencil, Plus, RotateCcw, Search, Upload, UserCheck, UserX, Users } from 'lucide-react';
import { readSheet } from 'read-excel-file/browser';
import writeXlsxFile from 'write-excel-file/browser';
import { STAGES, type Stage } from '../lib/constants';
import { notify } from '../lib/errors';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, StageBadge, cx } from '../components/ui';
import { bdApi, errMsg, DEPT_NAME, fmtIST, useBdData, type BdEmployee, type BdOrder, type BdSnapshot, type ImportResult } from './api';
import { DelayBadge, LoadState, Stat, TableWrap, Tabs, downloadRows } from './common';

const SECTIONS = [
  { to: '/bd', label: 'BD Directory', end: true },
  { to: '/bd/new', label: '+ Add New BD' },
  { to: '/bd/upload', label: 'Bulk Upload BD' },
  { to: '/bd/assign', label: 'Order Assignment' },
  { to: '/bd/performance', label: 'BD Performance' },
  { to: '/bd/inactive', label: 'Inactive BD Employees' },
];

export function BdManagement() {
  const { data, error, loading, reload } = useBdData();
  const { pathname } = useLocation();
  const section = pathname.replace(/^\/bd\/?/, '') || 'directory';
  const unassigned = data?.orders.filter((o) => !o.bd_id && o.delay !== 'Delivered').length;

  return (
    <>
      <PageHeader title="BD Management" subtitle="Register BD employees once, assign every order to a BD owner, and track BD-wise performance." />
      <Tabs items={SECTIONS.map((s) => (s.to === '/bd/assign' && unassigned ? { ...s, count: unassigned } : s))} />
      <LoadState loading={loading} error={error} onRetry={reload}>
        {data && (
          <>
            {section === 'directory' && <Directory data={data} reload={reload} status="Active" />}
            {section === 'new' && <EmployeeForm data={data} onSaved={reload} />}
            {section === 'upload' && <BulkUpload data={data} onDone={reload} />}
            {section === 'assign' && <Assignment data={data} reload={reload} />}
            {section === 'performance' && <Performance data={data} />}
            {section === 'inactive' && <Directory data={data} reload={reload} status="Inactive" />}
          </>
        )}
      </LoadState>
    </>
  );
}

/* ----------------------------------------------------------------- Directory */

function Directory({ data, reload, status }: { data: BdSnapshot; reload: () => void; status: 'Active' | 'Inactive' }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [manager, setManager] = useState('');
  const [view, setView] = useState<BdEmployee | null>(null);
  const [edit, setEdit] = useState<BdEmployee | null>(null);
  const [deactivate, setDeactivate] = useState<BdEmployee | null>(null);

  const managers = useMemo(() => [...new Set(data.employees.map((e) => e.reporting_manager).filter(Boolean) as string[])].sort(), [data.employees]);
  const list = data.employees.filter((e) => {
    if (e.status !== status) return false;
    if (dept && e.department !== dept) return false;
    if (manager && e.reporting_manager !== manager) return false;
    const t = q.trim().toLowerCase();
    return !t || [e.full_name, e.employee_id, e.email, e.mobile_number, e.whatsapp_number].some((v) => v?.toLowerCase().includes(t));
  });

  const reactivate = async (e: BdEmployee) => {
    try {
      await bdApi.setStatus(e.id, 'Active');
      notify.success(`${e.full_name} is active again.`);
      reload();
    } catch (err) {
      notify.error(errMsg(err));
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, Employee ID, email or phone…" className="pl-8" aria-label="Search employees" />
        </div>
        <Select value={dept} onChange={(e) => setDept(e.target.value)} className="!w-auto" aria-label="Department">
          <option value="">All departments</option>
          <option value="NPP">NPP</option>
          <option value="RARE_DISEASE">Rare Disease</option>
          <option value="BOTH">Both</option>
        </Select>
        <Select value={manager} onChange={(e) => setManager(e.target.value)} className="!w-auto max-w-[200px]" aria-label="Reporting manager">
          <option value="">All managers</option>
          {managers.map((m) => <option key={m}>{m}</option>)}
        </Select>
        <span className="text-xs text-muted">{list.length} {status === 'Active' ? 'active' : 'inactive'} employees</span>
        {status === 'Active' && <Button variant="primary" onClick={() => navigate('/bd/new')}><Plus className="h-4 w-4" /> Add New BD</Button>}
      </div>
      {list.length === 0 ? (
        <Empty title={status === 'Active' ? 'No BD employees match' : 'No inactive BD employees'} />
      ) : (
        <TableWrap>
          <table className="data">
            <thead>
              <tr>
                <th>Employee ID</th><th>BD Employee Name</th><th>Email</th><th>Mobile</th><th>WhatsApp</th><th>Department</th>
                <th>Designation</th><th>Reporting Manager</th><th className="text-right">Total orders</th><th className="text-right">Active</th><th>Status</th><th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap font-mono text-xs font-semibold text-navy-800">{e.employee_id}</td>
                  <td className="whitespace-nowrap font-medium text-ink">{e.full_name}</td>
                  <td className="text-muted">{e.email ?? '—'}</td>
                  <td className="tnum whitespace-nowrap text-muted">{e.mobile_number}</td>
                  <td className="tnum whitespace-nowrap">{e.whatsapp_number}{!e.whatsapp_enabled && <span className="ml-1 text-xs text-muted">(off)</span>}</td>
                  <td>{DEPT_NAME[e.department]}</td>
                  <td className="max-w-[180px] truncate text-muted">{e.designation ?? '—'}</td>
                  <td className="whitespace-nowrap text-muted">{e.reporting_manager ?? '—'}</td>
                  <td className="tnum text-right">{e.total_orders}</td>
                  <td className="tnum text-right font-semibold">{e.active_orders}</td>
                  <td><Badge tone={e.status === 'Active' ? 'green' : 'slate'}>{e.status}</Badge></td>
                  <td className="whitespace-nowrap text-right">
                    <button className="px-1.5 text-xs text-navy-600 hover:underline" onClick={() => setView(e)}>View</button>
                    <button className="px-1.5 text-xs text-navy-600 hover:underline" onClick={() => setEdit(e)}>Edit</button>
                    {status === 'Active' ? (
                      <>
                        <button className="px-1.5 text-xs text-navy-600 hover:underline" onClick={() => navigate(`/bd/assign?bd=${e.id}`)}>Assign orders</button>
                        <button className="px-1.5 text-xs text-navy-600 hover:underline" onClick={() => navigate(`/bd/performance?bd=${e.id}`)}>Performance</button>
                        <button className="px-1.5 text-xs text-err hover:underline" onClick={() => setDeactivate(e)}>Deactivate</button>
                      </>
                    ) : (
                      <button className="px-1.5 text-xs text-ok hover:underline" onClick={() => reactivate(e)}>Reactivate</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {view && <ProfileModal emp={view} data={data} onClose={() => setView(null)} />}
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={`Edit ${edit.full_name}`} wide>
          <EmployeeForm data={data} employee={edit} onSaved={() => { setEdit(null); reload(); }} onCancel={() => setEdit(null)} embedded />
        </Modal>
      )}
      {deactivate && <DeactivateModal emp={deactivate} data={data} onClose={() => setDeactivate(null)} onDone={() => { setDeactivate(null); reload(); }} />}
    </Card>
  );
}

function ProfileModal({ emp, data, onClose }: { emp: BdEmployee; data: BdSnapshot; onClose: () => void }) {
  const orders = data.orders.filter((o) => o.bd_id === emp.id);
  const rows: [string, string][] = [
    ['Employee ID', emp.employee_id], ['Department', DEPT_NAME[emp.department]], ['Designation', emp.designation ?? '—'],
    ['Email', emp.email ?? '—'], ['Mobile', emp.mobile_number], ['WhatsApp', emp.whatsapp_number],
    ['Reporting manager', emp.reporting_manager ? `${emp.reporting_manager}${emp.reporting_manager_whatsapp ? ` (${emp.reporting_manager_whatsapp})` : ''}` : '—'],
    ['Joining date', fmtIST(emp.joining_date, false)], ['Status', emp.status], ['WhatsApp notifications', emp.whatsapp_enabled ? 'On' : 'Off'],
  ];
  return (
    <Modal open onClose={onClose} title={emp.full_name} wide>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="text-ink">{v}</dd></div>
        ))}
      </dl>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Assigned" value={emp.total_orders} tone="navy" />
        <Stat label="Active" value={emp.active_orders} />
        <Stat label="Delivered" value={emp.delivered_orders} tone="green" />
        <Stat label="Delayed" value={emp.delayed_orders} tone="red" />
      </div>
      <h3 className="mb-1 mt-4 text-sm font-bold text-navy-800">Assigned orders</h3>
      <OrderMiniTable orders={orders} />
    </Modal>
  );
}

function OrderMiniTable({ orders }: { orders: BdOrder[] }) {
  if (orders.length === 0) return <p className="text-sm text-muted">No orders assigned.</p>;
  return (
    <TableWrap className="max-h-72 rounded-lg border border-line">
      <table className="data">
        <thead><tr><th>Order</th><th>Patient</th><th>Medicine</th><th>Program</th><th>Stage</th><th className="text-right">Pending</th><th>Delay</th></tr></thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td className="whitespace-nowrap font-mono text-xs font-semibold text-navy-800">{o.code}</td>
              <td>{o.patient ?? '—'}</td>
              <td className="max-w-[160px] truncate">{o.medicine ?? '—'}</td>
              <td>{o.type}</td>
              <td><StageBadge stage={o.stage} /></td>
              <td className="tnum text-right">{o.pending ?? '—'}</td>
              <td><DelayBadge status={o.delay} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function DeactivateModal({ emp, data, onClose, onDone }: { emp: BdEmployee; data: BdSnapshot; onClose: () => void; onDone: () => void }) {
  const [choice, setChoice] = useState<'reassign' | 'keep'>(emp.active_orders > 0 ? 'reassign' : 'keep');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const others = data.employees.filter((e) => e.status === 'Active' && e.id !== emp.id);
  const submit = async () => {
    if (choice === 'reassign' && emp.active_orders > 0 && !to) return notify.error('Choose who takes over the active orders.');
    setBusy(true);
    try {
      const moved = await bdApi.setStatus(emp.id, 'Inactive', choice === 'reassign' && emp.active_orders > 0 ? to : null);
      notify.success(`${emp.full_name} deactivated${moved ? ` · ${moved} active orders reassigned` : ''}. History is kept.`);
      onDone();
    } catch (e) {
      notify.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={`Deactivate ${emp.full_name}?`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} onClick={submit}>Deactivate</Button></>}>
      <div className="space-y-3 text-sm text-ink">
        <p>Their past assignments and reports are kept. They stop receiving WhatsApp notifications.</p>
        {emp.active_orders > 0 ? (
          <>
            <p className="font-medium">They still own <b>{emp.active_orders}</b> active order{emp.active_orders === 1 ? '' : 's'}.</p>
            <label className="flex items-center gap-2"><input type="radio" checked={choice === 'reassign'} onChange={() => setChoice('reassign')} /> Reassign the active orders to:</label>
            {choice === 'reassign' && (
              <Select value={to} onChange={(e) => setTo(e.target.value)} aria-label="New BD owner">
                <option value="">Choose a BD employee…</option>
                {others.map((o) => <option key={o.id} value={o.id}>{o.full_name} ({o.employee_id})</option>)}
              </Select>
            )}
            <label className="flex items-center gap-2"><input type="radio" checked={choice === 'keep'} onChange={() => setChoice('keep')} /> Keep the orders under their name for now</label>
          </>
        ) : (
          <p className="text-muted">They have no active orders.</p>
        )}
      </div>
    </Modal>
  );
}

/* ----------------------------------------------------------------- Add / edit form */

const EMPTY = { employee_id: '', full_name: '', email: '', mobile_number: '', whatsapp_number: '', department: 'NPP', designation: '', reporting_manager: '', joining_date: '', status: 'Active' };

function EmployeeForm({ data, employee, onSaved, onCancel, embedded }: { data: BdSnapshot; employee?: BdEmployee; onSaved: () => void; onCancel?: () => void; embedded?: boolean }) {
  const navigate = useNavigate();
  const initial = employee
    ? { employee_id: employee.employee_id, full_name: employee.full_name, email: employee.email ?? '', mobile_number: employee.mobile_number, whatsapp_number: employee.whatsapp_number, department: employee.department, designation: employee.designation ?? '', reporting_manager: employee.reporting_manager ?? '', joining_date: employee.joining_date ?? '', status: employee.status }
    : EMPTY;
  const [f, setF] = useState(initial);
  const [waEnabled, setWaEnabled] = useState(employee?.whatsapp_enabled ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const validate = () => {
    const e: Record<string, string> = {};
    const phone = /^\+?[0-9]{10,15}$/;
    const clean = (s: string) => s.replace(/[^0-9+]/g, '');
    if (!f.full_name.trim()) e.full_name = 'BD Employee Name is required';
    if (!f.employee_id.trim()) e.employee_id = 'Employee ID is required';
    else if (data.employees.some((x) => x.employee_id.toUpperCase() === f.employee_id.trim().toUpperCase() && x.id !== employee?.id)) e.employee_id = 'This Employee ID already exists';
    if (!f.mobile_number.trim()) e.mobile_number = 'Mobile number is required';
    else if (!phone.test(clean(f.mobile_number))) e.mobile_number = 'Enter 10–15 digits, optional +';
    if (!f.whatsapp_number.trim()) e.whatsapp_number = 'WhatsApp number is required';
    else if (!phone.test(clean(f.whatsapp_number))) e.whatsapp_number = 'Enter 10–15 digits, optional + (e.g. +919812345678)';
    if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) e.email = 'Enter a valid email';
    else if (f.email && data.employees.some((x) => x.email?.toLowerCase() === f.email.trim().toLowerCase() && x.id !== employee?.id)) e.email = 'Email already used by another employee';
    const dupPhone = data.employees.find((x) => x.whatsapp_number === clean(f.whatsapp_number) && x.id !== employee?.id);
    if (!e.whatsapp_number && dupPhone) e.whatsapp_warning = `Note: ${dupPhone.full_name} has the same WhatsApp number.`;
    setErrors(e);
    return Object.keys(e).filter((k) => k !== 'whatsapp_warning').length === 0;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!validate()) return;
    setBusy(true);
    try {
      await bdApi.saveEmployee({ ...f, whatsapp_enabled: waEnabled }, employee?.id);
      notify.success(employee ? `${f.full_name} updated.` : `${f.full_name} added. They can now be picked as a BD owner.`);
      onSaved();
      if (!employee) {
        setF(EMPTY);
        navigate('/bd');
      }
    } catch (e) {
      notify.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const managers = data.employees.filter((e) => e.status === 'Active').map((e) => e.full_name);
  const body = (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="BD Employee Name *" error={errors.full_name}>
        <Input value={f.full_name} onChange={set('full_name')} placeholder="e.g. Rahul Sharma" autoFocus={!employee} className="!text-[15px]" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Employee ID *" error={errors.employee_id} hint="Unique, e.g. IK082"><Input value={f.employee_id} onChange={set('employee_id')} placeholder="IK082" /></Field>
        <Field label="Department *">
          <Select value={f.department} onChange={set('department')}>
            <option value="NPP">NPP</option><option value="RARE_DISEASE">Rare Disease</option><option value="BOTH">Both</option>
          </Select>
        </Field>
        <Field label="Mobile Number *" error={errors.mobile_number}><Input value={f.mobile_number} onChange={set('mobile_number')} placeholder="+919XXXXXXXXX" inputMode="tel" /></Field>
        <Field label="WhatsApp Number *" error={errors.whatsapp_number} hint={errors.whatsapp_warning}>
          <div className="flex gap-2">
            <Input value={f.whatsapp_number} onChange={set('whatsapp_number')} placeholder="+919XXXXXXXXX" inputMode="tel" />
            <Button type="button" variant="ghost" className="whitespace-nowrap text-xs" onClick={() => setF({ ...f, whatsapp_number: f.mobile_number })}>Same as mobile</Button>
          </div>
        </Field>
        <Field label="Official Email" error={errors.email}><Input type="email" value={f.email} onChange={set('email')} placeholder="name@ikrispharmanetwork.com" /></Field>
        <Field label="Designation"><Input value={f.designation} onChange={set('designation')} placeholder="BD Executive" /></Field>
        <Field label="Reporting Manager">
          <Input value={f.reporting_manager} onChange={set('reporting_manager')} list="bd-managers" placeholder="Start typing a name" />
          <datalist id="bd-managers">{managers.map((m) => <option key={m} value={m} />)}</datalist>
        </Field>
        <Field label="Joining Date"><Input type="date" value={f.joining_date} onChange={set('joining_date')} /></Field>
        {!employee && (
          <Field label="Employee Status">
            <Select value={f.status} onChange={set('status')}><option>Active</option><option>Inactive</option></Select>
          </Field>
        )}
        {employee && (
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={waEnabled} onChange={(e) => setWaEnabled(e.target.checked)} /> Send WhatsApp notifications to this employee
          </label>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
        <Button type="button" variant="ghost" onClick={() => { setF(initial); setErrors({}); }}><RotateCcw className="h-4 w-4" /> Reset</Button>
        <Button type="button" onClick={() => (onCancel ? onCancel() : navigate('/bd'))}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy}>Save BD Employee</Button>
      </div>
    </form>
  );
  if (embedded) return body;
  return (
    <Card title={<span className="flex items-center gap-2"><Users className="h-4 w-4" /> Add New BD Employee</span>} className="max-w-3xl">
      <div className="p-4">{body}</div>
    </Card>
  );
}

/* ----------------------------------------------------------------- Bulk upload */

const TEMPLATE_HEADERS = ['Employee ID', 'BD Name', 'Email', 'Mobile', 'WhatsApp', 'Department', 'Designation', 'Manager', 'Manager WhatsApp', 'Joining Date', 'Status'];
const HEADER_MAP: Record<string, string> = {
  'employee id': 'employee_id', 'emp id': 'employee_id', 'bd name': 'full_name', 'employee name': 'full_name', 'bd employee name': 'full_name', name: 'full_name',
  email: 'email', 'official email': 'email', mobile: 'mobile_number', 'mobile number': 'mobile_number', whatsapp: 'whatsapp_number', 'whatsapp number': 'whatsapp_number',
  department: 'department', designation: 'designation', manager: 'reporting_manager', 'reporting manager': 'reporting_manager', 'reporting manager name': 'reporting_manager',
  'manager whatsapp': 'reporting_manager_whatsapp', 'reporting manager whatsapp number': 'reporting_manager_whatsapp', 'joining date': 'joining_date', status: 'status', 'employee status': 'status',
};

function toCell(v: unknown, key: string): string {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  let s = String(v).trim();
  if (key === 'department') {
    const d = s.toLowerCase().replace(/[^a-z]/g, '');
    s = d === 'npp' ? 'NPP' : d.startsWith('rare') || d === 'recordati' ? 'RARE_DISEASE' : d === 'both' || d === '' ? (d ? 'BOTH' : '') : s;
  }
  if (key === 'status' && s) s = /^in/i.test(s) ? 'Inactive' : /^act/i.test(s) ? 'Active' : s;
  if (key === 'joining_date' && /^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(s)) {
    const [d, m, y] = s.split(/[/-]/);
    s = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  if ((key.includes('number') || key === 'mobile_number') && typeof v === 'number') s = String(Math.round(v));
  return s;
}

function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); out.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((c) => c.trim()));
}

function BulkUpload({ data, onDone }: { data: BdSnapshot; onDone: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<string>('');
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [mode, setMode] = useState<'new_only' | 'new_and_update'>('new_only');
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);

  const downloadTemplate = async (kind: 'xlsx' | 'csv') => {
    const sample = ['BD001', 'Rahul Sharma', 'rahul@example.com', '+919XXXXXXXXX', '+919XXXXXXXXX', 'NPP', 'BD Executive', 'Manager A', '+919XXXXXXXXX', '2026-01-01', 'Active'];
    if (kind === 'csv') return downloadRows('BD_Upload_Template.csv', TEMPLATE_HEADERS, [sample]);
    await writeXlsxFile([TEMPLATE_HEADERS.map((h) => ({ value: h, fontWeight: 'bold' as const })), sample.map((v) => ({ value: v }))], {
      sheet: 'BD Employees',
      columns: TEMPLATE_HEADERS.map(() => ({ width: 20 })),
    }).toFile('BD_Upload_Template.xlsx');
  };

  const onFile = async (f: File) => {
    setPreview(null); setResult(null); setRows(null); setMissing([]);
    if (f.size > 5 * 1024 * 1024) return notify.error('File is larger than 5 MB.');
    const isCsv = /\.csv$/i.test(f.name);
    if (!isCsv && !/\.xlsx$/i.test(f.name)) return notify.error('Upload an .xlsx or .csv file.');
    setFile(f.name);
    try {
      const table: unknown[][] = isCsv ? parseCsv(await f.text()) : ((await readSheet(f)) as unknown[][]);
      if (table.length < 2) return notify.error('The file has no data rows.');
      const headers = table[0].map((h) => HEADER_MAP[String(h ?? '').trim().toLowerCase()] ?? null);
      const need = ['employee_id', 'full_name', 'whatsapp_number'];
      const miss = need.filter((k) => !headers.includes(k));
      setMissing(miss);
      if (miss.length) return;
      const parsed = table.slice(1).map((r, i) => {
        const o: Record<string, unknown> = { _row: i + 2 };
        headers.forEach((k, j) => { if (k) o[k] = toCell(r[j], k); });
        return o;
      }).filter((o) => Object.entries(o).some(([k, v]) => k !== '_row' && v));
      setRows(parsed);
      setBusy(true);
      setPreview(await bdApi.importEmployees(parsed, mode, f.name, false));
    } catch (e) {
      notify.error(errMsg(e));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const rePreview = async (m: typeof mode) => {
    setMode(m);
    if (!rows) return;
    setBusy(true);
    try { setPreview(await bdApi.importEmployees(rows, m, file, false)); } catch (e) { notify.error(errMsg(e)); } finally { setBusy(false); }
  };

  const confirm = async () => {
    if (!rows) return;
    setBusy(true);
    try {
      const r = await bdApi.importEmployees(rows, mode, file, true);
      setResult(r);
      setPreview(null);
      notify.success(`Import finished: ${r.new} added, ${r.update} updated, ${r.invalid} failed.`);
      onDone();
    } catch (e) {
      notify.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const errorReport = (fails: ImportResult['failures']) =>
    downloadRows(`BD_import_errors_${new Date().toISOString().slice(0, 10)}.csv`, ['Row in file', 'Employee ID', 'BD Name', 'Reason'], fails.map((f) => [f.row, f.employee_id, f.name, f.reason]));

  const STATUS_LABEL = { new: 'New', update: 'Will update', unchanged: 'Already up to date', exists_skipped: 'Exists – skipped', invalid: 'Needs correction' } as const;
  const STATUS_TONE = { new: 'green', update: 'blue', unchanged: 'slate', exists_skipped: 'slate', invalid: 'red' } as const;

  return (
    <div className="space-y-4">
      <Card title="1. Download template · 2. Upload Excel/CSV · 3. Preview · 4. Confirm">
        <div className="flex flex-wrap items-center gap-2 p-4">
          <Button onClick={() => downloadTemplate('xlsx')}><Download className="h-4 w-4" /> Download BD Upload Template (.xlsx)</Button>
          <Button variant="ghost" onClick={() => downloadTemplate('csv')}><Download className="h-4 w-4" /> Template (.csv)</Button>
          <input ref={fileRef} type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          <Button variant="primary" loading={busy} onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" /> Upload Excel / CSV</Button>
          <span className="text-xs text-muted">Required columns: Employee ID, BD Name (or Employee Name), WhatsApp. Mobile defaults to WhatsApp if blank; Department defaults to Both.</span>
        </div>
        {missing.length > 0 && <p className="px-4 pb-4 text-sm text-err">The file is missing required column(s): {missing.map((m) => ({ employee_id: 'Employee ID', full_name: 'BD Name', whatsapp_number: 'WhatsApp' })[m] ?? m).join(', ')}. Use the template headings.</p>}
      </Card>

      {preview && (
        <Card title={<span className="flex items-center gap-2"><FileSpreadsheet className="h-4 w-4" /> Preview · {file}</span>}
          action={<div className="flex items-center gap-2 text-sm">
            <Select value={mode} onChange={(e) => rePreview(e.target.value as typeof mode)} className="!w-auto" aria-label="Import option">
              <option value="new_only">A. Add new employees only</option>
              <option value="new_and_update">B. Add new + update existing (by Employee ID)</option>
            </Select>
            <Button variant="primary" loading={busy} disabled={preview.new + preview.update === 0} onClick={confirm}>Confirm import</Button>
          </div>}>
          <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Total records" value={preview.total} tone="navy" />
            <Stat label="New (valid)" value={preview.new} tone="green" />
            <Stat label="Will update" value={preview.update} />
            <Stat label="Unchanged / skipped" value={preview.unchanged + preview.exists_skipped} tone="navy" />
            <Stat label="Duplicates in file" value={preview.duplicates} tone="amber" />
            <Stat label="Need correction" value={preview.invalid} tone="red" />
          </div>
          {preview.invalid > 0 && <div className="px-4 pb-2"><Button variant="ghost" onClick={() => errorReport(preview.failures)}><Download className="h-4 w-4" /> Download error report</Button></div>}
          <TableWrap>
            <table className="data">
              <thead><tr><th>Row</th><th>Result</th><th>Employee ID</th><th>BD Name</th><th>WhatsApp</th><th>Department</th><th>Designation</th><th>Problems / changes</th></tr></thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.row}>
                    <td className="tnum text-muted">{r.row}</td>
                    <td><Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge></td>
                    <td className="whitespace-nowrap font-mono text-xs">{r.data.employee_id ?? '—'}</td>
                    <td>{r.data.full_name ?? '—'}</td>
                    <td className="tnum">{r.data.whatsapp_number ?? '—'}</td>
                    <td>{DEPT_NAME[(r.data.department ?? 'BOTH') as 'BOTH'] ?? r.data.department}</td>
                    <td className="max-w-[180px] truncate text-muted">{r.data.designation ?? '—'}</td>
                    <td className="text-xs">
                      {r.errors.length > 0 && <span className="text-err">{r.errors.join('; ')}</span>}
                      {Object.entries(r.changes).map(([k, v]) => (
                        <div key={k} className="text-muted"><b className="text-ink">{k.replace(/_/g, ' ')}</b>: {String(v.from ?? '—')} → {String(v.to ?? '—')}</div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Card>
      )}

      {result && (
        <Card title="Import results">
          <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-5">
            <Stat label="Processed" value={result.total} tone="navy" />
            <Stat label="Added" value={result.new} tone="green" />
            <Stat label="Updated" value={result.update} />
            <Stat label="Skipped" value={result.unchanged + result.exists_skipped} tone="navy" />
            <Stat label="Failed" value={result.invalid} tone="red" />
          </div>
          {result.invalid > 0 && <div className="px-4 pb-4"><Button onClick={() => errorReport(result.failures)}><Download className="h-4 w-4" /> Download error report</Button></div>}
        </Card>
      )}

      <Card title="Import history">
        {data.imports.length === 0 ? <Empty title="No imports yet" /> : (
          <table className="data">
            <thead><tr><th>When</th><th>File</th><th>Option</th><th className="text-right">Total</th><th className="text-right">Added</th><th className="text-right">Updated</th><th className="text-right">Skipped</th><th className="text-right">Failed</th><th>By</th><th /></tr></thead>
            <tbody>
              {data.imports.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap">{fmtIST(l.imported_at)}</td>
                  <td>{l.file_name ?? '—'}</td>
                  <td className="text-muted">{l.mode === 'new_only' ? 'New only' : 'New + update'}</td>
                  <td className="tnum text-right">{l.total}</td><td className="tnum text-right text-ok">{l.added}</td><td className="tnum text-right">{l.updated}</td>
                  <td className="tnum text-right">{l.skipped}</td><td className="tnum text-right text-err">{l.failed}</td>
                  <td className="text-muted">{l.imported_by_name ?? '—'}</td>
                  <td>{l.failed > 0 && <button className="text-xs text-navy-600 hover:underline" onClick={() => errorReport(l.errors)}>Error report</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

/* ----------------------------------------------------------------- Order assignment */

function Assignment({ data, reload }: { data: BdSnapshot; reload: () => void }) {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [scope, setScope] = useState<'needs' | 'open' | 'all'>(params.get('bd') ? 'open' : 'needs');
  const ownerFilter = params.get('bd') ?? '';
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [stageFor, setStageFor] = useState<BdOrder | null>(null);
  const active = data.employees.filter((e) => e.status === 'Active');

  const list = data.orders.filter((o) => {
    if (scope === 'needs' && (o.bd_id || o.delay === 'Delivered')) return false;
    if (scope === 'open' && o.delay === 'Delivered') return false;
    if (ownerFilter && o.bd_id !== ownerFilter) return false;
    if (dept && o.dept !== dept) return false;
    const t = q.trim().toLowerCase();
    return !t || [o.code, o.patient, o.medicine, o.hospital, o.legacy_owner, o.bd_name].some((v) => v?.toLowerCase().includes(t));
  });

  const assign = async (ids: string[], bd: string | null) => {
    if (!ids.length) return;
    setBusy(true);
    try {
      const n = await bdApi.assign(ids, bd, reason);
      notify.success(`${n} order${n === 1 ? '' : 's'} ${bd ? 'assigned' : 'unassigned'}.`);
      setSel(new Set());
      reload();
    } catch (e) {
      notify.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleAll = () => setSel(sel.size === list.length ? new Set() : new Set(list.map((o) => o.id)));

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search order, patient, medicine, hospital, old owner…" className="pl-8" aria-label="Search orders" />
          </div>
          <Select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className="!w-auto" aria-label="Which orders">
            <option value="needs">Needs BD owner</option>
            <option value="open">All open orders</option>
            <option value="all">All orders</option>
          </Select>
          <Select value={dept} onChange={(e) => setDept(e.target.value)} className="!w-auto" aria-label="Program">
            <option value="">NPP + Rare Disease</option><option value="NPP">NPP</option><option value="RARE_DISEASE">Rare Disease</option>
          </Select>
          <Select value={ownerFilter} onChange={(e) => { const n = new URLSearchParams(params); if (e.target.value) n.set('bd', e.target.value); else n.delete('bd'); setParams(n, { replace: true }); }} className="!w-auto max-w-[200px]" aria-label="Current BD owner">
            <option value="">Any BD owner</option>
            {data.employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-mist p-3 text-sm">
          <b>{sel.size}</b> selected · Assign to
          <Select value={target} onChange={(e) => setTarget(e.target.value)} className="!w-auto max-w-[240px]" aria-label="Assign to BD owner">
            <option value="">Choose BD owner…</option>
            {active.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_id} · {DEPT_NAME[e.department]})</option>)}
          </Select>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)" className="!w-56" aria-label="Reason" />
          <Button variant="primary" loading={busy} disabled={!sel.size || !target} onClick={() => assign([...sel], target)}><UserCheck className="h-4 w-4" /> Assign</Button>
          <Button variant="ghost" disabled={!sel.size || busy} onClick={() => assign([...sel], null)}><UserX className="h-4 w-4" /> Remove owner</Button>
        </div>
        {list.length === 0 ? <Empty title="No orders here">{scope === 'needs' ? 'Every open order has a BD owner.' : 'Try another filter.'}</Empty> : (
          <TableWrap>
            <table className="data">
              <thead><tr>
                <th><input type="checkbox" checked={sel.size > 0 && sel.size === list.length} onChange={toggleAll} aria-label="Select all" /></th>
                <th>Order</th><th>Program</th><th>Patient</th><th>Medicine</th><th>Stage</th><th className="text-right">Pending</th><th>Delay</th><th>Owner in sheet</th><th>Assigned BD Owner</th><th />
              </tr></thead>
              <tbody>
                {list.slice(0, 500).map((o) => (
                  <tr key={o.id} className={cx(sel.has(o.id) && 'bg-navy-50/60')}>
                    <td><input type="checkbox" checked={sel.has(o.id)} onChange={() => { const n = new Set(sel); if (n.has(o.id)) n.delete(o.id); else n.add(o.id); setSel(n); }} aria-label={`Select ${o.code}`} /></td>
                    <td className="whitespace-nowrap font-mono text-xs font-semibold text-navy-800">{o.code}</td>
                    <td>{o.type}</td>
                    <td className="max-w-[150px] truncate">{o.patient ?? '—'}</td>
                    <td className="max-w-[160px] truncate">{o.medicine ?? '—'}</td>
                    <td><StageBadge stage={o.stage} /></td>
                    <td className="tnum text-right">{o.pending ?? '—'}</td>
                    <td><DelayBadge status={o.delay} /></td>
                    <td className="text-muted">{o.legacy_owner ?? '—'}</td>
                    <td>
                      <Select value={o.bd_id ?? ''} onChange={(e) => assign([o.id], e.target.value || null)} className="!w-auto max-w-[190px] !py-1 text-xs" aria-label={`BD owner for ${o.code}`}>
                        <option value="">— Not assigned —</option>
                        {(o.bd_id && !active.some((a) => a.id === o.bd_id)) && <option value={o.bd_id}>{o.bd_name} (inactive)</option>}
                        {active.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                      </Select>
                    </td>
                    <td><button className="whitespace-nowrap text-xs text-navy-600 hover:underline" onClick={() => setStageFor(o)}>Change stage</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length > 500 && <p className="p-3 text-xs text-muted">Showing the first 500 of {list.length}. Narrow the filters to see the rest.</p>}
          </TableWrap>
        )}
      </Card>

      <Card title="Assignment history">
        {data.history.length === 0 ? <Empty title="No assignments yet" /> : (
          <TableWrap className="max-h-80">
            <table className="data">
              <thead><tr><th>When</th><th>Order</th><th>Previous BD owner</th><th>New BD owner</th><th>Changed by</th><th>Reason</th></tr></thead>
              <tbody>
                {data.history.slice(0, 200).map((h) => (
                  <tr key={h.id}>
                    <td className="whitespace-nowrap">{fmtIST(h.changed_at)}</td>
                    <td className="whitespace-nowrap font-mono text-xs font-semibold text-navy-800">{h.shipment_code}</td>
                    <td>{h.prev_name ?? <span className="text-muted">Not assigned</span>}</td>
                    <td>{h.new_name ?? <span className="text-muted">Not assigned</span>}</td>
                    <td className="text-muted">{h.changed_by_name ?? '—'}</td>
                    <td className="text-muted">{h.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      {stageFor && <StageModal order={stageFor} onClose={() => setStageFor(null)} onDone={() => { setStageFor(null); reload(); }} />}
    </div>
  );
}

export function StageModal({ order, onClose, onDone }: { order: BdOrder; onClose: () => void; onDone: () => void }) {
  const [stage, setStage] = useState<Stage>(STAGES[Math.min(STAGES.indexOf(order.stage) + 1, STAGES.length - 1)]);
  const [remarks, setRemarks] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await bdApi.updateStage(order.id, stage, remarks, next);
      notify.success(order.bd_name ? `Stage changed in the live order. WhatsApp to ${order.bd_name} queued (see Notifications).` : 'Stage changed. No BD owner, so no WhatsApp was queued.');
      onDone();
    } catch (e) {
      notify.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={`Change stage · ${order.code}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Change stage</Button></>}>
      <div className="space-y-3 text-sm">
        <p className="text-muted">Changes the <b className="text-ink">live order</b> (same as the Shipments page) and sends the WhatsApp update to <b className="text-ink">{order.bd_name ?? 'no BD owner'}</b>. Moving back to an earlier stage needs a remark (used as the correction reason).</p>
        <Field label="New stage">
          <Select value={stage} onChange={(e) => setStage(e.target.value as Stage)}>{STAGES.filter((s) => s !== order.stage).map((s) => <option key={s}>{s}</option>)}</Select>
        </Field>
        <Field label="Remarks"><Input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Payment confirmed by accounts" /></Field>
        <Field label="Next action"><Input value={next} onChange={(e) => setNext(e.target.value)} placeholder="e.g. Apply for import permit" /></Field>
      </div>
    </Modal>
  );
}

/* ----------------------------------------------------------------- Performance */

function Performance({ data }: { data: BdSnapshot }) {
  const [params] = useSearchParams();
  const [dept, setDept] = useState('');
  const [open, setOpen] = useState<string>(params.get('bd') ?? '');
  const rows = data.employees.filter((e) => e.total_orders > 0 || e.status === 'Active').filter((e) => !dept || e.department === dept || e.department === 'BOTH')
    .sort((a, b) => b.active_orders - a.active_orders || b.total_orders - a.total_orders);
  const unassigned = data.orders.filter((o) => !o.bd_id);
  const sel = data.employees.find((e) => e.id === open);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="BD employees (active)" value={data.employees.filter((e) => e.status === 'Active').length} tone="navy" />
        <Stat label="Orders with a BD owner" value={data.orders.length - unassigned.length} tone="green" />
        <Stat label="Open orders without owner" value={unassigned.filter((o) => o.delay !== 'Delivered').length} tone="red" />
        <Stat label="Delayed (warning + critical)" value={data.orders.filter((o) => o.delay === 'Warning' || o.delay === 'Critical').length} tone="amber" />
      </div>
      <Card title="BD-wise performance" action={
        <Select value={dept} onChange={(e) => setDept(e.target.value)} className="!w-auto" aria-label="Department">
          <option value="">All departments</option><option value="NPP">NPP</option><option value="RARE_DISEASE">Rare Disease</option>
        </Select>}>
        <TableWrap>
          <table className="data">
            <thead><tr><th>BD Owner</th><th>Employee ID</th><th>Department</th><th className="text-right">Assigned</th><th className="text-right">Active</th><th className="text-right">Delivered</th><th className="text-right">Delayed</th><th className="text-right">Updated today</th><th /></tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} className={cx(open === e.id && 'bg-navy-50/60')}>
                  <td className="font-medium text-ink">{e.full_name}{e.status === 'Inactive' && <span className="ml-1 text-xs text-muted">(inactive)</span>}</td>
                  <td className="whitespace-nowrap font-mono text-xs">{e.employee_id}</td>
                  <td>{DEPT_NAME[e.department]}</td>
                  <td className="tnum text-right">{e.total_orders}</td>
                  <td className="tnum text-right font-semibold">{e.active_orders}</td>
                  <td className="tnum text-right text-ok">{e.delivered_orders}</td>
                  <td className={cx('tnum text-right', e.delayed_orders > 0 && 'font-semibold text-err')}>{e.delayed_orders}</td>
                  <td className="tnum text-right">{e.updated_today}</td>
                  <td><button className="text-xs text-navy-600 hover:underline" onClick={() => setOpen(open === e.id ? '' : e.id)}>{open === e.id ? 'Hide' : 'Orders'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>
      {sel && (
        <Card title={`${sel.full_name} · orders`} action={<Link to={`/bd/assign?bd=${sel.id}`} className="text-xs text-navy-600 hover:underline"><Pencil className="mr-1 inline h-3 w-3" />Reassign</Link>}>
          <div className="p-3"><OrderMiniTable orders={data.orders.filter((o) => o.bd_id === sel.id)} /></div>
        </Card>
      )}
    </div>
  );
}
