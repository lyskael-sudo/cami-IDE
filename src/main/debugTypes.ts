import type {
  DebugBreakpointFile,
  DebugBreakpointInput,
  DebugConfiguration,
  DebugConfigurationList,
  DebugEvaluateResult,
  DebugEvent,
  DebugScope,
  DebugSessionState,
  DebugStackFrame,
  DebugVariable,
  DebugVerifiedBreakpoint
} from '../preload'

interface NormalizedBreakpoint {
  line: number
  column: number
}

interface NormalizedBreakpointFile {
  path: string
  breakpoints: NormalizedBreakpoint[]
}

interface DebugSessionCallbacks {
  onStopped: (reason: string, description: string | null, threadId: number | null) => void
  onContinued: () => void
  onConsole: (category: 'stdout' | 'stderr' | 'console' | 'system', text: string) => void
  onTerminated: (exitCode: number | null) => void
  onBreakpoints: (breakpoints: DebugVerifiedBreakpoint[]) => void
}

interface DebugSession {
  readonly name: string
  start(breakpoints: NormalizedBreakpointFile[]): Promise<DebugVerifiedBreakpoint[]>
  stop(): Promise<void>
  continue(): Promise<void>
  pause(): Promise<void>
  next(): Promise<void>
  stepIn(): Promise<void>
  stepOut(): Promise<void>
  setBreakpoints(
    filePath: string,
    breakpoints: NormalizedBreakpoint[]
  ): Promise<DebugVerifiedBreakpoint[]>
  stackTrace(): Promise<DebugStackFrame[]>
  scopes(frameId: number): Promise<DebugScope[]>
  variables(reference: number): Promise<DebugVariable[]>
  evaluate(expression: string, frameId: number | null): Promise<DebugEvaluateResult>
}

interface RawLaunchConfiguration {
  name?: unknown
  type?: unknown
  request?: unknown
  program?: unknown
  args?: unknown
  cwd?: unknown
  env?: unknown
  runtime?: unknown
  runtimeExecutable?: unknown
  runtimeArgs?: unknown
  stopOnEntry?: unknown
  pauseOnExceptions?: unknown
  adapterCommand?: unknown
  adapterArgs?: unknown
  adapterEnv?: unknown
}

interface LaunchFile {
  configurations?: unknown
}

interface CdpRemoteObject {
  type?: string
  subtype?: string
  value?: unknown
  unserializableValue?: string
  description?: string
  objectId?: string
  preview?: {
    description?: string
    overflow?: boolean
    properties?: Array<{
      name?: string
      type?: string
      value?: string
      subtype?: string
    }>
  }
}

interface CdpPropertyDescriptor {
  name?: string
  value?: CdpRemoteObject
  get?: CdpRemoteObject
  set?: CdpRemoteObject
  symbol?: unknown
}

interface CdpCallFrame {
  callFrameId: string
  functionName: string
  url: string
  location: {
    scriptId: string
    lineNumber: number
    columnNumber: number
  }
  scopeChain: Array<{
    type: string
    name?: string
    object: CdpRemoteObject
  }>
}

interface CdpPausedPayload {
  callFrames?: CdpCallFrame[]
  reason?: string
  data?: {
    description?: string
    value?: unknown
    type?: string
  }
  hitBreakpoints?: string[]
}

interface DapStackFrame {
  id?: number
  name?: string
  source?: {
    path?: string
    name?: string
  }
  line?: number
  column?: number
}

interface DapBreakpoint {
  verified?: boolean
  line?: number
  column?: number
  message?: string
  source?: {
    path?: string
  }
}

interface DapMessage {
  seq?: number
  type?: string
  request_seq?: number
  success?: boolean
  command?: string
  message?: string
  body?: unknown
  event?: string
}

export type {
  NormalizedBreakpoint,
  NormalizedBreakpointFile,
  DebugSessionCallbacks,
  DebugSession,
  RawLaunchConfiguration,
  LaunchFile,
  CdpRemoteObject,
  CdpPropertyDescriptor,
  CdpCallFrame,
  CdpPausedPayload,
  DapStackFrame,
  DapBreakpoint,
  DapMessage
}

export type {
  DebugBreakpointFile,
  DebugBreakpointInput,
  DebugConfiguration,
  DebugConfigurationList,
  DebugEvaluateResult,
  DebugEvent,
  DebugScope,
  DebugSessionState,
  DebugStackFrame,
  DebugVariable,
  DebugVerifiedBreakpoint
}