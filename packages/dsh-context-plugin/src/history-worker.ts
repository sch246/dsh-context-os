import { workerData } from 'node:worker_threads'
import { DshContextManager } from './manager.ts'

const { staging, sessionId, rules, history, prompt } = workerData
const manager = new DshContextManager(staging)
try {
  manager.setDefaultPinRules(rules)
  manager.seedHistory(sessionId, prompt, history)
} finally {
  manager.close()
}
