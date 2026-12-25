import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../server/store.js'
import { buildApp } from '../server/app.js'
import { createSync } from '../server/connectors.js'
import { endpoint, inspectHdd, inspectOrderFields, queryHdd, orderArgs } from '../server/hdd-mcp.js'

const key = 'only-for-unit-tests'
const tool = {
  name: 'listOrders',
  description: '查询采购与物流 ' + key,
  inputSchema: {
    type: 'object',
    properties: {
      shopId: { type: 'string', default: key },
      changedSince: { type: 'integer' },
      accessToken: { type: 'string' },
    },
    required: ['shopId'],
  },
  outputSchema: {
    type: 'object',
    properties: { rows: { type: 'array', items: { type: 'object' } } },
  },
  annotations: { readOnlyHint: true },
}
function mock({ sse = false, list = [tool], reply, repeat = false } = {}) {
  const methods = []
  const http = async (url, init) => {
    assert.equal(url, endpoint)
    assert.equal(init.redirect, 'manual')
    assert.equal(init.headers.get('X-Mcp-Key'), key)
    if (init.method === 'GET') return new Response(null, { status: 405 })
    if (init.method === 'DELETE') return new Response(null, { status: 204 })
    const { method, params, id } = JSON.parse(init.body)
    methods.push(method)
    if (method !== 'initialize') assert.equal(init.headers.get('mcp-session-id'), 'abc123')
    if (method === 'notifications/initialized') return new Response(null, { status: 202 })
    let result
    if (method === 'initialize')
      result = {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'mock', version: '1' },
      }
    else if (method === 'tools/list')
      result = params.cursor
        ? { tools: list, ...(repeat ? { nextCursor: 'next' } : {}) }
        : { tools: [{ name: 'log', inputSchema: { type: 'object' } }], nextCursor: 'next' }
    else if (method === 'tools/call') result = reply(params)
    else throw Error('unrecognized method')
    const data = { jsonrpc: '2.0', id, result }
    const headers = { 'mcp-session-id': 'abc123' }
    if (sse)
      return new Response('event: message\ndata: ' + JSON.stringify(data) + '\n\n', {
        headers: { ...headers, 'content-type': 'text/event-stream' },
      })
    return Response.json(data, { headers })
  }
  return { methods, http }
}
for (const sse of [false, true]) {
  test(
    'discovery handles paginated ' +
      (sse ? 'SSE' : 'JSON') +
      ' without calling tools or disclosing values',
    async () => {
      const { http, methods } = mock({ sse })
      const report = await inspectHdd(key, http)
      assert.equal(report.total, 2)
      assert.deepEqual(methods, [
        'initialize',
        'notifications/initialized',
        'tools/list',
        'tools/list',
      ])
      assert.deepEqual(report.tools[1].input, ['shopId', 'changedSince'])
      assert.equal(report.tools[1].readOnly, true)
      assert.deepEqual(report.tools[1].output, ['rows'])
      assert.ok(!JSON.stringify(report).includes(key))
      assert.equal(report.tools.length, 2)
      assert.equal(report.tools[0].access, 'unknown')
      assert.equal(report.orderCheck.state, 'missing')
    },
  )
}
test('does not follow redirects or include remote errors or secrets', async () => {
  for (const status of [401, 403, 302, 500]) {
    let count = 0
    await assert.rejects(
      inspectHdd(key, async () => {
        count++
        return new Response('sensitive ' + key, {
          status,
          headers: { Location: 'https://example.org/' },
        })
      }),
      (e) => !e.message.includes(key),
    )
    assert.equal(count, 1)
  }
  await assert.rejects(inspectHdd(key, mock({ repeat: true }).http), /分页/)
})
test('polling rejects missing scoping and any unverified read-only designation', async () => {
  assert.throws(() => orderArgs('{"id":"{shop}"}', 'k', 5), /since/)
  for (const annotations of [
    undefined,
    { readOnlyHint: false },
    { readOnlyHint: true, destructiveHint: true },
  ]) {
    const { http, methods } = mock({ list: [{ ...tool, annotations }] })
    await assert.rejects(queryHdd(key, 'listOrders', {}, http), /只读/)
    assert.ok(!methods.includes('tools/call'))
  }
})
test('read-only opt-in polling separates shops, checks returned scope and rejects partial pages', async () => {
  const db = new Store(':memory:')
  const env = {
    HDD_MCP_KEY: key,
    KIDS_HDD_SHOP: 'a',
    WOMEN_HDD_SHOP: 'b',
    HDD_MCP_TOOL: 'listOrders',
    HDD_MCP_ARGS: '{"shopId":"{shop}","changedSince":"{since}"}',
    HDD_MAP:
      '{"rows":"rows","store":"storeId","id":"order","hdd":"erp","updated":"changed","more":"more"}',
  }
  let invalid = false
  const { http, methods } = mock({
    reply: ({ name, arguments: a }) => {
      assert.equal(name, 'listOrders')
      assert.ok(Number.isInteger(a.changedSince))
      const data = {
        rows: [
          {
            order: invalid ? 'NEW' : 'SAME',
            storeId: invalid && a.shopId === 'a' ? 'b' : a.shopId,
            erp: 'e' + a.shopId,
            changed: Date.now(),
          },
        ],
        more: invalid && a.shopId === 'b',
      }
      return a.shopId === 'a'
        ? { content: [], structuredContent: data }
        : { content: [{ type: 'text', text: JSON.stringify(data) }] }
    },
  })
  const sync = createSync(db, env, () => {}, http)
  await sync.poll()
  assert.equal(methods.filter((m) => m === 'tools/call').length, 2)
  assert.equal(db.getOrder('kids:SAME').hdd, 'ea')
  assert.equal(db.getOrder('women:SAME').hdd, 'eb')
  invalid = true
  await sync.poll()
  assert.equal(db.list().length, 2)
  assert.ok(sync.status()['kids:hdd'].failed && sync.status()['women:hdd'].failed)
})
async function server(t, options) {
  const db = new Store(':memory:')
  const { app } = buildApp(db, options)
  const s = app.listen(0, '127.0.0.1')
  await new Promise((r) => s.once('listening', r))
  t.after(() => s.close())
  const origin = 'http://127.0.0.1:' + s.address().port
  return {
    db,
    post: (route, body, extra = {}) =>
      fetch(origin + '/api/' + route, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, ...extra },
        body: JSON.stringify(body),
      }),
  }
}
test('portable app requires local origin and single-use login and never saves MCP key', async (t) => {
  const { http } = mock()
  const password = 'test-password-not-a-real-key'
  const { db, post } = await server(t, {
    client: http,
    desktop: true,
    env: { APP_PASSWORD: password, ALLOW_HTTP_LOCAL: '1' },
  })
  assert.equal((await post('login', { password }, { origin: 'https://example.org' })).status, 403)
  assert.equal((await post('hdd/inspect', { key })).status, 401)
  const login = await post('login', { password })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  assert.equal((await post('login', { password })).status, 401)
  const res = await post('hdd/inspect', { key }, { cookie })
  assert.equal(res.status, 200)
  assert.equal((await res.json()).total, 2)
  assert.ok(!JSON.stringify(db.db.prepare('SELECT * FROM kv').all()).includes(key))
  assert.equal(db.list().length, 0)
})
test('demo rejects checks even with a configured key', async (t) => {
  const { http, methods } = mock()
  const { post } = await server(t, { demo: true, client: http, env: { HDD_MCP_KEY: key } })
  assert.equal((await post('hdd/inspect', { key })).status, 400)
  assert.equal(methods.length, 0)
})

const catalogTool = {
  name: 'hdd_order_search',
  inputSchema: {
    type: 'object',
    required: ['platform'],
    properties: {
      platform: { type: 'string', enum: ['TikTok', 'other'] },
      platform_shop_id: { type: 'string' },
      page: { type: 'integer' },
      page_size: { type: 'integer' },
    },
  },
  outputSchema: {
    type: 'object',
    properties: {
      data: {
        type: 'object',
        properties: {
          rows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                platform_shop_id: { type: 'string' },
                order_sn: { type: 'string', default: key },
                receiver_phone: { type: 'string' },
              },
            },
          },
        },
      },
      meta: { type: 'object' },
      error: { type: 'string' },
    },
  },
  annotations: { readOnlyHint: true },
}
test('order directory distinguishes missing hints, negative hints, unsafe and ambiguous entries', async () => {
  for (const [list, state] of [
    [[{ ...catalogTool, annotations: undefined }], 'unknown'],
    [[{ ...catalogTool, annotations: { readOnlyHint: false } }], 'notReadOnly'],
    [
      [{ ...catalogTool, annotations: { readOnlyHint: true, destructiveHint: true } }],
      'destructive',
    ],
    [[catalogTool, catalogTool], 'duplicate'],
    [
      [
        {
          ...catalogTool,
          inputSchema: { type: 'object', properties: { platform: { type: 'string' } } },
        },
      ],
      'unsupported',
    ],
    [[], 'missing'],
  ]) {
    const { http, methods } = mock({ list })
    const report = await inspectHdd(key, http)
    assert.equal(report.orderCheck.state, state)
    await assert.rejects(inspectOrderFields(key, 'sample', http), /只读/)
    assert.ok(!methods.includes('tools/call'))
  }
})
test('desktop structure check requires consent, uses one named tool, and never stores or returns values', async (t) => {
  const { http, methods } = mock({
    list: [catalogTool],
    reply: ({ name, arguments: args }) => {
      assert.equal(name, 'hdd_order_search')
      assert.deepEqual(args, {
        platform: 'TikTok',
        platform_shop_id: 'sample',
        page: 1,
        page_size: 1,
      })
      return {
        content: [],
        structuredContent: {
          data: {
            rows: [
              {
                order_sn: 'test-private',
                platform_shop_id: 'sample',
                receiver_phone: 'sensitive',
                someone: 'other',
                address: key,
              },
            ],
          },
        },
      }
    },
  })
  const password = 'only-a-simulated-local-login'
  const { post, db } = await server(t, {
    desktop: true,
    client: http,
    env: { APP_PASSWORD: password, ALLOW_HTTP_LOCAL: '1' },
  })
  const input = { key, shop: 'sample', confirm: true }
  assert.equal((await post('hdd/sample', input)).status, 401)
  const cookie = (await post('login', { password })).headers.get('set-cookie').split(';')[0]
  assert.equal((await post('hdd/sample', { ...input, confirm: false }, { cookie })).status, 400)
  assert.equal(methods.length, 0)
  const report = await inspectHdd(key, http)
  assert.ok(report.orderCheck.fields.some((f) => f.path === 'data.rows[].order_sn'))
  assert.ok(!JSON.stringify(report).includes(key))
  assert.ok(!JSON.stringify(report).includes('receiver_phone'))
  const response = await post('hdd/sample', input, { cookie })
  assert.equal(response.status, 200)
  const shape = await response.text()
  assert.match(shape, /order_sn/)
  for (const text of [key, 'test-private', 'sample', 'someone', 'receiver_phone', 'sensitive'])
    assert.ok(!shape.includes(text))
  assert.equal(methods.filter((m) => m === 'tools/call').length, 1)
  assert.equal(db.list().length, 0)
  assert.ok(!JSON.stringify(db.db.prepare('SELECT * FROM kv').all()).includes(key))
})
test('sample checks shop mismatch, page constraints and protects long identifiers', async () => {
  const { http } = mock({
    list: [catalogTool],
    reply: () => ({
      content: [
        { type: 'text', text: JSON.stringify({ data: [{ platform_shop_id: 'not-same' }] }) },
      ],
    }),
  })
  await assert.rejects(inspectOrderFields(key, 'one', http), /匹配/)
  for (const override of [
    { page_size: { type: 'integer', minimum: 10 } },
    { platform_shop_id: { type: 'integer' } },
  ]) {
    const tool = structuredClone(catalogTool)
    Object.assign(tool.inputSchema.properties, override)
    const src = mock({ list: [tool] })
    await assert.rejects(inspectOrderFields(key, '12345678901234567890', src.http))
    assert.ok(!src.methods.includes('tools/call'))
  }
})

test('sample requests reject wildcard-like shop IDs and remote batches that ignore page size', async () => {
  const { http, methods } = mock({
    list: [catalogTool],
    reply: () => ({ content: [], structuredContent: { data: { orders: [{}, {}] } } }),
  })
  for (const shop of ['all', '0', '-1', 'null', '*'])
    await assert.rejects(inspectOrderFields(key, shop, http), /店铺 ID/)
  assert.ok(!methods.includes('tools/call'))
  await assert.rejects(inspectOrderFields(key, 'one', http), /多条/)
})
