# LabControl

Aplicação responsiva para gestão de equipamentos e utilização de laboratório. A autenticação e os dados são fornecidos pelo Supabase; sem as credenciais de projeto a interface informa como configurar a conexão e não usa dados simulados.

## Requisitos

- Node.js 20.19+ ou 22.12+
- Projeto Supabase
- Supabase CLI (para migrations e Edge Functions)

## Instalação local

```bash
npm install
Copy-Item .env.example .env.local
```

Edite `.env.local` com a URL do projeto Supabase e sua chave pública `anon`/publishable. Nunca coloque a `service_role` no frontend.

## Banco de dados e primeiro administrador

1. Faça login na CLI e associe o projeto:

   ```bash
   npx supabase login
   npx supabase link --project-ref SEU_PROJECT_REF
   npx supabase db push
   ```

2. Crie o primeiro usuário administrador de forma controlada no painel do Supabase: **Authentication → Users → Add user**. Em seguida, use o SQL Editor para criar seu perfil:

   ```sql
   insert into public.profiles (id, full_name, email, role, active)
   select id, 'Nome do Administrador', email, 'admin', true
   from auth.users
   where email = 'admin@instituicao.edu.br';
   ```

   O cadastro público cria somente contas de membro. A migration cria o perfil automaticamente com `role = 'member'`; papel ou metadados enviados pelo navegador não podem conceder privilégios administrativos. Para produção, habilite **Allow new users to sign up** e **Confirm email** em **Authentication → Settings** e configure o SMTP para envio dos links de confirmação.

   O primeiro administrador deve ser criado manualmente e com acesso controlado, como acima. Administradores adicionais podem ser provisionados pela tela **Membros**. Não use uma senha compartilhada como substituto de autorização por papel.

## Edge Function de gerenciamento de membros

Configure o segredo `APP_ORIGIN` para a origem de produção:

```bash
npx supabase secrets set APP_ORIGIN=https://seu-dominio.example
npx supabase functions deploy manage-member
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` são fornecidos automaticamente pelo Supabase na Edge Function. A função valida o JWT e o perfil de administrador ativo antes de provisionar ou editar uma conta. A chave de serviço nunca é enviada ao navegador.

## Executar

```bash
npm run dev
npm run build
npm run lint
```

Configure as URLs de redirecionamento/autenticação no painel do Supabase para os domínios local e de produção. Em produção, use HTTPS; o leitor de câmera do navegador requer contexto seguro.

## Funcionalidades

- Login e cadastro de membros por Supabase Auth, com confirmação de e-mail.
- Dashboard com status derivado das sessões, atividade recente e relatório por categoria.
- CRUD de equipamentos com desativação lógica por status e QR Code SVG para baixar/imprimir.
- Leitura de QR Code pela câmera e busca por código patrimonial.
- Início/fim de utilização com funções PostgreSQL transacionais e proteção contra sessões duplicadas.
- Histórico com filtros, exportação CSV e encerramento administrativo com justificativa/auditoria.
- Gestão de membros por Edge Function e políticas de acesso por papel.
- RLS nas tabelas e índices para consulta e integridade.

O fluxo com dados reais requer um projeto Supabase configurado. Depois de aplicar a migration, criar o administrador inicial e publicar a função, cadastre um membro e equipamento, escaneie o QR Code, inicie/finalize uma sessão e confira o histórico.
