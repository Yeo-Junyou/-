import React, { useState, useRef } from 'react'
import {
  ShieldCheck,
  ArrowUpRight,
  Download,
  CheckCircle2,
  LoaderCircle,
  KeyRound,
} from 'lucide-react'
import { Dialog, PlatformIcon } from './ui'

function download(report) {
  const objectURL = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
  )
  const a = document.createElement('a')
  a.href = objectURL
  a.download = 'parcel-bell-mcp.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(objectURL), 5000)
}

export function HddInspector({ data, request, close }) {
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
        {report ? (
          <div className="inspectDone">
            <h3 className="inline">
              <CheckCircle2 size={20} />
              已连接 · 共 {report.total} 个工具
            </h3>
            <p>以下数量按工具说明和字段匹配。实际可查的店铺与订单字段还需确认。</p>
            {report.categories.map((c) => (
              <div key={c} className="row">
                <b>{c}</b>
                <span>
                  {report.tools.filter((t) => t.categories.includes(c)).length} 个相关工具
                </span>
              </div>
            ))}
            <button className="primary" onClick={() => download(report)}>
              <Download size={17} />
              下载检测报告
            </button>
            <p>
              报告只保留工具名称、类别、只读标记和字段名。核对后可将 JSON 文件交给开发者配置同步。
            </p>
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
                <small>本机程序只向上方官方地址发送密钥，不保存密钥。</small>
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
