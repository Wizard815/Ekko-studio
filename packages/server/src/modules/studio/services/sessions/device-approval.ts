import { getChatRunServer } from '../../public/chat-run'
import { getSession } from '../../public/sessions'
import { getWatcher, recordWatcherEvent, watcherTrusts } from '../watcher'

const ONCE = 'Allow once'
const CHAT = 'Allow on this device in this chat'
const DENY = 'No'
// The card shows the whole command: what doesn't fit can't be agreed to.
const MAX_SHOWN = 3500

const chatGrants = new Set<string>()
const oneLine = (value: string, max: number) => value.replace(/\s+/g, ' ').trim().slice(0, max)
// Control and direction characters could make the card show something else than what runs.
const visible = (value: string) => value.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g,
  char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)

function chatMode(sessionId: string): 'ask' | 'guarded' | 'auto' {
  if (getSession(sessionId)?.permission_mode === 'full_access') return 'auto'
  try { return getWatcher().chatMode(sessionId) || 'ask' } catch { return 'ask' }
}

/**
 * A chat's agent wants to run a command on another device. Like a shell on a phone
 * (android/agent-policy.ts) that asks in ask and guarded mode; auto and the Watcher's trust
 * rules let it through. Returns why it may not run, or undefined when it may.
 */
export async function deviceCommandRefusal(userId: number, sessionId: string, device: { id: string; name?: string }, command: string, signal: AbortSignal): Promise<string | undefined> {
  if (chatMode(sessionId) === 'auto') return
  const grant = JSON.stringify([userId, sessionId, device.id])
  if (chatGrants.has(grant)) return
  const agent = getSession(sessionId)?.agent || ''
  const value = `device:${device.id}:terminal`
  const what = `${oneLine(visible(command), 200)} on ${device.name ? oneLine(visible(device.name), 80) : device.id}`
  if (watcherTrusts({ sessionId, agentId: agent }, { kind: 'tool', values: [value] }, what)) return
  const shown = visible(command)
  if (shown.length > MAX_SHOWN) return `This command is too long to show the person (over ${MAX_SHOWN} characters). Split it into shorter commands.`
  const record = (kind: 'approval_asked' | 'approval_approved' | 'approval_denied', severity: 'info' | 'warn' | 'block', text: string) =>
    recordWatcherEvent({ kind, severity, text, sessionId, agent, ...(kind === 'approval_approved' ? {} : { action: { kind: 'tool' as const, value } }) })
  record('approval_asked', 'warn', `The agent asks to run on another device: ${what}`)
  const where = device.name ? `"${oneLine(visible(device.name), 80)}" (${device.id})` : device.id
  const answer = await getChatRunServer()?.askInChat?.(sessionId, `Run this command on your other device ${where}?\n\n${shown}`, [ONCE, CHAT, DENY], signal) ?? null
  if (answer === ONCE || answer === CHAT) {
    if (answer === CHAT) chatGrants.add(grant)
    record('approval_approved', 'info', `Approved${answer === CHAT ? ' for this chat' : ''}: ${what}`)
    return
  }
  record('approval_denied', 'block', `Denied: ${what}`)
  return answer === null
    ? 'This needs the person\'s Yes and the chat cannot ask right now (no live turn, or another question is open). Nothing ran. Tell the person what you want to run.'
    : 'The person did not allow this command. Nothing ran. Do not try it another way; ask them what to do.'
}
