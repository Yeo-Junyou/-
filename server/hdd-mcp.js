import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { ListToolsResultSchema } from '@modelcontextprotocol/sdk/types.js'
import { readPages } from './hdd-orders.js'
import { check, InputError } from './rules.js'
import { access, orderCapability, orderSearch, sampleArgs, sampleFields } from './hdd-schema.js'

// https://www.huodingdong.com/help/settings/340.html
export const endpoint = 'https://mcp.huodingdong.com/mcp'
const groups = [
  ['店铺', /店铺|店群|shop|store|seller/i],
  ['订单', /订单|履约|order|fulfill/i],
  ['采购', /采购|货源|拼多多|pdd|purchase|procure|sourc|supplier/i],
  ['物流', /物流|发货|运单|揽收|派送|包裹|配送|ship|track|logistic|deliver|parcel|express|packag/i],
  ['评分', /评分|绩效|健康|score|rating|health|performance/i],
]
const methodAllowlist = new Set(['initialize', 'notifications/initialized', 'tools/list'])
const deadline = 30000

// Protocol discovery is strictly separated from a scheduled read of the one
// configured tool. No raw descriptions, defaults, examples or error bodies
// are forwarded to the browser or diagnostic report.
async function withSession(key, http, task, permittedTool, cancel) {
  check(
    typeof key === 'string' && /^[\x21-\x7e]{1,2048}$/.test(key),
    '请填写完整的货叮咚 MCP Key，不含空格、引号或换行。',
  )
  const timeout = AbortSignal.timeout(deadline)
  let status = 0
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    reconnectionOptions: {
      maxRetries: 0,
      initialReconnectionDelay: 1000,
      maxReconnectionDelay: 1000,
      reconnectionDelayGrowFactor: 1,
    },
    fetch: async (url, init) => {
      if (String(url) !== endpoint) throw Error('invalid target')
      if (init.method === 'POST') {
        const { method, params } = JSON.parse(init.body)
        if (
          !methodAllowlist.has(method) &&
          !(permittedTool && method === 'tools/call' && params?.name === permittedTool)
        )
          throw Error('forbidden method')
      } else if (init.method !== 'GET' && init.method !== 'DELETE')
        throw Error('unsupported transport')
      const headers = new Headers(init.headers)
      headers.set('X-Mcp-Key', key)
      const res = await http(endpoint, {
        ...init,
        headers,
        redirect: 'manual',
        credentials: 'omit',
        signal: AbortSignal.any([
          timeout,
          ...(init.signal ? [init.signal] : []),
          ...(cancel ? [cancel] : []),
        ]),
      })
      if (init.method === 'POST') status = res.status
      if (res.status >= 300 && res.status < 400) throw Error('unexpected redirect')
      return res
    },
  })
  const client = new Client({ name: 'parcel-bell', version: '1.3.0' }, { capabilities: {} })
  const options = { timeout: deadline, signal: timeout }
  try {
    await client.connect(transport, options)
    const tools = []
    const cursors = new Set()
    let cursor
    do {
      check(cursors.size < 40 && !cursors.has(cursor), '货叮咚工具分页不完整，请稍后重试。')
      cursors.add(cursor)
      const page = await client.request(
        { method: 'tools/list', params: cursor ? { cursor } : {} },
        ListToolsResultSchema,
        options,
      )
      tools.push(...page.tools)
      cursor = page.nextCursor
    } while (cursor)
    return await task(client, tools, options)
  } catch (err) {
    if (err instanceof InputError) throw err
    const msg = {
      401: '认证未通过，请核对 MCP 是否已开通和 Key 是否有效。',
      403: '账号权限不足，请核对该账号的开放平台权限。',
      429: '查询过于频繁，请稍后重试。',
    }[status]
    throw new InputError(
      msg ||
        (timeout.aborted
          ? '连接超时，请检查网络后再试。'
          : '未能完成 MCP 请求，请检查网络、服务状态和工具配置。'),
    )
  } finally {
    if (transport.sessionId && !timeout.aborted) await transport.terminateSession().catch(() => {})
    await client.close().catch(() => {})
  }
}

function metadata(tool, key) {
  // Keep only identifiers and schema structure; no content or sample data.
  const safe = (s) =>
    typeof s === 'string' &&
    /^[\p{L}_][\p{L}\d_.:/-]{0,127}$/u.test(s) &&
    !s.includes(key) &&
    !/\d{7}/.test(s) &&
    !/(?:api[_-]?key|password|secret|token|credential)/i.test(s)
  const names = (schema) =>
    Object.keys(schema?.properties || {})
      .filter(safe)
      .slice(0, 100)
  const input = names(tool.inputSchema),
    output = names(tool.outputSchema)
  const keywords = [tool.name, tool.title, tool.description, ...input, ...output].join(' ')
  return {
    name: safe(tool.name) ? tool.name : '[名称已隐藏]',
    categories: groups.filter(([, pattern]) => pattern.test(keywords)).map(([name]) => name),
    access: access(tool),
    readOnly: access(tool) === 'readOnly',
    input,
    required: input.filter((k) => tool.inputSchema?.required?.includes(k)),
    output,
  }
}
export async function inspectHdd(key, http = fetch) {
  return withSession(key, http, (_, tools) => {
    const all = tools.map((t) => metadata(t, key))
    return {
      total: all.length,
      tools: all,
      orderCheck: orderCapability(tools, key),
      categories: groups.map(([name]) => name),
    }
  })
}

// Polling is opt-in. An operator must check the tool and configure the exact
// name and parameters; discovery never invokes tools, even those marked read-only.
export async function queryHdd(key, name, args, http = fetch) {
  check(
    typeof name === 'string' && name && args && typeof args === 'object' && !Array.isArray(args),
    '请核对 MCP 查询工具与参数。',
  )
  return withSession(
    key,
    http,
    async (client, tools, options) => {
      const match = tools.filter((t) => t.name === name)
      check(
        match.length === 1 && metadata(match[0], key).readOnly,
        '仅支持目录中明确标为只读且名称唯一的查询工具。',
      )
      const result = await client.callTool({ name, arguments: args }, undefined, options)
      check(!result.isError, '查询没有成功，请核对账号与参数。')
      if (result.structuredContent) return result.structuredContent
      const blocks = result.content.filter((c) => c.type === 'text')
      check(blocks.length === 1, '订单返回内容需要结构化适配。')
      return JSON.parse(blocks[0].text)
    },
    name,
  )
}

// A separate opt-in action for the authenticated desktop. No caller-supplied
// tool name, arbitrary arguments, returned order values, or database writes.
export async function inspectOrderFields(key, shop, http = fetch) {
  return withSession(
    key,
    http,
    async (client, tools, options) => {
      const args = sampleArgs(tools, key, shop)
      const result = await client.callTool(
        { name: orderSearch, arguments: args },
        undefined,
        options,
      )
      check(!result.isError, '单条查询失败，请核对店铺 ID 和账号权限。')
      let value = result.structuredContent
      if (!value) {
        const blocks = result.content.filter((c) => c.type === 'text')
        check(blocks.length === 1, '没有可用的订单结构。')
        value = JSON.parse(blocks[0].text)
      }
      return {
        fields: sampleFields(
          value,
          tools.find((t) => t.name === orderSearch),
          key,
          shop,
        ),
      }
    },
    orderSearch,
  )
}

export function orderArgs(template, shop, since) {
  // One incremental, shop-scoped query. Replace whole values without
  // interpolating untrusted strings into JSON or code.
  const linked = new Set()
  const args = JSON.parse(template, (_, value) => {
    if (value === '{shop}' || value === '{since}') {
      linked.add(value)
      return value === '{shop}' ? shop : since
    }
    return value
  })
  check(linked.size === 2, '查询参数需要 {shop} 和 {since}。')
  return args
}

// Only the desktop order workflow supplies this fixed contract. It independently
// re-checks the live catalog on every read. Generic MCP calls stay hint-gated.
export async function getDesktopPages(params, http = fetch) {
  return withSession(
    params.key,
    http,
    async (client, tools, options) => {
      async function call(args) {
        const result = await client.callTool(
          { name: orderSearch, arguments: args },
          undefined,
          options,
        )
        check(!result.isError, '订单查询失败，请核对平台名称、店铺 ID 及子账号权限。')
        if (result.structuredContent) return result.structuredContent
        const text = result.content.filter((c) => c.type === 'text')
        check(text.length === 1, '货叮咚未返回可识别的查询结果。')
        return JSON.parse(text[0].text)
      }
      return readPages({ ...params, tools, call })
    },
    orderSearch,
    params.signal,
  )
}
