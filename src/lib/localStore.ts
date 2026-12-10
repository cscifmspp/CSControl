import type { Equipment, Profile, SessionRow } from './types'

type StoredUser = Profile & {
  password: string
}

type StoredEquipment = {
  id: string
  code: string
  name: string
  description: string | null
  category: string | null
  brand: string | null
  model: string | null
  serial_number: string | null
  location: string | null
  status: 'available' | 'maintenance' | 'inactive'
  created_at: string
  updated_at: string
}

type StoredSession = {
  id: string
  equipment_id: string
  user_id: string
  started_at: string
  ended_at: string | null
  start_notes: string | null
  end_notes: string | null
}

type LocalDb = {
  users: StoredUser[]
  equipment: StoredEquipment[]
  sessions: StoredSession[]
}

const DB_KEY = 'cscontrol_local_db_v1'
const SESSION_USER_KEY = 'cscontrol_local_user_id'
const LEGACY_DB_KEY = 'labcontrol_local_db_v1'
const LEGACY_SESSION_USER_KEY = 'labcontrol_local_user_id'

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
    const rand = Math.floor(Math.random() * 16)
    const value = char === 'x' ? rand : (rand & 0x3) | 0x8
    return value.toString(16)
  })
}

function createInitialDb(): LocalDb {
  const now = new Date().toISOString()
  return {
    users: [],
    equipment: [
      {
        id: '11111111-1111-4111-8111-111111111101',
        code: 'LAB-001',
        name: 'Microscópio Óptico Binocular',
        description: 'Microscópio para análise celular e lâminas histológicas.',
        category: 'Microscopia',
        brand: 'Nikon',
        model: 'Eclipse E200',
        serial_number: 'NK-20419',
        location: 'Sala 102 · Bancada A',
        status: 'available',
        created_at: now,
        updated_at: now,
      },
      {
        id: '11111111-1111-4111-8111-111111111102',
        code: 'LAB-002',
        name: 'Centrífuga Refrigerada',
        description: 'Centrífuga de bancada para tubos de 15 mL e 50 mL.',
        category: 'Separação',
        brand: 'Eppendorf',
        model: '5810 R',
        serial_number: 'EP-88310',
        location: 'Sala 104 · Bancada B',
        status: 'available',
        created_at: now,
        updated_at: now,
      },
      {
        id: '11111111-1111-4111-8111-111111111103',
        code: 'LAB-003',
        name: 'Espectrofotômetro UV-Vis',
        description: 'Leitura de absorbância em faixa de 190 a 1100 nm.',
        category: 'Espectroscopia',
        brand: 'Thermo Scientific',
        model: 'Genesys 150',
        serial_number: 'TS-55012',
        location: 'Sala 105 · Análise',
        status: 'available',
        created_at: now,
        updated_at: now,
      },
      {
        id: '11111111-1111-4111-8111-111111111104',
        code: 'LAB-004',
        name: 'Balança Analítica de Precisão',
        description: 'Capacidade de 220 g com resolução de 0,1 mg.',
        category: 'Pesagem',
        brand: 'Shimadzu',
        model: 'ATX224',
        serial_number: 'SH-39201',
        location: 'Sala 101 · Preparo',
        status: 'maintenance',
        created_at: now,
        updated_at: now,
      },
    ],
    sessions: [],
  }
}

function readDb(): LocalDb {
  try {
    const raw = localStorage.getItem(DB_KEY) ?? localStorage.getItem(LEGACY_DB_KEY)
    if (!raw) {
      const initial = createInitialDb()
      localStorage.setItem(DB_KEY, JSON.stringify(initial))
      return initial
    }
    if (!localStorage.getItem(DB_KEY)) {
      localStorage.setItem(DB_KEY, raw)
    }
    const parsed = JSON.parse(raw) as Partial<LocalDb>
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      equipment: Array.isArray(parsed.equipment) ? parsed.equipment : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    }
  } catch {
    return createInitialDb()
  }
}

function writeDb(db: LocalDb): void {
  localStorage.setItem(DB_KEY, JSON.stringify(db))
}

function toProfile(user: StoredUser): Profile {
  const { password: _password, ...profile } = user
  return profile
}

export function getLocalCurrentProfile(): Profile | null {
  const userId = localStorage.getItem(SESSION_USER_KEY) ?? localStorage.getItem(LEGACY_SESSION_USER_KEY)
  if (!userId) return null
  const db = readDb()
  const found = db.users.find(user => user.id === userId)
  return found ? toProfile(found) : null
}

export function localSignIn(email: string, password: string): Profile {
  const normalized = email.trim().toLowerCase()
  const db = readDb()
  const user = db.users.find(item => item.email === normalized)
  if (!user) {
    throw new Error('USER_NOT_FOUND')
  }
  if (user.password !== password) {
    throw new Error('E-mail ou senha incorretos.')
  }
  localStorage.setItem(SESSION_USER_KEY, user.id)
  return toProfile(user)
}

export function localSignUp(fullName: string, email: string, password: string): Profile {
  const normalized = email.trim().toLowerCase()
  const cleanName = fullName.trim()
  if (!cleanName) throw new Error('Informe seu nome completo.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new Error('Informe um e-mail válido.')
  if (password.length < 4) throw new Error('A senha deve ter pelo menos 4 caracteres.')

  const db = readDb()
  if (db.users.some(item => item.email === normalized)) {
    throw new Error('Este e-mail já está cadastrado. Use a aba Entrar.')
  }

  const created: StoredUser = {
    id: generateUuid(),
    full_name: cleanName,
    email: normalized,
    password,
    role: 'member',
    active: true,
    created_at: new Date().toISOString(),
  }
  db.users.unshift(created)
  writeDb(db)
  localStorage.setItem(SESSION_USER_KEY, created.id)
  return toProfile(created)
}

export function localSignOut(): void {
  localStorage.removeItem(SESSION_USER_KEY)
  localStorage.removeItem(LEGACY_SESSION_USER_KEY)
}

export function localListOverview(): Equipment[] {
  const db = readDb()
  const usersById = new Map(db.users.map(u => [u.id, u]))

  return [...db.equipment]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(item => {
      const itemSessions = db.sessions
        .filter(s => s.equipment_id === item.id)
        .sort((a, b) => b.started_at.localeCompare(a.started_at))
      const activeSession = itemSessions.find(s => !s.ended_at) ?? null
      const lastSession = itemSessions[0] ?? null
      const currentStatus: Equipment['current_status'] =
        item.status !== 'available'
          ? item.status
          : activeSession
            ? 'in_use'
            : 'available'

      return {
        ...item,
        current_status: currentStatus,
        current_session_id: activeSession?.id ?? null,
        current_user_id: activeSession?.user_id ?? null,
        current_user_name: activeSession ? (usersById.get(activeSession.user_id)?.full_name ?? 'Membro') : null,
        last_user_name: lastSession ? (usersById.get(lastSession.user_id)?.full_name ?? 'Membro') : null,
        last_used_at: lastSession?.started_at ?? null,
        usage_count: itemSessions.length,
      }
    })
}

export function localGetEquipmentById(id: string): Equipment | null {
  return localListOverview().find(item => item.id === id) ?? null
}

export function localFindEquipmentIdByCodeOrId(input: string): string | null {
  const clean = input.trim().toLowerCase()
  const db = readDb()
  const found = db.equipment.find(
    item => item.code.toLowerCase() === clean || item.id.toLowerCase() === clean,
  )
  return found?.id ?? null
}

export function localSaveEquipment(
  id: string | null,
  record: {
    code: string
    name: string
    description: string | null
    category: string | null
    brand: string | null
    model: string | null
    serial_number: string | null
    location: string | null
    status: 'available' | 'maintenance' | 'inactive'
  },
): void {
  const db = readDb()
  const now = new Date().toISOString()
  const duplicate = db.equipment.find(
    item => item.code.toLowerCase() === record.code.toLowerCase() && item.id !== id,
  )
  if (duplicate) {
    throw new Error('Já existe um equipamento cadastrado com este código patrimonial.')
  }

  if (id) {
    const existing = db.equipment.find(item => item.id === id)
    if (!existing) throw new Error('Equipamento não encontrado.')
    const hasActive = db.sessions.some(s => s.equipment_id === id && !s.ended_at)
    if (existing.status !== record.status && hasActive) {
      throw new Error('Finalize a utilização ativa antes de alterar o status do equipamento.')
    }
    Object.assign(existing, record, { updated_at: now })
  } else {
    db.equipment.unshift({
      id: generateUuid(),
      ...record,
      created_at: now,
      updated_at: now,
    })
  }
  writeDb(db)
}

export function localStartSession(equipmentId: string, userId: string): void {
  const db = readDb()
  const equipment = db.equipment.find(item => item.id === equipmentId)
  if (!equipment) throw new Error('Equipamento não encontrado.')
  if (equipment.status !== 'available') {
    throw new Error('Este equipamento não está disponível para utilização.')
  }
  const active = db.sessions.find(s => s.equipment_id === equipmentId && !s.ended_at)
  if (active) {
    if (active.user_id === userId) return
    throw new Error('Este equipamento já está em utilização.')
  }
  db.sessions.unshift({
    id: generateUuid(),
    equipment_id: equipmentId,
    user_id: userId,
    started_at: new Date().toISOString(),
    ended_at: null,
    start_notes: null,
    end_notes: null,
  })
  writeDb(db)
}

export function localEndSession(sessionId: string, userId: string): void {
  const db = readDb()
  const session = db.sessions.find(s => s.id === sessionId)
  if (!session) throw new Error('Sessão não encontrada.')
  if (session.user_id !== userId) throw new Error('Somente o responsável pode finalizar esta sessão.')
  if (!session.ended_at) {
    session.ended_at = new Date().toISOString()
    writeDb(db)
  }
}

export function localAdminEndSession(sessionId: string, justification: string): void {
  const reason = justification.trim()
  if (!reason) throw new Error('A justificativa é obrigatória.')
  const db = readDb()
  const session = db.sessions.find(s => s.id === sessionId)
  if (!session) throw new Error('Sessão não encontrada.')
  if (!session.ended_at) {
    session.ended_at = new Date().toISOString()
    session.end_notes = reason
    writeDb(db)
  }
}

export function localListSessions(viewerId: string, isAdmin: boolean): SessionRow[] {
  const db = readDb()
  const usersById = new Map(db.users.map(u => [u.id, u]))
  const eqById = new Map(db.equipment.map(e => [e.id, e]))

  return db.sessions
    .filter(s => isAdmin || s.user_id === viewerId)
    .sort((a, b) => b.started_at.localeCompare(a.started_at))
    .map(s => {
      const eq = eqById.get(s.equipment_id)
      const user = usersById.get(s.user_id)
      return {
        ...s,
        equipment: eq ? { name: eq.name, code: eq.code } : null,
        profiles: user ? { full_name: user.full_name } : null,
      }
    })
}

export function localListProfiles(): Profile[] {
  const db = readDb()
  return [...db.users]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(toProfile)
}

export function localCreateMember(input: {
  full_name: string
  email: string
  password: string
  role: 'admin' | 'member'
}): void {
  const normalized = input.email.trim().toLowerCase()
  const cleanName = input.full_name.trim()
  if (!cleanName) throw new Error('Informe um nome válido.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new Error('Informe um e-mail válido.')
  if (input.password.length < 4) throw new Error('A senha inicial deve ter pelo menos 4 caracteres.')

  const db = readDb()
  if (db.users.some(u => u.email === normalized)) {
    throw new Error('Já existe um membro cadastrado com este e-mail.')
  }

  db.users.unshift({
    id: generateUuid(),
    full_name: cleanName,
    email: normalized,
    password: input.password,
    role: input.role,
    active: true,
    created_at: new Date().toISOString(),
  })
  writeDb(db)
}

export function localUpdateMember(id: string, input: { full_name: string; role: 'admin' | 'member' }): void {
  const cleanName = input.full_name.trim()
  if (!cleanName) throw new Error('Informe um nome válido.')
  const db = readDb()
  const target = db.users.find(u => u.id === id)
  if (!target) throw new Error('Membro não encontrado.')
  target.full_name = cleanName
  target.role = input.role
  writeDb(db)
}

export function localSetMemberActive(id: string, active: boolean, actorId: string): void {
  if (id === actorId && !active) {
    throw new Error('Não é possível desativar sua própria conta.')
  }
  const db = readDb()
  const target = db.users.find(u => u.id === id)
  if (!target) throw new Error('Membro não encontrado.')
  target.active = active
  writeDb(db)
}

export function localUpdateOwnName(id: string, fullName: string): void {
  const cleanName = fullName.trim()
  if (!cleanName) throw new Error('Informe um nome válido.')
  const db = readDb()
  const target = db.users.find(u => u.id === id)
  if (!target) throw new Error('Usuário não encontrado.')
  target.full_name = cleanName
  writeDb(db)
}
