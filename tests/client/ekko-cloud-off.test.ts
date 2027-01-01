// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, shallowMount } from '@vue/test-utils'
import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { EKKO_CLOUD_ACCOUNT } from '../../packages/shared/fork-choices'
import { cloudViewerKey, startWebsiteSignIn, viewerStorageKey, websitePost } from '../../packages/client/src/api/studio/website-account'
import { createRemoteSocket } from '../../packages/client/src/api/studio/remote-control'
import { useWebsiteAccountStore } from '../../packages/client/src/stores/website-account'
import { useRemoteControlStore } from '../../packages/client/src/stores/remote-control'
import PageSidebarFooter from '../../packages/client/src/components/layout/PageSidebarFooter.vue'
import RemoteControlModal from '../../packages/client/src/components/layout/RemoteControlModal.vue'

const { io } = vi.hoisted(() => ({ io: vi.fn() }))
vi.mock('socket.io-client', () => ({ io }))
vi.mock('@/api/client', () => ({ getBaseUrl: () => '', getStoredUserId: () => 1 }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('vue-router', () => ({ useRoute: () => ({ fullPath: '/' }) }))
vi.mock('@/stores/account', () => ({ useAccountStore: () => ({ username: 'Wizard', loadAccount: vi.fn() }) }))
vi.mock('@/stores/navigation', () => ({ useNavigationStore: () => ({}) }))
vi.mock('@/composables/usePageSidebar', () => ({ useMobileNavigation: () => null }))
vi.mock('@/composables/useNavigationRail', async () => {
  const { ref } = await import('vue')
  return { useNavigationRail: () => ref(false) }
})
vi.mock('@/components/hermes/profiles/ProfileAvatar.vue', () => ({ default: { template: '<i />' } }))
vi.mock('../../packages/client/src/components/layout/SidebarAccountControls.vue', () => ({ default: { template: '<i class="controls" />' } }))

const viewer = 'a'.repeat(64)
const http = vi.fn()
const open = vi.fn()
let pinia: ReturnType<typeof createPinia>

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  localStorage.clear()
  // Left behind by a stock Studio in the same browser.
  localStorage.setItem(viewerStorageKey, viewer)
  localStorage.setItem(cloudViewerKey(), viewer)
  vi.stubGlobal('fetch', http)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(window, 'open').mockImplementation(open)
})
afterEach(() => {
  disposePinia(pinia)
  expect(http).not.toHaveBeenCalled()
  expect(io).not.toHaveBeenCalled()
  expect(open).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('is off, and both doors to EkkoCloud refuse', async () => {
  expect(EKKO_CLOUD_ACCOUNT).toBe(false)
  await expect(websitePost('status', { viewer })).rejects.toThrow('ekko_cloud_disabled')
  await expect(startWebsiteSignIn(false)).rejects.toThrow('ekko_cloud_disabled')
  expect(() => createRemoteSocket('machine', 'token')).toThrow('ekko_cloud_disabled')
})

it('makes no sign-in, refresh or pairing call from the stores', async () => {
  const account = useWebsiteAccountStore()
  expect(account.hasViewer).toBe(false)
  await account.signIn()
  await account.refresh()
  account.disconnect()
  expect(account.pending).toBeNull()
  const remote = useRemoteControlStore()
  await remote.refresh()
  await remote.connect({ machineId: 'm', connectionId: 'c', name: 'Laptop', online: true })
  await remote.start(JSON.stringify({ t: 'hsac', v: 1, c: 'cloud', m: 'hwui_machine_1234567890',
    p: '1709c565-7d14-4e4b-9314-ce99cbc67d3d', k: 'K'.repeat(43), e: Math.floor(Date.now() / 1000) + 90 }))
  expect(remote.state).toBe('idle')
  expect(remote.devices).toEqual([])
})

it('shows no EkkoCloud row in the account menu and no remote control dialog', async () => {
  const NPopover = defineComponent({
    props: ['show'], emits: ['update:show'],
    template: '<div><span @click="$emit(\'update:show\', !show)"><slot name="trigger" /></span><slot /></div>',
  })
  const footer = mount(PageSidebarFooter, { global: { plugins: [pinia], stubs: { Popover: NPopover } } })
  await footer.get('.page-sidebar-account-btn').trigger('click')
  await flushPromises()
  expect(footer.get('.page-sidebar-account-btn').attributes('aria-expanded')).toBe('true')
  expect(footer.find('.controls').exists()).toBe(true)
  expect(footer.find('.website-row').exists()).toBe(false)
  footer.unmount()
  const modal = shallowMount(RemoteControlModal, { props: { show: true }, global: { plugins: [pinia] } })
  await flushPromises()
  expect(modal.find('*').exists()).toBe(false)
  modal.unmount()
})
