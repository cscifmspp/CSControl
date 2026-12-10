import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return response({ error: 'Método não permitido.' }, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anonKey || !serviceKey) return response({ error: 'A função não está configurada.' }, 500)

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return response({ error: 'Autenticação obrigatória.' }, 401)

  const callerClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } })
  const { data: { user }, error: authError } = await callerClient.auth.getUser()
  if (authError || !user) return response({ error: 'Sessão inválida.' }, 401)

  const { data: caller, error: profileError } = await callerClient
    .from('profiles').select('role, active').eq('id', user.id).maybeSingle()
  if (profileError || !caller?.active || caller.role !== 'admin') {
    return response({ error: 'Ação exclusiva para administradores ativos.' }, 403)
  }

  let input: { action?: string; id?: string; full_name?: string; email?: string; password?: string; role?: string }
  try { input = await request.json() } catch { return response({ error: 'Corpo da requisição inválido.' }, 400) }
  const fullName = input.full_name?.trim()
  const role = input.role ?? 'member'
  const action = input.action ?? 'create'
  if (!fullName || fullName.length > 150) return response({ error: 'Informe um nome válido.' }, 400)
  if (role !== 'admin' && role !== 'member') return response({ error: 'Nível de acesso inválido.' }, 400)

  const adminClient = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  if (action === 'update') {
    if (!input.id || !/^[0-9a-f-]{36}$/i.test(input.id)) return response({ error: 'Identificador de membro inválido.' }, 400)
    if (input.id === user.id) return response({ error: 'Use as configurações de perfil para editar seus próprios dados.' }, 400)
    const { data: target, error: targetError } = await adminClient.from('profiles')
      .select('role, active, full_name').eq('id', input.id).maybeSingle()
    if (targetError || !target) return response({ error: 'Membro não encontrado.' }, 404)
    if (target.role === 'admin' && target.active && role !== 'admin') {
      const { count, error: countError } = await adminClient.from('profiles')
        .select('id', { count: 'exact', head: true }).eq('role', 'admin').eq('active', true)
      if (countError) return response({ error: countError.message }, 500)
      if ((count ?? 0) <= 1) return response({ error: 'O laboratório precisa manter ao menos um administrador ativo.' }, 400)
    }
    const { error: updateError } = await adminClient.from('profiles')
      .update({ full_name: fullName, role }).eq('id', input.id)
    if (updateError) return response({ error: updateError.message }, 400)
    const { error: auditError } = await adminClient.from('audit_logs').insert({
      user_id: user.id, action: 'update', entity_type: 'profile', entity_id: input.id,
      details: { full_name: fullName, role },
    })
    if (auditError) {
      const { error: rollbackError } = await adminClient.from('profiles')
        .update({ full_name: target.full_name, role: target.role }).eq('id', input.id)
      if (rollbackError) console.error('Failed to roll back member edit after audit failure', rollbackError)
      return response({ error: 'Não foi possível registrar a auditoria da alteração.' }, 500)
    }
    return response({ id: input.id })
  }
  if (action !== 'create') return response({ error: 'Ação inválida.' }, 400)
  const email = input.email?.trim().toLowerCase()
  const password = input.password
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return response({ error: 'Informe um e-mail válido.' }, 400)
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return response({ error: 'A senha inicial deve ter entre 8 e 128 caracteres.' }, 400)
  }

  const { data: created, error: createError } = await adminClient.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: fullName },
  })
  if (createError || !created.user) return response({ error: createError?.message ?? 'Não foi possível criar a conta.' }, 400)

  const { data: profile, error: insertError } = await adminClient.from('profiles').update({
    id: created.user.id, full_name: fullName, email, role, active: true,
  }).eq('id', created.user.id).select('id').maybeSingle()
  if (insertError || !profile) {
    const { error: rollbackError } = await adminClient.auth.admin.deleteUser(created.user.id)
    if (rollbackError) console.error('Failed to clean up Auth user after profile creation failure', rollbackError)
    return response({ error: insertError?.message ?? 'O perfil do membro não foi criado.' }, 400)
  }

  const { error: auditError } = await adminClient.from('audit_logs').insert({
    user_id: user.id, action: 'create', entity_type: 'profile', entity_id: created.user.id,
    details: { email, role },
  })
  if (auditError) {
    const { error: rollbackError } = await adminClient.auth.admin.deleteUser(created.user.id)
    if (rollbackError) console.error('Failed to roll back member creation after audit failure', rollbackError)
    return response({ error: 'Não foi possível registrar a auditoria do cadastro.' }, 500)
  }
  return response({ id: created.user.id }, 201)
})

function response(body: Record<string, string>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
