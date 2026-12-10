import { lazy, Suspense, useCallback, useEffect, useMemo, useState, createContext, useContext, type FormEvent, type ReactNode } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import {
  Activity, AlertTriangle, ArrowDownToLine, ArrowLeft, ArrowRight, BarChart3, Check,
  Clock3, KeyRound, LayoutDashboard, Lock, LockOpen, LogOut, Menu,
  Plus, QrCode, Search, Settings, ShieldCheck, SlidersHorizontal, Users, X,
  Monitor, MapPin, Pencil, CalendarDays, Camera, CircleCheck,
} from 'lucide-react'
import { supabase } from './lib/supabase'
import {
  getLocalCurrentProfile,
  localAdminEndSession,
  localCreateMember,
  localEndSession,
  localFindEquipmentIdByCodeOrId,
  localGetEquipmentById,
  localListOverview,
  localListProfiles,
  localListSessions,
  localSaveEquipment,
  localSetMemberActive,
  localSignIn,
  localSignOut,
  localSignUp,
  localStartSession,
  localUpdateMember,
  localUpdateOwnName,
} from './lib/localStore'
import type { Equipment, Profile, SessionRow } from './lib/types'
import { CscEmblem, CscLogo } from './components/CscBrand'
import { downloadCsv, formatDate, formatDuration, getErrorMessage } from './lib/utils'

const UsageBarChart = lazy(() => import('./components/UsageBarChart'))
import './App.css'

const ADMIN_PASSCODE = 'OadmEtop10'
const ADMIN_UNLOCK_KEY = 'cscontrol_admin_unlocked'
const hasSupabase = Boolean(supabase)

type AuthState = {
  profile: Profile | null
  loading: boolean
  isAdmin: boolean
  refresh: () => Promise<void>
  unlockAdmin: (passcode: string) => Promise<void>
  lockAdmin: () => void
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState>({
  profile: null,
  loading: true,
  isAdmin: false,
  refresh: async () => {},
  unlockAdmin: async () => {},
  lockAdmin: () => {},
  signOut: async () => {},
})

const useAuth = () => useContext(AuthContext)

function formatAuthError(message: string, isRegistering: boolean): string {
  const lower = message.toLowerCase()
  if (lower.includes('email not confirmed')) {
    return 'Confirme seu e-mail pelo link enviado antes de entrar.'
  }
  if (lower.includes('invalid login credentials')) {
    return 'E-mail ou senha incorretos.'
  }
  if (lower.includes('already registered') || lower.includes('user already')) {
    return 'Este e-mail já está cadastrado. Use a aba Entrar.'
  }
  if (lower.includes('password') && (lower.includes('6') || lower.includes('short') || lower.includes('weak'))) {
    return 'A senha deve ter pelo menos 6 caracteres.'
  }
  return isRegistering
    ? 'Não foi possível criar sua conta. Confira os dados e tente novamente.'
    : 'Não foi possível entrar. Verifique seu e-mail e sua senha.'
}

function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [adminUnlocked, setAdminUnlocked] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(ADMIN_UNLOCK_KEY) === 'true'
    } catch {
      return false
    }
  })

  const refresh = useCallback(async () => {
    if (!supabase) {
      const localProfile = getLocalCurrentProfile()
      setProfile(localProfile)
      if (!localProfile) {
        setAdminUnlocked(false)
        try { sessionStorage.removeItem(ADMIN_UNLOCK_KEY) } catch { /* noop */ }
      }
      setLoading(false)
      return
    }

    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        setProfile(null)
        setAdminUnlocked(false)
        try { sessionStorage.removeItem(ADMIN_UNLOCK_KEY) } catch { /* noop */ }
        setLoading(false)
        return
      }

      const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle()
      if (error) console.error(error)

      let resolved = data as Profile | null
      if (!resolved) {
        const ensured = await supabase.rpc('ensure_own_profile')
        if (!ensured.error && ensured.data) {
          resolved = ensured.data as Profile
        } else {
          const fallbackName =
            typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
              ? user.user_metadata.full_name.trim()
              : (user.email?.split('@')[0] ?? 'Membro')
          resolved = {
            id: user.id,
            full_name: fallbackName,
            email: user.email ?? '',
            role: 'member',
            active: true,
            created_at: user.created_at ?? new Date().toISOString(),
          }
        }
      }
      setProfile(resolved)
    } catch (err) {
      console.error(err)
      setProfile(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    if (!supabase) return
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
      void refresh()
    })
    return () => subscription.unsubscribe()
  }, [refresh])

  const unlockAdmin = useCallback(async (passcode: string) => {
    if (passcode !== ADMIN_PASSCODE) {
      throw new Error('Senha administrativa incorreta.')
    }
    if (supabase) {
      const { error } = await supabase.rpc('unlock_admin_with_passcode', { p_passcode: passcode })
      if (error && !error.message.toLowerCase().includes('could not find the function')) {
        throw new Error(error.message)
      }
      await refresh()
    }
    setAdminUnlocked(true)
    try { sessionStorage.setItem(ADMIN_UNLOCK_KEY, 'true') } catch { /* noop */ }
  }, [refresh])

  const lockAdmin = useCallback(() => {
    setAdminUnlocked(false)
    try { sessionStorage.removeItem(ADMIN_UNLOCK_KEY) } catch { /* noop */ }
  }, [])

  const signOut = useCallback(async () => {
    lockAdmin()
    if (supabase) {
      await supabase.auth.signOut()
    } else {
      localSignOut()
    }
    setProfile(null)
  }, [lockAdmin])

  const isAdmin = Boolean(profile?.active && adminUnlocked)

  return (
    <AuthContext.Provider value={{ profile, loading, isAdmin, refresh, unlockAdmin, lockAdmin, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/equipment/:id" element={<Protected><EquipmentDetail /></Protected>} />
          <Route path="*" element={<Protected><Shell /></Protected>} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

function Protected({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth()
  const location = useLocation()
  if (loading) {
    return (
      <div className="loading-screen">
        <CscEmblem size={42} />
        <span>Carregando sistema...</span>
      </div>
    )
  }
  if (!profile) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (!profile.active) return <LoginPage message="Sua conta está desativada. Fale com a administração." />
  return children
}

function LoginPage({ message }: { message?: string }) {
  const { profile, refresh, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [isRegistering, setIsRegistering] = useState(false)
  const [needsSignupHint, setNeedsSignupHint] = useState(false)
  const [error, setError] = useState(message ?? '')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (profile && profile.active) {
      navigate(location.state?.from ?? '/', { replace: true })
    }
  }, [profile, location.state, navigate])

  const switchMode = (register: boolean) => {
    setIsRegistering(register)
    setNeedsSignupHint(false)
    setError('')
    setSuccess('')
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setSuccess('')
    setNeedsSignupHint(false)

    const cleanEmail = email.trim().toLowerCase()

    try {
      if (!supabase) {
        if (isRegistering) {
          localSignUp(fullName, cleanEmail, password)
        } else {
          localSignIn(cleanEmail, password)
        }
        await refresh()
        navigate(location.state?.from ?? '/', { replace: true })
        return
      }

      if (isRegistering) {
        if (!fullName.trim()) {
          setError('Informe seu nome completo.')
          return
        }
        const { data, error: authError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: { data: { full_name: fullName.trim() }, emailRedirectTo: window.location.origin },
        })
        if (authError) {
          setError(formatAuthError(authError.message, true))
        } else if (data.session) {
          setPassword('')
          await refresh()
          navigate(location.state?.from ?? '/', { replace: true })
        } else {
          setSuccess('Cadastro iniciado. Confirme seu e-mail para ativar a conta e depois entre no sistema.')
          setPassword('')
          setIsRegistering(false)
        }
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        })
        if (authError) {
          setError(formatAuthError(authError.message, false))
        } else {
          await refresh()
          navigate(location.state?.from ?? '/', { replace: true })
        }
      }
    } catch (err) {
      const msg = getErrorMessage(err)
      if (msg === 'USER_NOT_FOUND') {
        setNeedsSignupHint(true)
        setError('Nenhuma conta encontrada com este e-mail.')
      } else {
        setError(msg)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-brand">
          <CscLogo height={60} />
        </div>

        <div className="login-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={!isRegistering}
            className={`login-tab ${!isRegistering ? 'is-active' : ''}`}
            onClick={() => switchMode(false)}
          >
            Entrar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isRegistering}
            className={`login-tab ${isRegistering ? 'is-active' : ''}`}
            onClick={() => switchMode(true)}
          >
            Criar conta
          </button>
        </div>

        <div className="login-intro">
          <h1>{isRegistering ? 'Cadastro de usuário' : 'Acesso ao sistema'}</h1>
          <p>{isRegistering ? 'Crie sua conta de usuário para registrar utilizações.' : 'Informe seu e-mail e senha institucional.'}</p>
        </div>

        {error && (
          <div className="alert alert-error">
            <AlertTriangle size={16} />
            <span>{error}</span>
            {needsSignupHint && (
              <button type="button" className="btn btn-sm btn-outline" onClick={() => switchMode(true)}>
                Cadastrar
              </button>
            )}
          </div>
        )}
        {success && <div className="alert alert-success"><CircleCheck size={16} />{success}</div>}
        {profile && !profile.active && (
          <div className="alert alert-info">
            <ShieldCheck size={16} />
            <span>Sessão encerrada para conta inativa.</span>
            <button type="button" className="btn btn-sm btn-outline" onClick={() => void signOut()}>Trocar conta</button>
          </div>
        )}

        <form className="form-stack" onSubmit={submit}>
          {isRegistering && (
            <label>
              Nome completo
              <input
                autoComplete="name"
                placeholder="Nome e sobrenome"
                value={fullName}
                onChange={e => setFullName(e.target.value)}
                required
              />
            </label>
          )}
          <label>
            E-mail
            <input
              type="email"
              autoComplete="email"
              placeholder="nome@instituicao.edu.br"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
            />
          </label>
          <label>
            Senha
            <input
              type="password"
              autoComplete={isRegistering ? 'new-password' : 'current-password'}
              minLength={isRegistering ? (hasSupabase ? 6 : 4) : undefined}
              placeholder={isRegistering ? (hasSupabase ? 'Mínimo de 6 caracteres' : 'Mínimo de 4 caracteres') : 'Sua senha'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />
          </label>
          <button className="btn btn-primary btn-full" disabled={busy}>
            {busy ? (isRegistering ? 'Criando conta...' : 'Autenticando...') : (isRegistering ? 'Criar conta' : 'Entrar')}
            <ArrowRight size={15} />
          </button>
        </form>

        <p className="login-foot">
          <Lock size={13} /> Funções administrativas exigem senha de administrador após o login.
        </p>
      </section>

      <aside className="login-aside">
        <div className="aside-content">
          <span className="aside-tag">CSC · Controle Patrimonial</span>
          <h2>Gestão operacional de equipamentos e bancadas</h2>
          <p>Sistema de registro e rastreabilidade para equipamentos compartilhados no Centro de Soluções Conectadas.</p>
          <div className="aside-specs">
            <div><span>Identificação</span><strong>Código / QR Code</strong></div>
            <div><span>Rastreabilidade</span><strong>Início, término e duração</strong></div>
            <div><span>Administração</span><strong>Restrita por senha</strong></div>
          </div>
        </div>
        <div className="aside-footer">CSControl · Centro de Soluções Conectadas</div>
      </aside>
    </main>
  )
}

const navigation = [
  { to: '/', label: 'Painel operacional', icon: LayoutDashboard, admin: false },
  { to: '/equipment', label: 'Equipamentos', icon: Monitor, admin: false },
  { to: '/scan', label: 'Leitor QR Code', icon: QrCode, admin: false },
  { to: '/history', label: 'Histórico', icon: Clock3, admin: false },
  { to: '/members', label: 'Membros', icon: Users, admin: true },
  { to: '/reports', label: 'Relatórios', icon: BarChart3, admin: true },
  { to: '/settings', label: 'Configurações', icon: Settings, admin: true },
]

function Shell() {
  const { profile, isAdmin, lockAdmin, signOut } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const [adminModalOpen, setAdminModalOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const navigate = useNavigate()
  const location = useLocation()

  const handleSignOut = async () => {
    await signOut()
    navigate('/login')
  }

  const items = navigation.filter(item => !item.admin || isAdmin)
  const currentTitle =
    navigation.find(item => location.pathname === item.to || (item.to !== '/' && location.pathname.startsWith(item.to)))?.label ??
    'Equipamento'

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <Link to="/" className="sidebar-brand" onClick={() => setMenuOpen(false)}>
          <span className="brand-mark"><CscEmblem size={30} /></span>
          <span className="brand-name">
            CS<span>Control</span>
            <small>Centro de Soluções Conectadas</small>
          </span>
          <button
            type="button"
            className="icon-btn sidebar-close"
            aria-label="Fechar menu"
            onClick={e => { e.preventDefault(); setMenuOpen(false) }}
          >
            <X size={17} />
          </button>
        </Link>

        <div className="workspace-label">Operação</div>
        <nav className="sidebar-nav">
          {items.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) => `nav-link ${isActive ? 'nav-active' : ''}`}
              onClick={() => setMenuOpen(false)}
            >
              <Icon size={16} strokeWidth={1.8} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <button
            type="button"
            className={`admin-access-btn ${isAdmin ? 'admin-unlocked' : ''}`}
            onClick={() => {
              if (isAdmin) {
                lockAdmin()
                setNotice('Modo administrador bloqueado.')
                if (navigation.find(item => item.to === location.pathname)?.admin) {
                  navigate('/')
                }
              } else {
                setAdminModalOpen(true)
              }
              setMenuOpen(false)
            }}
          >
            {isAdmin ? <LockOpen size={15} /> : <Lock size={15} />}
            <span>{isAdmin ? 'Modo Admin' : 'Acesso Admin'}</span>
            <small>{isAdmin ? 'Bloquear' : 'Senha'}</small>
          </button>

          <div className="user-card">
            <div className="avatar">{profile?.full_name?.slice(0, 1).toUpperCase() ?? 'U'}</div>
            <div className="user-info">
              <strong>{profile?.full_name ?? 'Membro'}</strong>
              <span>{isAdmin ? 'Administrador' : 'Usuário padrão'}</span>
            </div>
            <button type="button" className="icon-btn logout-btn" onClick={() => void handleSignOut()} title="Sair">
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      {menuOpen && <button type="button" className="mobile-backdrop" aria-label="Fechar menu" onClick={() => setMenuOpen(false)} />}

      <div className="main-area">
        <header className="topbar">
          <button type="button" className="icon-btn menu-trigger" onClick={() => setMenuOpen(true)} aria-label="Abrir menu">
            <Menu size={20} />
          </button>
          <div className="breadcrumb">
            <span>CSControl</span>
            <span className="crumb-slash">/</span>
            <strong>{currentTitle}</strong>
          </div>
          <div className="topbar-right">
            <button
              type="button"
              className={`mode-pill ${isAdmin ? 'is-admin' : ''}`}
              onClick={() => {
                if (isAdmin) {
                  lockAdmin()
                  setNotice('Modo administrador bloqueado.')
                } else {
                  setAdminModalOpen(true)
                }
              }}
            >
              {isAdmin ? <LockOpen size={13} /> : <KeyRound size={13} />}
              <span>{isAdmin ? 'Admin liberado' : 'Entrar como Admin'}</span>
            </button>
            <div className="topbar-divider" />
            <div className="top-avatar">{profile?.full_name?.slice(0, 1).toUpperCase() ?? 'U'}</div>
          </div>
        </header>

        <main className="page-content">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/equipment" element={<EquipmentPage setNotice={setNotice} />} />
            <Route path="/members" element={<AdminOnly setNotice={setNotice}><MembersPage setNotice={setNotice} /></AdminOnly>} />
            <Route path="/scan" element={<ScanPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/reports" element={<AdminOnly setNotice={setNotice}><ReportsPage /></AdminOnly>} />
            <Route path="/settings" element={<AdminOnly setNotice={setNotice}><SettingsPage /></AdminOnly>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>

        <footer className="site-footer">
          <span>CSControl <span className="footer-dot">·</span> Centro de Soluções Conectadas</span>
          <span>{hasSupabase ? 'Base remota conectada' : 'Armazenamento local'}</span>
        </footer>
      </div>

      {adminModalOpen && (
        <AdminUnlockModal
          close={() => setAdminModalOpen(false)}
          unlocked={() => {
            setAdminModalOpen(false)
            setNotice('Funções administrativas liberadas.')
          }}
        />
      )}

      {notice && (
        <div className="toast">
          <CircleCheck size={16} />
          <span>{notice}</span>
          <button type="button" className="icon-btn" onClick={() => setNotice('')} aria-label="Dispensar">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  )
}

function AdminUnlockModal({ close, unlocked }: { close: () => void; unlocked: () => void }) {
  const { unlockAdmin } = useAuth()
  const [passcode, setPasscode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await unlockAdmin(passcode)
      unlocked()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
      <section className="modal-card modal-small">
        <div className="modal-head">
          <h2>Acesso administrativo</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Fechar"><X size={18} /></button>
        </div>
        <p className="modal-description">
          Informe a senha de administrador para liberar o gerenciamento de equipamentos, membros, relatórios e configurações.
        </p>
        <form className="form-stack" onSubmit={submit}>
          <label>
            Senha de administrador
            <input
              type="password"
              autoFocus
              placeholder="Digite a senha"
              value={passcode}
              onChange={e => setPasscode(e.target.value)}
              required
            />
          </label>
          {error && <div className="alert alert-error"><AlertTriangle size={15} />{error}</div>}
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" onClick={close}>Cancelar</button>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Verificando...' : 'Liberar acesso'}</button>
          </div>
        </form>
      </section>
    </div>
  )
}

function AdminOnly({ children, setNotice }: { children: ReactNode; setNotice: (value: string) => void }) {
  const { isAdmin, unlockAdmin } = useAuth()
  const navigate = useNavigate()
  const [passcode, setPasscode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (isAdmin) return children

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await unlockAdmin(passcode)
      setNotice('Funções administrativas liberadas.')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel admin-gate-card">
      <div className="admin-gate-head">
        <Lock size={18} />
        <h2>Área restrita à administração</h2>
      </div>
      <p>Digite a senha administrativa para acessar esta seção.</p>
      <form className="form-stack" onSubmit={submit}>
        <label>
          Senha de administrador
          <input
            type="password"
            placeholder="Digite a senha"
            value={passcode}
            onChange={e => setPasscode(e.target.value)}
            required
          />
        </label>
        {error && <div className="alert alert-error"><AlertTriangle size={15} />{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={() => navigate('/')}>Voltar</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Verificando...' : 'Liberar'}</button>
        </div>
      </form>
    </section>
  )
}

function PageHeader({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const labels: Record<string, string> = {
    available: 'Disponível',
    in_use: 'Em utilização',
    maintenance: 'Manutenção',
    inactive: 'Inativo',
    active: 'Em andamento',
    completed: 'Finalizada',
  }
  return <span className={`status-badge status-${status}`}><i />{labels[status] ?? status}</span>
}

function EmptyState({ icon: Icon = Monitor, title, text }: { icon?: typeof Monitor; title: string; text: string }) {
  return (
    <div className="empty-state">
      <Icon size={22} strokeWidth={1.6} />
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  )
}

async function loadOverview(): Promise<Equipment[]> {
  if (!supabase) return localListOverview()
  const { data, error } = await supabase.from('equipment_overview').select('*').order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as Equipment[]
}

async function loadAllSessions(viewerId: string, isAdmin: boolean): Promise<SessionRow[]> {
  if (!supabase) return localListSessions(viewerId, isAdmin)
  const pageSize = 500
  const allRows: SessionRow[] = []
  for (let offset = 0; ; offset += pageSize) {
    let query = supabase.from('usage_sessions')
      .select('*, equipment(name, code), profiles(full_name)')
      .order('started_at', { ascending: false })
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1)
    if (!isAdmin) {
      query = query.eq('user_id', viewerId)
    }
    const { data, error } = await query
    if (error) throw error
    const page = (data ?? []) as unknown as SessionRow[]
    allRows.push(...page)
    if (page.length < pageSize) return allRows
  }
}

function Dashboard() {
  const { profile, isAdmin } = useAuth()
  const [equipment, setEquipment] = useState<Equipment[]>([])
  const [recent, setRecent] = useState<SessionRow[]>([])
  const [memberCount, setMemberCount] = useState(0)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()

  const refresh = useCallback(async () => {
    if (!profile) return
    try {
      const equipmentRows = await loadOverview()
      setEquipment(equipmentRows)

      if (!supabase) {
        const localSessions = localListSessions(profile.id, isAdmin)
        setRecent(localSessions.slice(0, 7))
        setMemberCount(isAdmin ? localListProfiles().filter(m => m.active).length : 0)
        setError('')
        return
      }

      let sessionsQuery = supabase
        .from('usage_sessions')
        .select('*, equipment(name, code), profiles(full_name)')
        .order('started_at', { ascending: false })
        .limit(7)
      if (!isAdmin) {
        sessionsQuery = sessionsQuery.eq('user_id', profile.id)
      }
      const membersQuery = isAdmin
        ? supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('active', true)
        : Promise.resolve({ count: 0, error: null })

      const [{ data, error: sessionError }, memberResult] = await Promise.all([sessionsQuery, membersQuery])
      if (sessionError) throw sessionError
      if (memberResult.error) throw memberResult.error
      setRecent((data ?? []) as unknown as SessionRow[])
      setMemberCount(memberResult.count ?? 0)
      setError('')
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [profile, isAdmin])

  useEffect(() => { void refresh() }, [refresh])

  const available = equipment.filter(row => row.current_status === 'available').length
  const inUse = equipment.filter(row => row.current_status === 'in_use').length
  const maintenance = equipment.filter(row => row.current_status === 'maintenance').length

  const chartData = useMemo(() => equipment.reduce<{ name: string; usos: number }[]>((acc, item) => {
    const category = item.category || 'Outros'
    const entry = acc.find(row => row.name === category)
    if (entry) entry.usos += item.usage_count ?? 0
    else acc.push({ name: category, usos: item.usage_count ?? 0 })
    return acc.slice(0, 6)
  }, []), [equipment])

  return (
    <>
      <PageHeader
        title="Painel operacional"
        description={`Sessão ativa de ${profile?.full_name ?? 'membro'} · disponibilidade e movimentação em tempo real.`}
        action={
          <button type="button" className="btn btn-primary" onClick={() => navigate('/scan')}>
            <QrCode size={15} />Escanear equipamento
          </button>
        }
      />

      {error && (
        <div className="alert alert-error">
          <AlertTriangle size={16} />
          <span>{error}</span>
          <button type="button" className="btn btn-sm btn-outline" onClick={() => void refresh()}>Tentar novamente</button>
        </div>
      )}

      <section className="telemetry-strip" aria-label="Resumo operacional">
        <div className="telemetry-cell">
          <span className="telemetry-label"><i className="telemetry-dot dot-green" />Disponíveis</span>
          <strong className="telemetry-value">{loading ? '—' : available}</strong>
          <span className="telemetry-note">Prontos para operação</span>
        </div>
        <div className="telemetry-cell">
          <span className="telemetry-label"><i className="telemetry-dot dot-blue" />Em utilização</span>
          <strong className="telemetry-value">{loading ? '—' : inUse}</strong>
          <span className="telemetry-note">Sessões abertas agora</span>
        </div>
        <div className="telemetry-cell">
          <span className="telemetry-label"><i className="telemetry-dot dot-amber" />Manutenção</span>
          <strong className="telemetry-value">{loading ? '—' : maintenance}</strong>
          <span className="telemetry-note">Indisponíveis para uso</span>
        </div>
        <div className="telemetry-cell">
          <span className="telemetry-label"><i className="telemetry-dot dot-navy" />Membros ativos</span>
          <strong className="telemetry-value">{isAdmin ? (loading ? '—' : memberCount) : '—'}</strong>
          <span className="telemetry-note">{isAdmin ? 'Contas habilitadas' : 'Restrito ao administrador'}</span>
        </div>
      </section>

      <div className="dashboard-split">
        <div className="dashboard-stack">
          <section className="panel table-panel">
            <div className="panel-heading">
              <div>
                <h2>Situação dos equipamentos</h2>
                <p>Patrimônio, local e responsável atual</p>
              </div>
              <Link className="btn btn-outline btn-sm" to="/equipment">Inventário completo <ArrowRight size={13} /></Link>
            </div>
            <EquipmentTable rows={equipment.slice(0, 6)} loading={loading} />
          </section>

          <article className="panel panel-pad">
            <div className="panel-heading">
              <div>
                <h2>Utilização por categoria</h2>
                <p>Sessões acumuladas por área técnica</p>
              </div>
            </div>
            {chartData.length ? (
              <Suspense fallback={<LoadingLine />}>
                <UsageBarChart data={chartData.map(row => ({ name: row.name, value: Number(row.usos) }))} color="#174A78" label="Utilizações" />
              </Suspense>
            ) : (
              <EmptyState icon={BarChart3} title="Sem dados registrados" text="Os gráficos são gerados após os primeiros registros de uso." />
            )}
          </article>
        </div>

        <aside className="panel panel-pad">
          <div className="panel-heading">
            <div>
              <h2>Movimentação recente</h2>
              <p>Ordem cronológica</p>
            </div>
            <Link className="text-link" to="/history">Histórico <ArrowRight size={13} /></Link>
          </div>
          {recent.length ? (
            <div className="log-list">
              {recent.map(session => (
                <div className="log-entry" key={session.id}>
                  <time className="log-time">{formatDate(session.ended_at ?? session.started_at, true)}</time>
                  <div className="log-body">
                    <div className="log-title-row">
                      <strong>{session.equipment?.name ?? 'Equipamento'}</strong>
                    </div>
                    <span>{session.profiles?.full_name ?? 'Membro'} · {session.ended_at ? 'encerrou uso' : 'iniciou uso'}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : loading ? <LoadingLine /> : (
            <EmptyState icon={Activity} title="Sem movimentações" text="Os registros de início e término aparecerão aqui." />
          )}
        </aside>
      </div>
    </>
  )
}

function LoadingLine() { return <div className="loading-line"><span />Carregando dados...</div> }

function EquipmentTable({ rows, loading, onEdit }: { rows: Equipment[]; loading: boolean; onEdit?: (item: Equipment) => void }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Patrimônio</th>
            <th>Equipamento</th>
            <th>Localização</th>
            <th>Status</th>
            <th>Responsável</th>
            <th>Último uso</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map(item => (
            <tr key={item.id}>
              <td><span className="asset-tag">{item.code}</span></td>
              <td>
                <Link to={`/equipment/${item.id}`} className="table-equip">
                  <strong>{item.name}</strong>
                  <small>{item.category || 'Sem categoria'}</small>
                </Link>
              </td>
              <td><span className="location-cell"><MapPin size={13} />{item.location || '—'}</span></td>
              <td><StatusBadge status={item.current_status} /></td>
              <td>{item.current_user_name ?? item.last_user_name ?? <span className="muted">—</span>}</td>
              <td className="mono-cell">{formatDate(item.last_used_at)}</td>
              <td>
                <span className="table-actions">
                  <Link to={`/equipment/${item.id}`} className="icon-btn table-action" title="Abrir ficha e QR Code"><ArrowRight size={15} /></Link>
                  {onEdit && (
                    <button type="button" className="icon-btn table-action" title="Editar equipamento" onClick={() => onEdit(item)}>
                      <Pencil size={14} />
                    </button>
                  )}
                </span>
              </td>
            </tr>
          ))}
          {!rows.length && !loading && (
            <tr><td colSpan={7}><EmptyState title="Nenhum equipamento encontrado" text="Ajuste os filtros ou cadastre um equipamento." /></td></tr>
          )}
          {loading && <tr><td colSpan={7}><LoadingLine /></td></tr>}
        </tbody>
      </table>
    </div>
  )
}

function EquipmentPage({ setNotice }: { setNotice: (value: string) => void }) {
  const { isAdmin } = useAuth()
  const [rows, setRows] = useState<Equipment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [editing, setEditing] = useState<Equipment | null | false>(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      setRows(await loadOverview())
      setError('')
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  const filtered = rows.filter(row =>
    (filter === 'all' || row.current_status === filter) &&
    `${row.name} ${row.code} ${row.location ?? ''} ${row.category ?? ''}`.toLowerCase().includes(search.toLowerCase()),
  )

  return (
    <>
      <PageHeader
        title="Equipamentos"
        description="Inventário técnico, códigos patrimoniais e disponibilidade."
        action={isAdmin ? (
          <button type="button" className="btn btn-primary" onClick={() => setEditing(null)}>
            <Plus size={15} />Novo equipamento
          </button>
        ) : undefined}
      />

      {error && (
        <div className="alert alert-error">
          <AlertTriangle size={16} />
          <span>{error}</span>
          <button type="button" className="btn btn-sm btn-outline" onClick={() => void refresh()}>Recarregar</button>
        </div>
      )}

      <section className="panel table-panel">
        <div className="toolbar">
          <div className="search-field">
            <Search size={15} />
            <input placeholder="Buscar por código, nome, categoria ou local..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <div className="toolbar-actions">
            <span className="filter-label"><SlidersHorizontal size={14} />Status</span>
            <select className="select-control" value={filter} onChange={e => setFilter(e.target.value)}>
              <option value="all">Todos</option>
              <option value="available">Disponível</option>
              <option value="in_use">Em utilização</option>
              <option value="maintenance">Manutenção</option>
              <option value="inactive">Inativo</option>
            </select>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
              <ArrowDownToLine size={14} />Imprimir
            </button>
          </div>
        </div>
        <EquipmentTable rows={filtered} loading={loading} onEdit={isAdmin ? setEditing : undefined} />
        <div className="table-foot">
          <span>{filtered.length} {filtered.length === 1 ? 'equipamento listado' : 'equipamentos listados'}</span>
          <span>Acesse um item para visualizar seu QR Code ou iniciar uso</span>
        </div>
      </section>

      {editing !== false && (
        <EquipmentModal
          item={editing}
          close={() => setEditing(false)}
          saved={() => {
            setEditing(false)
            void refresh()
            setNotice('Equipamento salvo com sucesso.')
          }}
        />
      )}
    </>
  )
}

function EquipmentModal({ item, close, saved }: { item: Equipment | null; close: () => void; saved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    const values = Object.fromEntries(new FormData(event.currentTarget).entries())
    const record = {
      code: String(values.code).trim(),
      name: String(values.name).trim(),
      description: String(values.description || '').trim() || null,
      category: String(values.category || '').trim() || null,
      brand: String(values.brand || '').trim() || null,
      model: String(values.model || '').trim() || null,
      serial_number: String(values.serial_number || '').trim() || null,
      location: String(values.location || '').trim() || null,
      status: String(values.status) as 'available' | 'maintenance' | 'inactive',
    }

    try {
      if (!supabase) {
        localSaveEquipment(item?.id ?? null, record)
        saved()
        return
      }
      const result = item
        ? await supabase.from('equipment').update(record).eq('id', item.id)
        : await supabase.from('equipment').insert(record)
      if (result.error) {
        setError(getErrorMessage(result.error))
        setBusy(false)
        return
      }
      saved()
    } catch (err) {
      setError(getErrorMessage(err))
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
      <section className="modal-card">
        <div className="modal-head">
          <h2>{item ? 'Editar equipamento' : 'Cadastrar equipamento'}</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Fechar"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="form-stack">
          <div className="form-grid">
            <label>Nome do equipamento<input name="name" required defaultValue={item?.name ?? ''} placeholder="Ex.: Microscópio óptico" /></label>
            <label>Código patrimonial<input name="code" required defaultValue={item?.code ?? ''} placeholder="Ex.: LAB-001" /></label>
            <label>Categoria<input name="category" defaultValue={item?.category ?? ''} placeholder="Ex.: Microscopia" /></label>
            <label>Localização<input name="location" defaultValue={item?.location ?? ''} placeholder="Ex.: Sala 204 · Bancada A" /></label>
            <label>Marca<input name="brand" defaultValue={item?.brand ?? ''} /></label>
            <label>Modelo<input name="model" defaultValue={item?.model ?? ''} /></label>
            <label>Número de série<input name="serial_number" defaultValue={item?.serial_number ?? ''} /></label>
            <label>
              Status
              <select name="status" defaultValue={item?.status ?? 'available'}>
                <option value="available">Disponível</option>
                <option value="maintenance">Manutenção</option>
                <option value="inactive">Inativo</option>
              </select>
            </label>
            <label className="field-full">Descrição<textarea name="description" rows={3} defaultValue={item?.description ?? ''} /></label>
          </div>
          {error && <div className="alert alert-error"><AlertTriangle size={15} />{error}</div>}
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" onClick={close}>Cancelar</button>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Salvando...' : 'Salvar equipamento'}</button>
          </div>
        </form>
      </section>
    </div>
  )
}

function EquipmentDetail() {
  const { id = '' } = useParams()
  const { profile } = useAuth()
  const [item, setItem] = useState<Equipment | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [statusNotice, setStatusNotice] = useState('')
  const navigate = useNavigate()

  const refresh = useCallback(async () => {
    if (!supabase) {
      setItem(localGetEquipmentById(id))
      setBusy(false)
      return
    }
    const { data, error: queryError } = await supabase.from('equipment_overview').select('*').eq('id', id).maybeSingle()
    if (queryError) setError(getErrorMessage(queryError))
    else setItem(data as Equipment | null)
    setBusy(false)
  }, [id])

  useEffect(() => { void refresh() }, [refresh])

  const start = async () => {
    if (!profile) return
    setBusy(true)
    setError('')
    setStatusNotice('')
    try {
      if (!supabase) {
        localStartSession(id, profile.id)
        setStatusNotice('Equipamento marcado como em utilização por você.')
      } else {
        const { error: actionError } = await supabase.rpc('start_usage_session', { p_equipment_id: id })
        if (actionError) setError(getErrorMessage(actionError))
        else setStatusNotice('Equipamento marcado como em utilização por você.')
      }
    } catch (err) {
      setError(getErrorMessage(err))
    }
    await refresh()
  }

  const end = async () => {
    if (!profile || !item?.current_session_id) return
    setBusy(true)
    setError('')
    setStatusNotice('')
    try {
      if (!supabase) {
        localEndSession(item.current_session_id, profile.id)
        setStatusNotice('Utilização finalizada. O equipamento está disponível novamente.')
      } else {
        const { error: actionError } = await supabase.rpc('end_usage_session', { p_session_id: item.current_session_id })
        if (actionError) setError(getErrorMessage(actionError))
        else setStatusNotice('Utilização finalizada. O equipamento está disponível novamente.')
      }
    } catch (err) {
      setError(getErrorMessage(err))
    }
    await refresh()
  }

  if (busy && !item) {
    return (
      <div className="loading-screen">
        <CscEmblem size={42} />
        <span>Carregando ficha do equipamento...</span>
      </div>
    )
  }

  if (!item) {
    return (
      <section className="panel detail-error">
        <EmptyState icon={Monitor} title="Equipamento não encontrado" text={error || 'Este QR Code pode estar incorreto ou o equipamento foi desativado.'} />
        <button type="button" className="btn btn-outline" onClick={() => navigate('/equipment')}><ArrowLeft size={15} />Voltar aos equipamentos</button>
      </section>
    )
  }

  const mine = item.current_user_id === profile?.id

  return (
    <div className="detail-page">
      <button type="button" className="back-link" onClick={() => navigate('/equipment')}>
        <ArrowLeft size={15} />Voltar aos equipamentos
      </button>

      <PageHeader
        title={item.name}
        description={`${item.code} · ${item.category || 'Sem categoria'}`}
        action={<StatusBadge status={item.current_status} />}
      />

      {error && <div className="alert alert-error"><AlertTriangle size={15} />{error}</div>}
      {statusNotice && <div className="alert alert-success"><CircleCheck size={15} />{statusNotice}</div>}

      <section className="detail-grid">
        <div className="detail-main">
          <div className={`detail-operation op-${item.current_status}`}>
            <div>
              <h3>
                {item.current_status === 'available'
                  ? 'Equipamento disponível'
                  : item.current_status === 'in_use'
                    ? 'Equipamento em utilização'
                    : 'Equipamento indisponível'}
              </h3>
              <p>
                {item.current_status === 'available'
                  ? 'Registre sua sessão para marcar este equipamento como em uso.'
                  : item.current_status === 'in_use' && mine
                    ? 'Você está utilizando este equipamento. Finalize ao concluir.'
                    : item.current_status === 'in_use'
                      ? `Em utilização por ${item.current_user_name ?? 'outro membro'}.`
                      : 'Este equipamento não aceita novas sessões no momento.'}
              </p>
            </div>
            {item.current_status === 'available' && (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void start()}>
                <Activity size={15} />Iniciar utilização
              </button>
            )}
            {item.current_status === 'in_use' && mine && (
              <button type="button" className="btn btn-blue" disabled={busy} onClick={() => void end()}>
                <Check size={15} />Finalizar utilização
              </button>
            )}
          </div>

          <article className="panel spec-sheet">
            <div className="spec-header">
              <h2>Ficha técnica patrimonial</h2>
              <span className="asset-tag">{item.code}</span>
            </div>
            <div className="spec-grid">
              {[
                ['Código patrimonial', item.code, true],
                ['Categoria', item.category || '—', false],
                ['Localização', item.location || '—', false],
                ['Marca', item.brand || '—', false],
                ['Modelo', item.model || '—', false],
                ['Número de série', item.serial_number || '—', true],
                ['Último responsável', item.last_user_name || '—', false],
                ['Último registro', formatDate(item.last_used_at), true],
              ].map(([label, value, mono]) => (
                <div className="spec-row" key={String(label)}>
                  <span>{label}</span>
                  <strong className={mono ? 'mono-val' : undefined}>{value}</strong>
                </div>
              ))}
            </div>
            {item.description && (
              <div className="detail-description">
                <span>Observações técnicas</span>
                <p>{item.description}</p>
              </div>
            )}
          </article>
        </div>

        <aside className="panel qr-panel">
          <div className="qr-tag-head">
            <span>CSCONTROL</span>
            <span>{item.code}</span>
          </div>
          <div className="qr-frame">
            <QRCodeSVG value={`${window.location.origin}/equipment/${item.id}`} size={176} level="H" includeMargin />
          </div>
          <span className="qr-caption">Etiqueta de identificação · {item.name}</span>
          <div className="qr-actions">
            <button type="button" className="btn btn-outline btn-sm" onClick={() => downloadQr(item)}>
              <ArrowDownToLine size={14} />Baixar SVG
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
              <ArrowDownToLine size={14} />Imprimir
            </button>
          </div>
        </aside>
      </section>
    </div>
  )
}

function downloadQr(item: Equipment) {
  const svg = document.querySelector('.qr-frame svg')
  if (!svg) return
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `qr-${item.code}.svg`
  anchor.click()
  URL.revokeObjectURL(url)
}

function ScanPage() {
  const [cameraError, setCameraError] = useState('')
  const [scanning, setScanning] = useState(false)
  const [manualId, setManualId] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    if (!scanning) return
    let stopScanner: (() => Promise<void>) | null = null
    let disposed = false
    const startCamera = async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode')
        if (disposed) return
        const scanner = new Html5Qrcode('qr-reader')
        stopScanner = () => scanner.stop()
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 230, height: 230 } },
          text => {
            if (disposed) return
            const match = text.match(/\/equipment\/([0-9a-f-]{36})/i) ?? text.match(/^([0-9a-f-]{36})$/i)
            if (match) {
              const foundId = match[1]
              disposed = true
              void stopScanner?.().then(() => navigate(`/equipment/${foundId}`))
            } else {
              setCameraError('Esse QR Code não pertence a um equipamento CSControl.')
            }
          },
          () => {},
        )
      } catch (e) {
        setCameraError(getErrorMessage(e))
        setScanning(false)
      }
    }
    void startCamera()
    return () => {
      disposed = true
      void stopScanner?.().catch(() => {})
    }
  }, [scanning, navigate])

  const findEquipment = async () => {
    if (!manualId.trim()) return
    setBusy(true)
    setCameraError('')
    const input = manualId.trim()

    if (!supabase) {
      const localId = localFindEquipmentIdByCodeOrId(input)
      if (!localId) setCameraError('Nenhum equipamento encontrado para esse código.')
      else navigate(`/equipment/${localId}`)
      setBusy(false)
      return
    }

    let { data, error } = await supabase.from('equipment_overview').select('id').eq('code', input).maybeSingle()
    if (!error && !data && /^[0-9a-f-]{36}$/i.test(input)) {
      const result = await supabase.from('equipment_overview').select('id').eq('id', input).maybeSingle()
      data = result.data
      error = result.error
    }
    if (error) setCameraError(getErrorMessage(error))
    else if (!data) setCameraError('Nenhum equipamento encontrado para esse código.')
    else navigate(`/equipment/${data.id}`)
    setBusy(false)
  }

  return (
    <>
      <PageHeader
        title="Leitor de QR Code"
        description="Leia a etiqueta do equipamento ou informe o código patrimonial para registrar utilização."
      />
      <div className="scan-page-grid">
        <div className="panel lookup-bar">
          <input
            value={manualId}
            onChange={e => setManualId(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') void findEquipment() }}
            placeholder="Código patrimonial (ex.: LAB-001) ou UUID"
            aria-label="Código patrimonial ou UUID"
          />
          <button type="button" className="btn btn-blue" onClick={() => void findEquipment()} disabled={busy}>
            {busy ? 'Buscando...' : 'Abrir ficha'}<ArrowRight size={14} />
          </button>
        </div>

        {cameraError && <div className="alert alert-error"><AlertTriangle size={15} />{cameraError}</div>}

        <section className="scan-layout">
          <article className="panel scanner-panel">
            <div className="scanner-frame">
              <div id="qr-reader" className={scanning ? 'scanner-active' : ''}>
                {!scanning && (
                  <div className="scanner-placeholder">
                    <QrCode size={36} strokeWidth={1.5} />
                    <strong>Leitura pela câmera</strong>
                    <span>Aponte a câmera para a etiqueta QR afixada no equipamento.</span>
                    <button type="button" className="btn btn-primary" onClick={() => { setCameraError(''); setScanning(true) }}>
                      <Camera size={15} />Ativar câmera
                    </button>
                  </div>
                )}
              </div>
              {scanning && (
                <button type="button" className="btn btn-outline btn-sm scanner-stop" onClick={() => setScanning(false)}>
                  <X size={14} />Parar câmera
                </button>
              )}
            </div>
          </article>

          <aside className="panel scan-protocol">
            <h2>Protocolo de operação</h2>
            <p>O registro via QR Code vincula automaticamente o equipamento ao usuário autenticado.</p>
            <div className="protocol-list">
              <div><span>01</span><div>Leia o QR Code ou digite o código patrimonial.</div></div>
              <div><span>02</span><div>Confira o estado de conservação e disponibilidade.</div></div>
              <div><span>03</span><div>Clique em <strong>Iniciar utilização</strong> ao começar e finalize ao término.</div></div>
            </div>
            <Link className="text-link" to="/equipment">Consultar códigos no inventário <ArrowRight size={13} /></Link>
          </aside>
        </section>
      </div>
    </>
  )
}

function HistoryPage() {
  const { profile, isAdmin } = useAuth()
  const [rows, setRows] = useState<SessionRow[]>([])
  const [equipment, setEquipment] = useState<Equipment[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [equipmentId, setEquipmentId] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [ending, setEnding] = useState<SessionRow | null>(null)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    try {
      const [sessions, equipments] = await Promise.all([loadAllSessions(profile.id, isAdmin), loadOverview()])
      setRows(sessions)
      setEquipment(equipments)
      setError('')
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [profile, isAdmin])

  useEffect(() => { void refresh() }, [refresh])

  const filtered = rows.filter(row => {
    const member = row.profiles?.full_name ?? ''
    const machine = `${row.equipment?.name ?? ''} ${row.equipment?.code ?? ''}`
    const matchSearch = `${machine} ${member}`.toLowerCase().includes(search.toLowerCase())
    const started = new Date(row.started_at)
    const date = `${started.getFullYear()}-${String(started.getMonth() + 1).padStart(2, '0')}-${String(started.getDate()).padStart(2, '0')}`
    const matchesStatus = statusFilter === 'all' || (statusFilter === 'active' ? !row.ended_at : Boolean(row.ended_at))
    return matchSearch && (!equipmentId || row.equipment_id === equipmentId) && matchesStatus && (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo)
  })

  const exportRows = filtered.map(row => ({
    equipment: row.equipment?.name ?? '',
    code: row.equipment?.code ?? '',
    member: row.profiles?.full_name ?? '',
    started_at: row.started_at,
    ended_at: row.ended_at ?? '',
    duration: formatDuration(row.started_at, row.ended_at),
    status: row.ended_at ? 'Finalizada' : 'Em andamento',
    notes: row.end_notes ?? '',
  }))

  return (
    <>
      <PageHeader
        title="Histórico de utilização"
        description={isAdmin ? 'Registro cronológico completo das sessões do laboratório.' : 'Registro cronológico das suas utilizações.'}
        action={
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => downloadCsv(exportRows, 'historico-cscontrol.csv')}
            disabled={!filtered.length}
          >
            <ArrowDownToLine size={15} />Exportar CSV
          </button>
        }
      />

      {error && <div className="alert alert-error"><AlertTriangle size={15} />{error}</div>}

      <section className="panel table-panel">
        <div className="history-filters">
          <div className="search-field">
            <Search size={15} />
            <input placeholder="Buscar equipamento ou responsável..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <select className="select-control" aria-label="Filtrar equipamento" value={equipmentId} onChange={e => setEquipmentId(e.target.value)}>
            <option value="">Todos equipamentos</option>
            {equipment.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
          </select>
          <select className="select-control" aria-label="Filtrar status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="all">Todos status</option>
            <option value="active">Em andamento</option>
            <option value="completed">Finalizada</option>
          </select>
          <label className="date-filter">
            <CalendarDays size={14} />
            <input type="date" aria-label="Data inicial" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
            <span>até</span>
            <input type="date" aria-label="Data final" value={dateTo} onChange={e => setDateTo(e.target.value)} />
          </label>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Patrimônio</th>
                <th>Equipamento</th>
                <th>Responsável</th>
                <th>Início</th>
                <th>Término</th>
                <th>Duração</th>
                <th>Status</th>
                {isAdmin && <th>Ação</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map(row => (
                <tr key={row.id}>
                  <td><span className="asset-tag">{row.equipment?.code ?? '—'}</span></td>
                  <td><strong>{row.equipment?.name ?? 'Equipamento removido'}</strong></td>
                  <td>{row.profiles?.full_name ?? 'Membro'}</td>
                  <td className="mono-cell">{formatDate(row.started_at)}</td>
                  <td className="mono-cell">{formatDate(row.ended_at)}</td>
                  <td className="mono-cell">{formatDuration(row.started_at, row.ended_at)}</td>
                  <td><StatusBadge status={row.ended_at ? 'completed' : 'active'} /></td>
                  {isAdmin && (
                    <td>
                      {!row.ended_at && (
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => setEnding(row)}>Encerrar</button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {!filtered.length && !loading && (
                <tr><td colSpan={isAdmin ? 8 : 7}><EmptyState icon={Clock3} title="Nenhum registro encontrado" text="Ajuste os filtros ou inicie uma sessão de uso." /></td></tr>
              )}
              {loading && <tr><td colSpan={isAdmin ? 8 : 7}><LoadingLine /></td></tr>}
            </tbody>
          </table>
        </div>

        <div className="table-foot">
          <span>{filtered.length} {filtered.length === 1 ? 'registro' : 'registros'}</span>
          <span>Horários no fuso local</span>
        </div>
      </section>

      {ending && (
        <AdminEndModal
          session={ending}
          close={() => setEnding(null)}
          done={() => { setEnding(null); void refresh() }}
        />
      )}
    </>
  )
}

function AdminEndModal({ session, close, done }: { session: SessionRow; close: () => void; done: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const justification = String(form.get('justification') ?? '').trim()
    setBusy(true)
    setError('')
    try {
      if (!supabase) {
        localAdminEndSession(session.id, justification)
        done()
        return
      }
      const { error: rpcError } = await supabase.rpc('admin_end_usage_session', {
        p_session_id: session.id,
        p_justification: justification,
      })
      if (rpcError) {
        setError(getErrorMessage(rpcError))
        setBusy(false)
        return
      }
      done()
    } catch (err) {
      setError(getErrorMessage(err))
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop">
      <section className="modal-card modal-small">
        <div className="modal-head">
          <h2>Encerrar utilização</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Fechar"><X size={18} /></button>
        </div>
        <p className="modal-description">O encerramento será registrado no histórico. Informe a justificativa para continuar.</p>
        <form className="form-stack" onSubmit={submit}>
          <label>
            Justificativa
            <textarea name="justification" rows={4} minLength={5} maxLength={1000} required placeholder="Motivo do encerramento administrativo" />
          </label>
          {error && <div className="alert alert-error"><AlertTriangle size={15} />{error}</div>}
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" onClick={close}>Cancelar</button>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Encerrando...' : 'Confirmar encerramento'}</button>
          </div>
        </form>
      </section>
    </div>
  )
}

function ReportsPage() {
  const { profile, isAdmin } = useAuth()
  const [rows, setRows] = useState<SessionRow[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!profile) return
    let disposed = false
    void loadAllSessions(profile.id, isAdmin)
      .then(data => { if (!disposed) setRows(data) })
      .catch(err => { if (!disposed) setError(getErrorMessage(err)) })
      .finally(() => { if (!disposed) setLoading(false) })
    return () => { disposed = true }
  }, [profile, isAdmin])

  const buckets = useMemo(() => {
    const months = new Map<string, number>()
    for (const row of rows) {
      const date = new Date(row.started_at)
      const key = date.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' })
      months.set(key, (months.get(key) ?? 0) + 1)
    }
    return [...months.entries()].slice(0, 8).reverse().map(([mes, utilizacoes]) => ({ mes, utilizacoes }))
  }, [rows])

  const ranking = useMemo(() => {
    const usage = new Map<string, { name: string; code: string; total: number }>()
    for (const row of rows) {
      const key = row.equipment?.code ?? row.equipment?.name ?? 'Equipamento'
      const item = usage.get(key) ?? { name: row.equipment?.name ?? 'Equipamento', code: key, total: 0 }
      item.total++
      usage.set(key, item)
    }
    return [...usage.values()].sort((a, b) => b.total - a.total).slice(0, 6)
  }, [rows])

  return (
    <>
      <PageHeader
        title="Relatórios de utilização"
        description="Consolidado mensal de sessões e demanda por equipamento."
        action={
          <button
            type="button"
            className="btn btn-outline"
            disabled={!rows.length}
            onClick={() => downloadCsv(
              rows.map(row => ({
                equipment: row.equipment?.name ?? '',
                code: row.equipment?.code ?? '',
                member: row.profiles?.full_name ?? '',
                started_at: row.started_at,
                ended_at: row.ended_at ?? '',
                duration: formatDuration(row.started_at, row.ended_at),
              })),
              'relatorio-cscontrol.csv',
            )}
          >
            <ArrowDownToLine size={15} />Exportar CSV
          </button>
        }
      />

      {error && <div className="alert alert-error"><AlertTriangle size={15} />{error}</div>}

      <section className="telemetry-strip three-cols">
        <div className="telemetry-cell">
          <span className="telemetry-label"><i className="telemetry-dot dot-green" />Total de sessões</span>
          <strong className="telemetry-value">{loading ? '—' : rows.length}</strong>
          <span className="telemetry-note">Registros acumulados</span>
        </div>
        <div className="telemetry-cell">
          <span className="telemetry-label"><i className="telemetry-dot dot-blue" />Em andamento</span>
          <strong className="telemetry-value">{loading ? '—' : rows.filter(row => !row.ended_at).length}</strong>
          <span className="telemetry-note">Sessões abertas</span>
        </div>
        <div className="telemetry-cell">
          <span className="telemetry-label"><i className="telemetry-dot dot-navy" />Equipamentos utilizados</span>
          <strong className="telemetry-value">{loading ? '—' : ranking.length}</strong>
          <span className="telemetry-note">Com ao menos 1 registro</span>
        </div>
      </section>

      <section className="reports-grid">
        <article className="panel panel-pad">
          <div className="panel-heading">
            <div><h2>Volume mensal de sessões</h2><p>Distribuição por período</p></div>
          </div>
          {buckets.length ? (
            <Suspense fallback={<LoadingLine />}>
              <UsageBarChart data={buckets.map(row => ({ name: row.mes, value: row.utilizacoes }))} color="#174A78" label="Sessões" tall />
            </Suspense>
          ) : (
            <EmptyState icon={BarChart3} title={loading ? 'Carregando...' : 'Sem dados para exibir'} text="Registre utilizações para gerar indicadores mensais." />
          )}
        </article>

        <article className="panel panel-pad">
          <div className="panel-heading">
            <div><h2>Equipamentos mais demandados</h2><p>Classificação por sessões</p></div>
          </div>
          {ranking.map((row, i) => (
            <div className="ranking-row" key={row.code}>
              <span className="rank-number">{String(i + 1).padStart(2, '0')}</span>
              <span className="ranking-machine">
                <strong>{row.name}</strong>
                <small>{row.code}</small>
              </span>
              <span className="rank-total">{row.total}<small> sessões</small></span>
            </div>
          ))}
          {!ranking.length && !loading && (
            <EmptyState icon={Monitor} title="Sem utilizações" text="A classificação aparecerá conforme o uso." />
          )}
        </article>
      </section>
    </>
  )
}

function MembersPage({ setNotice }: { setNotice: (value: string) => void }) {
  const { profile } = useAuth()
  const [members, setMembers] = useState<Profile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [memberEditing, setMemberEditing] = useState<Profile | null | false>(false)
  const [busyId, setBusyId] = useState('')

  const refresh = useCallback(async () => {
    if (!supabase) {
      setMembers(localListProfiles())
      setLoading(false)
      return
    }
    const { data, error: queryError } = await supabase.from('profiles').select('*').order('created_at', { ascending: false })
    if (queryError) setError(getErrorMessage(queryError))
    else setMembers((data ?? []) as Profile[])
    setLoading(false)
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  const toggle = async (member: Profile) => {
    if (!profile || (member.id === profile.id && member.active)) return
    setBusyId(member.id)
    setError('')
    try {
      if (!supabase) {
        localSetMemberActive(member.id, !member.active, profile.id)
      } else {
        const { error: updateError } = await supabase.rpc('set_member_active', { p_member_id: member.id, p_active: !member.active })
        if (updateError) {
          setError(getErrorMessage(updateError))
          setBusyId('')
          return
        }
      }
      setMembers(current => current.map(person => person.id === member.id ? { ...person, active: !person.active } : person))
      setNotice(member.active ? 'Conta desativada.' : 'Conta ativada.')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusyId('')
    }
  }

  const filtered = members.filter(member => `${member.full_name} ${member.email}`.toLowerCase().includes(search.toLowerCase()))
  const activeCount = members.filter(m => m.active).length

  return (
    <>
      <PageHeader
        title="Membros"
        description="Diretório de contas, permissões e situação de acesso."
        action={
          <button type="button" className="btn btn-primary" onClick={() => setMemberEditing(null)}>
            <Plus size={15} />Cadastrar membro
          </button>
        }
      />

      {error && <div className="alert alert-error"><AlertTriangle size={15} />{error}</div>}

      <div className="inline-meta">
        <span><strong>{activeCount}</strong> contas ativas</span>
        <span>·</span>
        <span><strong>{members.length}</strong> cadastradas no total</span>
      </div>

      <section className="panel table-panel">
        <div className="toolbar">
          <div className="search-field">
            <Search size={15} />
            <input placeholder="Buscar por nome ou e-mail..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <span className="result-count">{filtered.length} exibidos</span>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Membro</th>
                <th>E-mail</th>
                <th>Permissão</th>
                <th>Cadastro</th>
                <th>Status</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(member => (
                <tr key={member.id}>
                  <td>
                    <span className="member-name">
                      <span className="avatar avatar-small">{member.full_name.slice(0, 1).toUpperCase()}</span>
                      <strong>{member.full_name}</strong>
                    </span>
                  </td>
                  <td>{member.email}</td>
                  <td>
                    <span className={`role-tag role-${member.role}`}>
                      {member.role === 'admin' ? 'Administrador' : 'Membro'}
                    </span>
                  </td>
                  <td className="mono-cell">{formatDate(member.created_at)}</td>
                  <td><StatusBadge status={member.active ? 'available' : 'inactive'} /></td>
                  <td>
                    <span className="member-actions">
                      <button type="button" className="btn btn-sm btn-outline" onClick={() => setMemberEditing(member)}>Editar</button>
                      <button
                        type="button"
                        className={`btn btn-sm ${member.active ? 'btn-outline' : 'btn-primary'}`}
                        disabled={busyId === member.id || (member.id === profile?.id && member.active)}
                        onClick={() => void toggle(member)}
                      >
                        {member.active ? 'Desativar' : 'Ativar'}
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
              {!filtered.length && !loading && (
                <tr><td colSpan={6}><EmptyState icon={Users} title="Nenhum membro encontrado" text="Cadastre membros para gerenciar o acesso." /></td></tr>
              )}
              {loading && <tr><td colSpan={6}><LoadingLine /></td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {memberEditing !== false && (
        <MemberModal
          member={memberEditing}
          close={() => setMemberEditing(false)}
          saved={() => {
            setMemberEditing(false)
            void refresh()
            setNotice(memberEditing ? 'Membro atualizado com sucesso.' : 'Membro cadastrado com sucesso.')
          }}
        />
      )}
    </>
  )
}

function MemberModal({ member, close, saved }: { member: Profile | null; close: () => void; saved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget).entries())
    setBusy(true)
    setError('')
    try {
      if (!supabase) {
        if (member) {
          localUpdateMember(member.id, {
            full_name: String(values.full_name),
            role: String(values.role) as 'admin' | 'member',
          })
        } else {
          localCreateMember({
            full_name: String(values.full_name),
            email: String(values.email),
            password: String(values.password),
            role: String(values.role) as 'admin' | 'member',
          })
        }
        saved()
        return
      }

      const { data: { session } } = await supabase.auth.getSession()
      const body = member
        ? { action: 'update', id: member.id, full_name: values.full_name, role: values.role }
        : { action: 'create', full_name: values.full_name, email: values.email, password: values.password, role: values.role }
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/manage-member`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token ?? ''}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify(body),
      })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error ?? 'Não foi possível cadastrar o membro.')
      saved()
    } catch (e) {
      setError(getErrorMessage(e))
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop">
      <section className="modal-card modal-small">
        <div className="modal-head">
          <h2>{member ? 'Editar membro' : 'Cadastrar membro'}</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Fechar"><X size={18} /></button>
        </div>
        <p className="modal-description">
          {member
            ? 'Atualize o nome e o nível de acesso deste membro.'
            : 'Crie uma conta para um novo membro do laboratório.'}
        </p>
        <form onSubmit={submit} className="form-stack">
          <label>Nome completo<input name="full_name" required autoComplete="name" defaultValue={member?.full_name ?? ''} placeholder="Nome do membro" /></label>
          {member ? (
            <label>E-mail institucional<input value={member.email} disabled /></label>
          ) : (
            <>
              <label>E-mail institucional<input name="email" type="email" required autoComplete="email" placeholder="membro@instituicao.edu.br" /></label>
              <label>Senha inicial<input name="password" type="password" minLength={hasSupabase ? 8 : 4} required autoComplete="new-password" placeholder={hasSupabase ? 'Mínimo de 8 caracteres' : 'Mínimo de 4 caracteres'} /></label>
            </>
          )}
          <label>
            Nível de acesso
            <select name="role" defaultValue={member?.role ?? 'member'}>
              <option value="member">Membro</option>
              <option value="admin">Administrador</option>
            </select>
          </label>
          {error && <div className="alert alert-error"><AlertTriangle size={15} />{error}</div>}
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" onClick={close}>Cancelar</button>
            <button className="btn btn-primary" disabled={busy}>
              {busy ? (member ? 'Salvando...' : 'Criando conta...') : (member ? 'Salvar alterações' : 'Criar membro')}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

function SettingsPage() {
  const { profile, refresh, lockAdmin } = useAuth()
  const [name, setName] = useState(profile?.full_name ?? '')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!profile) return
    setBusy(true)
    setMessage('')
    setError('')
    try {
      if (!supabase) {
        localUpdateOwnName(profile.id, name)
        await refresh()
        setMessage('Perfil atualizado.')
      } else {
        const { error: updateError } = await supabase.from('profiles').update({ full_name: name.trim() }).eq('id', profile.id)
        if (updateError) setError(getErrorMessage(updateError))
        else {
          await refresh()
          setMessage('Perfil atualizado.')
        }
      }
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title="Configurações" description="Dados da conta e controle da sessão administrativa." />
      <section className="settings-grid">
        <article className="panel panel-pad">
          <div className="panel-heading">
            <div><h2>Dados da conta</h2><p>Informações exibidas nos registros de utilização</p></div>
          </div>
          <form className="form-stack settings-form" onSubmit={save}>
            <label>Nome completo<input value={name} onChange={e => setName(e.target.value)} required /></label>
            <label>E-mail<input value={profile?.email ?? ''} disabled /><small>Identificador institucional da conta.</small></label>
            <label>Sessão atual<input value="Administrador (liberado)" disabled /></label>
            {message && <div className="alert alert-success"><CircleCheck size={15} />{message}</div>}
            {error && <div className="alert alert-error"><AlertTriangle size={15} />{error}</div>}
            <button className="btn btn-primary align-start" disabled={busy}>{busy ? 'Salvando...' : 'Salvar alterações'}</button>
          </form>
        </article>

        <article className="panel panel-pad">
          <div className="panel-heading">
            <div><h2>Segurança e integridade</h2><p>Parâmetros da sessão em execução</p></div>
          </div>
          <div className="security-row">
            <div><strong>Autenticação</strong><span>{hasSupabase ? 'Supabase Auth' : 'Armazenamento local'}</span></div>
            <StatusBadge status="available" />
          </div>
          <div className="security-row">
            <div><strong>Modo administrador</strong><span>Liberado para a sessão atual</span></div>
            <button type="button" className="btn btn-sm btn-outline" onClick={lockAdmin}>Bloquear</button>
          </div>
          <div className="security-row">
            <div><strong>Trilha de histórico</strong><span>Registros de uso são preservados</span></div>
            <StatusBadge status="available" />
          </div>
        </article>
      </section>
    </>
  )
}

export default App
