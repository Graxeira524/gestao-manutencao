# Arquitetura — Gestão de Manutenção

> **Modelo atual (migrações 20261202*):** não há solicitantes. O **engenheiro** cria as
> solicitações (prioridade, prazo, fotos) e as encaminha; o **funcionário** executa e responde
> *pendente*, *em andamento*, *aguardando material*, *não executada* (motivo obrigatório) ou
> *concluída*. O cadastro público está bloqueado no banco: contas só pelo engenheiro.
> Relatório em PDF de requisições e entregas em **Relatórios**. As seções abaixo sobre
> solicitante/validação/RG descrevem o modelo original; essas tabelas seguem no banco, sem uso.

### Fluxo atual

```
engenheiro cria ──► aguardando encaminhamento ──(encaminhar)──► aguardando funcionário
                                                                   │
            ┌──────── pendente ⇄ em andamento ⇄ aguardando material ┘
            ├──► concluída            (descrição do que foi feito)
            └──► não executada        (motivo) ──► engenheiro reencaminha ou cancela
qualquer etapa aberta ──(engenheiro)──► cancelada (motivo)
```

## Visão geral

```
Navegador (React + TS + Vite + Tailwind)
   │  chave pública (anon) + JWT do usuário
   ▼
Supabase
 ├─ Auth ............ login, cadastro, confirmação de e-mail, recuperação de senha, bloqueio (ban)
 ├─ PostgREST ....... leitura de tabelas (RLS) + RPCs de negócio (funções SECURITY DEFINER)
 ├─ Storage ......... bucket privado "request-photos" (políticas por pasta/solicitação)
 ├─ Realtime ........ notifications, messages, maintenance_requests, material_requests (respeita RLS)
 └─ Edge Function ... admin-users (única parte que usa a service_role, só no servidor)
```

**Princípio central:** o frontend só *lê* tabelas diretamente. Toda escrita de negócio passa por
funções no banco que validam papel, estado e regras, gravam histórico, notificações e auditoria
na mesma transação. As únicas escritas diretas permitidas são: editar os próprios dados de
contato, marcar/excluir as próprias notificações e enviar mensagem numa conversa da qual se participa.

## Estrutura do projeto

```
supabase/
  migrations/
    20261201000100_schema.sql            tipos, tabelas, índices, restrições
    20261201000200_functions.sql         auxiliares, gatilhos e RPCs (regras de negócio)
    20261201000300_rls.sql               GRANTs mínimos e políticas RLS
    20261201000400_storage_realtime.sql  bucket, políticas de Storage, publicação Realtime
  functions/admin-users/index.ts         criar funcionário, bloquear/reativar, redefinir senha
scripts/
  test-db.mjs, supabase-stubs.sql        testes de regras e RLS com PGlite (npm run test:db)
src/
  lib/          cliente Supabase, tipos, rótulos, validação (zod), erros PT-BR, fotos, realtime
  contexts/     Auth, Notificações (realtime), Tema claro/escuro, Avisos (toasts)
  components/   ui/ (botões, campos, modais...), layout/ (sidebar, guardas), requests/, charts/
  pages/        auth/, engineer/, employee/, requester/, shared/
```

## Papéis

| Papel | Como é criado | Pode |
|---|---|---|
| `engenheiro` | Configuração inicial com **código de uso único** gerado no SQL Editor | Tudo que é administrativo; não pode analisar a própria solicitação |
| `funcionario` | Somente pelo engenheiro (Edge Function `admin-users`) | Ver serviços atribuídos, atualizar andamento, pedir material, conversar com o engenheiro |
| `solicitante` | Cadastro público + confirmação de e-mail + **validação administrativa** | Abrir solicitações (só se validado), acompanhar as próprias |

O papel fica em `user_roles`, que nenhum usuário consegue alterar (sem GRANT de escrita).
O papel de funcionário só é reconhecido via `app_metadata`, que apenas o servidor pode definir.

## Modelo de dados

| Tabela | Finalidade | Observações |
|---|---|---|
| `profiles` | Dados básicos de todo usuário | 1:1 com `auth.users`; e-mail único; **sem RG** |
| `user_roles` | Papel do usuário | PK = `user_id` (um papel por usuário) |
| `user_validation` | Validação do solicitante | RG + `rg_normalized` único; status `aguardando/validado/rejeitado/bloqueado`; coluna `rg` **sem GRANT de SELECT** |
| `employees` | Funcionários | matrícula única (case-insensitive), `active`, `must_change_password` |
| `maintenance_requests` | Solicitações | `protocol` único `MAN-AAAA-NNNNNN`; status, prioridade sugerida/definida, funcionário atual, datas do ciclo |
| `request_photos` | Fotos (até 3) | caminho no Storage único; tipo e tamanho verificados no servidor |
| `request_assignments` | Histórico de encaminhamentos | índice único parcial: um encaminhamento ativo por solicitação |
| `maintenance_updates` | Histórico completo | status anterior/novo, autor, papel, data, nota interna, `public_note` (o que o solicitante vê), impedimento |
| `material_requests` | Pedidos de material | quantidade, unidade, finalidade, indisponibilidade, status |
| `material_responses` | Respostas e complementos | resposta do engenheiro ou complemento do funcionário |
| `notifications` | Central de notificações | título, descrição, solicitação relacionada, link, `read_at` |
| `conversations` | Chat engenheiro ↔ funcionário | único por par |
| `messages` | Mensagens | remetente forçado por gatilho; `read_at` |
| `audit_logs` | Auditoria | ações administrativas, visualização de RG, mudanças importantes |
| `private.system_setup` | Código de inicialização | só o hash SHA-256; expira; uso único |
| `private.protocol_counters` | Sequência anual do protocolo | atualização atômica |

Regras de exclusão: apagar o usuário no Auth apaga o perfil em cascata, exceto se ele tiver
solicitações (`on delete restrict`), preservando o histórico. Fotos, histórico, materiais e
notificações acompanham a solicitação (`cascade`).

### Fluxo de status

```
aguardando_analise ──(engenheiro)──► aprovada ──(encaminhar)──► aguardando_funcionario
   │  ▲                                                          │
   │  └─ informacoes_solicitadas ◄─(pede info) / (solicitante responde)
   └─► rejeitada (motivo obrigatório)

aguardando_funcionario ⇄ pendente ⇄ em_andamento ⇄ aguardando_material ──► concluida
              (funcionário atribuído; observação obrigatória a cada mudança)
```

"Aprovar e encaminhar" faz as duas transições numa única transação. Reencaminhar volta o serviço
para `aguardando_funcionario` e encerra o encaminhamento anterior.

## Segurança

- **RLS em todas as tabelas**, inclusive as internas. Políticas usam funções auxiliares
  `SECURITY DEFINER` (`is_engineer`, `is_active_employee`, `can_view_request`...).
- **GRANTs mínimos por coluna**: ninguém faz INSERT/UPDATE direto em solicitações, papéis,
  funcionários ou histórico; o perfil só permite editar nome, telefone, setor, local e complemento.
- **RG**: fora do SELECT; lido pelo próprio usuário via `get_my_validation()` ou pelo engenheiro
  via `reveal_rg()`, que registra auditoria a cada visualização.
- **Fotos**: bucket privado (5 MB, JPG/PNG/WEBP impostos pelo Storage); upload só do solicitante
  validado na própria pasta; leitura só por quem pode ver a solicitação; URLs assinadas de 1 h.
- **Funcionário desativado / solicitante bloqueado**: perdem acesso no banco imediatamente e
  recebem `ban` no Auth (não conseguem renovar a sessão).
- **Anti-abuso**: limite de 5 solicitações/hora e 20/dia por usuário; campo-isca no cadastro;
  bloqueio local após 5 tentativas de login + limites nativos do Supabase Auth; validação
  administrativa obrigatória antes de enviar pedidos.
- **service_role** existe apenas como variável de ambiente da Edge Function.

## Testes automatizados

`npm run test:db` aplica as quatro migrações num PostgreSQL real (PGlite/WASM) com uma simulação
mínima de `auth` e `storage`, e executa 91 verificações cobrindo todos os papéis: inicialização,
cadastro, duplicidades, validação, fotos, fluxo completo de status, materiais, chat, notificações,
dashboard, auditoria, limites e bloqueios. Não cobre o servidor do Supabase em si (GoTrue,
Storage HTTP, Realtime, Edge Function) — esses precisam do teste em um projeto real (ver README).
