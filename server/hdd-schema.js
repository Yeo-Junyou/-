import { check } from './rules.js'

export const orderSearch = 'hdd_order_search'
export function access(tool) {
  const hints = tool.annotations
  if (hints?.destructiveHint === true) return 'destructive'
  if (hints?.readOnlyHint === false) return 'notReadOnly'
  return hints?.readOnlyHint === true ? 'readOnly' : 'unknown'
}

// Reports never copy descriptions, examples, enum values, defaults or record values.
const field = (name, key) =>
  typeof name === 'string' &&
  /^[a-zA-Z_][a-zA-Z0-9_]{0,59}$/.test(name) &&
  !/\d{5}|secret|token|password|credential|api_?key|phone|email|address|receiver|recipient|buyer|customer|contact|__proto__|constructor/i.test(
    name,
  ) &&
  !name.includes(key)
const types = ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null']
export function schemaFields(root, key) {
  const paths = new Map()
  let budget = 400
  function walk(node, path, depth) {
    if (!node || typeof node !== 'object' || depth > 9 || --budget < 0) return
    if (typeof node.$ref === 'string' && /^#\/(?:\$defs|definitions)\/[\w-]+$/.test(node.$ref)) {
      const [, group, name] = node.$ref.split('/')
      if (Object.hasOwn(root[group] || {}, name)) walk(root[group][name], path, depth + 1)
    }
    if (
      path &&
      types.includes(node.type) &&
      (node.type !== 'null' || !paths.has(path) || paths.get(path) === 'unknown')
    )
      paths.set(path, node.type)
    for (const [name, value] of Object.entries(node.properties || {})) {
      if (!field(name, key)) continue
      const child = path ? path + '.' + name : name
      if (paths.size >= 180) return
      if (!paths.has(child)) paths.set(child, 'unknown')
      walk(value, child, depth + 1)
    }
    if (node.items) walk(node.items, path + '[]', depth + 1)
    for (const union of ['allOf', 'anyOf', 'oneOf'])
      if (Array.isArray(node[union]))
        for (const item of node[union].slice(0, 8)) walk(item, path, depth + 1)
  }
  walk(root, '', 0)
  return [...paths].map(([path, type]) => ({ path, type }))
}
const tiktok = /^(?:tik_?tok(?:_?shop)?|tk)$/i
const keys = ['platform', 'platform_shop_id', 'page', 'page_size']
export function orderCapability(tools, key) {
  const matches = tools.filter((t) => t.name === orderSearch)
  if (matches.length !== 1) return { state: matches.length ? 'duplicate' : 'missing' }
  const tool = matches[0]
  const schema = tool.inputSchema
  const props = schema?.properties || {}
  const result = {
    state: access(tool),
    parameters: schemaFields(schema, key),
    fields: schemaFields(tool.outputSchema, key),
  }
  if (result.state !== 'readOnly') return result
  if (
    !keys.every((k) => Object.hasOwn(props, k)) ||
    (schema.required || []).some((k) => !keys.includes(k))
  )
    return { ...result, state: 'unsupported' }
  const platforms = props.platform?.enum
  if (
    platforms &&
    (!Array.isArray(platforms) || !platforms.some((p) => typeof p === 'string' && tiktok.test(p)))
  )
    return { ...result, state: 'unsupported' }
  return result
}
export function sampleArgs(tools, key, shop) {
  check(
    orderCapability(tools, key).state === 'readOnly',
    '目录未确认唯一、只读且可按店铺查询的订单工具。请改用表格导入。',
  )
  check(
    typeof shop === 'string' &&
      /^[a-zA-Z0-9_-]{1,80}$/.test(shop) &&
      !/^(?:all|-1|0+|null|undefined|false|none)$/i.test(shop),
    '请填写平台店铺 ID。',
  )
  const props = tools.find((t) => t.name === orderSearch).inputSchema.properties
  const platform =
    props.platform.enum?.find((p) => typeof p === 'string' && tiktok.test(p)) ||
    [props.platform.const, props.platform.default].find(
      (p) => typeof p === 'string' && tiktok.test(p),
    ) ||
    'tiktok'
  const num = ['integer', 'number'].includes(props.platform_shop_id.type)
  check(
    !num || (Number.isSafeInteger(+shop) && String(+shop) === shop),
    '该店铺编号无法安全转成数字，请改用表格导入。',
  )
  const args = { platform, platform_shop_id: num ? Number(shop) : shop, page: 1, page_size: 1 }
  for (const [k, v] of Object.entries(args)) {
    const rule = props[k]
    check(
      (!rule.type ||
        [rule.type].flat().includes(typeof v) ||
        (Number.isInteger(v) && rule.type === 'integer')) &&
        (!rule.enum || rule.enum.includes(v)) &&
        (rule.const === undefined || rule.const === v) &&
        !(v < rule.minimum || v > rule.maximum),
      '此接口不支持限定为单店单条的参数，请改用表格导入。',
    )
  }
  return args
}

// For a real response only expose names from the declared output schema or this
// fixed vocabulary. Dynamic keys might be order numbers, contacts or customer names.
const known = new Set(
  'data meta results result items rows list records orders order_list page page_size total total_count has_more next_page platform platform_shop_id shop_id order_sn order_id platform_order_id platform_order_sn order_status processing_status shipping_status forwarder_processing_status status create_time created_at order_time order_date order_create_time update_time updated_at paid_at pay_time payment_time rts_sla_time ship_by_time ship_deadline shipping_deadline latest_ship_time tracking_number tracking_no logistics_status delivery_status first_attempt_status purchase_order_sn purchase_order_id purchase_time purchase_status purchase_paid_at purchase_shipping_status pdd_order_sn pdd_order_id pdd_paid_at pdd_shipping_status'.split(
    ' ',
  ),
)
export function sampleFields(value, tool, key, shop) {
  check(
    value && typeof value === 'object' && !value.error && value.data != null,
    '货叮咚未返回订单数据，请核对店铺权限与平台参数。',
  )
  const allowed = new Set(schemaFields(tool.outputSchema, key).map((f) => f.path))
  const paths = []
  function walk(node, path, depth) {
    if (depth > 7 || paths.length >= 140) return
    const type = node === null ? 'null' : Array.isArray(node) ? 'array' : typeof node
    if (path) paths.push({ path, type })
    if (type === 'array' && node.length) {
      if (/^(data|data\.(rows|list|orders|items|records|results|order_list))$/.test(path))
        check(node.length === 1, '返回多条记录，已停止单条核验。')
      walk(node[0], path + '[]', depth + 1)
    }
    if (type !== 'object') return
    if (Object.hasOwn(node, 'platform_shop_id'))
      check(String(node.platform_shop_id) === shop, '返回店铺与所选店铺不匹配，已停止。')
    for (const [k, v] of Object.entries(node)) {
      const next = path ? path + '.' + k : k
      if (field(k, key) && (known.has(k) || allowed.has(next))) walk(v, next, depth + 1)
    }
  }
  walk(value.data, 'data', 0)
  return paths
}
