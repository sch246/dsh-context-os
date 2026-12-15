// Node 24. Run from the project to inspect, or set CONTEXT_CWD.
import { join } from 'node:path'
import { createContextTools, DshContextManager } from '../packages/dsh-context-plugin/lib/index.js'

const [name, json = '{}'] = process.argv.slice(2)
const home = process.env.DSH_HOME
if (!home) throw new Error('Set DSH_HOME to the home containing sessions and context-workspaces.')
const manager = new DshContextManager(join(home, 'context-workspaces'), undefined, undefined, { readOnly: true })
const tools = createContextTools(manager).filter(t => ['context_sessions', 'context_read'].includes(t.name))
const tool = tools.find(t => t.name === name)
if (!tool) console.log(JSON.stringify(tools.map(({ name, description, parameters }) => ({ name, description, parameters })), null, 2))
else {
  const cwd = process.env.CONTEXT_CWD || process.cwd()
  const result = await tool.execute(JSON.parse(json), { agent: { session: { header: { cwd } } } })
  console.log(process.argv[4] === '--json' ? JSON.stringify(result.data) : result.text)
}
