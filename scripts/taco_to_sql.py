#!/usr/bin/env python3
"""Converte a planilha da TACO 4ª edição (NEPA/UNICAMP) em SQL para a tabela public.foods.

Uso:  pip install openpyxl
      python3 scripts/taco_to_sql.py Taco-4a-Edicao.xlsx > supabase/seed.sql

Regras de limpeza (conforme a legenda da própria TACO):
  "Tr" (traço)            -> 0
  "NA" (não se aplica)    -> 0
  "*"  (em reavaliação)   -> NULL  (não é zero: o valor é desconhecido)
  célula vazia            -> NULL  (análise não solicitada)
"""
import re
import sys
import openpyxl

# Colunas da aba "CMVCol taco3" (índice -> campo).
COLS = {
    3: 'kcal', 5: 'protein_g', 6: 'fat_g', 7: 'cholesterol_mg', 8: 'carbs_g', 9: 'fiber_g',
    11: 'calcium_mg', 12: 'magnesium_mg', 16: 'iron_mg', 17: 'sodium_mg', 18: 'potassium_mg', 28: 'vitamin_c_mg',
}
REQUIRED = ('kcal', 'protein_g', 'carbs_g', 'fat_g')


def clean(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return round(float(v), 2)
    s = str(v).strip()
    if s in ('Tr', 'NA'):
        return 0.0
    if s in ('', '*'):
        return None
    s = s.lstrip(',').replace(',', '.')  # corrige digitações como ",0,02"
    try:
        return round(float(s), 2)
    except ValueError:
        return None


def q(s):
    return "'" + s.replace("'", "''") + "'"


def main(path):
    ws = openpyxl.load_workbook(path, read_only=True, data_only=True).worksheets[0]
    group, out, warnings = None, [], []
    for row in ws.iter_rows(values_only=True):
        first = row[0]
        if isinstance(first, str) and first.strip() == 'Legenda':
            break
        if isinstance(first, str) and first.strip() not in ('Número do', 'Alimento') and row[1] is None:
            group = first.strip()
            continue
        if not isinstance(first, (int, float)):
            continue
        num, name = int(first), ' '.join(str(row[1]).split())
        if num in (472, 474):  # remove a marca de nota de rodapé (teor alcoólico)
            name = re.sub(r'\s*\d$', '', name)
        vals = {field: clean(row[i]) for i, field in COLS.items()}
        missing = [f for f in REQUIRED if vals[f] is None]
        if missing:
            warnings.append(f'{num} {name}: sem {", ".join(missing)} (importado com NULL)')
        atwater = (vals['protein_g'] or 0) * 4 + (vals['carbs_g'] or 0) * 4 + (vals['fat_g'] or 0) * 9
        if vals['kcal'] and atwater and abs(atwater - vals['kcal']) / vals['kcal'] > 0.25:
            warnings.append(f'{num} {name}: energia {vals["kcal"]} kcal x {atwater:.0f} pela soma dos macros (conferir)')
        cols = ['tenant_id', 'source', 'taco_number', 'food_group', 'name', *COLS.values()]
        values = ['null', "'TACO'", str(num), q(group or ''), q(name)] + ['null' if vals[f] is None else str(vals[f]) for f in COLS.values()]
        out.append(f"({', '.join(values)})")

    print('-- Tabela Brasileira de Composição de Alimentos (TACO), 4ª edição revisada e ampliada.')
    print('-- NEPA/UNICAMP, Campinas, 2011. Reprodução permitida com citação da fonte. Valores por 100 g.')
    print(f'-- {len(out)} alimentos. Gerado por scripts/taco_to_sql.py. "Tr" e "NA" = 0; "*" e vazio = NULL.')
    for w in warnings:
        print('-- AVISO:', w)
    print()
    print('-- Remove a amostra antiga (só o que não está em nenhuma dieta).')
    print('delete from public.foods f where f.tenant_id is null and f.taco_number is null')
    print('  and not exists (select 1 from public.meal_items m where m.food_id = f.id);')
    print()
    print(f"insert into public.foods ({', '.join(cols)}) values")
    print(',\n'.join(out))
    print('on conflict (source, taco_number) where taco_number is not null do update set')
    print('  ' + ', '.join(f'{c} = excluded.{c}' for c in ['food_group', 'name', *COLS.values()]) + ';')
    print(f'Gerado: {len(out)} alimentos, {len(warnings)} avisos.', file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1])
