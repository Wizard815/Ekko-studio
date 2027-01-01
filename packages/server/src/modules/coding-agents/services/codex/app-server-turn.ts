import { randomUUID } from 'node:crypto'
import type { ChildProcess } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import type { SendSteering, SteeringOutcome } from '../../../studio/contracts/runs/session'
import type { AgentApprovalChoice, AgentApprovalRequest } from '../runtime/run-manager'

/**
 * One Studio turn on `codex app-server`: the protocol where Codex asks before
 * acting (`codex exec` cannot ask anyone). Notifications go to Studio's usual
 * Codex event handler; approval requests go to Studio's approval card.
 */
export interface CodexAppServerTurnInput {
  threadId?: string
  cwd: string
  text: string
  /** Local image files sent with the message. */
  images?: string[]
  developerInstructions?: string
}

export interface CodexAppServerTurnHandlers {
  /** Everything Codex reports about this thread; `turn/completed` only for this turn. */
  notify(method: string, params: any): void
  ask(request: AgentApprovalRequest): Promise<AgentApprovalChoice>
  /** The turn can take a queued message; returns how to withdraw the offer. */
  onSteering?(send: SendSteering): () => void
}

const TOOL_ITEMS = new Set(['commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall', 'webSearch', 'collabAgentToolCall', 'imageGeneration'])

/** Codex asks for anything it does not know to be safe; commands run with the agent's usual access. */
const APPROVAL_POLICY = 'untrusted'
const SANDBOX = 'danger-full-access'

export function codexApprovalRequest(method: string, params: any, knownPaths: string[] = []): AgentApprovalRequest {
  const command = Array.isArray(params?.command) ? params.command.join(' ') : String(params?.command || '')
  if (method === 'item/fileChange/requestApproval' || method === 'applyPatchApproval') {
    const paths = [
      ...(params?.fileChanges && typeof params.fileChanges === 'object' ? Object.keys(params.fileChanges) : []),
      ...knownPaths,
      ...(params?.grantRoot ? [String(params.grantRoot)] : []),
    ]
    return { key: 'edit', action: { kind: 'write', paths }, title: 'Codex wants to change files', description: String(params?.reason || 'Apply a patch'), ...(paths.length ? { command: paths.join(', ') } : {}) }
  }
  const executable = command.trim().split(/\s+/)[0] || ''
  return { key: `command:${executable}`, action: { kind: 'command', command }, title: 'Codex wants to run a command', description: String(params?.reason || 'Run a command'), ...(command ? { command: command.slice(0, 4000) } : {}) }
}

/** The answer in the shape each Codex request expects. */
export function codexApprovalResponse(method: string, choice: AgentApprovalChoice): any {
  if (method === 'execCommandApproval' || method === 'applyPatchApproval') {
    return { decision: choice === 'deny' ? 'denied' : choice === 'session' ? 'approved_for_session' : 'approved' }
  }
  return { decision: choice === 'deny' ? 'decline' : choice === 'session' ? 'acceptForSession' : 'accept' }
}

/** Codex's approval for an MCP tool call arrives as an MCP elicitation marked mcp_tool_call. */
export function isCodexToolApproval(params: any): boolean {
  return params?._meta?.codex_approval_kind === 'mcp_tool_call'
}

export function codexToolApprovalRequest(params: any): AgentApprovalRequest {
  const meta = params?._meta || {}
  const server = String(params?.serverName || 'mcp')
  const tool = String(meta.tool_name || 'a tool')
  const args = meta.tool_params && typeof meta.tool_params === 'object' ? meta.tool_params : {}
  // Studio's toolsets name the operation they run inside (action=call, tool=...).
  const inner = typeof args.tool === 'string' && args.tool ? `${args.tool}${args.arguments ? ` ${JSON.stringify(args.arguments)}` : ''}` : JSON.stringify(args)
  return {
    key: `mcp:${server}:${tool}`,
    action: { kind: 'other' },
    title: `Codex wants to use ${server}`,
    description: `${tool}: ${inner}`.slice(0, 600),
    command: inner.slice(0, 4000),
  }
}

/** Accept (once, or for the rest of the Codex session) or decline the tool call. */
export function codexToolApprovalResponse(choice: AgentApprovalChoice): any {
  if (choice === 'deny') return { action: 'decline' }
  return { action: 'accept', content: {}, ...(choice === 'session' ? { _meta: { persist: 'session' } } : {}) }
}

const APPROVAL_METHODS = new Set(['item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'execCommandApproval', 'applyPatchApproval'])

export class CodexAppServerTurn {
  private buffer = ''
  private decoder = new StringDecoder('utf8')
  private sequence = 0
  private pending = new Map<number, { resolve(value: any): void; reject(error: Error): void }>()
  private threadId = ''
  private turnId = ''
  private ended = false
  /** Tools still running and questions still open: a steered message waits for both. */
  private activeTools = new Set<string>()
  private openQuestions = 0
  private waiting?: { text: string; settle(outcome: SteeringOutcome): void }
  private sent?: { clientId: string; accepted: boolean; recorded: boolean; settle(outcome: SteeringOutcome): void }
  private releaseSteering?: () => void
  /** Files each file-change item touches (its approval request carries only the item id). */
  private itemPaths = new Map<string, string[]>()
  private done?: { resolve(): void; reject(error: Error): void }

  constructor(private child: ChildProcess, private handlers: CodexAppServerTurnHandlers) {
    child.stdout?.on('data', (chunk: Buffer) => {
      this.buffer += this.decoder.write(chunk)
      let end: number
      while ((end = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, end).trim()
        this.buffer = this.buffer.slice(end + 1)
        if (line.startsWith('{')) this.receive(line)
      }
    })
    child.on('close', () => this.fail(new Error('Codex app-server closed before the turn completed')))
  }

  private write(message: any) {
    if (this.child.stdin?.writable) this.child.stdin.write(`${JSON.stringify(message)}\n`)
  }

  // Callbacks, not promises: Codex may send an answer and the notifications that
  // follow it in one chunk, and each must be read in the state the last one left.
  private request(method: string, params: any, resolve: (result: any) => void, reject: (error: Error) => void) {
    const id = ++this.sequence
    this.pending.set(id, { resolve, reject })
    this.write({ id, method, params })
  }

  /** Ask in Studio, then answer Codex. A question nobody can answer is a no. */
  private question(id: number | string, request: AgentApprovalRequest, answer: (choice: AgentApprovalChoice) => any) {
    this.openQuestions += 1
    const reply = (choice: AgentApprovalChoice) => {
      this.openQuestions -= 1
      this.write({ id, result: answer(choice) })
      this.dispatchSteering()
    }
    void this.handlers.ask(request).then(reply, () => reply('deny'))
  }

  /**
   * A queued message goes into the running turn (`turn/steer`) once no tool runs and
   * no question is open, so it can never stand in for an answer to Studio's card.
   */
  private steer: SendSteering = (text, settle) => {
    if (this.ended || this.waiting || this.sent) return settle('rejected')
    const entry = { text, settle }
    this.waiting = entry
    this.dispatchSteering()
    return () => {
      if (this.waiting !== entry) return false
      this.waiting = undefined
      return true
    }
  }

  private dispatchSteering() {
    if (!this.waiting || this.ended || this.activeTools.size || this.openQuestions) return
    const { text, settle } = this.waiting
    this.waiting = undefined
    if (!this.child.stdin?.writable || this.child.stdin.writableEnded) return settle('rejected')
    const sent: NonNullable<CodexAppServerTurn['sent']> = { clientId: randomUUID(), accepted: false, recorded: false, settle }
    this.sent = sent
    this.request('turn/steer', {
      threadId: this.threadId, expectedTurnId: this.turnId, clientUserMessageId: sent.clientId,
      input: [{ type: 'text', text, text_elements: [] }],
    }, result => {
      if (result?.turnId !== this.turnId) return this.settleSteering(sent, 'unknown')
      sent.accepted = true
      if (sent.recorded) this.settleSteering(sent, 'injected')
    }, () => this.settleSteering(sent, this.ended ? 'unknown' : 'rejected'))
  }

  private settleSteering(sent: NonNullable<CodexAppServerTurn['sent']>, outcome: SteeringOutcome) {
    if (this.sent !== sent) return
    this.sent = undefined
    sent.settle(outcome)
  }

  private endSteering() {
    if (this.ended) return
    this.ended = true
    const waiting = this.waiting
    this.waiting = undefined
    waiting?.settle('rejected')
    if (this.sent) this.settleSteering(this.sent, 'unknown')
    this.releaseSteering?.()
    this.releaseSteering = undefined
  }

  private fail(error: Error) {
    this.endSteering()
    for (const pending of this.pending.values()) pending.reject(error)
    this.pending.clear()
    this.done?.reject(error)
    this.done = undefined
  }

  private receive(line: string) {
    let message: any
    try { message = JSON.parse(line) } catch { return }
    // A request from Codex (it is waiting on our answer).
    if (message.method && message.id !== undefined) {
      if (APPROVAL_METHODS.has(message.method)) {
        const { id, method, params } = message
        this.question(id, codexApprovalRequest(method, params, this.itemPaths.get(String(params?.itemId || '')) || []),
          choice => codexApprovalResponse(method, choice))
      } else if (message.method === 'mcpServer/elicitation/request' && isCodexToolApproval(message.params)) {
        // Codex asks before an MCP tool call (Studio's own tools included).
        const { id, params } = message
        this.question(id, codexToolApprovalRequest(params), codexToolApprovalResponse)
      } else if (message.method === 'mcpServer/elicitation/request') {
        // Other MCP questions (forms, links) have no place in Studio yet.
        this.write({ id: message.id, result: { action: 'decline' } })
      } else {
        this.write({ id: message.id, error: { code: -32601, message: 'Studio does not handle this request' } })
      }
      return
    }
    if (message.method) {
      const params = message.params || {}
      const item = params.item
      // Another thread's events (a sub-agent's) are not this chat's reply.
      if (this.threadId && params.threadId && params.threadId !== this.threadId) return
      if (item?.id && Array.isArray(item.changes)) {
        this.itemPaths.set(String(item.id), item.changes.map((change: any) => String(change?.path || '')).filter(Boolean))
      }
      if (message.method === 'turn/started' && !this.turnId) this.turnId = String(params.turn?.id || '')
      const thisTurn = !params.turnId || !this.turnId || params.turnId === this.turnId
      if (item?.id && thisTurn && TOOL_ITEMS.has(item.type)) {
        if (message.method === 'item/started') this.activeTools.add(String(item.id))
        if (message.method === 'item/completed') this.activeTools.delete(String(item.id))
      }
      // Codex accepted a steered message when it is on the thread, not when it answered the request.
      if (message.method === 'item/completed' && item?.type === 'userMessage' && this.sent && item.clientId === this.sent.clientId) {
        this.sent.recorded = true
        if (this.sent.accepted) this.settleSteering(this.sent, 'injected')
        return
      }
      const completed = message.method === 'turn/completed'
      if (completed && this.turnId && params.turn?.id && params.turn.id !== this.turnId) return
      if (completed) this.endSteering()
      this.handlers.notify(message.method, params)
      if (completed) {
        this.done?.resolve()
        this.done = undefined
      } else this.dispatchSteering()
      return
    }
    const pending = this.pending.get(message.id)
    if (!pending) return
    this.pending.delete(message.id)
    if (message.error) pending.reject(new Error(message.error.message || 'Codex app-server error'))
    else pending.resolve(message.result)
  }

  /** Run the turn; resolves when Codex reports it completed (whatever its status). */
  run(input: CodexAppServerTurnInput): Promise<void> {
    return new Promise((resolve, reject) => {
      this.done = { resolve, reject }
      const fail = (error: Error) => this.fail(error)
      const common = { cwd: input.cwd, approvalPolicy: APPROVAL_POLICY, sandbox: SANDBOX, ...(input.developerInstructions ? { developerInstructions: input.developerInstructions } : {}) }
      const start = () => this.request('turn/start', {
        threadId: this.threadId, approvalPolicy: APPROVAL_POLICY,
        input: [{ type: 'text', text: input.text }, ...(input.images || []).map(path => ({ type: 'localImage', path }))],
      }, started => {
        this.turnId ||= String(started?.turn?.id || '')
        if (this.turnId && !this.ended) this.releaseSteering = this.handlers.onSteering?.(this.steer)
      }, fail)
      this.request('initialize', { clientInfo: { name: 'hermes-studio', version: '1' } }, () => {
        this.write({ method: 'initialized' })
        this.request(input.threadId ? 'thread/resume' : 'thread/start', input.threadId ? { ...common, threadId: input.threadId } : common, opened => {
          this.threadId = String(opened?.thread?.id || input.threadId || '')
          if (!this.threadId) return fail(new Error('Codex app-server did not open a thread'))
          this.handlers.notify('thread/started', { threadId: this.threadId })
          start()
        }, fail)
      }, fail)
    })
  }
}
