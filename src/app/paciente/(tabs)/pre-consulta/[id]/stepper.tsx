'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/Icon';

export type Q = { id: string; type: 'chips' | 'scale' | 'text'; text: string; options?: string[] };

export function FormStepper({ title, from, questions, onSubmit }: {
  title: string; from: string; questions: Q[]; onSubmit: (a: { q: string; a: string }[]) => Promise<void>;
}) {
  const [i, setI] = useState(0);
  const [ans, setAns] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const q = questions[i];
  if (!q) return <p className="card text-ink-muted">Este formulário não tem perguntas.</p>;
  const val = ans[q.id] ?? '';
  const answered = q.type === 'text' || !!val;
  const last = i === questions.length - 1;
  const opts = q.type === 'scale' ? ['1', '2', '3', '4', '5'] : q.options ?? [];
  const set = (v: string) => setAns((a) => ({ ...a, [q.id]: v }));

  return (
    <div className="flex min-h-[calc(100vh-140px)] flex-col gap-5">
      <header className="flex items-center gap-3">
        <Link href="/paciente" aria-label="Fechar" className="tap flex h-11 w-11 items-center justify-center rounded-md border border-border bg-surface"><Icon name="back" /></Link>
        <div><div className="text-[13px] text-ink-muted">Pedido de {from}</div><div className="font-bold">{title}</div></div>
      </header>
      <div>
        <div className="flex justify-between text-[13px] tabular-nums text-ink-muted"><span>Pergunta {i + 1} de {questions.length}</span><span>cerca de 2 minutos</span></div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-sm bg-surface-muted"><div className="h-full rounded-sm bg-primary transition-[width] duration-500" style={{ width: `${((i + (answered ? 1 : 0)) / questions.length) * 100}%` }} /></div>
      </div>
      <div key={q.id} className="animate-rise flex flex-1 flex-col gap-4">
        <h1 className="text-2xl font-bold leading-8 tracking-tight">{q.text}</h1>
        {q.type === 'chips' && (
          <div role="radiogroup" className="flex flex-col gap-2.5">
            {opts.map((o) => (
              <button key={o} role="radio" aria-checked={val === o} onClick={() => set(o)}
                className={`flex min-h-[56px] items-center gap-3 rounded-lg px-4 text-left text-base font-semibold transition-colors ${val === o ? 'border-2 border-primary bg-primary-soft' : 'border border-border bg-surface'}`}>
                <span className={`h-[22px] w-[22px] flex-none rounded-full bg-surface ${val === o ? 'border-[7px] border-primary' : 'border-[1.5px] border-border-strong'}`} />{o}
              </button>
            ))}
          </div>
        )}
        {q.type === 'scale' && (
          <>
            <div className="grid grid-cols-5 gap-2">
              {opts.map((o) => (
                <button key={o} aria-pressed={val === o} onClick={() => set(o)}
                  className={`tap min-h-[64px] rounded-lg text-[22px] font-bold ${val === o ? 'border-2 border-primary bg-primary-soft text-primary' : 'border border-border bg-surface'}`}>{o}</button>
              ))}
            </div>
            <div className="flex justify-between text-[13px] text-ink-muted"><span>Sem energia</span><span>Cheia de energia</span></div>
          </>
        )}
        {q.type === 'text' && (
          <textarea aria-label="Sua resposta" value={val} onChange={(e) => set(e.target.value)} rows={5} maxLength={1000}
            className="field py-3 text-base leading-6" placeholder="Escreva aqui (opcional)" />
        )}
        <div className="mt-auto flex gap-2.5">
          {i > 0 && <button onClick={() => setI(i - 1)} className="tap min-h-[48px] rounded-md border border-border bg-surface px-5 font-bold">Voltar</button>}
          <button disabled={!answered || pending}
            onClick={() => last ? start(() => onSubmit(questions.map((x) => ({ q: x.text, a: ans[x.id] ?? '' })))) : setI(i + 1)}
            className="tap min-h-[48px] flex-1 rounded-md border border-primary bg-primary text-base font-bold text-on-primary disabled:border-border disabled:bg-surface-muted disabled:text-ink-muted">
            {pending ? 'Enviando…' : last ? 'Enviar respostas' : 'Próxima'}
          </button>
        </div>
      </div>
    </div>
  );
}
