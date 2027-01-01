// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('vue-i18n', async importOriginal => ({ ...await importOriginal<object>(), useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('naive-ui', async importOriginal => ({ ...await importOriginal<object>(), useMessage: () => ({}) }))
vi.mock('@xterm/xterm', () => ({ Terminal: class { options = {}; loadAddon() {} write() {} dispose() {} } }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class {} }))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: class {} }))

import TerminalPanel from '../../packages/client/src/components/hermes/chat/TerminalPanel.vue'

class FakeSocket {
  static OPEN = 1
  static all: FakeSocket[] = []
  readyState = 1
  closedWith: number | undefined
  onopen?: () => void
  onmessage?: (event: { data: string }) => void
  onclose?: (event: { code: number }) => void
  onerror?: () => void
  constructor(public url: string) { FakeSocket.all.push(this) }
  send() {}
  close(code?: number) { this.closedWith = code; this.onclose?.({ code: code ?? 1005 }) }
}

const chatOf = (socket: FakeSocket) => new URL(socket.url).searchParams.get('chat_session_id')

describe('TerminalPanel chat scope', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    FakeSocket.all = []
    vi.stubGlobal('WebSocket', FakeSocket)
  })

  it("asks for the open chat's terminals and follows a chat switch", async () => {
    const wrapper = mount(TerminalPanel, { props: { visible: true, sessionId: 'chat-a' }, shallow: true })
    expect(FakeSocket.all.map(chatOf)).toEqual(['chat-a'])

    await wrapper.setProps({ sessionId: 'chat-b' })
    expect(FakeSocket.all.map(chatOf)).toEqual(['chat-a', 'chat-b'])
    expect(FakeSocket.all[0].closedWith).toBe(1000)
    // The socket it dropped must not report itself as a lost connection.
    expect(wrapper.text()).not.toContain('terminal.connectionClosed')
    wrapper.unmount()
  })

  it('waits until it is shown again before attaching a hidden panel to another chat', async () => {
    const wrapper = mount(TerminalPanel, { props: { visible: true, sessionId: 'chat-a' }, shallow: true })
    await wrapper.setProps({ visible: false })
    await wrapper.setProps({ sessionId: 'chat-b' })
    expect(FakeSocket.all).toHaveLength(1)
    await wrapper.setProps({ visible: true })
    expect(FakeSocket.all.map(chatOf)).toEqual(['chat-a', 'chat-b'])
    wrapper.unmount()
  })

  it('names no chat when the panel has none', () => {
    const wrapper = mount(TerminalPanel, { props: { visible: true }, shallow: true })
    expect(FakeSocket.all.map(chatOf)).toEqual([null])
    wrapper.unmount()
  })
})
