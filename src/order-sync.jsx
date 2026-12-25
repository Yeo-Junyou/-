import React, { useRef, useState } from 'react'
import { ShieldCheck, ArrowRight, RefreshCw, CircleStop, CheckCircle2 } from 'lucide-react'
import { Dialog, ShopIcon, stores, fmt, statusNames } from './ui'

export const question =
  '你好，我想用货叮咚 MCP 为两家马来西亚 TikTok 店铺做订单提醒。请确认 hdd_order_search 是否只查询订单、不会修改任何业务数据。怎样开通仅可查看这两家店订单的子账号？platform 的 TikTok 取值是什么？platform_shop_id 在哪里查看？order_sn 与 order_id 哪个对应 TikTok 订单号？start_date、end_date、order_time 各自使用什么格式和时区？是否允许每 5 分钟按店查询近 7 天订单，有哪些限频要求？'
function Support() {
  const [copied, setCopied] = useState(false)
  return (
    <details className="support">
      <summary>还没确认权限？查看给货叮咚客服的问题</summary>
      <p>{question}</p>
      <button
        type="button"
        className="textlink"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(question)
            setCopied(true)
          } catch {
            setCopied(null)
          }
        }}
      >
        {copied ? '已复制' : copied === null ? '请选中上方文字复制' : '复制问题'}
      </button>
    </details>
  )
}
export function OrderSync({ data, request, close, open, refresh, desktopAlerts }) {
  const [busy, lock] = useState(false),
    [error, warn] = useState(''),
    [sample, show] = useState(null)
  const [identifier, choose] = useState(''),
    [agreed, agree] = useState(false)
  const dialog = useRef(null)
  const info = data.monitor
  function top() {
    dialog.current?.closest('dialog')?.scrollTo(0, 0)
  }
  async function run(action, body) {
    if (busy) return
    warn('')
    lock(true)
    try {
      const response = await request('hdd/orders/' + action, body)
      if (action === 'preview') show(response)
      else {
        show(null)
        choose('')
        agree(false)
      }
    } catch (e) {
      warn(e.message)
      show(null)
      choose('')
      agree(false)
    } finally {
      await refresh()
      lock(false)
      top()
    }
  }
  function check(e) {
    e.preventDefault()
    const form = e.currentTarget
    const values = new FormData(form)
    form.elements.key.value = ''
    run('preview', {
      key: values.get('key').trim(),
      kids: values.get('kids').trim(),
      women: values.get('women').trim(),
      platform: values.get('platform'),
      restricted: values.has('restricted'),
      verified: values.has('verified'),
      confirm: true,
    })
  }
  async function leave() {
    if (busy) return
    if (sample?.ticket) await run('stop', {})
    close()
  }
  const running = info?.active
  return (
    <Dialog title="货叮咚 · 店铺订单" close={leave}>
      <div className="inspect orderSync" ref={dialog}>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {running ? (
          <>
            <div className="privacy">
              <CheckCircle2 size={20} />
              已开启本机查询 · {info.busy ? '正在读取' : '每 5 分钟一次'}
            </div>
            <p>
              最近成功读取 {info.last ? fmt(info.last) : '等待首次完成'}。每次核对最近 7
              个马来西亚自然日。
            </p>
            {info.stores.map((s) => (
              <div key={s.shop} className="syncShop">
                <div className="inline">
                  <ShopIcon shop={s.shop} />
                  <b>{stores[s.shop]}</b>
                </div>
                <p>
                  读取 {s.count} 单 · 更新 {s.updates} 单 · 跳过 {s.skipped} 单
                </p>
              </div>
            ))}
            <p className="note">
              拆包、售后、时间缺失或无法识别的状态需在货叮咚复核。发货截止时间和拼多多进度请手动补充。
            </p>
            <button onClick={desktopAlerts.toggle} className="primary">
              {desktopAlerts.enabled ? '关闭本次电脑通知' : '开启本次电脑通知'}
            </button>
            <button className="stopSync" disabled={busy} onClick={() => run('stop', {})}>
              <CircleStop size={16} />
              停止查询并清除本次密钥
            </button>
            <p>
              保持黑色窗口和当前网页运行。关闭网页不会停止后台查询。请点击停止，或关闭黑色窗口。
            </p>
          </>
        ) : sample ? (
          <>
            <div className="privacy">
              <ShieldCheck size={18} />
              仅预览 · 尚未写入订单
            </div>
            <p>
              请和 TikTok 卖家中心核对店铺、订单尾号、下单时间和状态。下方只显示尾号和马来西亚时间。
            </p>
            {sample.stores.map((s) => (
              <div key={s.shop} className="syncShop">
                <div className="row">
                  <b className="inline">
                    <ShopIcon shop={s.shop} />
                    {stores[s.shop]}
                  </b>
                  <small>
                    预览 {s.valid.length} 单 · 跳过 {s.skipped} 单
                  </small>
                </div>
                {s.valid.length ? (
                  <div className="sampleGrid">
                    <strong>order_sn</strong>
                    <strong>order_id</strong>
                    <strong>下单时间</strong>
                    <strong>状态</strong>
                    {s.valid.map((v, i) => (
                      <React.Fragment key={i}>
                        <span>{v.order_sn}</span>
                        <span>{v.order_id || '—'}</span>
                        <span>{fmt(v.created)}</span>
                        <span>{statusNames[v.status]}</span>
                      </React.Fragment>
                    ))}
                  </div>
                ) : (
                  <p>
                    没有可核对的订单。请检查近 7
                    天是否有订单。有一店为空时请先单独核对另一店，或改用表格导入。
                  </p>
                )}
              </div>
            ))}
            {sample.ready && (
              <>
                <label>
                  与 TikTok 订单号一致的列
                  <select
                    value={identifier}
                    onChange={(e) => {
                      choose(e.target.value)
                      agree(false)
                    }}
                  >
                    <option value="">核对尾号后选择</option>
                    <option value="order_sn">order_sn</option>
                    {sample.canUseId && <option value="order_id">order_id</option>}
                  </select>
                </label>
                <p className="note">
                  预览有效期为 5
                  分钟。启动后按店铺和所选订单号写入本机，保留已录的采购信息和截止时间。只同步最近 7
                  天，较早的订单请另外跟进。
                </p>
                <label className="tick">
                  <input
                    disabled={!identifier}
                    type="checkbox"
                    checked={agreed}
                    onChange={(e) => agree(e.target.checked)}
                  />
                  我已核对所选店铺、单号和时间，并确认允许每 5 分钟查询一次。
                </label>
                <button
                  className="primary"
                  disabled={busy || !identifier || !agreed}
                  onClick={() => run('start', { ticket: sample.ticket, identifier, confirm: true })}
                >
                  <RefreshCw size={16} />
                  {busy ? '正在读取…' : '确认并开启定时查询'}
                </button>
              </>
            )}
            <button disabled={busy} className="stopSync" onClick={() => run('stop', {})}>
              取消预览并清除密钥
            </button>
          </>
        ) : (
          <>
            {!error && info?.error && <p className="error">已停止 · {info.error}</p>}
            <div className="privacy">
              <ShieldCheck size={20} />
              本机单独授权 · 仅调用 hdd_order_search 查询订单
            </div>
            <p>
              工具未声明只读时，请先取得货叮咚对查询用途的确认。请使用只读子账号，不要填写主账号密钥。
            </p>
            <Support />
            <form onSubmit={check} autoComplete="off">
              <div className="grid">
                <label>
                  童装店 · 平台店铺 ID
                  <input name="kids" maxLength={80} placeholder="可先填一家" spellCheck={false} />
                </label>
                <label>
                  女装店 · 平台店铺 ID
                  <input
                    name="women"
                    maxLength={80}
                    placeholder="暂不核对可留空"
                    spellCheck={false}
                  />
                </label>
              </div>
              <small>使用货叮咚里的 platform_shop_id。请勿填写店名、登录账号或订单号。</small>
              <label>
                只读子账号 MCP Key
                <input
                  name="key"
                  type="password"
                  required
                  maxLength={2048}
                  autoComplete="off"
                  placeholder="仅在本机内存中使用"
                />
              </label>
              <details>
                <summary>平台参数（按官方说明调整）</summary>
                <label>
                  TikTok 取值
                  <input name="platform" required defaultValue="tiktok" maxLength={12} />
                </label>
                <small>优先使用目录声明的 TikTok 枚举值。</small>
              </details>
              <label className="tick">
                <input name="restricted" type="checkbox" required />
                我已核实此子账号只有所选店铺的订单查询权限。
              </label>
              <label className="tick">
                <input name="verified" type="checkbox" />
                货叮咚已确认该工具只查询、不修改数据。我同意在目录未声明只读时使用这项确认。
              </label>
              <p className="note">
                预览请求最近 7 天每店最多 5 单。只在确认后保存订单。预览密钥在内存中最多保留 5
                分钟，启用定时查询后保留至停止或程序退出。
              </p>
              <button className="primary" disabled={busy}>
                {busy ? '正在核对…' : '查询并预览订单'}
                <ArrowRight size={16} />
              </button>
              <button
                type="button"
                className="stopSync"
                disabled={busy}
                onClick={() => open({ type: 'table' })}
              >
                尚未确认，先导入订单表
              </button>
            </form>
          </>
        )}
      </div>
    </Dialog>
  )
}
