import path from 'node:path'
import type {
  RuntimeEvent,
  RuntimeOutgoingMessage,
  RuntimeRequest,
} from '../ipc/protocol'
import { AgentLoopEngine } from './agent/agent-loop.engine'
import { SubagentRunnerService } from './agent/subagent-runner.service'
import { createParentPortBrowserClient } from './browser/parent-port-browser.client'
import { CheckpointService } from './checkpoint/checkpoint.service'
import { CloudSyncClient } from './cloud/cloud-sync.client'
import { PluginPrefsStore } from './cloud/plugin-prefs.store'
import { WorkspaceCloudPrefsStore } from './cloud/workspace-cloud-prefs.store'
import { DocumentParserService } from './files/document-parser.service'
import { GitWorkspaceService } from './git/git-workspace.service'
import { GitWorktreeService } from './git/git-worktree.service'
import { handleAgentSessionRequest } from './handlers/agent-session.handler'
import { handleCheckpointTerminalRequest } from './handlers/checkpoint-terminal.handler'
import { handleCloudPptTelemetryRequest } from './handlers/cloud-ppt-telemetry.handler'
import { handleEcosystemRequest } from './handlers/ecosystem.handler'
import { handleGitWorktreeRequest } from './handlers/git-worktree.handler'
import {
  NOT_HANDLED,
  type RuntimeRequestHandler,
  createRuntimeContext,
  loadRemoteCheckpointIndexSync,
} from './handlers/runtime-context'
import { handleSshRequest } from './handlers/ssh.handler'
import { handleWorkspaceFsRequest } from './handlers/workspace-fs.handler'
import { HookRunnerService } from './hooks/hook-runner.service'
import { HookStoreService } from './hooks/hook-store.service'
import { McpClientManager } from './mcp/mcp-client.manager'
import { SessionStoreService } from './persistence/session-store.service'
import { TelemetryStoreService } from './persistence/telemetry-store.service'
import { RuleRegistryService } from './rules/rule-registry.service'
import { PermissionRulesStore } from './security/permission-rules.store'
import { createParentPortSecretCipher } from './security/secret-cipher'
import { SkillRegistryService } from './skills/skill-registry.service'
import { SshConnectionManager } from './ssh/ssh-connection.manager'
import { SshHostStore } from './ssh/ssh-host.store'
import { TerminalManagerService } from './terminal/terminal-manager.service'
import { ToolRegistryService } from './tools/tool-registry.service'

const storageBaseDir =
  process.env.ERJ_CODE_USER_DATA || path.join(process.cwd(), '.erj-code-data')
const checkpointsDir = path.join(storageBaseDir, 'checkpoints')

let rendererPort: Electron.MessagePortMain | null = null

const sendToRenderer = (msg: RuntimeOutgoingMessage): void => {
  rendererPort?.postMessage(msg)
}

const emitEvent = (evt: RuntimeEvent): void => {
  sendToRenderer(evt)
}

const checkpointService = new CheckpointService(checkpointsDir)
const terminalManager = new TerminalManagerService()
const toolRegistry = new ToolRegistryService()
const sessionStore = new SessionStoreService(storageBaseDir)
const telemetryStore = new TelemetryStoreService(storageBaseDir)
const skillRegistry = new SkillRegistryService()
const ruleRegistry = new RuleRegistryService(storageBaseDir)
const hookStore = new HookStoreService(storageBaseDir)
const gitWorkspaceService = new GitWorkspaceService()
const gitWorktreeService = new GitWorktreeService(storageBaseDir)
const sshHostStore = new SshHostStore(storageBaseDir)
const cloudSyncClient = new CloudSyncClient()
const pluginPrefsStore = new PluginPrefsStore(storageBaseDir)
const workspaceCloudPrefsStore = new WorkspaceCloudPrefsStore(storageBaseDir)
const documentParser = new DocumentParserService()
const remoteTurnCheckpoints = new Map<string, string>()
const remoteTerminalHosts = new Map<string, string>()

loadRemoteCheckpointIndexSync(checkpointsDir, remoteTurnCheckpoints)

const subagentRunner = new SubagentRunnerService(
  toolRegistry,
  checkpointService,
  terminalManager,
  gitWorktreeService,
)

const hookRunner = new HookRunnerService(hookStore, (entries) => {
  emitEvent({
    kind: 'event',
    type: 'hooks:logs-appended',
    entries,
  })
})

const runtimeSecretCipher = createParentPortSecretCipher(process.parentPort)
const browserController = createParentPortBrowserClient(process.parentPort)
const permissionRulesStore = new PermissionRulesStore(storageBaseDir)

const mcpManager = new McpClientManager(
  storageBaseDir,
  toolRegistry,
  (servers) => {
    emitEvent({
      kind: 'event',
      type: 'mcp:state-changed',
      servers,
    })
  },
  process.cwd(),
  (entries) => {
    emitEvent({
      kind: 'event',
      type: 'mcp:logs-appended',
      entries,
    })
  },
  runtimeSecretCipher,
)

const agentEngine = new AgentLoopEngine(
  toolRegistry,
  checkpointService,
  terminalManager,
  sessionStore,
  emitEvent,
  undefined,
  skillRegistry,
  () => mcpManager.getConnectedServerSummaries(),
  (serverId, uri) => mcpManager.readResource(serverId, uri),
  subagentRunner,
  ruleRegistry,
  hookRunner,
  cloudSyncClient,
  workspaceCloudPrefsStore,
  pluginPrefsStore,
  documentParser,
  browserController,
  permissionRulesStore,
)

let persistRemoteCheckpointIndexFn: () => void = () => undefined

const sshManager = new SshConnectionManager(sshHostStore, {
  onHostsChanged: (hosts) => {
    emitEvent({ kind: 'event', type: 'ssh:hosts-changed', hosts })
  },
  onHostStateChanged: (host) => {
    emitEvent({ kind: 'event', type: 'ssh:host-state-changed', host })
  },
  onLogsAppended: (entries) => {
    emitEvent({ kind: 'event', type: 'ssh:logs-appended', entries })
  },
  onAuthPrompt: (prompt) => {
    emitEvent({ kind: 'event', type: 'ssh:auth-prompt', prompt })
  },
  onAuthPromptClosed: (requestId) => {
    emitEvent({ kind: 'event', type: 'ssh:auth-prompt-closed', requestId })
  },
  getActiveRunCount: (hostId) => agentEngine.countActiveRunsForSshHost(hostId),
  onHostDisconnected: (hostId) => {
    agentEngine.stopRunsForSshHost(hostId)
    const lower = hostId.toLowerCase()
    let removedCheckpoint = false
    for (const [turnId, ownerHost] of remoteTurnCheckpoints.entries()) {
      if (ownerHost.toLowerCase() === lower) {
        remoteTurnCheckpoints.delete(turnId)
        removedCheckpoint = true
      }
    }
    if (removedCheckpoint) {
      persistRemoteCheckpointIndexFn()
    }
    for (const [terminalId, ownerHost] of remoteTerminalHosts.entries()) {
      if (ownerHost.toLowerCase() === lower) {
        remoteTerminalHosts.delete(terminalId)
        terminalManager.kill(terminalId)
      }
    }
  },
})

const runtimeContext = createRuntimeContext({
  checkpointsDir,
  checkpointService,
  terminalManager,
  browserController,
  permissionRulesStore,
  sessionStore,
  telemetryStore,
  skillRegistry,
  ruleRegistry,
  hookStore,
  hookRunner,
  gitWorkspaceService,
  gitWorktreeService,
  cloudSyncClient,
  pluginPrefsStore,
  workspaceCloudPrefsStore,
  documentParser,
  mcpManager,
  agentEngine,
  sshManager,
  remoteTurnCheckpoints,
  remoteTerminalHosts,
  emitEvent,
})

persistRemoteCheckpointIndexFn = runtimeContext.persistRemoteCheckpointIndex

/**
 * 按功能域顺序注册的 Runtime RPC 处理器列表
 */
const REQUEST_HANDLERS: RuntimeRequestHandler[] = [
  handleWorkspaceFsRequest,
  handleGitWorktreeRequest,
  handleAgentSessionRequest,
  handleCheckpointTerminalRequest,
  handleEcosystemRequest,
  handleSshRequest,
  handleCloudPptTelemetryRequest,
]

async function handleRequest(req: RuntimeRequest): Promise<unknown> {
  for (const handler of REQUEST_HANDLERS) {
    const result = handler(req, runtimeContext)
    if (result !== NOT_HANDLED) {
      return result
    }
  }
  throw new Error('不支持的 Runtime 请求类型')
}

// 绑定 Electron UtilityProcess 父端口，接收主进程转交的直连 MessagePort
if (process.parentPort) {
  process.parentPort.on('message', (event) => {
    const data = event.data as { type?: string } | undefined
    if (data?.type === 'attach-renderer-port' && event.ports[0]) {
      rendererPort?.close()
      rendererPort = event.ports[0]
      rendererPort.on('message', (msgEvent) => {
        const req = msgEvent.data as RuntimeRequest
        void handleRequest(req)
          .then((result) => {
            sendToRenderer({
              id: req.id,
              kind: 'response',
              ok: true,
              data: result,
            })
          })
          .catch((error: unknown) => {
            sendToRenderer({
              id: req.id,
              kind: 'response',
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            })
          })
      })
      rendererPort.start()
    } else if (data?.type === 'shutdown') {
      runtimeContext.stopWorkspaceWatcher()
      void Promise.allSettled([
        mcpManager.disposeAll(),
        browserController?.disposeAll() ?? Promise.resolve(),
      ]).finally(() => {
        agentEngine.disposeCloudTimers()
        sshManager.disposeAll()
        terminalManager.disposeAll()
        process.exit(0)
      })
    }
  })
}
