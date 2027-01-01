import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ mode: undefined as string | undefined, permission: '', trusted: false, events: [] as any[], ask: vi.fn() }))
vi.mock('../../packages/server/src/modules/studio/services/watcher', () => ({
  getWatcher: () => ({ chatMode: () => state.mode }),
  watcherTrusts: (_: unknown, request: any) => state.trusted && request.values[0] === 'device:manual:one:terminal',
  recordWatcherEvent: (event: any) => { state.events.push(event) },
}))
vi.mock('../../packages/server/src/modules/studio/public/sessions', () => ({ getSession: () => ({ agent: 'codex', permission_mode: state.permission }) }))
vi.mock('../../packages/server/src/modules/studio/public/chat-run', () => ({ getChatRunServer: () => ({ askInChat: state.ask }) }))

import { deviceCommandRefusal } from '../../packages/server/src/modules/studio/services/sessions/device-approval'

const run = (command = 'ls', chat = 'chat', id = 'manual:one') => deviceCommandRefusal(7, chat, { id, name: 'Laptop' }, command, new AbortController().signal)
beforeEach(() => {
  Object.assign(state, { mode: undefined, permission: '', trusted: false, events: [] })
  state.ask.mockReset().mockResolvedValue('No')
})

it.each([undefined, 'ask', 'guarded'])('asks before a command on another device in mode %s and refuses without a Yes', async mode => {
  state.mode = mode
  for (const answer of ['No', '', null, 'something else']) {
    state.ask.mockResolvedValueOnce(answer)
    expect(await run()).toMatch(/Nothing ran/)
  }
  state.ask.mockResolvedValueOnce('Allow once')
  expect(await run()).toBeUndefined()
  expect(state.ask).toHaveBeenCalledTimes(5)
  expect(state.events.map(event => event.kind).slice(-2)).toEqual(['approval_asked', 'approval_approved'])
})

it('does not ask in auto, with Full Access, or when a trust rule covers the device', async () => {
  state.mode = 'auto'
  expect(await run()).toBeUndefined()
  Object.assign(state, { mode: 'ask', permission: 'full_access' })
  expect(await run()).toBeUndefined()
  Object.assign(state, { permission: '', trusted: true })
  expect(await run()).toBeUndefined()
  expect(state.ask).not.toHaveBeenCalled()
  expect(await run('ls', 'chat', 'manual:two')).toMatch(/Nothing ran/)
})

it('keeps a Yes for the chat to that chat and that device', async () => {
  state.ask.mockResolvedValueOnce('Allow on this device in this chat')
  expect(await run('ls', 'granted')).toBeUndefined()
  expect(await run('pwd', 'granted')).toBeUndefined()
  expect(state.ask).toHaveBeenCalledTimes(1)
  expect(await run('pwd', 'granted', 'manual:two')).toMatch(/Nothing ran/)
  expect(await run('pwd', 'other')).toMatch(/Nothing ran/)
})

it('shows the whole command, with hidden characters spelled out, or does not run it', async () => {
  await run('echo a\u202e\u001b[2K')
  expect(state.ask.mock.calls[0][1]).toContain('echo a\\u202e\\u001b[2K')
  expect(await run('x'.repeat(4000))).toMatch(/too long/)
  expect(state.ask).toHaveBeenCalledTimes(1)
})
