import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'mod-metro-menu',
  component: 'Pane' as const,
  requestId: 'mod-metro-menu',
  props: {
    title: 'AURORA · FIELD JOURNAL',
    isFocused: true,
    bodyColumns: 70,
    placement: 'dock' as const,
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
}

const INTEL = {
  model: 'claude-opus-5-5',
  branch: 'main',
  cwd: '/repo',
  version: '2.1.335',
  turns: 3,
  contextPercent: 40,
  contextTokens: 80_000,
  contextWindow: 200_000,
  usd: 1.25,
  limits: [{ kind: 'weekly', percentUsed: 30, resetsAt: null }],
  at: 0,
}

const NET = {
  status: 'ok',
  measuredAt: 0,
  egress: { ip: '203.0.113.7', city: 'Example City', region: 'Example City', country: 'XX', org: 'AS0 Example ISP' },
  apiEdge: { host: 'api.anthropic.com', ip: '160.79.104.10', country: 'US', org: 'AS399358 Anthropic, PBC', anycast: true },
  processing: 'not disclosed by Anthropic',
  errors: [],
}

test('the journal pane draws its tabs and switches between them on every surface', async ($, on) => {
  // A reading the scout took earlier, so the radio has a rate limit to show.
  // An hour after the trace was taken: fresh, not stale.
  on('clock.now', () => ({ value: 3_600_000 }))
  on('state.get', (_, e, next) =>
    e.key === 'intel'
      ? { value: { value: INTEL, version: 1 } }
      : e.key === 'net'
        ? { value: { value: NET, version: 1 } }
        : next(e),
  )

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ text: /GAS MASK FILTER/ })).toBeDefined()
    expect(await ui.find({ text: /60% left/ })).toBeDefined()
    expect(await ui.find({ key: 'tab-journal' })).toBeDefined()

    await ui.press({ key: 'tab-journal' })
    expect(await ui.find({ text: /JOURNAL — \d+ entries/ })).toBeDefined()

    await ui.press({ key: 'tab-inventory' })
    expect(await ui.find({ text: /files scavenged/ })).toBeDefined()

    await ui.press({ key: 'tab-radio' })
    expect(await ui.find({ text: /DOSIMETER/ })).toBeDefined()
    expect(await ui.find({ text: /WEEKLY/ })).toBeDefined()

    await ui.press({ key: 'tab-quests' })
    expect(await ui.find({ text: /QUESTS —/ })).toBeDefined()

    await ui.press({ key: 'tab-quickload' })
    expect(await ui.find({ text: /QUICK LOAD —/ })).toBeDefined()
    expect(await ui.find({ key: 'auto' })).toBeDefined()

    await ui.press({ key: 'tab-signal' })
    expect(await ui.find({ text: /SIGNAL TRACE/ })).toBeDefined()
    expect(await ui.find({ text: /YOUR EXIT/ })).toBeDefined()
    expect(await ui.find({ text: /203\.0\.113\.7/ })).toBeDefined()
    expect(await ui.find({ text: /api\.anthropic\.com → 160\.79\.104\.10/ })).toBeDefined()
    expect(await ui.find({ text: /not disclosed by Anthropic/ })).toBeDefined()
    expect(await ui.find({ key: 'scan' })).toBeDefined()

    await ui.press({ key: 'tab-aurora' })
    expect(await ui.find({ text: /RANGER STATUS/ })).toBeDefined()
    await ui.unmount()
  }
})
