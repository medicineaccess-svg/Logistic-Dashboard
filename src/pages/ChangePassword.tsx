import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { notify } from '../lib/errors';
import { Button, Card, Field, Input, PageHeader } from '../components/ui';

/** Logged-in users change their own password. The current password is checked with Supabase first. */
export function ChangePassword() {
  const { profile, session } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const email = session?.user.email ?? profile?.email ?? '';

  const strength = pw.length >= 14 && /[A-Z]/.test(pw) && /[0-9]/.test(pw) ? 'Strong' : pw.length >= 10 ? 'OK' : pw ? 'Too short' : '';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!current) return setErr('Enter your current password.');
    if (pw.length < 10) return setErr('The new password must be at least 10 characters.');
    if (pw !== pw2) return setErr('The new passwords do not match.');
    if (pw === current) return setErr('The new password must be different from the current one.');
    setBusy(true);
    try {
      const check = await supabase.auth.signInWithPassword({ email, password: current });
      if (check.error) return setErr('Your current password is not correct.');
      const { error } = await supabase.auth.updateUser({ password: pw });
      if (error) return setErr(/weak|short|pwned|leaked/i.test(error.message) ? 'That password is too weak or has appeared in a data leak. Choose another.' : 'Could not update the password. Please retry.');
      notify.success('Password changed. Use the new password next time you log in.');
      navigate('/');
    } finally {
      setBusy(false);
    }
  };

  const type = show ? 'text' : 'password';
  return (
    <>
      <PageHeader title="Change password" subtitle={`Signed in as ${email}`} />
      <Card className="max-w-md">
        <form onSubmit={submit} className="space-y-4 p-5" noValidate>
          <Field label="Current password">
            <Input type={type} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />
          </Field>
          <Field label="New password" hint={strength ? `Strength: ${strength} · at least 10 characters` : 'At least 10 characters'}>
            <Input type={type} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </Field>
          <Field label="Repeat new password">
            <Input type={type} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
          </Field>
          <button type="button" className="inline-flex items-center gap-1.5 text-xs text-navy-600 hover:underline" onClick={() => setShow(!show)}>
            {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} {show ? 'Hide' : 'Show'} passwords
          </button>
          {err && <p className="text-sm text-err">{err}</p>}
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button type="button" onClick={() => navigate(-1)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={busy}><KeyRound className="h-4 w-4" /> Change password</Button>
          </div>
        </form>
      </Card>
    </>
  );
}
