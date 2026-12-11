# Sálvia · painel do nutricionista

Base do MVP do app white-label para nutricionistas: Next.js 15 + Supabase, com o design system Sálvia.

## O que já funciona

| Área | O que tem |
| --- | --- |
| Acesso | Login por e-mail e senha, recuperação de senha, verificação em duas etapas obrigatória (app autenticador) |
| Painel | Indicadores, busca de paciente (`/`), pacientes sem avaliação há 45 dias, adesão ao checklist em 7 dias |
| Pacientes | Cadastro e edição de dados; "excluir prontuário" arquiva e corta o acesso do paciente |
| Prontuário | Anamnese versionada, diagnóstico PES, avaliações com IMC e RCQ (editar e excluir), pré-consulta (enviar e ler respostas), upload de exames e documentos, Esporro do nutri (criar e apagar) |
| Plano alimentar | Vários planos por paciente (rascunho, ativo, arquivado), refeições editáveis, busca na TACO sem acento, gramas com −/+, totais e macros em tempo real, metas, g/kg de proteína, fibra e sódio, duplicar, excluir, publicar para o paciente. Medidas caseiras do consultório ("2 × concha") e substituições por equivalência (calorias, carboidrato, proteína ou gordura), com sugestões do mesmo grupo da TACO |
| Aparência | Cor principal com checagem de contraste, cor da gamificação, fonte, nome do app, módulos, prévia ao vivo |
| Mensagens | Lista de conversas com não lidas, conversa por paciente em tempo real, marca como lida ao abrir |
| App do paciente (`/paciente`) | Entrada por código no e-mail (sem senha), consentimento LGPD com versão do termo, início com nível/XP, sequência e esporro ("Bora, entendi!" marca como lido), checklist do dia, próxima refeição, dieta com medidas caseiras e substituições, evolução com gráficos, pré-consulta passo a passo, chat em tempo real. Tudo com a marca e as cores do nutricionista |
| App instalável e avisos | Manifesto e ícone na cor de cada nutricionista, botão "Instalar app", avisos no celular para esporro, resposta no chat e lembrete diário do checklist (19h) |
| Envios do paciente | Exames e documentos (PDF ou foto) direto para o prontuário; fotos e PDFs no chat |
| Diário e água | Paciente registra refeições com foto e água (+250/+500 ml, meta diária); nutricionista vê no prontuário (aba Diário e água), comenta e ajusta a meta |
| Agenda | Consultas por dia (60 dias), tipos, local ou link; o paciente confirma ou avisa que não vai; lembrete na véspera às 19h |
| Logo | Envio na Aparência; vira o ícone do app, o favicon e aparece no painel e no app do paciente |
| Avisos para o nutricionista | Mensagem nova, pré-consulta respondida, consulta confirmada ou desmarcada (botão "Ativar" no menu lateral; exige a chave de serviço) |
| Atalhos | `G` + `P` pacientes, `G` + `T` aparência, `N` novo paciente, `/` ou `⌘K` busca |

## Segurança dos dados

- **Isolamento por nutricionista:** toda tabela tem `tenant_id` e Row Level Security. Testado: um nutricionista não enxerga pacientes nem esporros de outro.
- **Nada clínico é apagado de verdade:** anamnese só ganha versões novas, e avaliações, diagnósticos, documentos e esporros usam `deleted_at`. Excluir um prontuário preenche `archived_at`.
- **Auditoria:** a tabela `audit_log` registra cada inserção, alteração e abertura de prontuário.
- **Documentos:** ficam num bucket privado, abertos só por links temporários de 10 minutos. O upload aceita PDF e imagens de até 20 MB.
- **Esporro:** o banco recusa mensagens que falem de peso ou corpo. A tela avisa antes de enviar.

## Como rodar

1. **Crie um projeto no [Supabase](https://supabase.com)**, na região South America (São Paulo).
2. **Rode o banco.** Projeto novo: cole `supabase/setup_completo.sql` inteiro no SQL Editor e execute (tudo de uma vez: migrações, TACO e dados de demonstração). Ou, arquivo por arquivo, nesta ordem:
   - `supabase/migrations/20261210000000_init.sql`
   - `supabase/migrations/20261210010000_foods_taco.sql`
   - `supabase/migrations/20261210020000_food_search.sql`: busca sem acento
   - `supabase/migrations/20261210030000_measures_substitutions.sql`: medidas caseiras e substituições
   - `supabase/migrations/20261210040000_patient_app.sql`: acesso do paciente, consentimento, chat em tempo real
   - `supabase/migrations/20261210050000_push_uploads.sql`: avisos no celular e anexos no chat
   - `supabase/migrations/20261210060000_diary_agenda_logo.sql`: diário, água, agenda, logo e avisos para a equipe
   - `supabase/seed.sql`: os 597 alimentos da TACO 4ª edição. Pode rodar de novo sem duplicar.

   Com a Supabase CLI, o equivalente é `supabase link` seguido de `supabase db push`.
3. **Configure o login** em *Authentication*:
   - Em *URL Configuration*, coloque a URL do app em *Site URL*.
   - Em *Multi-Factor*, deixe o TOTP ligado.
4. **Crie o primeiro nutricionista.** Em *Authentication > Users > Add user*, crie o usuário com e-mail e senha. Depois, no SQL Editor:
   ```sql
   select private.bootstrap_tenant('ana-silva', 'Ana Silva Nutrição', 'UUID-DO-USUARIO', 'Ana Silva');
   ```
   Dados de demonstração (4 pacientes fictícios) para apresentar o app: `select private.seed_demo('ana-silva');`. Para remover: `select private.clear_demo('ana-silva');`.
5. **Rode o app:**
   ```bash
   cp .env.example .env.local   # preencha URL e chave anon (Project Settings > API)
   npm install
   npm run dev                  # http://localhost:3000
   ```
   No primeiro login, o app mostra um QR code para cadastrar o app autenticador.

### App do paciente

- **Endereço:** o paciente acessa `/paciente` (no celular, "Adicionar à tela inicial").
- **Como o acesso funciona:**
  1. O nutricionista cadastra o paciente com o e-mail dele.
  2. O paciente entra com esse mesmo e-mail e recebe um código de 6 dígitos.
  3. No primeiro acesso, a conta é ligada ao cadastro sozinha e o paciente aceita o termo LGPD.
- **Configure o e-mail do código:** em *Authentication > Emails > Magic Link*, inclua `{{ .Token }}` no modelo para o código aparecer. O link do mesmo e-mail também funciona.
- **Ative o chat em tempo real:** em *Database > Publications*, confirme que `messages` está em `supabase_realtime`. A migração já tenta adicionar.
- **Limite atual:** cada paciente fica ligado a um único consultório.

### Avisos no celular (push) e lembrete diário

1. Gere as chaves: `npx web-push generate-vapid-keys`.
2. Coloque nas variáveis de ambiente, na Vercel e no `.env.local`:
   - `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (chave pública)
   - `VAPID_PRIVATE_KEY` (chave privada)
   - `VAPID_SUBJECT` (`mailto:` com seu e-mail)
3. Para o lembrete das 19h, adicione também:
   - `SUPABASE_SERVICE_ROLE_KEY`: só no servidor, nunca no navegador.
   - `CRON_SECRET`: uma senha longa.

   O `vercel.json` já agenda a rota `/api/cron/lembretes` para 22h UTC (19h de Brasília).
4. **Android e computador:** o paciente toca em "Ativar avisos" na tela inicial.
5. **iPhone (iOS 16.4 ou mais novo):** os avisos só funcionam com o app instalado. A própria tela explica o caminho: Compartilhar > Adicionar à Tela de Início.
6. **Privacidade:** os textos dos avisos não levam dado de saúde, porque aparecem na tela bloqueada.

Sem as chaves VAPID, o app funciona normalmente, só não envia avisos.

- **Avisos para o nutricionista:** usam a `SUPABASE_SERVICE_ROLE_KEY` no servidor. A chave só é lida em `src/lib/admin.ts`, nunca vai para o navegador.
- **Lembrete das 19h:** cobre a consulta do dia seguinte, enviada uma vez só, e o checklist pendente.
6. **Publique:** importe o repositório na Vercel e configure as mesmas duas variáveis de ambiente.

## Estrutura

```
supabase/migrations/   esquema, RLS, auditoria, storage
supabase/seed.sql      TACO 4ª edição completa (597 alimentos)
supabase/demo.sql      dados de demonstração para o piloto
supabase/setup_completo.sql  tudo acima num arquivo só (projeto novo)
scripts/taco_to_sql.py regenera o seed.sql a partir da planilha da TACO
src/middleware.ts      sessão + exigência de 2 etapas
src/lib/               cliente Supabase, contexto do tenant, tema, formatação
src/components/        Avatar ilustrado, ícones, menu com atalhos, formulários
src/app/login/         login e verificação em duas etapas
src/app/(app)/         painel, pacientes, prontuário, aparência
```

## Próximas etapas

1. Pagamentos e planos de acompanhamento (Pix e cartão).
2. Assistente com IA (rascunho de respostas, resumo antes da consulta).
3. Integração com Apple Health e Google Fit.
4. Painel do super-admin (clientes, temas, cobrança).

## Tabela TACO

`supabase/seed.sql` foi gerado da planilha oficial (NEPA/UNICAMP, 2011) por `scripts/taco_to_sql.py`.

- **Valores importados, por 100 g:** energia, macronutrientes, fibra, colesterol, cálcio, magnésio, ferro, sódio, potássio e vitamina C.
- **Limpeza:** "Tr" (traço) e "NA" (não se aplica) viraram 0; "*" (em reavaliação) e células vazias ficaram NULL.
- **Sem energia na TACO:** leite integral, leite desnatado UHT, iogurte sabor abacaxi e coco verde têm os valores marcados como em reavaliação. A montagem de dieta deve avisar quando um desses for usado.
- **Avisos no topo do arquivo:** alguns alimentos têm energia diferente da soma 4/4/9 dos macros. É esperado em folhosas, sucos de limão, fermentos e bebidas alcoólicas, porque a TACO usa fatores de conversão próprios.
- **Fonte:** cite "TACO, NEPA/UNICAMP" na busca de alimentos, como pede a licença.

Confira o prazo de guarda do prontuário e as regras de assinatura com o CFN antes de usar com pacientes reais.
