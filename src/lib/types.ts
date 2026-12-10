export type Profile = {
  id: string
  full_name: string
  email: string
  role: 'admin' | 'member'
  active: boolean
  created_at: string
}

export type Equipment = {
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
  current_status: 'available' | 'in_use' | 'maintenance' | 'inactive'
  current_session_id: string | null
  current_user_id: string | null
  current_user_name: string | null
  last_user_name: string | null
  last_used_at: string | null
  usage_count: number
  created_at: string
  updated_at: string
}

export type SessionRow = {
  id: string
  equipment_id: string
  user_id: string
  started_at: string
  ended_at: string | null
  start_notes: string | null
  end_notes: string | null
  equipment?: { name: string; code: string } | null
  profiles?: { full_name: string } | null
}
