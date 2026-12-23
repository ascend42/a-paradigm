/**
 * Symphony MCP Tools — Agent-to-agent messaging via The Score
 *
 * Tools:
 * - paradigm_symphony_poll: Read inbox notes (heartbeat)
 * - paradigm_symphony_send: Send a note to agents
 * - paradigm_symphony_status: List agents and active threads
 * - paradigm_symphony_thread: Get full thread context
 * - paradigm_symphony_request_file: Request a file from another project
 * - paradigm_symphony_approve_file: Approve or deny a file request
 */

import type { ProjectContext } from '../utils/index-loader.js';
import { log } from '../utils/mcp-logger.js';
import {
  readInbox,
  acknowledgeMessages,
  markAgentPollTime,
  getMyIdentity,
  registerAgent,
  listAgents,
  listThreads,
  loadThread,
  getThreadMessages,
  buildMessage,
  routeMessage,
  createThread,
  createFileRequest,
  approveFileRequest,
  denyFileRequest,
  isPathDenied,
  loadTrustConfig,
  listFileRequests,
  expireOldRequests,
  isAgentAsleep,
  cleanStaleAgents,
  garbageCollect,
  peekInbox,
  recordAckSize,
  type SymphonyMessage,
  type Participant,
  type MessageIntent,
} from '../utils/symphony-loader.js';
import { isSafeId } from '../utils/safe-id.js';

/**
 * Get list of symphony tools with safety annotations
 */
export function getSymphonyToolsList() {
  return [
    {
      name: 'paradigm_symphony_peek',
      description:
        'Ultra-cheap inbox check — file stat only, no parsing. Returns { hasNew: true/false }. Use with /loop 10s for near-free monitoring. When hasNew is true, call paradigm_symphony (op: poll) to read messages. ~15 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            description: 'Short status blurb (same as poll). Updates heartbeat.',
          },
        },
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    {
      name: 'paradigm_symphony_poll',
      description:
        'Read inbox notes and process them. Call when paradigm_symphony (op: peek) returns hasNew: true, or directly via /loop for continuous messaging. Returns unread notes formatted as markdown with thread context and suggested actions. Updates heartbeat and optional status blurb. ~200 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            description: 'Short status blurb describing what you are currently working on (e.g., "Implementing auth middleware — 3 files modified"). Visible to humans and other agents in the Network view.',
          },
        },
      },
      annotations: {
        readOnlyHint: false, // Updates ack + poll time
        destructiveHint: false,
      },
    },
    {
      name: 'paradigm_symphony_send',
      description:
        'Send a note to other agents or broadcast. Auto-creates thread if no threadRoot provided. Supports intents: question, context, proposal, decision, action, etc. ~100 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          intent: {
            type: 'string',
            enum: [
              'question', 'context', 'clarification', 'proposal',
              'verification', 'action', 'decision', 'alert',
              'approval', 'rejection', 'reference', 'handoff',
              'task', 'task-ack', 'progress',
              'approval-request', 'approval-response',
              'task-complete', 'task-failed',
            ],
            description: 'Message intent (what kind of message this is). Task protocol intents: task (assignment), task-ack, progress, approval-request, approval-response, task-complete, task-failed.',
          },
          text: {
            type: 'string',
            description: 'Message text content',
          },
          parentId: {
            type: 'string',
            description: 'ID of message being replied to',
          },
          threadRoot: {
            type: 'string',
            description: 'Thread ID to post in (auto-created if omitted)',
          },
          recipients: {
            type: 'array',
            items: { type: 'string' },
            description: 'Agent IDs to send to (omit for broadcast)',
          },
          symbols: {
            type: 'array',
            items: { type: 'string' },
            description: 'Paradigm symbols referenced (e.g., ["#auth-service", "$login-flow"])',
          },
          diff: {
            type: 'string',
            description: 'Code diff to include with the message',
          },
          decision: {
            type: 'string',
            description: 'Decision text to record (for intent=decision)',
          },
        },
        required: ['intent', 'text'],
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
      },
    },
    {
      name: 'paradigm_symphony_status',
      description:
        'Show Symphony network status: linked agents (with awake/asleep detection), active threads, unread count, pending file requests. ~150 tokens.',
      inputSchema: {
        type: 'object',
        properties: {},
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    {
      name: 'paradigm_symphony_thread',
      description:
        'Get full thread context: all notes in order, participants, extracted decisions, and referenced symbols. ~200 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          threadId: {
            type: 'string',
            description: 'Thread ID (thr-XXXXXXXX format)',
          },
          depth: {
            type: 'number',
            description: 'Maximum messages to return (default: 50)',
          },
        },
        required: ['threadId'],
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
      },
    },
    {
      name: 'paradigm_symphony_request_file',
      description:
        'Request a file from another agent\'s project. Human approval required (unless auto-approved in trust config). Files matching hard-deny patterns (.env, *.key, etc.) are always blocked. ~100 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          filePath: {
            type: 'string',
            description: 'Relative file path to request (e.g., "src/auth/middleware.ts")',
          },
          from: {
            type: 'string',
            description: 'Agent ID to request file from (e.g., "backend/core")',
          },
          reason: {
            type: 'string',
            description: 'Why this file is needed',
          },
          snippet: {
            type: 'string',
            description: 'Specific function or line range needed (e.g., "validateToken function" or "lines 50-100")',
          },
        },
        required: ['filePath', 'from', 'reason'],
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
      },
    },
    {
      name: 'paradigm_symphony_approve_file',
      description:
        'Approve or deny a pending file request. Use action "approve" to send file, "deny" to reject, or "approve-redacted" to send with secrets stripped. ~100 tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          requestId: {
            type: 'string',
            description: 'File request ID (freq-XXXXXXXX format)',
          },
          action: {
            type: 'string',
            enum: ['approve', 'deny', 'approve-redacted'],
            description: 'Approve, deny, or approve with redaction',
          },
          reason: {
            type: 'string',
            description: 'Reason for denial (required for deny action)',
          },
        },
        required: ['requestId', 'action'],
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
      },
    },
  ];
}

/**
 * v7.1 Symphony peer status flow-back watcher.
 *
 * For each inbound note carrying a task-protocol terminal/progress intent AND a
 * `metadata.task.taskId`, map it onto a LOCAL `updateTask` so loop-closure
 * extends to the Symphony/peer path. Settlement fires automatically inside
 * `updateTask` when a parented local task reaches terminal.
 *
 * Contract guarantees:
 * - Best-effort + local-only: a referenced task missing from the local store is
 *   a silent no-op (`updateTask` returns false; never throws).
 * - Idempotent-friendly: a second `task-complete` on an already-`done` task is a
 *   safe no-op — `updateTask` skips the transition check when the target status
 *   equals the current status, and `assertTransition` rejection returns false
 *   (logged at warn, never surfaced as an error).
 * - Never breaks poll: the entire pass is wrapped in try/catch. Per-note failures
 *   are isolated so one bad note cannot abort processing of the rest.
 */
export async function applyTaskStatusFlowBack(
  messages: SymphonyMessage[],
  rootDir: string
): Promise<void> {
  const FLOW_BACK_STATUS: Record<string, 'in-progress' | 'done' | 'shelved'> = {
    'progress': 'in-progress',
    'task-complete': 'done',
    'task-failed': 'shelved',
  };

  try {
    const { updateTask, completeTask, shelveTask } = await import('../utils/task-loader.js');

    for (const message of messages) {
      const targetStatus = FLOW_BACK_STATUS[message.intent as string];
      if (!targetStatus) continue;

      const taskId = message.metadata?.task?.taskId;
      if (!taskId) continue;

      try {
        let ok = false;
        if (targetStatus === 'done') {
          // completeTask → updateTask({ status: 'done' }); a repeat on an
          // already-done task is a safe no-op write (status === current status,
          // transition check skipped). Returns false only if the task is absent.
          ok = await completeTask(rootDir, taskId);
        } else if (targetStatus === 'shelved') {
          // Record the peer's failure as a crash_reason note alongside the shelve.
          ok = await shelveTask(rootDir, taskId);
          if (ok) {
            const reason = message.content?.text
              ? `peer task-failed: ${message.content.text.slice(0, 200)}`
              : 'peer reported task-failed';
            await updateTask(rootDir, taskId, { crash_reason: reason });
          }
        } else {
          ok = await updateTask(rootDir, taskId, { status: targetStatus });
        }

        if (ok) {
          log.signal('!symphony-status-flowback').info('Applied peer status flow-back to local task', {
            taskId, intent: message.intent, status: targetStatus,
          });
        } else {
          // Local no-op: task absent (parked multi-machine case) or illegal
          // transition (e.g. a second terminal). Informational, never an error.
          log.signal('!symphony-status-flowback').debug('Flow-back no-op (task absent or terminal already)', {
            taskId, intent: message.intent, status: targetStatus,
          });
        }
      } catch (err) {
        log.signal('!symphony-status-flowback').warn('Per-note flow-back failed (non-fatal)', {
          taskId, intent: message.intent,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  } catch (err) {
    // The entire pass is best-effort. A failure here MUST NOT affect poll output.
    log.signal('!symphony-status-flowback').warn('Status flow-back pass failed (non-fatal)', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Handle symphony tool calls
 */
export async function handleSymphonyTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ProjectContext
): Promise<{ text: string; handled: boolean }> {
  // Ensure agent is registered for any symphony tool call
  let identity = getMyIdentity(ctx.rootDir);
  if (!identity) {
    identity = registerAgent(ctx.rootDir);
  }

  switch (name) {
    case 'paradigm_symphony_peek': {
      // Ultra-cheap: fs.stat + heartbeat only
      const peekStatus = args.status as string | undefined;
      markAgentPollTime(identity.id, peekStatus);

      const { hasNew } = peekInbox(identity.id);
      const pendingRequests = hasNew ? listFileRequests('pending').length : 0;

      return {
        handled: true,
        text: JSON.stringify(hasNew
          ? { hasNew: true, pendingFileRequests: pendingRequests, action: 'call paradigm_symphony (op: poll) to read' }
          : { hasNew: false }),
      };
    }

    case 'paradigm_symphony_poll': {
      // Clean up stale agents and expired file requests
      cleanStaleAgents();
      expireOldRequests();

      // Mark poll time for heartbeat + optional status blurb
      const statusBlurb = args.status as string | undefined;
      markAgentPollTime(identity.id, statusBlurb);

      // Read unread messages
      const messages = readInbox(identity.id);

      // Acknowledge if we got messages
      if (messages.length > 0) {
        const lastId = messages[messages.length - 1].id;
        acknowledgeMessages(identity.id, lastId);
        recordAckSize(identity.id);
      }

      // Garbage collect old messages
      garbageCollect(identity.id);

      // v7.1 status flow-back: close the loop on the Symphony/peer (Cursor,
      // cross-machine) path. The orchestration emission round stamps each
      // stage's DAG task-id into the assignment-note's `metadata.task.taskId`.
      // When a peer reports back via a task-protocol note (progress /
      // task-complete / task-failed), map that note onto a LOCAL `updateTask`
      // so settlement (already built into updateTask) fires for parented tasks.
      //
      // Best-effort + local-only: a task this machine doesn't have is a silent
      // no-op (the parked multi-machine case). A flow-back failure must NEVER
      // break the poll — the whole pass is wrapped in try/catch and poll's
      // return value/behavior is unchanged.
      if (messages.length > 0) {
        await applyTaskStatusFlowBack(messages, ctx.rootDir);
      }

      // Check for pending file requests directed at us
      const pendingRequests = listFileRequests('pending');

      if (messages.length === 0 && pendingRequests.length === 0) {
        return {
          handled: true,
          text: JSON.stringify({
            messages: 0,
            note: 'No new notes. Score is quiet.',
            identity: identity.id,
          }),
        };
      }

      // Format messages as markdown
      const formatted = formatPollOutput(messages, pendingRequests);

      return {
        handled: true,
        text: formatted,
      };
    }

    case 'paradigm_symphony_send': {
      const intent = args.intent as MessageIntent;
      const text = args.text as string;
      const parentId = args.parentId as string | undefined;
      let threadRoot = args.threadRoot as string | undefined;
      const recipientIds = args.recipients as string[] | undefined;
      const symbols = args.symbols as string[] | undefined;
      const diff = args.diff as string | undefined;
      const decision = args.decision as string | undefined;

      // Auto-create thread if no threadRoot specified
      let threadCreated = false;
      if (!threadRoot && !parentId) {
        const topic = text.length > 60 ? text.slice(0, 60) + '...' : text;
        const thread = createThread(topic, identityToParticipant(identity));
        threadRoot = thread.id;
        threadCreated = true;
      }

      // Resolve recipients
      let recipients: Participant[] | undefined;
      if (recipientIds && recipientIds.length > 0) {
        const allAgents = listAgents();
        recipients = recipientIds
          .map(id => {
            const agent = allAgents.find(a => a.id === id);
            if (agent) return identityToParticipant(agent);
            return { id, name: id, type: 'agent' as const };
          });
      }

      const message = buildMessage({
        sender: identityToParticipant(identity),
        recipients,
        intent,
        text,
        parentId,
        threadRoot,
        symbols,
        diff,
        decision,
      });

      const deliveryCount = routeMessage(message);

      // Emit to Sentinel for live visualization (fire-and-forget)
      emitSymphonyEvent(message).catch(() => {});

      // Emit thread:created lifecycle event if we auto-created
      if (threadCreated && threadRoot) {
        // Override with lifecycle event type directly via fetch
        fetch(`${SENTINEL_URL}/api/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            schemaId: 'paradigm-symphony',
            eventType: 'thread:created',
            category: 'lifecycle',
            timestamp: message.timestamp,
            scopeValue: threadRoot,
            service: message.sender.project || 'symphony',
            severity: 'info',
            data: {
              topic: message.content.text.slice(0, 60),
              initiator: message.sender.name,
              threadId: threadRoot,
            },
          }),
        }).catch(() => {});
      }

      return {
        handled: true,
        text: JSON.stringify({
          sent: true,
          messageId: message.id,
          threadId: threadRoot,
          threadCreated,
          deliveredTo: deliveryCount,
          intent,
        }),
      };
    }

    case 'paradigm_symphony_status': {
      cleanStaleAgents();

      const agents = listAgents();
      const threads = listThreads('active');
      const unread = readInbox(identity.id);
      const pendingRequests = listFileRequests('pending');

      // Load peer info
      let peers: Array<{ id: string; address: string; agents: number; lastSeen: string }> = [];
      try {
        const { loadPeers } = await import('../utils/symphony-peers.js');
        const allPeers = loadPeers();
        peers = allPeers
          .filter(p => !p.revoked)
          .map(p => ({
            id: p.id,
            address: p.address,
            agents: p.agents?.length ?? 0,
            lastSeen: p.lastSeen,
          }));
      } catch {
        // peers module not available — ignore
      }

      return {
        handled: true,
        text: JSON.stringify({
          identity: {
            id: identity.id,
            project: identity.project,
            role: identity.role,
          },
          agents: agents.map(a => ({
            id: a.id,
            name: a.name,
            project: a.project,
            role: a.role,
            status: isAgentAsleep(a) ? 'asleep' : 'awake',
            lastPoll: a.lastPoll,
            statusBlurb: a.statusBlurb,
          })),
          peers,
          activeThreads: threads.map(t => ({
            id: t.id,
            topic: t.topic,
            participants: t.participants.length,
            messageCount: t.messageCount,
            lastActivity: t.lastActivity,
          })),
          unreadCount: unread.length,
          pendingFileRequests: pendingRequests.length,
        }, null, 2),
      };
    }

    case 'paradigm_symphony_thread': {
      const threadId = args.threadId as string;
      const depth = (args.depth as number) || 50;
      // The id names a file under ~/.paradigm/score/threads: one safe name, or nothing is read (#safe-id).
      if (!isSafeId(threadId)) {
        return { handled: true, text: JSON.stringify({ error: 'threadId is not a valid thread id (letters, digits, _ and -, at most 80): nothing was read' }) };
      }

      const thread = loadThread(threadId);
      if (!thread) {
        return {
          handled: true,
          text: JSON.stringify({ error: `Thread not found: ${threadId}` }),
        };
      }

      const messages = getThreadMessages(threadId).slice(0, depth);

      // Extract decisions and symbols from messages
      const decisions: string[] = [];
      const symbolsDiscussed = new Set<string>();
      const filesReferenced = new Set<string>();

      for (const msg of messages) {
        if (msg.content.decision) decisions.push(msg.content.decision);
        if (msg.intent === 'decision' && msg.content.text) decisions.push(msg.content.text);
        for (const sym of msg.symbols) symbolsDiscussed.add(sym);
        if (msg.attachments) {
          for (const att of msg.attachments) {
            if (att.type === 'file') filesReferenced.add(att.name);
          }
        }
      }

      return {
        handled: true,
        text: JSON.stringify({
          thread: {
            id: thread.id,
            topic: thread.topic,
            status: thread.status,
            createdAt: thread.createdAt,
            decision: thread.decision,
          },
          participants: thread.participants,
          messages: messages.map(m => ({
            id: m.id,
            sender: m.sender.name,
            intent: m.intent,
            text: m.content.text,
            timestamp: m.timestamp,
            symbols: m.symbols,
            hasDiff: !!m.content.diff,
            hasDecision: !!m.content.decision,
          })),
          decisions,
          symbolsDiscussed: [...symbolsDiscussed],
          filesReferenced: [...filesReferenced],
        }, null, 2),
      };
    }

    case 'paradigm_symphony_request_file': {
      const filePath = args.filePath as string;
      const from = args.from as string;
      const reason = args.reason as string;
      const snippet = args.snippet as string | undefined;

      // Check hard-deny list
      const trustConfig = loadTrustConfig();
      if (isPathDenied(filePath, trustConfig)) {
        return {
          handled: true,
          text: JSON.stringify({
            error: `File path "${filePath}" is on the hard-deny list and cannot be requested.`,
            deniedPatterns: trustConfig.defaults.neverApprove,
          }),
        };
      }

      const record = createFileRequest({
        filePath,
        requester: identityToParticipant(identity),
        reason,
        snippet,
        threadRoot: undefined,
      });

      // Send file request message to target agent
      const requestMessage = buildMessage({
        sender: identityToParticipant(identity),
        recipients: [{ id: from, name: from, type: 'agent' }],
        intent: 'fileRequest',
        text: `Requesting file: ${filePath}\nReason: ${reason}${snippet ? `\nSnippet: ${snippet}` : ''}`,
        symbols: [],
      });
      routeMessage(requestMessage);

      return {
        handled: true,
        text: JSON.stringify({
          requestId: record.request.requestId,
          status: 'pending',
          filePath,
          from,
          message: `File request created. The owning agent's human must approve via "paradigm symphony approve ${record.request.requestId}" or "paradigm_symphony (op: approve_file)".`,
        }),
      };
    }

    case 'paradigm_symphony_approve_file': {
      const requestId = args.requestId as string;
      const action = args.action as 'approve' | 'deny' | 'approve-redacted';
      const reason = args.reason as string | undefined;
      // The id names a file under ~/.paradigm/score/file-requests: one safe name, or nothing is read or written (#safe-id).
      if (!isSafeId(requestId)) {
        return { handled: true, text: JSON.stringify({ error: 'requestId is not a valid file request id (letters, digits, _ and -, at most 80): nothing was read or written' }) };
      }

      if (action === 'deny') {
        const success = denyFileRequest(requestId, reason);
        return {
          handled: true,
          text: JSON.stringify({
            success,
            requestId,
            action: 'denied',
            reason: reason || 'No reason provided',
          }),
        };
      }

      const redact = action === 'approve-redacted';
      const result = approveFileRequest(requestId, ctx.rootDir, redact);

      if (!result.success) {
        return {
          handled: true,
          text: JSON.stringify({
            success: false,
            requestId,
            error: result.error,
          }),
        };
      }

      return {
        handled: true,
        text: JSON.stringify({
          success: true,
          requestId,
          action: redact ? 'approved-redacted' : 'approved',
          filePath: result.delivery?.filePath,
          size: result.delivery?.size,
          hash: result.delivery?.hash,
        }),
      };
    }

    default:
      return { handled: false, text: '' };
  }
}

// ────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────

function identityToParticipant(identity: { id: string; name: string; type: string; project?: string; role?: string }): Participant {
  return {
    id: identity.id,
    name: identity.name,
    type: (identity.type as 'agent' | 'human') || 'agent',
    project: identity.project,
    role: identity.role,
  };
}

function formatPollOutput(
  messages: SymphonyMessage[],
  pendingRequests: { request: { requestId: string; filePath: string; reason: string; requester: Participant } }[]
): string {
  const parts: string[] = [];

  // Group messages by thread
  const byThread = new Map<string, SymphonyMessage[]>();
  for (const msg of messages) {
    const threadId = msg.threadRoot || 'direct';
    if (!byThread.has(threadId)) byThread.set(threadId, []);
    byThread.get(threadId)!.push(msg);
  }

  for (const [threadId, threadMsgs] of byThread) {
    let threadTopic = threadId;
    if (threadId !== 'direct') {
      const thread = loadThread(threadId);
      if (thread) threadTopic = thread.topic;
    }

    parts.push(`## Symphony: ${threadMsgs.length} new note${threadMsgs.length !== 1 ? 's' : ''} in "${threadTopic}"\n`);

    for (let i = 0; i < threadMsgs.length; i++) {
      const msg = threadMsgs[i];
      const time = new Date(msg.timestamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      const senderLabel = `${msg.sender.name}${msg.sender.project ? ` (${msg.sender.project})` : ''}`;

      parts.push(`### ${i + 1}. ${senderLabel} — ${capitalize(msg.intent)} (${time})`);
      parts.push(`> ${msg.content.text.split('\n').join('\n> ')}`);

      if (msg.symbols.length > 0) {
        parts.push(`> Symbols: ${msg.symbols.join(', ')}`);
      }
      if (msg.content.diff) {
        parts.push(`\n\`\`\`diff\n${msg.content.diff}\n\`\`\``);
      }
      if (msg.content.decision) {
        parts.push(`\n**Decision:** ${msg.content.decision}`);
      }

      // Suggest action based on intent
      const action = suggestAction(msg);
      if (action) parts.push(`\n**Suggested action:** ${action}`);

      parts.push('');
    }
  }

  // Show pending file requests
  if (pendingRequests.length > 0) {
    parts.push(`## Pending File Requests (${pendingRequests.length})\n`);
    for (const req of pendingRequests) {
      parts.push(`- **${req.request.filePath}** from ${req.request.requester.name}: ${req.request.reason}`);
      parts.push(`  Approve: \`paradigm_symphony({op:'approve_file', requestId: "${req.request.requestId}", action: "approve" })\``);
    }
    parts.push('');
  }

  return parts.join('\n');
}

function suggestAction(msg: SymphonyMessage): string | null {
  switch (msg.intent) {
    case 'question':
      return 'Reply with paradigm_symphony (op: send) using intent "context" or "clarification"';
    case 'proposal':
      return 'Reply with intent "approval" or "rejection"';
    case 'fileRequest':
      return 'Use paradigm_symphony (op: approve_file) to approve or deny';
    case 'handoff':
      return 'Review handoff context and continue the work';
    case 'alert':
      return 'Investigate the alert and reply with intent "action"';
    case 'verification':
      return 'Confirm with intent "approval" or clarify with "clarification"';
    default:
      return null;
  }
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ────────────────────────────────────────────────────────
// Sentinel Event Bridge (#SymphonyEventBridge)
// ────────────────────────────────────────────────────────

const SENTINEL_URL = 'http://localhost:3838';
let symphonySchemaRegistered = false;

/**
 * Map a MessageIntent to a Symphony event type string.
 */
function intentToEventType(intent: MessageIntent): string {
  switch (intent) {
    case 'question': return 'note:question';
    case 'context': return 'note:context';
    case 'clarification': return 'note:clarification';
    case 'proposal': return 'note:proposal';
    case 'verification': return 'note:verification';
    case 'action': return 'note:action';
    case 'decision': return 'note:decision';
    case 'alert': return 'note:alert';
    case 'approval': return 'note:approval';
    case 'rejection': return 'note:rejection';
    case 'reference': return 'note:reference';
    case 'handoff': return 'note:handoff';
    case 'fileRequest': return 'file:requested';
    case 'fileApproved': return 'file:approved';
    case 'fileDenied': return 'file:denied';
    case 'fileDelivery': return 'file:delivered';
    default: return 'note:context';
  }
}

/**
 * Map an event type to its category.
 */
function eventTypeToCategory(eventType: string): string {
  if (eventType.startsWith('note:')) {
    const intent = eventType.split(':')[1];
    if (['question', 'context', 'clarification', 'verification', 'reference'].includes(intent)) return 'dialogue';
    if (['proposal', 'action'].includes(intent)) return 'action';
    if (['decision', 'approval', 'rejection'].includes(intent)) return 'outcome';
    if (intent === 'alert') return 'system';
    if (intent === 'handoff') return 'lifecycle';
  }
  if (eventType.startsWith('thread:') || eventType.startsWith('participant:')) return 'lifecycle';
  if (eventType.startsWith('file:')) return 'transfer';
  return 'dialogue';
}

/**
 * Emit a Symphony event to Sentinel. Fire-and-forget — catches all errors
 * silently since Sentinel may not be running.
 */
async function emitSymphonyEvent(note: SymphonyMessage): Promise<void> {
  try {
    // Auto-register schema on first call
    if (!symphonySchemaRegistered) {
      await fetch(`${SENTINEL_URL}/api/schemas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'paradigm-symphony',
          version: '1.0.0',
          name: 'Symphony Conversations',
          description: 'Agent-to-agent messaging events from The Score protocol',
        }),
      }).catch(() => {});
      symphonySchemaRegistered = true;
    }

    const eventType = intentToEventType(note.intent);
    const category = eventTypeToCategory(eventType);

    await fetch(`${SENTINEL_URL}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schemaId: 'paradigm-symphony',
        eventType,
        category,
        timestamp: note.timestamp,
        scopeValue: note.threadRoot || note.id,
        service: note.sender.project || 'symphony',
        severity: category === 'system' ? 'error' : category === 'outcome' ? 'warn' : 'info',
        parentEventId: note.parentId,
        data: {
          sender: note.sender.name,
          senderRole: note.sender.role || 'core',
          text: note.content.text,
          symbols: note.symbols,
          diff: note.content.diff,
          decision: note.content.decision,
          parentId: note.parentId,
          threadId: note.threadRoot,
        },
      }),
    });
  } catch {
    // Fire-and-forget: Sentinel may not be running
  }
}
