import React, { useState, useRef } from 'react'
import {
  ShieldCheck,
  ArrowUpRight,
  Download,
  CheckCircle2,
  LoaderCircle,
  KeyRound,
  Table2,
} from 'lucide-react'
import { Dialog, PlatformIcon } from './ui'

function download(report) {
  const objectURL = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
  )
  const a = document.createElement('a')
  a.href = objectURL
  a.download = 'parcel-bell-mcp-v2.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(objectURL), 5000)
}

const reasons = {
  unknown: '未声明只读，本次检测未查询订单。取得官方确认并配置只读子账号后，可单独预览。',
  notReadOnly: '工具明确标为非只读，已阻止调用。',
  destructive: '工具标注可能修改数据，已阻止调用。',
  duplicate: '发现多个同名订单工具，暂不调用。',
  missing: '未找到对应的订单查询工具。',
  unsupported: '查询参数不支持按单店核验，暂不调用。',
  readOnly: '工具标为只读。可按店铺请求一条记录，核对返回字段。',
}
function OrderSample({ request, report, setReport }) {
  const [error, warn] = useState(''),
    [busy, lock] = useState(false)
  async function sample(e) {
    e.preventDefault()
    const form = e.currentTarget
    if (busy) return
    const key = form.elements.key.value.trim(),
      shop = form.elements.shop.value.trim()
    form.elements.key.value = ''
    warn('')
    lock(true)
    try {
      const sample = await request('hdd/sample', { key, shop, confirm: true })
      setReport({ ...report, sample })
      form.reset()
    } catch (e) {
      warn(e.message)
    } finally {
      lock(false)
    }
  }
  return (
    <details>
      <summary>可选 · 核对单店订单字段</summary>
      <p>
        请使用只具备查询权限的账号。程序只请求第 1 页的 1 条订单，丢弃字段值，不导入、不修改订单。
      </p>
      <form onSubmit={sample} autoComplete="off">
        <label>
          平台店铺 ID
          <input name="shop" required maxLength={80} placeholder="仅填写一家 TikTok 店铺的 ID" />
        </label>
        <label>
          再次输入 MCP Key
          <input name="key" required type="password" autoComplete="off" maxLength={2048} />
        </label>
        <label className="tick">
          <input type="checkbox" required />
          同意查询这家店的订单结构一次
        </label>
        <button className="primary" disabled={busy}>
          {busy ? '正在核对…' : '核对字段'}
        </button>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </form>
      {report.sample && (
        <p>
          本次识别了 {report.sample.fields.length} 个结构项，已更新检测报告。空列表也会有外层字段。
        </p>
      )}
    </details>
  )
}
export function HddInspector({ data, request, close, open }) {
  const [report, setReport] = useState(),
    [busy, wait] = useState(false),
    [error, warn] = useState('')
  const input = useRef(null)
  const local = data.hddCheck === 'local' && location.hostname === '127.0.0.1'
  async function inspect() {
    if (busy) return
    const params = local ? { key: input.current.value.trim() } : {}
    if (local) {
      input.current.value = ''
      if (!params.key) {
        warn('请粘贴 MCP Key。')
        return
      }
    }
    warn('')
    wait(true)
    try {
      setReport(await request('hdd/inspect', params))
    } catch (e) {
      warn(e.message || '无法连接，请重新启动后再试。')
    } finally {
      wait(false)
    }
  }
  return (
    <Dialog close={close} title="货叮咚连接检测">
      <div className="inspect">
        <div className="endpoint">
          <PlatformIcon id="hdd" />
          <div>
            <strong>货叮咚 ERP</strong>
            <small>https://mcp.huodingdong.com/mcp</small>
          </div>
        </div>
        {local && (
          <button className="tableEntry" onClick={() => open({ type: 'table' })} disabled={busy}>
            <Table2 size={18} />
            导入订单表 · 无需密钥
          </button>
        )}
        {local && (
          <button
            type="button"
            className="syncEntry"
            disabled={busy}
            onClick={() => open({ type: 'monitor' })}
          >
            <ShieldCheck size={17} />
            {data.monitor?.active ? '管理定时查询' : '设置店铺订单查询'} · v1.3
          </button>
        )}
        {report ? (
          <div className="inspectDone">
            <h3 className="inline">
              <CheckCircle2 size={20} />
              已连接 · 共 {report.total} 个工具
            </h3>
            <div className="orderCheck">
              <b>订单查询 · hdd_order_search</b>
              <p>{reasons[report.orderCheck?.state] || '请重新检测。'}</p>
              <small>
                {data.monitor?.active
                  ? '本机正在执行独立授权的订单查询。'
                  : '目录检测未读取订单。可先导入表格生成提醒。'}
              </small>
            </div>
            {local && report.orderCheck?.state === 'readOnly' && (
              <OrderSample request={request} report={report} setReport={setReport} />
            )}
            <details>
              <summary>查看工具及只读声明</summary>
              {report.tools.map((tool, i) => (
                <div key={i} className="row">
                  <span>{tool.name}</span>
                  <b>
                    {
                      {
                        unknown: '未声明',
                        notReadOnly: '非只读',
                        destructive: '可能修改',
                        readOnly: '只读',
                      }[tool.access]
                    }
                  </b>
                </div>
              ))}
            </details>
            <button className="primary" onClick={() => download(report)}>
              <Download size={17} />
              下载检测报告
            </button>
            <p>报告包含工具名、只读声明和字段结构，不包含订单值或密钥。分享前请先核对。</p>
            <button className="subtle" onClick={() => setReport(null)}>
              重新检测
            </button>
          </div>
        ) : (
          <>
            <ol>
              <li>进入货叮咚「系统 → 开放平台 → MCP 管理」，确认右上角显示“已开通”。</li>
              <li>
                建议用只允许查询两家店铺的子账号。在对应行点「查看 / 复制」，复制 Key。已有有效 Key
                无需重新生成。
              </li>
            </ol>
            <div className="privacy">
              <ShieldCheck size={19} />
              <span>仅获取工具目录，不查询订单、不采购、不发货。请勿把 Key 发给他人。</span>
            </div>
            {local && (
              <label className="keyLabel">
                <span>
                  <KeyRound size={16} />
                  货叮咚 MCP Key
                </span>
                <input
                  autoComplete="off"
                  spellCheck={false}
                  type="password"
                  ref={input}
                  disabled={busy}
                  maxLength={2048}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') inspect()
                  }}
                  placeholder="粘贴到本机，检测后清空"
                />
                <small>此处仅检测目录，密钥只发往货叮咚官方，不写入磁盘。</small>
              </label>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            {local || data.hddCheck === 'server' ? (
              <button className="primary" disabled={busy} onClick={inspect}>
                {busy ? (
                  <>
                    <LoaderCircle className="spin" size={18} />
                    正在检测…
                  </>
                ) : (
                  '开始只读检测'
                )}
              </button>
            ) : (
              <p className="note">
                {data.demo
                  ? '此处为演示版。请在 Windows 电脑解压本机版，双击 Start.cmd，在弹出的本机窗口完成检测。'
                  : '请在个人服务端的 .env 设置 HDD_MCP_KEY 并重启，或使用 Windows 本机版检测。'}
              </p>
            )}
          </>
        )}
        <a
          className="subtle"
          href="https://www.huodingdong.com/help/settings/340.html"
          target="_blank"
          rel="noreferrer"
        >
          货叮咚官方配置教程 <ArrowUpRight size={15} />
        </a>
      </div>
    </Dialog>
  )
}
