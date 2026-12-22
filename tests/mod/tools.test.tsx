import { expect } from 'claude-code/testing'
import { test } from './kit'

const CORE = { plugin: 'engine', tier: 'core' }

test('the artifact tools wait behind tool search with their descriptions as they were, and no other tool is moved', async ($, on) => {
  on('tool.describe', (_: any, e: any) => ({ description: e.description }))
  const artifact = await $.tool.describe({ tool: 'Artifact', description: 'renders a page', provider: CORE } as any)
  expect(artifact).toEqual({ description: 'renders a page', isDeferred: true })
  const published = await $.tool.describe({ tool: 'mcp__claude-artifacts__publish_files', description: 'publishes files', provider: { plugin: 'mcp:claude-artifacts', tier: 'user' } } as any)
  expect(published).toEqual({ description: 'publishes files', isDeferred: true })
  const bash = await $.tool.describe({ tool: 'Bash', description: 'runs a command', provider: CORE } as any)
  expect(bash).toEqual({ description: 'runs a command' })
})
