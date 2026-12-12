import { atom, read, update } from 'claude-code'
import type { EngineInterface, MatchedEvent, Register } from 'claude-code'

import type {
  MetroEntry,
  MetroIntel,
  MetroNet,
  MetroNetPoint,
  MetroNetScan,
  MetroQuest,
  MetroSave,
  MetroTab,
  MetroTurn,
} from '../types'

const PANE = 'mod-metro-menu'
type PaneEvent = MatchedEvent<'ui.render', { component: 'Pane'; requestId: typeof PANE }>
const TITLE = 'AURORA · FIELD JOURNAL'
const ROTATE_MS = 30_000
const SURVEY_MS = 120_000
/** A signal trace older than this is shown as stale and rescanned at session start. */
const NET_STALE_MS = 12 * 60 * 60_000

const tab = atom({ plugin: 'mod-metro-menu', key: 'tab' } as const, 'aurora' as MetroTab)
const journal = atom({ plugin: 'mod-metro-menu', key: 'journal' } as const, [] as MetroEntry[])
const inventory = atom({ plugin: 'mod-metro-menu', key: 'inventory' } as const, [] as string[])
const lastTurn = atom({ plugin: 'mod-metro-menu', key: 'lastTurn' } as const, null as MetroTurn | null)
const intel = atom({ plugin: 'mod-metro-menu', key: 'intel' } as const, null as MetroIntel | null)
const auto = atom({ plugin: 'mod-metro-menu', key: 'auto' } as const, true as boolean)
const quote = atom({ plugin: 'mod-metro-menu', key: 'quote' } as const, 0 as number)
const quests = atom({ plugin: 'mod-metro-menu', key: 'quests' } as const, [] as MetroQuest[])
const saves = atom({ plugin: 'mod-metro-menu', key: 'saves' } as const, [] as MetroSave[])
const net = atom({ plugin: 'mod-metro-menu', key: 'net' } as const, null as MetroNet | null)
const netScan = atom({ plugin: 'mod-metro-menu', key: 'netScan' } as const, 'idle' as MetroNetScan)

// Metro palette: rust, brass, bone and ash on soot.
const BRASS = '#d8a24a'
const RUST = '#a4532a'
const BONE = '#d9cfb8'
const ASH = '#7a7060'
const BLOOD = '#c0392b'
const MOSS = '#8fae5f'

const TABS: { id: MetroTab; label: string; hotkey: string }[] = [
  { id: 'aurora', label: 'AURORA', hotkey: '1' },
  { id: 'journal', label: 'JOURNAL', hotkey: '2' },
  { id: 'inventory', label: 'INVENTORY', hotkey: '3' },
  { id: 'radio', label: 'RADIO', hotkey: '4' },
  { id: 'quests', label: 'QUESTS', hotkey: '5' },
  { id: 'quickload', label: 'QUICK LOAD', hotkey: '6' },
  // 7-9 are QUICK LOAD's slot buttons, so SIGNAL takes 0.
  { id: 'signal', label: 'SIGNAL', hotkey: '0' },
]

/** One width for every tab button: the longest label with the active tab's `▶ `. */
const TAB_WIDTH = Math.max(...TABS.map(t => t.label.length)) + 2

const QUOTES = [
  'Check your filter before you check your code.',
  'The tunnels are quiet. Too quiet. Run the plan.',
  'Every apply is a trip to the surface. Bring a mask.',
  'Drift is the anomaly. Terraform is the flashlight.',
  'Trust the pipeline, not the console.',
  'Never go topside without a state lock.',
  'Artyom, the Aurora leaves at dawn. Push your commits.',
  'Miller says: a Ranger who skips code review does not come back.',
  'The Dark Ones whisper in YAML. Indent carefully.',
  'Watchmen hunt in packs. So do merge conflicts.',
  'Ammo is currency. So is context. Spend both wisely.',
  'Burn the nosalises, not the production database.',
  'A clean diff is worth more than a crate of MGR.',
  'Moscow is not the only city that survived. Neither is the legacy subnet.',
  'Wipe your mask, read the error message. Twice.',
  'Ulman says the radio is static. Ulman forgot to check the NSG.',
  'Wind your flashlight. Rotate your secrets.',
  'Anna never misses. Your tests should not either.',
  'The Order does not deploy on Friday.',
  'Anomalies feed on undocumented changes.',
  'One bullet, one resource. Tag them all.',
  'Duke would have run terraform plan first.',
  'Spiders hate light. Bugs hate logging.',
  'Do not wake the Tsar Bomba of a terraform destroy.',
  'Krest is cooking again. Something smells like hotfix.',
  'Rest at camp before the filter cracks.',
  'Somewhere out there, a pipeline is still green.',
  'The Volga is wide. So is the blast radius of a wildcard role assignment.',
  'Every tunnel ends somewhere. Every incident ends with an RCA.',
  'Spartans never leave a ticket unassigned.',
]

const WRITE_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit'])

const bar = (percent: number, width: number) => {
  const filled = Math.max(0, Math.min(width, Math.round((percent / 100) * width)))

  return '█'.repeat(filled) + '░'.repeat(width - filled)
}

const baseName = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path

const ago = (now: number, at: number) => {
  const minutes = Math.max(0, Math.round((now - at) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours}h ago`

  return `${Math.round(hours / 24)}d ago`
}

const detailOf = (e: Record<string, unknown>) => {
  const pick = (key: string) => (typeof e[key] === 'string' ? (e[key] as string) : '')
  const path = pick('file_path') || pick('notebook_path') || pick('path')
  if (path !== '') return baseName(path)

  return (pick('command') || pick('pattern') || pick('description') || pick('url') || pick('prompt'))
    .split('\n')[0]
    ?.slice(0, 80) ?? ''
}

/** The last JSON string value of `field` in `text`, decoded. */
const lastString = (text: string, field: string) => {
  const pattern = new RegExp(`"${field}":"((?:[^"\\\\]|\\\\.)*)"`, 'g')
  let found: string | null = null
  for (const match of text.matchAll(pattern)) found = match[1] ?? null
  if (found === null) return null
  try {
    return JSON.parse(`"${found}"`) as string
  } catch {
    return found
  }
}

async function scout($: EngineInterface): Promise<void> {
  const [model, cwd, turns, usage, version] = await Promise.all([
    $.session.model(),
    $.session.cwd(),
    $.session.turns(),
    $.session.usage(),
    $.session.version(),
  ])
  let branch = '—'
  try {
    const git = await $.process.run(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { cwd, timeoutMs: 3000 })
    if (git.exitCode === 0) branch = git.stdout.trim()
  } catch {
    branch = '—'
  }
  const snapshot: MetroIntel = {
    model,
    branch,
    cwd,
    version: version.version,
    turns,
    contextPercent: usage.context.percent ?? null,
    contextTokens: usage.context.tokens ?? null,
    contextWindow: usage.context.window,
    usd: usage.cost?.usd ?? null,
    limits: usage.rateLimits.map(l => ({ kind: l.kind, percentUsed: l.percentUsed, resetsAt: l.resetsAt ?? null })),
    at: await $.clock.now(),
  }
  await update($, intel, () => snapshot)
}

type Transcript = { dir: string; id: string; file: string; size: number; lastAt: number }

/** Reads where a transcript was started and what it is called. */
async function readTranscript($: EngineInterface, t: Transcript) {
  const head = await $.fs.read(t.file, { offset: 0, length: 131_072 }).catch(() => '')
  const tail =
    t.size > 131_072 ? await $.fs.read(t.file, { offset: Math.max(0, t.size - 262_144), length: 262_144 }).catch(() => '') : ''
  const text = head + '\n' + tail
  const path = lastString(head, 'cwd') ?? lastString(text, 'cwd')
  const title =
    lastString(text, 'customTitle') ?? lastString(text, 'aiTitle') ?? lastString(text, 'lastPrompt') ?? lastString(head, 'summary')

  return { path, title }
}

let isSurveying = false

/** Scans the transcripts folder for projects (quests) and recent sessions (saves). */
async function survey($: EngineInterface): Promise<void> {
  if (isSurveying) return
  isSurveying = true
  try {
    const info = await $.session.info()
    if (!info.transcriptPath) return
    const sep = info.transcriptPath.includes('\\') ? '\\' : '/'
    const parts = info.transcriptPath.split(/[\\/]/)
    const here = parts[parts.length - 2] ?? ''
    const root = parts.slice(0, -2).join(sep)
    const myId = await $.session.id()

    const dirs = (await $.fs.list(root)).filter(d => d.kind === 'dir' && !d.name.includes('-claude-spares-'))
    const found: Transcript[] = []
    for (const d of dirs) {
      const files = await $.fs.list(`${root}${sep}${d.name}`).catch(() => [])
      for (const f of files) {
        if (f.kind !== 'file' || !f.name.endsWith('.jsonl') || f.size < 4_000) continue
        found.push({ dir: d.name, id: f.name.slice(0, -6), file: `${root}${sep}${d.name}${sep}${f.name}`, size: f.size, lastAt: f.mtimeMs })
      }
    }
    found.sort((a, b) => b.lastAt - a.lastAt)

    // Quests: one per project folder, most recently active first.
    const byDir = new Map<string, Transcript[]>()
    for (const t of found) byDir.set(t.dir, [...(byDir.get(t.dir) ?? []), t])
    const questList: MetroQuest[] = []
    for (const [dir, list] of [...byDir.entries()].slice(0, 8)) {
      const newest = list[0]!
      const { path } = await readTranscript($, newest)
      const where = path ?? dir
      questList.push({ dir, name: baseName(where), path: where, sessions: list.length, lastAt: newest.lastAt, isHere: dir === here })
    }
    await update($, quests, () => questList)

    // Quick load: this folder's sessions first, then the most recent elsewhere.
    const others = found.filter(t => t.id !== myId)
    const picks = [...others.filter(t => t.dir === here).slice(0, 3)]
    for (const t of others) {
      if (picks.length >= 3) break
      if (!picks.includes(t)) picks.push(t)
    }
    const saveList: MetroSave[] = []
    for (const t of picks) {
      const { path, title } = await readTranscript($, t)
      saveList.push({
        id: t.id,
        title: (title ?? 'untitled expedition').split('\n')[0]!.slice(0, 90),
        path: path ?? t.dir,
        lastAt: t.lastAt,
        isHere: t.dir === here,
      })
    }
    await update($, saves, () => saveList)
  } finally {
    isSurveying = false
  }
}

const netFile = ($: EngineInterface) => `${$.plugin.root}/data/metro-net.json`

/** Reads the last signal trace the scan script wrote; null when there is none. */
async function loadNet($: EngineInterface): Promise<MetroNet | null> {
  try {
    const value = JSON.parse((await $.fs.read(netFile($))).replace(/^﻿/, '')) as MetroNet
    if (typeof value?.measuredAt !== 'number') return null
    await update($, net, () => value)
    return value
  } catch {
    return null
  }
}

let isScanning = false

/**
 * Runs scripts/metro-netscan.ps1 (pwsh, else Windows PowerShell), then reads
 * what it wrote. The script calls ipinfo.io and resolves api.anthropic.com.
 */
async function scanNet($: EngineInterface): Promise<void> {
  if (isScanning) return
  isScanning = true
  await update($, netScan, () => 'scanning')
  try {
    const args = [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      `${$.plugin.root}/scripts/metro-netscan.ps1`,
      '-OutFile',
      netFile($),
    ]
    let ran
    try {
      ran = await $.process.run(['pwsh', ...args], { timeoutMs: 45_000 })
    } catch {
      ran = await $.process.run(['powershell.exe', ...args], { timeoutMs: 45_000 })
    }
    const loaded = await loadNet($)
    await update($, netScan, () => (ran.exitCode === 0 && loaded !== null ? 'idle' : 'failed'))
  } catch {
    await update($, netScan, () => 'failed')
  } finally {
    isScanning = false
  }
}

/** Reads the trace, and scans again when it is missing or stale. */
async function traceNet($: EngineInterface): Promise<void> {
  const trace = await loadNet($)
  if (trace === null || (await $.clock.now()) - trace.measuredAt > NET_STALE_MS) await scanNet($)
}

const placeOf = (p: MetroNetPoint) =>
  [p.city, p.region !== p.city ? p.region : undefined, p.country].filter(Boolean).join(', ') || 'unknown'

let pickedAt = 0

/** Switches the tab by hand; rotation then waits a full period. */
async function pick($: EngineInterface, id: MetroTab): Promise<void> {
  try {
    pickedAt = await $.clock.now()
  } catch {
    pickedAt = 0
  }
  await update($, tab, () => id)
  if (id === 'quests' || id === 'quickload') void survey($).catch(() => undefined)
}

// `cards` lays the tabs out as fixed-width cards; an engine that refuses a card
// in a Button (Claude Code before 2.1.345) gets the plain buttons from the .catch.
async function drawPane($: EngineInterface, e: PaneEvent, cards: boolean) {
  const { Box, Text, Button } = $.ui.resolve(e)
  const columns = e.props.bodyColumns ?? e.viewport?.columns ?? 60
  const rows = e.viewport?.rows ?? 30
  const gauge = Math.max(10, Math.min(30, columns - 26))
  const active = await read($, tab)
  const info = await read($, intel)
  const isAuto = await read($, auto)
  const now = info?.at ?? 0

  const rule = <Text color={RUST}>{'─'.repeat(Math.max(10, columns - 2))}</Text>

  const field = (label: string, value: string, color = BONE) => (
    <Box flexDirection="row">
      <Box width={12}>
        <Text color={ASH}>{label}</Text>
      </Box>
      <Text color={color} wrap="truncate-start">
        {value}
      </Text>
    </Box>
  )

  const header = (
    <Box flexDirection="column">
      <Text color={BRASS} bold>
        {'M E T R O   ·   E X O D U S'}
      </Text>
      <Text color={ASH} italic>
        {'   Spartan Order · Aurora locomotive · field journal'}
      </Text>
    </Box>
  )

  // Two rows of tabs, so the menu stays narrow when the pane sits beside the chat.
  // Each tab is a card of one fixed width, so the buttons line up in columns
  // whatever their label; the rows and the buttons keep a little space apart.
  const half = Math.ceil(TABS.length / 2)
  const tabs = (
    <Box flexDirection="column" gap="sm">
      {[TABS.slice(0, half), TABS.slice(half)].map((row, r) => (
        <Box key={`tabs-${r}`} flexDirection="row" flexWrap="wrap" gap="sm">
          {row.map(t => {
            const label = t.id === active ? `▶ ${t.label}` : t.label
            return (
              <Button
                key={`tab-${t.id}`}
                label={label}
                hotkey={t.hotkey}
                variant={t.id === active ? 'primary' : 'secondary'}
                onPress={() => pick($, t.id)}
              >
                {cards ? (
                  <Box width={TAB_WIDTH} justifyContent="center">
                    <Text>{label}</Text>
                  </Box>
                ) : (
                  label
                )}
              </Button>
            )
          })}
        </Box>
      ))}
    </Box>
  )

  let body
  if (active === 'aurora') {
    const turn = await read($, lastTurn)
    const used = info?.contextPercent ?? null
    const filter = used === null ? null : Math.max(0, 100 - used)
    const filterColor = filter === null ? ASH : filter > 50 ? MOSS : filter > 20 ? BRASS : BLOOD
    const mgr = info?.usd ?? null
    body = (
      <Box flexDirection="column">
        <Text color={BRASS} bold>
          {'◆ RANGER STATUS'}
        </Text>
        {field('RANGER', info?.model ?? 'scouting…')}
        {field('ROUTE', info?.branch ?? '—', BRASS)}
        {field('STATION', info?.cwd ?? '—')}
        {field('DAYS', info ? `${info.turns} prompts this session` : '—')}
        {field('LAST RAID', turn ? `${turn.seconds}s · ${turn.tools} tool calls` : 'no raids yet')}
        <Text> </Text>
        <Text color={BRASS} bold>
          {'◆ GAS MASK FILTER'}
        </Text>
        <Box flexDirection="row">
          <Text color={filterColor}>{bar(filter ?? 0, gauge)}</Text>
          <Text color={filterColor} bold>
            {filter === null ? '  ??%' : `  ${filter}% left`}
          </Text>
        </Box>
        <Text color={ASH}>
          {info?.contextTokens != null
            ? `${Math.round(info.contextTokens / 1000)}k of ${Math.round(info.contextWindow / 1000)}k tokens breathed`
            : 'no reading yet'}
        </Text>
        {filter !== null && filter <= 20 && (
          <Text color={BLOOD} bold>
            {'⚠ FILTER CRITICAL — rest at camp soon'}
          </Text>
        )}
        <Text> </Text>
        <Text color={BRASS} bold>
          {'◆ MILITARY-GRADE ROUNDS'}
        </Text>
        {field('SPENT', mgr === null ? '—' : `$${mgr.toFixed(2)}  ≈  ${Math.round(mgr * 100)} MGR`, BRASS)}
        {field('BUILD', info?.version ?? '—', ASH)}
      </Box>
    )
  } else if (active === 'journal') {
    const list = await read($, journal)
    const room = Math.max(3, rows - 16)
    body = (
      <Box flexDirection="column">
        <Text color={BRASS} bold>
          {`◆ JOURNAL — ${list.length} entries`}
        </Text>
        {list.length === 0 && (
          <Text color={ASH} italic>
            {'The pages are empty. Nothing has happened… yet.'}
          </Text>
        )}
        {list
          .slice(-room)
          .reverse()
          .map(entry => (
            <Box key={`j-${entry.id}`} flexDirection="row">
              <Text color={entry.state === 'fail' ? BLOOD : entry.state === 'run' ? BRASS : MOSS}>
                {entry.state === 'fail' ? '✗ ' : entry.state === 'run' ? '◌ ' : '✓ '}
              </Text>
              <Box width={14}>
                <Text color={BONE} bold wrap="truncate">
                  {entry.tool.replace(/^mcp__/, '')}
                </Text>
              </Box>
              <Text color={ASH} wrap="truncate">
                {entry.detail}
              </Text>
            </Box>
          ))}
      </Box>
    )
  } else if (active === 'inventory') {
    const list = await read($, inventory)
    const room = Math.max(3, rows - 16)
    body = (
      <Box flexDirection="column">
        <Text color={BRASS} bold>
          {`◆ INVENTORY — ${list.length} files scavenged`}
        </Text>
        {list.length === 0 && (
          <Text color={ASH} italic>
            {'Backpack empty. No files written or edited yet.'}
          </Text>
        )}
        {list.slice(0, room).map(path => (
          <Box key={`i-${path}`} flexDirection="row">
            <Text color={BRASS}>{'▪ '}</Text>
            <Box width={28}>
              <Text color={BONE} bold wrap="truncate">
                {baseName(path)}
              </Text>
            </Box>
            <Text color={ASH} wrap="truncate-start">
              {path}
            </Text>
          </Box>
        ))}
      </Box>
    )
  } else if (active === 'radio') {
    const limits = info?.limits ?? []
    const radioGauge = gauge
    body = (
      <Box flexDirection="column">
        <Text color={BRASS} bold>
          {'◆ RADIO · DOSIMETER'}
        </Text>
        <Box flexDirection="row">
          <Box flexDirection="column" flexGrow={1}>
            {limits.length === 0 && (
              <Text color={ASH} italic>
                {'…kssshhh… static. No signal yet.'}
              </Text>
            )}
            {limits.map(l => {
              const color = l.percentUsed >= 80 ? BLOOD : l.percentUsed >= 50 ? BRASS : MOSS
              return (
                <Box key={`r-${l.kind}`} flexDirection="column" marginBottom={1}>
                  <Text color={BONE} bold>
                    {l.kind.replace(/_/g, ' ').toUpperCase()}
                  </Text>
                  <Box flexDirection="row">
                    <Text color={color}>{bar(l.percentUsed, radioGauge)}</Text>
                    <Text color={color} bold>{`  ${Math.round(l.percentUsed)}% rad`}</Text>
                  </Box>
                  {l.resetsAt !== null && (
                    <Text color={ASH} wrap="truncate">
                      {`decays at ${l.resetsAt}`}
                    </Text>
                  )}
                </Box>
              )
            })}
          </Box>
        </Box>
      </Box>
    )
  } else if (active === 'quests') {
    const list = await read($, quests)
    body = (
      <Box flexDirection="column">
        <Text color={BRASS} bold>
          {`◆ QUESTS — ${list.length} active expeditions`}
        </Text>
        {list.length === 0 && (
          <Text color={ASH} italic>
            {'No orders from Miller yet. Scouting the map…'}
          </Text>
        )}
        {list.map(q => (
          <Box key={`q-${q.dir}`} flexDirection="column">
            <Box flexDirection="row">
              <Text color={q.isHere ? BRASS : MOSS}>{q.isHere ? '▶ ' : '◇ '}</Text>
              <Box width={30}>
                <Text color={q.isHere ? BRASS : BONE} bold wrap="truncate">
                  {q.name}
                </Text>
              </Box>
              <Text color={ASH}>{`${q.sessions} sessions · ${ago(now, q.lastAt)}${q.isHere ? ' · YOU ARE HERE' : ''}`}</Text>
            </Box>
            <Text color={ASH} wrap="truncate-start">
              {`   ${q.path}`}
            </Text>
          </Box>
        ))}
      </Box>
    )
  } else if (active === 'signal') {
    const trace = await read($, net)
    const scan = await read($, netScan)
    const nowMs = await $.clock.now()
    const isStale = trace !== null && nowMs - trace.measuredAt > NET_STALE_MS
    const egress = trace?.egress ?? null
    const edge = trace?.apiEdge ?? null
    const errors = Array.isArray(trace?.errors) ? trace.errors : []
    body = (
      <Box flexDirection="column">
        <Text color={BRASS} bold>
          {'◆ SIGNAL TRACE'}
        </Text>
        {trace === null && (
          <Text color={ASH} italic wrap="wrap">
            {scan === 'scanning'
              ? '…kssshhh… tuning the receiver, tracing the signal…'
              : 'No trace yet. Press N to scan, or run scripts/metro-netscan.ps1 before launch.'}
          </Text>
        )}
        {trace !== null && (
          <Box flexDirection="column">
            {field('YOUR EXIT', egress ? egress.ip : 'no fix', BRASS)}
            {egress && field('LOCATION', placeOf(egress))}
            {egress && field('NETWORK', egress.org || 'unknown', ASH)}
            <Text> </Text>
            {field('API EDGE', edge ? `${edge.host ?? 'api'} → ${edge.ip}` : 'no fix', BRASS)}
            {edge && field('LOCATION', `${placeOf(edge)}${edge.anycast ? ' · anycast, nominal' : ''}`)}
            {edge && field('NETWORK', edge.org || 'unknown', ASH)}
            <Text> </Text>
            {field('PROCESSING', trace.processing || 'not disclosed by Anthropic', ASH)}
            {field('MEASURED', `${ago(nowMs, trace.measuredAt)}${isStale ? ' · stale' : ''}`, isStale ? BLOOD : ASH)}
            {errors.slice(0, 2).map((message, i) => (
              <Text key={`net-err-${i}`} color={BLOOD} wrap="truncate">
                {`⚠ ${message}`}
              </Text>
            ))}
          </Box>
        )}
        <Text> </Text>
        <Text color={ASH} italic wrap="wrap">
          {'YOUR EXIT is where your traffic leaves your network (ISP, office, VPN). API EDGE is the front door your client connects to, not the datacenter that runs the model: Anthropic does not disclose where a session is processed.'}
        </Text>
        {scan === 'failed' && (
          <Text color={BLOOD} bold wrap="wrap">
            {'⚠ Scan failed. Run scripts/metro-netscan.ps1 by hand to see why.'}
          </Text>
        )}
        <Box flexDirection="row" gap={1}>
          <Button
            key="scan"
            label={scan === 'scanning' ? 'SCANNING…' : 'SCAN SIGNAL'}
            hotkey="n"
            onPress={() => scanNet($)}
          />
        </Box>
      </Box>
    )
  } else {
    const list = await read($, saves)
    body = (
      <Box flexDirection="column">
        <Text color={BRASS} bold>
          {'◆ QUICK LOAD — last saves'}
        </Text>
        {list.length === 0 && (
          <Text color={ASH} italic>
            {'No save games found. Every journey starts somewhere.'}
          </Text>
        )}
        {list.map((s, i) => (
          <Box key={`s-${s.id}`} flexDirection="column">
            <Box flexDirection="row">
              <Text color={BRASS} bold>{`SLOT ${i + 1}  `}</Text>
              <Text color={BONE} bold wrap="truncate">
                {s.title}
              </Text>
            </Box>
            <Text color={ASH} wrap="truncate-start">
              {`        ${s.isHere ? 'this station' : baseName(s.path)} · ${ago(now, s.lastAt)}`}
            </Text>
            <Box flexDirection="row" gap={1}>
              <Text>{'       '}</Text>
              {s.isHere ? (
                <Button
                  key={`load-${s.id}`}
                  label="LOAD"
                  hotkey={String(7 + i)}
                  onPress={async () => {
                    try {
                      const done = await $.session.load({ id: s.id })
                      if (done.skip !== undefined) $.ui.toast(`Load refused: ${done.skip}`)
                    } catch (error) {
                      $.ui.toast(`Load failed: ${error instanceof Error ? error.message : String(error)}`)
                    }
                  }}
                />
              ) : (
                <Button
                  key={`copy-${s.id}`}
                  label="COPY RESUME CMD"
                  hotkey={String(7 + i)}
                  onPress={async press => {
                    const text = `cd "${s.path}"; claude --resume ${s.id}`
                    const copied = await $.ui.copy({ text, surface: press.surface })
                    $.ui.toast(copied.isCopied ? 'Resume command copied. Head to the station.' : text)
                  }}
                />
              )}
            </Box>
          </Box>
        ))}
      </Box>
    )
  }

  const quoteText = QUOTES[(await read($, quote)) % QUOTES.length]

  return (
    <Box flexDirection="column" borderStyle="double" borderColor={RUST} paddingX={1}>
      {header}
      {rule}
      {tabs}
      {rule}
      {body}
      {rule}
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        <Button key="refresh" label="REFRESH" hotkey="r" onPress={() => Promise.all([scout($), survey($), loadNet($)])} />
        <Button key="camp" label="REST AT CAMP" hotkey="c" onPress={() => void $.session.compact()} />
        <Button
          key="auto"
          label={isAuto ? 'AUTO ⟳ ON' : 'AUTO ⟳ OFF'}
          hotkey="a"
          variant={isAuto ? 'primary' : 'secondary'}
          onPress={() => update($, auto, v => !v)}
        />
      </Box>
      <Text color={ASH} italic wrap="wrap">
        {`“${quoteText}”`}
      </Text>
    </Box>
  )
}

export const register: Register = on => {
  let startedAt = 0
  let tools = 0
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'metro',
      description: 'Open the Metro Exodus field journal (status, journal, inventory, radio, quests, quick load)',
    })
    void scout($).catch(() => undefined)
    void survey($).catch(() => undefined)
    void traceNet($).catch(() => undefined)
    $.clock.every(30_000, () => void scout($).catch(() => undefined))
    $.clock.every(SURVEY_MS, () => void survey($).catch(() => undefined))
    $.clock.every(ROTATE_MS, () => {
      void (async () => {
        await update($, quote, n => {
          const step = 1 + Math.floor(Math.random() * (QUOTES.length - 1))
          return (n + step) % QUOTES.length
        })
        if (!(await read($, auto))) return
        // A tab picked by hand stays put for a full period.
        if ((await $.clock.now()) - pickedAt < ROTATE_MS) return
        await update($, tab, current => {
          const at = TABS.findIndex(t => t.id === current)
          return TABS[(at + 1) % TABS.length]!.id
        })
      })().catch(() => undefined)
    })
    void $.ui.open({ id: PANE, title: TITLE })

    return next(e)
  })

  on('command.run', { command: 'metro' }, async $ => {
    void scout($).catch(() => undefined)
    void survey($).catch(() => undefined)
    await $.ui.open({ id: PANE, title: TITLE, focus: true })

    return { text: 'The Aurora is ready. Field journal opened.' }
  })

  on('prompt.submit', async ($, e, next) => {
    startedAt = await $.clock.now()
    tools = 0

    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    tools += 1
    const entry: MetroEntry = {
      id: e.tool_use_id,
      tool: String(e.tool),
      detail: detailOf(e as unknown as Record<string, unknown>),
      state: 'run',
    }
    await update($, journal, list => [...list, entry].slice(-200))
    const ran = await next(e)
    const isFailed = 'deny' in ran || ran.isError === true
    await update($, journal, list =>
      list.map(one => (one.id === entry.id ? { ...one, state: isFailed ? 'fail' : 'ok' } : one)),
    )
    const path = (e as unknown as Record<string, unknown>).file_path ?? (e as unknown as Record<string, unknown>).notebook_path
    if (!isFailed && WRITE_TOOLS.has(String(e.tool)) && typeof path === 'string') {
      await update($, inventory, list => [path, ...list.filter(p => p !== path)].slice(0, 100))
    }

    return ran
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined && startedAt > 0) {
      const seconds = Math.round(((await $.clock.now()) - startedAt) / 1000)
      await update($, lastTurn, () => ({ seconds, tools }))
    }
    void scout($).catch(() => undefined)

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, ($, e) => drawPane($, e, true)).catch(($, e) =>
    drawPane($, e, false),
  )
}
