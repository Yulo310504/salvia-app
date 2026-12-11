-- =====================================================================
-- Dados de demonstração para o piloto (pacientes fictícios).
-- Uso, no SQL Editor, depois de criar o consultório com bootstrap_tenant:
--   select private.seed_demo('SEU-SLUG');      -- ex.: 'ana-silva'
-- Para apagar depois: select private.clear_demo('SEU-SLUG');
-- Os pacientes fictícios têm e-mail @exemplo.com e não têm conta no app.
-- =====================================================================

create or replace function private.seed_demo(p_slug text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  t uuid; nutri uuid; p uuid; plan uuid; meal uuid; item uuid; tpl uuid; ck uuid;
  pats jsonb := '[
    {"name":"Marina Costa (demo)","birth":"1992-03-14","sex":"Feminino","goal":"Recomposição corporal","palette":"peach","hair":"bun","w":[72.1,70.3,69.6,68.4],"f":[27.0,25.6,25.0,24.1],"m":[26.8,27.2,27.3,27.9],"h":166},
    {"name":"Rafael Almeida (demo)","birth":"1988-07-02","sex":"Masculino","goal":"Ganho de massa","palette":"blue","hair":"short","w":[74.0,75.2,76.1],"f":[16.0,15.8,15.5],"m":[34.1,35.0,35.8],"h":178},
    {"name":"Juliana Prado (demo)","birth":"1979-11-20","sex":"Feminino","goal":"Controle glicêmico","palette":"lilac","hair":"long","w":[81.3,80.6],"f":[34.2,33.8],"m":[25.0,25.1],"h":162},
    {"name":"Tiago Souza (demo)","birth":"1995-01-09","sex":"Masculino","goal":"Performance esportiva","palette":"sand","hair":"cap","w":[70.4,70.9,71.2],"f":[12.4,12.1,11.8],"m":[33.0,33.6,34.0],"h":175}
  ]';
  x jsonb; i int; n int; today date := (now() at time zone 'America/Sao_Paulo')::date;
  f_arroz uuid; f_feijao uuid; f_frango uuid; f_brocolis uuid; f_aveia uuid; f_banana uuid; f_ovo uuid; f_batata uuid; f_iogurte uuid; f_maca uuid; f_lentilha uuid; f_tilapia uuid; f_pao uuid; f_queijo uuid; f_azeite uuid;
begin
  select id into t from public.tenants where slug = p_slug;
  if t is null then raise exception 'Consultório % não encontrado', p_slug; end if;
  select id into nutri from public.profiles where tenant_id = t and role = 'nutri' limit 1;

  select id into f_arroz from public.foods where tenant_id is null and name = 'Arroz, integral, cozido';
  select id into f_feijao from public.foods where tenant_id is null and name = 'Feijão, carioca, cozido';
  select id into f_frango from public.foods where tenant_id is null and name = 'Frango, peito, sem pele, grelhado';
  select id into f_brocolis from public.foods where tenant_id is null and name = 'Brócolis, cozido';
  select id into f_aveia from public.foods where tenant_id is null and name = 'Aveia, flocos, crua';
  select id into f_banana from public.foods where tenant_id is null and name = 'Banana, prata, crua';
  select id into f_ovo from public.foods where tenant_id is null and name = 'Ovo, de galinha, inteiro, cozido/10minutos';
  select id into f_batata from public.foods where tenant_id is null and name = 'Batata, doce, cozida';
  select id into f_iogurte from public.foods where tenant_id is null and name = 'Iogurte, natural';
  select id into f_maca from public.foods where tenant_id is null and name = 'Maçã, Fuji, com casca, crua';
  select id into f_lentilha from public.foods where tenant_id is null and name = 'Lentilha, cozida';
  select id into f_tilapia from public.foods where tenant_id is null and name = 'Merluza, filé, assado';
  select id into f_pao from public.foods where tenant_id is null and name = 'Pão, trigo, forma, integral';
  select id into f_queijo from public.foods where tenant_id is null and name = 'Queijo, minas, frescal';
  select id into f_azeite from public.foods where tenant_id is null and name = 'Azeite, de oliva, extra virgem';
  if f_arroz is null or f_feijao is null or f_frango is null then
    raise exception 'Importe a TACO (seed.sql) antes dos dados de demonstração';
  end if;

  insert into public.household_measures (tenant_id, food_id, label, grams) values
    (t, f_feijao, 'concha', 86), (t, f_arroz, 'colher de sopa cheia', 25), (t, f_aveia, 'colher de sopa', 10)
  on conflict do nothing;

  insert into public.form_templates (tenant_id, title, questions) values (t, 'Pré-consulta de retorno',
    '[{"id":"adesao","type":"chips","text":"Como foi sua adesão ao plano nas últimas semanas?","options":["Ótima","Boa","Regular","Difícil"]},
      {"id":"agua","type":"chips","text":"Quanta água você bebe por dia, em média?","options":["Menos de 1 L","1 a 1,5 L","1,5 a 2 L","Mais de 2 L"]},
      {"id":"energia","type":"scale","text":"De 1 a 5, como está sua energia no dia a dia?"},
      {"id":"fome","type":"text","text":"Sentiu fome em algum horário? Conte como foi."}]') returning id into tpl;

  for x in select * from jsonb_array_elements(pats) loop
    insert into public.patients (tenant_id, full_name, birth_date, sex, email, goal, city, avatar, consent_at, consent_version)
    values (t, x->>'name', (x->>'birth')::date, x->>'sex', lower(replace(split_part(x->>'name', ' ', 1), 'ú', 'u')) || '.demo@exemplo.com',
            x->>'goal', 'São Paulo, SP', jsonb_build_object('palette', x->>'palette', 'hair', x->>'hair'), now(), 'demo')
    returning id into p;

    n := jsonb_array_length(x->'w');
    for i in 0 .. n - 1 loop
      insert into public.assessments (tenant_id, patient_id, assessed_on, weight_kg, height_cm, body_fat_pct, muscle_mass_kg, notes)
      values (t, p, today - ((n - 1 - i) * 28), (x->'w'->>i)::numeric, (x->>'h')::numeric, (x->'f'->>i)::numeric, (x->'m'->>i)::numeric,
              case when i = n - 1 then 'Boa adesão. Manter o plano e reforçar proteína no café da manhã.' end);
    end loop;

    insert into public.anamneses (tenant_id, patient_id, data) values (t, p, jsonb_build_object(
      'queixa', 'Objetivo: ' || lower(x->>'goal') || '.', 'historico', 'Sem doenças relatadas (dado fictício).',
      'medicamentos', 'Nenhum.', 'alergias', 'Nenhuma.', 'habitos', 'Treino 3 a 4 vezes por semana.', 'sono', '7 horas por noite.'));

    -- Plano ativo com refeições
    insert into public.meal_plans (tenant_id, patient_id, name, status, starts_on, kcal_target, protein_target_g, carbs_target_g, fat_target_g)
    values (t, p, 'Plano de ' || to_char(today, 'MM/YYYY'), 'active', today - 14, 1850, 116, 231, 51) returning id into plan;
    insert into public.meals (tenant_id, plan_id, name, time_label, position) values (t, plan, 'Café da manhã', '7h30', 0) returning id into meal;
    insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values
      (t, meal, coalesce(f_iogurte, f_banana), 170, 0), (t, meal, f_aveia, 40, 1), (t, meal, f_banana, 90, 2);
    insert into public.meals (tenant_id, plan_id, name, time_label, position) values (t, plan, 'Almoço', '12h30', 1) returning id into meal;
    insert into public.meal_items (tenant_id, meal_id, food_id, grams, position, household_label) values (t, meal, f_arroz, 150, 0, '6 × colher de sopa cheia') returning id into item;
    if f_batata is not null then insert into public.item_substitutions (tenant_id, item_id, food_id, grams, basis) values (t, item, f_batata, 210, 'carbs'); end if;
    insert into public.meal_items (tenant_id, meal_id, food_id, grams, position, household_label) values (t, meal, f_feijao, 172, 1, '2 × concha') returning id into item;
    if f_lentilha is not null then insert into public.item_substitutions (tenant_id, item_id, food_id, grams, basis) values (t, item, f_lentilha, 140, 'kcal'); end if;
    insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_frango, 150, 2) returning id into item;
    if f_tilapia is not null then insert into public.item_substitutions (tenant_id, item_id, food_id, grams, basis) values (t, item, f_tilapia, 180, 'protein'); end if;
    insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_brocolis, 80, 3);
    if f_azeite is not null then insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_azeite, 8, 4); end if;
    insert into public.meals (tenant_id, plan_id, name, time_label, position) values (t, plan, 'Lanche da tarde', '16h', 2) returning id into meal;
    if f_maca is not null then insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_maca, 130, 0); end if;
    if f_pao is not null then insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_pao, 50, 1); end if;
    if f_queijo is not null then insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_queijo, 30, 2); end if;
    insert into public.meals (tenant_id, plan_id, name, time_label, position) values (t, plan, 'Jantar', '19h30', 3) returning id into meal;
    if f_ovo is not null then insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_ovo, 100, 0); end if;
    if f_batata is not null then insert into public.meal_items (tenant_id, meal_id, food_id, grams, position) values (t, meal, f_batata, 200, 1); end if;

    -- Metas do plano iguais ao que foi montado (a tela mostra "Dentro da meta").
    update public.meal_plans mp set
      kcal_target = sub.k, protein_target_g = sub.pr, carbs_target_g = sub.c, fat_target_g = sub.g
    from (select round(sum(f.kcal * i.grams / 100) / 10) * 10 k, round(sum(f.protein_g * i.grams / 100)) pr,
                 round(sum(f.carbs_g * i.grams / 100)) c, round(sum(f.fat_g * i.grams / 100)) g
          from public.meals m join public.meal_items i on i.meal_id = m.id join public.foods f on f.id = i.food_id
          where m.plan_id = plan) sub
    where mp.id = plan;

    -- Checklist com histórico de 10 dias
    for i in 0 .. 4 loop
      insert into public.checklist_items (tenant_id, patient_id, label, xp)
      values (t, p, (array['Café da manhã','Almoço','Jantar','2 litros de água','Atividade física'])[i + 1], (array[20,20,20,30,40])[i + 1]) returning id into ck;
      insert into public.checklist_logs (tenant_id, item_id, patient_id, day)
      select t, ck, p, today - d from generate_series(1, 10) d where random() < 0.75;
    end loop;

    insert into public.water_logs (tenant_id, patient_id, day, ml)
    select t, p, today - d, 250 from generate_series(0, 6) d, generate_series(1, 6) k where random() < 0.8;

    insert into public.food_diary (tenant_id, patient_id, day, meal_name, note)
    values (t, p, today - 1, 'Almoço', 'Segui o prato do plano, só troquei o frango por peixe.'),
           (t, p, today, 'Café da manhã', 'Iogurte com aveia e banana. Fiquei satisfeita até o almoço.');

    insert into public.form_requests (tenant_id, patient_id, template_id, title, sent_at, answered_at, answers)
    values (t, p, tpl, 'Pré-consulta de retorno', now() - interval '3 days', now() - interval '2 days',
      '[{"q":"Como foi sua adesão ao plano nas últimas semanas?","a":"Boa"},{"q":"Quanta água você bebe por dia, em média?","a":"1,5 a 2 L"},{"q":"De 1 a 5, como está sua energia no dia a dia?","a":"4"},{"q":"Sentiu fome em algum horário? Conte como foi.","a":"Um pouco no fim da tarde."}]');

    insert into public.appointments (tenant_id, patient_id, starts_at, kind, location, status)
    values (t, p, ((today + 7 + (random() * 14)::int)::timestamp + time '09:00' + ((random() * 8)::int * interval '1 hour')) at time zone 'America/Sao_Paulo',
            'retorno', 'Consultório', 'agendada');

    insert into public.messages (tenant_id, patient_id, sender_id, body, created_at, read_at)
    select t, p, nutri, 'Olá! Seu plano novo já está no app. Qualquer dúvida, me chama por aqui.', now() - interval '5 days', now() - interval '5 days'
    where nutri is not null;
  end loop;

  -- Um esporro de exemplo para a Marina
  insert into public.esporros (tenant_id, patient_id, tone, body, created_by)
  select t, id, 'firme', 'O checklist do fim de semana ficou em branco. Bora retomar hoje?', nutri
  from public.patients where tenant_id = t and full_name = 'Marina Costa (demo)';

  return 'Dados de demonstração criados: 4 pacientes fictícios.';
end $$;

-- Remove só os dados de demonstração (pacientes com "(demo)" no nome).
create or replace function private.clear_demo(p_slug text) returns text
language plpgsql security definer set search_path = '' as $$
declare t uuid; ids uuid[];
begin
  select id into t from public.tenants where slug = p_slug;
  select array_agg(id) into ids from public.patients where tenant_id = t and full_name like '%(demo)';
  if ids is null then return 'Nenhum dado de demonstração.'; end if;
  delete from public.item_substitutions where item_id in (select i.id from public.meal_items i join public.meals m on m.id = i.meal_id join public.meal_plans p on p.id = m.plan_id where p.patient_id = any(ids));
  delete from public.meal_plans where patient_id = any(ids);  -- refeições e itens saem em cascata
  delete from public.checklist_logs where patient_id = any(ids);
  delete from public.checklist_items where patient_id = any(ids);
  delete from public.water_logs where patient_id = any(ids);
  delete from public.food_diary where patient_id = any(ids);
  delete from public.form_requests where patient_id = any(ids);
  delete from public.appointments where patient_id = any(ids);
  delete from public.messages where patient_id = any(ids);
  delete from public.esporros where patient_id = any(ids);
  delete from public.assessments where patient_id = any(ids);
  delete from public.anamneses where patient_id = any(ids);
  delete from public.diagnoses where patient_id = any(ids);
  delete from public.documents where patient_id = any(ids);
  delete from public.points where patient_id = any(ids);
  delete from public.patients where id = any(ids);
  return 'Dados de demonstração removidos.';
end $$;

revoke all on function private.seed_demo(text) from public, authenticated;
revoke all on function private.clear_demo(text) from public, authenticated;
