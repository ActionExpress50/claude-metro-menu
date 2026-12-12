export type MetroTab = 'aurora' | 'journal' | 'inventory' | 'radio' | 'quests' | 'quickload' | 'signal'

/** One end of the connection as ipinfo.io places it. */
export type MetroNetPoint = {
  ip: string
  host?: string
  city?: string
  region?: string
  country?: string
  org?: string
  anycast?: boolean
}

/** The signal trace scripts/metro-netscan.ps1 writes to data/metro-net.json. */
export type MetroNet = {
  status: 'ok' | 'partial' | 'unknown'
  measuredAt: number
  egress: MetroNetPoint | null
  apiEdge: MetroNetPoint | null
  processing: string
  errors: string[]
}

export type MetroNetScan = 'idle' | 'scanning' | 'failed'

export type MetroEntry = { id: string; tool: string; detail: string; state: 'run' | 'ok' | 'fail' }

export type MetroTurn = { seconds: number; tools: number }

export type MetroIntel = {
  model: string
  branch: string
  cwd: string
  version: string
  turns: number
  contextPercent: number | null
  contextTokens: number | null
  contextWindow: number
  usd: number | null
  limits: { kind: string; percentUsed: number; resetsAt: string | null }[]
  at: number
}

/** A project folder Claude Code has sessions for. */
export type MetroQuest = { dir: string; name: string; path: string; sessions: number; lastAt: number; isHere: boolean }

/** A saved session offered for quick load. */
export type MetroSave = { id: string; title: string; path: string; lastAt: number; isHere: boolean }

declare module 'claude-code' {
  interface PluginState {
    'mod-metro-menu': {
      tab: MetroTab
      journal: MetroEntry[]
      inventory: string[]
      lastTurn: MetroTurn | null
      intel: MetroIntel | null
      auto: boolean
      quote: number
      quests: MetroQuest[]
      saves: MetroSave[]
      net: MetroNet | null
      netScan: MetroNetScan
    }
  }
}
