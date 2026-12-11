'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Icon } from '@/components/Icon';

const OK = /^(application\/pdf|image\/(jpeg|png|webp|heic))$/;

export function Uploader({ patientId, tenantId }: { patientId: string; tenantId: string }) {
  const router = useRouter();
  const [cat, setCat] = useState('Exame');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setMsg(null);
    const supabase = createClient();
    let ok = 0, bad = 0;
    for (const file of Array.from(files)) {
      if (file.size > 20 * 1024 * 1024 || !OK.test(file.type)) { bad++; continue; }
      const safe = file.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-80);
      const path = `${tenantId}/${patientId}/${crypto.randomUUID()}-${safe}`;
      const { error } = await supabase.storage.from('documents').upload(path, file, { contentType: file.type });
      if (error) { bad++; continue; }
      const { error: e2 } = await supabase.from('documents').insert({ tenant_id: tenantId, patient_id: patientId, category: cat, file_path: path, file_name: file.name, size_bytes: file.size });
      if (e2) bad++; else ok++;
    }
    setBusy(false);
    setMsg(bad ? { ok: false, text: `${ok} enviado(s). ${bad} recusado(s): use PDF ou foto de até 20 MB.` } : { ok: true, text: `${ok} arquivo(s) enviado(s) para o seu prontuário.` });
    router.refresh();
  }

  return (
    <section className="card flex flex-col gap-3">
      <div role="radiogroup" aria-label="Tipo de documento" className="grid grid-cols-2 gap-2">
        {['Exame', 'Outro'].map((c) => (
          <button key={c} role="radio" aria-checked={cat === c} onClick={() => setCat(c)}
            className={`min-h-[44px] rounded-md font-semibold ${cat === c ? 'border-2 border-primary bg-primary-soft text-primary-ink' : 'border border-border bg-surface'}`}>{c === 'Exame' ? 'Exame' : 'Outro documento'}</button>
        ))}
      </div>
      <label className={`flex cursor-pointer flex-col items-center gap-2 rounded-lg border-[1.5px] border-dashed border-border-strong bg-bg p-6 text-center ${busy ? 'opacity-60' : ''}`}>
        <Icon name="upload" size={28} className="text-ink-muted" />
        <span className="font-semibold">{busy ? 'Enviando…' : 'Tirar foto ou escolher arquivo'}</span>
        <span className="text-[13px] text-ink-muted">PDF ou foto, até 20 MB</span>
        <input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" disabled={busy} className="sr-only" onChange={(e) => upload(e.target.files)} />
      </label>
      {msg && <p role="status" className={`text-sm font-semibold ${msg.ok ? 'text-success' : 'text-warning'}`}>{msg.text}</p>}
      <p className="flex items-center gap-2 text-xs text-ink-muted"><Icon name="shield" size={14} />Só você e seu nutricionista têm acesso.</p>
    </section>
  );
}
