'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Icon } from '@/components/Icon';

export function Water({ patientId, tenantId, day, goal, logs }: { patientId: string; tenantId: string; day: string; goal: number; logs: { id: string; ml: number }[] }) {
  const router = useRouter();
  const [list, setList] = useState(logs);
  const total = list.reduce((s, l) => s + l.ml, 0);
  const pct = Math.min(100, (total / goal) * 100);
  async function addMl(ml: number) {
    const { data } = await createClient().from('water_logs').insert({ tenant_id: tenantId, patient_id: patientId, day, ml }).select('id, ml').single();
    if (data) { setList((l) => [...l, data]); router.refresh(); }
  }
  async function undo() {
    const last = list.at(-1);
    if (!last) return;
    setList((l) => l.slice(0, -1));
    await createClient().from('water_logs').delete().eq('id', last.id);
    router.refresh();
  }
  const L = (ml: number) => (ml / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  return (
    <section className="card flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between">
        <div className="eyebrow">Água hoje</div>
        <div className="text-[13px] tabular-nums text-ink-muted">meta {L(goal)} L</div>
      </div>
      <div className="text-[26px] font-bold tabular-nums">{L(total)} L{total >= goal && <span className="ml-2 text-sm font-semibold text-success">meta batida</span>}</div>
      <div className="h-2.5 overflow-hidden rounded-sm bg-surface-muted"><div className="h-full rounded-sm bg-info transition-[width] duration-500" style={{ width: `${pct}%` }} /></div>
      <div className="flex gap-2">
        <button onClick={() => addMl(250)} className="tap min-h-[44px] flex-1 rounded-md border border-border bg-bg font-bold text-info">+ 250 ml</button>
        <button onClick={() => addMl(500)} className="tap min-h-[44px] flex-1 rounded-md border border-border bg-bg font-bold text-info">+ 500 ml</button>
        {list.length > 0 && <button onClick={undo} aria-label="Desfazer último registro de água" className="tap min-h-[44px] rounded-md px-3 text-sm font-semibold text-ink-muted">Desfazer</button>}
      </div>
    </section>
  );
}

export function DiaryForm({ patientId, tenantId, day, meals }: { patientId: string; tenantId: string; day: string; meals: string[] }) {
  const router = useRouter();
  const options = [...meals, 'Outro'];
  const [meal, setMeal] = useState(options[0]);
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  function pick(f: File | undefined) {
    setErr('');
    if (!f) return;
    if (!/^image\/(jpeg|png|webp|heic)$/.test(f.type) || f.size > 10 * 1024 * 1024) { setErr('Use uma foto de até 10 MB.'); return; }
    setFile(f); setPreview(URL.createObjectURL(f));
  }

  async function save() {
    if (!file && !note.trim()) { setErr('Adicione uma foto ou escreva o que comeu.'); return; }
    setBusy(true); setErr('');
    const supabase = createClient();
    let photo_path: string | null = null;
    if (file) {
      photo_path = `${tenantId}/${patientId}/diario/${crypto.randomUUID()}.${(file.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`;
      const { error } = await supabase.storage.from('documents').upload(photo_path, file, { contentType: file.type });
      if (error) { setBusy(false); setErr('Não foi possível enviar a foto.'); return; }
    }
    const { error } = await supabase.from('food_diary').insert({ tenant_id: tenantId, patient_id: patientId, day, meal_name: meal, photo_path, note: note.trim() || null });
    setBusy(false);
    if (error) { setErr('Não foi possível salvar. Tente de novo.'); return; }
    setNote(''); setFile(null); setPreview(null);
    router.refresh();
  }

  return (
    <section className="card flex flex-col gap-3">
      <div className="eyebrow">Novo registro</div>
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {options.map((o) => (
          <button key={o} onClick={() => setMeal(o)} aria-pressed={meal === o}
            className={`min-h-[36px] flex-none whitespace-nowrap rounded-full px-3 text-[13px] font-semibold ${meal === o ? 'border-2 border-primary bg-primary-soft text-primary-ink' : 'border border-border bg-surface'}`}>{o}</button>
        ))}
      </div>
      <label className="flex cursor-pointer items-center justify-center overflow-hidden rounded-md border-[1.5px] border-dashed border-border-strong bg-bg" style={{ minHeight: preview ? 0 : 96 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {preview ? <img src={preview} alt="Prévia da foto" className="max-h-64 w-full object-cover" />
          : <span className="flex flex-col items-center gap-1 text-sm font-semibold text-ink-muted"><Icon name="upload" size={22} />Tirar foto do prato</span>}
        <input type="file" accept="image/jpeg,image/png,image/webp,image/heic" capture="environment" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="O que você comeu? Como se sentiu? (opcional com foto)" className="field py-2.5" />
      {err && <p role="alert" className="text-sm font-semibold text-danger">{err}</p>}
      <button onClick={save} disabled={busy} className="tap min-h-[48px] rounded-md border border-primary bg-primary font-bold text-on-primary disabled:opacity-60">{busy ? 'Salvando…' : 'Salvar no diário'}</button>
    </section>
  );
}

export function DeleteEntry({ id }: { id: string }) {
  const router = useRouter();
  return (
    <button aria-label="Apagar registro" onClick={async () => { if (confirm('Apagar este registro do diário?')) { await createClient().from('food_diary').delete().eq('id', id); router.refresh(); } }}
      className="tap flex h-8 w-8 items-center justify-center rounded-[8px] text-ink-muted hover:text-danger"><Icon name="trash" size={16} /></button>
  );
}
