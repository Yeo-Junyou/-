import React, { useState, useRef, useEffect } from 'react'
import { ArrowRight, Table2, ShieldCheck } from 'lucide-react'
import { Dialog, stores, statusNames, fmt } from './ui'
import { parseTable, shopNames, previewTable, fields } from './order-table'
export function OrderImport({ close, open, data, save }) {
  const [table, setTable] = useState(),
    [mapping, map] = useState({}),
    [bindings, bind] = useState(new Map()),
    [result, preview] = useState(),
    [error, warn] = useState(''),
    [busy, lock] = useState(false)
  const paste = useRef()
  useEffect(() => {
    document.querySelector('dialog[open]')?.scrollTo(0, 0)
  }, [result, table])
  const names = table ? shopNames(table, mapping) : []
  function read(text) {
    try {
      const t = parseTable(text)
      map(t.mapping)
      bind(new Map())
      setTable(t)
      warn('')
    } catch (e) {
      warn(e.message)
    }
  }
  function checkTable() {
    try {
      preview(previewTable(table, mapping, bindings, data))
      warn('')
    } catch (e) {
      warn(e.message)
    }
  }
  async function submit() {
    if (busy) return
    lock(true)
    try {
      await save('import', { csv: result.csv })
    } finally {
      lock(false)
    }
  }
  function pick(k) {
    return (
      <label key={k}>
        {fields[k][0]}
        <select
          value={mapping[k] ?? ''}
          onChange={(e) => {
            map({ ...mapping, [k]: e.target.value === '' ? undefined : Number(e.target.value) })
            if (k === 'shop') bind(new Map())
            warn('')
          }}
        >
          <option value="">
            {k === 'shop' ? '整张表来自同一家店' : k === 'id' ? '请选择订单号列' : '忽略这列'}
          </option>
          {table.head.map((name, i) => (
            <option value={i} key={i}>
              {i + 1} · {name.slice(0, 50)}
            </option>
          ))}
        </select>
      </label>
    )
  }
  return (
    <Dialog title="导入店铺订单" close={close}>
      <div className="inspect tableImport" key={result ? 'preview' : table ? 'match' : 'input'}>
        <div className="tableSteps">
          {['选择表格', '匹配店铺与列', '确认导入'].map((t, i) => (
            <span className={i === (result ? 2 : table ? 1 : 0) ? 'current' : ''} key={i}>
              {i + 1} · {t}
            </span>
          ))}
        </div>
        {!table ? (
          <>
            <p>
              从货叮咚或 TikTok 导出订单，选择 UTF-8 CSV。也可以从 Excel
              复制表头和订单行后粘贴。单号列请保留文本格式。
            </p>
            <div className="privacy">
              <ShieldCheck size={18} />
              在本机处理。建议先移除姓名、电话、地址等客户信息。仅保存确认匹配的字段。
            </div>
            <label>
              选择 CSV 文件
              <input
                type="file"
                accept=".csv,text/csv,.tsv"
                onChange={async (e) => {
                  const f = e.target.files[0]
                  e.target.value = ''
                  if (!f) return
                  if (f.size > 4500000) return warn('请拆分至 4.5 MB 以内。')
                  try {
                    read(await f.text())
                  } catch {
                    warn('无法读取文件，请改用复制粘贴。')
                  }
                }}
              />
            </label>
            <label>
              或粘贴 Excel 表格
              <textarea
                rows="4"
                ref={paste}
                autoComplete="off"
                spellCheck={false}
                placeholder="请包含 TikTok 订单号、下单时间、履约状态。可补充发货截止时间、拼多多单号、付款时间和商家发货状态。"
              />
            </label>
            <button className="primary" onClick={() => read(paste.current.value)}>
              <Table2 size={17} />
              识别粘贴的表格
            </button>
            <div className="templateActions">
              <a href="/orders-template.csv" className="textlink" download>
                下载中文空白模板
              </a>
              <button className="subtle" onClick={() => open({ type: 'import' })}>
                使用旧版 CSV <ArrowRight size={15} />
              </button>
            </div>
          </>
        ) : !result ? (
          <>
            <p>
              识别到 {table.lines.length}{' '}
              行。请核对店铺与下单时间，使用马来西亚时间。新订单必须有履约状态，日期示例为
              2026-05-21 14:30。
            </p>
            {pick('shop')}
            {names.length > 2 ? (
              <p className="error">店铺列包含超过两个值，请检查匹配列或先筛选店铺。</p>
            ) : (
              names.map((n) => (
                <label key={n}>
                  {n ? '对应店铺 · ' + n.slice(0, 45) : '整张表所属店铺'}
                  <select
                    value={bindings.get(n) || ''}
                    onChange={(e) => {
                      bind(new Map(bindings).set(n, e.target.value))
                      warn('')
                    }}
                  >
                    <option value="">请选择店铺</option>
                    <option value="kids">童装店</option>
                    <option value="women">女装店</option>
                  </select>
                </label>
              ))
            )}
            <div className="grid">{Object.keys(fields).slice(1).map(pick)}</div>
            <p className="note">
              采购超时从拼多多实际付款时刻起算。不要把 TikTok 客户的付款时间选为拼多多付款时间。
            </p>
            <button className="primary" onClick={checkTable}>
              预览导入结果 <ArrowRight size={16} />
            </button>
            <button
              className="subtle"
              onClick={() => {
                setTable(null)
                warn('')
              }}
            >
              重新选表
            </button>
          </>
        ) : (
          <>
            <h3>
              新增 {result.orders.length - result.existing} 单 · 匹配已有 {result.existing} 单
            </h3>
            <p>
              本批次预计有 {result.alerts.length} 条待处理提醒。已存在的订单按店铺和 TikTok
              单号匹配，空列保留原值。
            </p>
            {Object.entries(stores).map(([s, label]) => (
              <div className="row batch" key={s}>
                <b>{label}</b>
                <span>{result.orders.filter((o) => o.shop === s).length} 单</span>
              </div>
            ))}
            <div className="batchList">
              {result.orders.slice(0, 8).map((o) => (
                <div className="row batch" key={o.shop + ':' + o.id}>
                  <span>
                    {stores[o.shop]} · 尾号 {o.id.slice(-4)}
                  </span>
                  <small>
                    {fmt(o.created)} · {statusNames[o.status]}
                  </small>
                </div>
              ))}
            </div>
            <p className="note">
              最多展示前 8 单。导入后可在「今日概览」核对各项提醒。更新状态需要重新导入或手动编辑。
            </p>
            <button disabled={busy} className="primary" onClick={submit}>
              确认导入 {result.orders.length} 单
            </button>
            <button disabled={busy} className="subtle" onClick={() => preview(null)}>
              返回修改
            </button>
          </>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
