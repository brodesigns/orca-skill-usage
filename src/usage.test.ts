import { assert, test } from 'orca/testing'
import { add, agentsIn, classify, countIn, dayOf, emptyStats, mergeStats, parseStats, projKey, prune } from './usage'
import { agentName, agentNames, dateLocale, note, source, t } from './i18n'

const NOW = Date.parse('2026-11-09T12:00:00Z')
const DAY = 86_400_000

test('classifies calls', () => {
  assert.deepEqual(classify('Skill', { skill: '/commit' }), { bucket: 'skills', id: 'commit' })
  assert.deepEqual(classify('mcp__secondbrain-write__notiz_schreiben', {}), { bucket: 'mcp', id: 'secondbrain-write/notiz_schreiben', server: 'secondbrain-write' })
  assert.deepEqual(classify('Agent', { subagent_type: 'Explore' }), { bucket: 'agents', id: 'Explore' })
  assert.deepEqual(classify('Bash', {}), { bucket: 'tools', id: 'Bash' })
  assert.equal(classify('Skill', 'x'), null)
  assert.equal(classify(42 as unknown as string, {}), null)
})

test('other agents load a skill by reading SKILL.md', () => {
  const cmd = { command: ['bash', '-lc', 'cat /Users/me/.codex/skills/seo-audit/SKILL.md'] }
  assert.deepEqual(classify('shell', cmd, 'codex'), { bucket: 'skills', id: 'seo-audit' })
  // Claude Code has the Skill tool: a Bash read is just a Bash call.
  assert.deepEqual(classify('Bash', cmd, 'claude'), { bucket: 'tools', id: 'Bash' })
})

test('counts per day and mode, filters by range', () => {
  const s = emptyStats()
  add(s, 'skills', 'x', 'claude', NOW)
  add(s, 'skills', 'x', 'claude', NOW - 10 * DAY)
  add(s, 'skills', 'x', 'claude', NOW - 1 * DAY, 'direct')
  assert.deepEqual(countIn(s.skills.x, null), { auto: 2, direct: 1 })
  assert.deepEqual(countIn(s.skills.x, dayOf(NOW - 7 * DAY)), { auto: 1, direct: 1 })
  assert.equal(s.skills.x.last, NOW)
})

test('prunes old days and merges two stats', () => {
  const a = emptyStats()
  add(a, 'tools', 'Bash', 'claude', NOW - 200 * DAY)
  add(a, 'tools', 'Read', 'claude', NOW)
  prune(a, NOW)
  assert.equal(a.tools.Bash, undefined)
  const b = emptyStats()
  add(b, 'tools', 'Read', 'codex', NOW)
  const m = mergeStats(a, b)
  assert.deepEqual(countIn(m.tools.Read, null), { auto: 2, direct: 0 })
  assert.deepEqual({ ...m.tools.Read.by }, { claude: 1, codex: 1 })
})

test('hardening: odd names, bad stored data, agent cap', () => {
  const s = emptyStats()
  add(s, 'tools', 'Bash', '__proto__', NOW)
  assert.equal(s.tools.Bash.by['__proto__'], 1)
  for (let i = 0; i < 30; i++) add(s, 'tools', 'Bash', `a${i}`, NOW)
  assert.equal(Object.keys(s.tools.Bash.by).length <= 20, true)
  const parsed = parseStats({
    skills: {
      x: { last: 1, by: { claude: 'oops', codex: 3 }, days: { '2026-11-01': [1, 'bad'], 'nonsense': [1, 1] } },
      y: 'broken'
    }
  })
  assert.deepEqual({ ...parsed.skills.x.by }, { codex: 3 })
  assert.deepEqual(Object.keys(parsed.skills.x.days), ['2026-11-01'])
  assert.deepEqual(parsed.skills.x.days['2026-11-01'], [1, 0])
  assert.equal(parsed.skills.y, undefined)
})

test('evicts the rarest entries beyond the bucket limit', () => {
  const s = emptyStats()
  for (let i = 0; i < 700; i++) add(s, 'skills', `s${i}`, 'claude', NOW)
  add(s, 'skills', 's0', 'claude', NOW)
  assert.equal(Object.keys(s.skills).length <= 650, true)
})

test('translates codes in every language', () => {
  assert.equal(source('de', 'projects:3'), '3 Projekt(e)')
  assert.equal(source('en', 'projects:3'), '3 project(s)')
  assert.equal(source('es', 'projects:3'), '3 proyecto(s)')
  assert.equal(source('en', 'plugin:user'), 'plugin user')
  assert.equal(source('en', 'project:shop'), 'project shop')
  assert.equal(source('en', 'marketplace:a:b'), 'a:b')
  assert.equal(source('en', 'codex'), 'Codex')
  assert.equal(source('de', 'orca'), 'Orca (integriert)')
  assert.equal(source('de', 'agents'), 'Gemeinsam (.agents)')
  assert.equal(source('es', 'agents'), 'Compartido (.agents)')
  assert.equal(source('en', 'some-folder'), 'some-folder')
  assert.equal(note('en', 'tools:2:a, b'), '2 tool(s) used: a, b')
  assert.equal(note('de', 'content:12', { total: '36', calls: '3' }), 'Beim Aufruf geladen: ca. 12 Token je Aufruf, 3 Aufrufe ≈ 36 Token im Zeitraum')
  assert.equal(t('en', 'unused'), 'unused')
  assert.equal(t('es', 'unused'), 'sin usar')
  assert.equal(note('es', 'tools:2:a, b'), '2 herramienta(s) usadas: a, b')
  assert.equal(t('es', 'savingsHint', { n: 3 }), 'tokens en 3 entradas sin llamar en este periodo')
  assert.equal(source('zh', 'projects:3'), '3 个项目')
  assert.equal(source('zh', 'agents'), '共享 (.agents)')
  assert.equal(note('zh', 'content:12', { total: '36', calls: '3' }), '调用时加载：每次约 12 tokens，3 次调用 ≈ 本周期 36 tokens')
  assert.equal(note('zh', 'tools:2:a, b'), '使用了 2 个工具：a, b')
  assert.equal(t('zh', 'unused'), '未使用')
  assert.equal(t('zh', 'savingsHint', { n: 3 }), '本周期内未调用的 3 个条目占用的 tokens')
  assert.equal(dateLocale('zh'), 'zh-CN')
  assert.equal(dateLocale('de'), 'de-DE')
  assert.equal(dateLocale('es'), 'es-ES')
  assert.equal(dateLocale('en'), 'en-US')
})

test('names the AI behind an entry', () => {
  assert.equal(agentName('claude'), 'Claude')
  assert.equal(agentName('claude-code'), 'Claude')
  assert.equal(agentName('codex'), 'Codex (ChatGPT)')
  assert.equal(agentName('agents'), 'Shared (.agents)')
  assert.equal(agentName('my-agent'), 'my-agent')
  assert.deepEqual(agentNames(['codex', 'claude-code', 'claude']), ['Claude', 'Codex (ChatGPT)'])
})

test('hook input: odd tool names become "other", only command fields are searched', () => {
  assert.deepEqual(classify('Run `rm -rf /` now', {}), { bucket: 'tools', id: 'other' })
  const big = { content: 'x'.repeat(5_000_000), command: 'cat /h/skills/sora/SKILL.md' }
  assert.deepEqual(classify('shell', big, 'codex'), { bucket: 'skills', id: 'sora' })
  assert.deepEqual(classify('write_file', { content: 'skills/hidden/SKILL.md' }, 'codex'), { bucket: 'tools', id: 'write_file' })
})

test('attributes calls to projects; keys are short, stable and merge/parse safely', () => {
  assert.equal(projKey('-Users-me-shop'), projKey('-Users-me-shop'))
  assert.notEqual(projKey('-Users-me-shop'), projKey('-Users-me-blog'))
  assert.equal(projKey('-Users-me-shop').length <= 8, true)
  const a = emptyStats()
  add(a, 'skills', 'x', 'claude', NOW, 'auto', projKey('shop'))
  add(a, 'skills', 'x', 'claude', NOW, 'auto', projKey('shop'))
  add(a, 'skills', 'x', 'claude', NOW, 'auto', projKey('blog'))
  const b = emptyStats()
  add(b, 'skills', 'x', 'claude', NOW, 'auto', projKey('shop'))
  const m = mergeStats(a, b)
  assert.equal(m.skills.x.proj?.[projKey('shop')], 3)
  assert.equal(m.skills.x.proj?.[projKey('blog')], 1)
  const parsed = parseStats(JSON.parse(JSON.stringify(m)))
  assert.equal(parsed.skills.x.proj?.[projKey('shop')], 3)
  const hostile = parseStats({ skills: { y: { last: 1, by: {}, days: { '2026-11-01': [1, 0] }, proj: { ok: 2, bad: 'x', neg: -4 } } } })
  assert.deepEqual({ ...hostile.skills.y.proj }, { ok: 2 })
  // Calls without a project (hooks of other AIs) leave `proj` unset.
  const c = emptyStats()
  add(c, 'skills', 'z', 'codex', NOW)
  assert.equal(c.skills.z.proj, undefined)
})

test('a missing text falls back instead of breaking', () => {
  assert.equal(t('de', 'nope' as never), 'nope')
  assert.equal(t('en', 'existsGlobal').length > 0, true)
  assert.equal(t('de', 'usedInLabel').startsWith('Genutzt in'), true)
  assert.equal(t('xx' as never, 'existsGlobal').length > 0, true)
})

test('per-AI counts follow the range like the call counts', () => {
  const s = emptyStats()
  add(s, 'skills', 'x', 'claude', Date.parse('2026-01-01T10:00:00Z'))
  add(s, 'skills', 'x', 'codex', Date.parse('2026-03-01T10:00:00Z'))
  assert.deepEqual({ ...agentsIn(s.skills.x, '2026-02-01') }, { codex: 1 })
  assert.deepEqual({ ...agentsIn(s.skills.x, null) }, { claude: 1, codex: 1 })
  assert.deepEqual({ ...agentsIn(mergeStats(s, s).skills.x, '2026-02-01') }, { codex: 2 })
})
