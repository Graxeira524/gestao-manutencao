# Gestão de Manutenção

Plataforma interna para solicitar, analisar, encaminhar e acompanhar serviços de manutenção.
React + TypeScript + Vite + Tailwind no frontend; Supabase (Auth, Postgres com RLS, Storage,
Realtime e Edge Functions) no backend. Arquitetura e modelo de dados: [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

## 1. Criar e configurar o projeto Supabase

1. Crie um projeto em <https://supabase.com/dashboard>.
2. **Banco** — aplique as migrações, em ordem, de uma destas formas:
   - SQL Editor: cole e execute cada arquivo de `supabase/migrations/`, em ordem, **um por query**
     (o `20261202000100` precisa rodar sozinho antes do `20261202000200`); ou
   - CLI: `npx supabase link --project-ref SEU_REF` e depois `npx supabase db push`.
3. **Auth** (Authentication → Sign In / Providers → Email):
   - "Confirm email" **ativado**.
   - Senha mínima 8 e exigência de letras maiúsculas, minúsculas, números e símbolos.
   - URL Configuration: *Site URL* = endereço do sistema (ex.: `https://manutencao.suaempresa.com`);
     *Redirect URLs*: `https://manutencao.suaempresa.com/**` (e `http://localhost:5173/**` para desenvolvimento).
   - Recomendado: configurar SMTP próprio (o envio padrão do Supabase tem limite baixo) e,
     opcionalmente, CAPTCHA (Attack Protection).
4. **Edge Function** (exige a CLI):
   ```bash
   npx supabase functions deploy admin-users
   ```
   `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` já são fornecidas pelo
   Supabase ao runtime. Opcional: `npx supabase secrets set ALLOWED_ORIGIN=https://manutencao.suaempresa.com`.
5. **Código de inicialização do engenheiro** — no SQL Editor:
   ```sql
   select private.set_setup_token('troque-por-um-codigo-longo-e-secreto', 24);  -- válido por 24 h
   ```

## 2. Rodar o frontend

```bash
npm install
```

Crie `.env.local` a partir de `.env.example` com a **Project URL** e a chave **anon/publishable**
(Project Settings → API). Nunca coloque a `service_role` em variáveis `VITE_`.

```bash
npm run dev
```

## 3. Primeiro acesso

1. Abra `/configuracao-inicial`, informe o código do passo 1.5 e os dados do engenheiro.
2. Confirme o e-mail recebido e faça login.
3. Em **Funcionários**, cadastre a equipe (senha provisória; troca obrigatória no 1º acesso).
4. Em **Nova solicitação**, crie o serviço com prioridade e prazo e encaminhe a um funcionário.
5. Em **Relatórios**, exporte em PDF as requisições e entregas de um período.

Não há cadastro público: o banco recusa qualquer conta que não seja o engenheiro inicial ou um funcionário criado por ele.

## Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` | servidor de desenvolvimento |
| `npm run build` | checagem de tipos + build de produção em `dist/` |
| `npm run test:db` | aplica as migrações em um Postgres local (PGlite) e roda 63 testes de regras e RLS |

## Implantação

`dist/` é estático: publique em qualquer hospedagem (Vercel, Netlify, Cloudflare Pages, Nginx)
configurando *fallback* de rotas para `index.html` e as duas variáveis `VITE_` no ambiente de build.
