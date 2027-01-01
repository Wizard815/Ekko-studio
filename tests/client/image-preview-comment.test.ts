// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('naive-ui', async importOriginal => ({
  ...(await importOriginal<typeof import('naive-ui')>()),
  useMessage: () => ({ error: vi.fn() }),
}))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('@/api/studio/download', () => ({ downloadPreviewImage: vi.fn() }))

import ImagePreviewOverlay from '@/components/hermes/chat/ImagePreviewOverlay.vue'
import { setPinCommentTarget } from '@/utils/pin-comment'

afterEach(() => setPinCommentTarget(null))

const escape = (target: Element) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

it('Escape in the comment box drops the comment and keeps the image open', async () => {
  setPinCommentTarget(vi.fn(async () => {}))
  const wrapper = mount(ImagePreviewOverlay, { props: { src: 'shot.png', alt: 'shot.png' }, attachTo: document.body })
  document.querySelector<HTMLElement>('[data-testid="image-preview-comment"]')!.click()
  await nextTick()
  document.querySelector<HTMLElement>('[data-testid="pin-comment-layer"]')!.click()
  await nextTick()
  escape(document.querySelector('[data-testid="pin-comment-input"] textarea')!)
  await nextTick()
  expect(document.querySelector('[data-testid="pin-comment-popover"]')).toBeNull()
  expect(wrapper.emitted('close')).toBeUndefined()
  escape(document.body)
  expect(wrapper.emitted('close')).toHaveLength(1)
  wrapper.unmount()
})
