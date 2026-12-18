// src/main/debug.ts — façade conservée (canaux IPC inchangés)
export { DebugManager } from './debugManager'
export { readLaunchConfigurations, detectMainProgramConfiguration, validateConfiguration, readStringRecord } from './debugManager'
export { CdpClient } from './cdpClient'
export { NodeInspectorSession } from './nodeDebugSession'
export { DapClient } from './dapClient'
export { DapSession } from './dapSession'
export {
  MAX_CONFIG_BYTES,
  MAX_BREAKPOINTS_PER_FILE,
  MAX_STACK_FRAMES,
  MAX_VARIABLES,
  MAX_CONSOLE_TEXT,
  REQUEST_TIMEOUT_MS,
  START_TIMEOUT_MS,
  pathIsInside,
  asRecord,
  readStringArray,
  readStringRecord as readStringRecordUtil,
  truncate,
  expandLaunchString,
  expandLaunchValue,
  normalizeBreakpoints,
  resolveSourcePath,
  relativePathOf,
  frameLocation,
  formatRemoteObject
} from './debugUtils'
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
} from './debugTypes'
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
} from '../preload'