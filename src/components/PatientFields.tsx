export function PatientFields({ v = {} }: { v?: Record<string, string | null | undefined> }) {
  const F: [string, string, string?][] = [
    ['full_name', 'Nome completo'], ['birth_date', 'Data de nascimento', 'date'], ['sex', 'Sexo'], ['phone', 'Telefone', 'tel'],
    ['email', 'E-mail', 'email'], ['occupation', 'Profissão'], ['goal', 'Objetivo'], ['city', 'Cidade'],
  ];
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {F.map(([k, label, type]) => (
        <label key={k} className="flex flex-col gap-1">
          <span className="text-[13px] font-semibold text-ink-muted">{label}</span>
          <input className="field" name={k} type={type ?? 'text'} defaultValue={v[k] ?? ''} required={k === 'full_name'} />
        </label>
      ))}
    </div>
  );
}
