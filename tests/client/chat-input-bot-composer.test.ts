// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'

const chat = reactive<any>({
  activeSessionId: 'person-main-a',
  activeSession: { id: 'person-main-a', source: 'builtin_agent', agent: 'ekko-agent', messages: [] },
  activeMessageReference: null, cancelledAttachmentDrafts: new Map(), sendMessage: vi.fn(), setSessionReasoningEffort: vi.fn(),
})
vi.mock('naive-ui', async importOriginal => ({
  ...(await importOriginal<typeof import('naive-ui')>()),
  useMessage: () => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }),
  useDialog: () => ({}),
}))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' } }) }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/stores/hermes/chat', () => ({ useChatStore: () => chat }))
vi.mock('@/stores/hermes/herdr', () => ({ useHerdrStore: () => ({ enabled: false, isElevated: () => false }) }))
vi.mock('@/stores/hermes/app', () => ({ useAppStore: () => ({ modelGroups: [], profileModelGroups: [] }) }))
vi.mock('@/stores/hermes/profiles', () => ({ useProfilesStore: () => ({ activeProfileName: 'default' }) }))
vi.mock('@/stores/hermes/settings', () => ({ useSettingsStore: () => reactive({ display: {} }) }))
vi.mock('@/api/studio/sessions', () => ({ fetchContextLength: vi.fn(async () => 0) }))
vi.mock('@/api/hermes/model-context', () => ({ setModelContext: vi.fn() }))
vi.mock('@/api/hermes/skills', () => ({ fetchSkills: vi.fn(async () => []) }))
vi.mock('@/api/hermes/skill-bundles', () => ({ fetchSkillBundles: vi.fn(async () => []), deleteSkillBundleApi: vi.fn() }))
vi.mock('@/api/client', () => ({ isStoredSuperAdmin: () => true }))
vi.mock('@/utils/mission-url', () => ({}))
vi.mock('@/api/coding-agents/herdr', () => ({}))
vi.mock('@/api/coding-agents', () => ({}))
vi.mock('@/api/studio/orb', () => ({}))

import ChatInput from '@/components/hermes/chat/ChatInput.vue'
import { composerDrafts, readDraft } from '@/composables/useComposerDraft'

const stubs = { VoiceDialogueControls: true, BundleCreateModal: true, ImagePreviewOverlay: true, ScreenshotButton: true, RepoPackButton: true }
const open = (id: string) => {
  chat.activeSessionId = id
  chat.activeSession = { id, source: 'builtin_agent', agent: 'ekko-agent', messages: [] }
}

beforeEach(() => {
  composerDrafts.value = {}
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
  open('person-main-a')
})

function mountBot(submit?: (text: string, files?: unknown[]) => Promise<boolean>) {
  const wrapper = mount(ChatInput, { props: { sessionDrafts: true, submit, addMenuOptions: [{ key: 'task', label: 'New task' }] }, global: { stubs } })
  const text = () => (wrapper.get('textarea').element as HTMLTextAreaElement).value
  return { wrapper, text, state: (wrapper.vm as any).$.setupState }
}

it('keeps text and files with their Bot when the shared composer moves', async () => {
  const { wrapper, text, state } = mountBot()
  await wrapper.get('textarea').setValue('for A')
  ;(wrapper.vm as any).addFiles([new File(['x'], 'a.txt', { type: 'text/plain' })])
  open('person-main-b')
  await flushPromises()
  expect(text()).toBe('')
  expect(state.attachments).toHaveLength(0)
  await wrapper.get('textarea').setValue('for B')
  open('person-main-a')
  await flushPromises()
  expect(text()).toBe('for A')
  expect(state.attachments.map((file: { name: string }) => file.name)).toEqual(['a.txt'])
  expect(readDraft('person-main-b')).toBe('for B')
  wrapper.unmount()
})

it('clears only the sent Bot\'s draft when a send finishes after switching', async () => {
  let finish!: (sent: boolean) => void
  const submit = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve }))
  const { wrapper, text, state } = mountBot(submit)
  await wrapper.get('textarea').setValue('for A')
  const sending = state.handleSend()
  open('person-main-b')
  await flushPromises()
  await wrapper.get('textarea').setValue('for B')
  finish(true)
  await sending
  expect(submit).toHaveBeenCalledOnce()
  expect(text()).toBe('for B')
  expect(readDraft('person-main-a')).toBe('')
  wrapper.unmount()
})

it('shows the Bot\'s own + actions and the composer\'s, and routes each to its owner', async () => {
  const { wrapper, state } = mountBot()
  expect(state.hostMenuOptions.map((option: { key: string }) => option.key)).toEqual(['task', 'repo', 'replyStyleDivider', 'replyStyle'])
  state.handleHostMenuSelect('task')
  state.handleHostMenuSelect('replyStyle:caveman')
  expect(wrapper.emitted('addAction')?.map(([key]) => key)).toEqual(['task'])
  expect(localStorage.getItem('hermes_reply_style')).toBe('caveman')
  wrapper.unmount()
})
