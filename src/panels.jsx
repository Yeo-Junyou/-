import { DesktopAlerts } from './desktop-alerts'
import React, { useState, useEffect } from 'react'
import { Copy, ChevronRight, BellRing, MonitorSmartphone, LogOut, ArrowRight } from 'lucide-react'
import {
  stores,
  platforms,
  Dialog,
  Link,
  local,
  fmt,
  tips,
  timeHint,
  Product,
  statusNames,
  ShopIcon,
  Rating,
  keyOf,
} from './ui'

const text = (p) => p?.trim() || ''
const field = (name, label, value = '', props = {}) => (
  <label>
    {label}
    <input name={name} defaultValue={value ?? ''} {...props} />
  </label>
)
const dt = (name, label, ms, props) =>
  field(name, label, local(ms), { type: 'datetime-local', ...props })
const options = (dict) =>
  Object.entries(dict).map(([k, v]) => (
    <option key={k} value={k}>
      {v}
    </option>
  ))
const idProps = {
  maxLength: 80,
  pattern: '[A-Za-z0-9_\\-]+',
  title: '使用字母、数字、下划线或短横线',
}
function StoreSelect({ value, onChange }) {
  return (
    <select aria-label="选择店铺" name="shop" defaultValue={value} onChange={onChange}>
      {options(stores)}
    </select>
  )
}
function Footer({ close, label = '保存' }) {
  return (
    <div className="footer">
      <button type="button" onClick={close}>
        取消
      </button>
      <button className="primary">{label}</button>
    </div>
  )
}
function Note() {
  return <p className="note">演示环境仅供试用，请勿填写真实订单或个人资料。</p>
}
export function OrderForm({ data, order: o, pdd, close, shop, save }) {
  const [busy, lock] = useState(false)
  async function submit(e) {
    e.preventDefault()
    if (busy) return
    const p = Object.fromEntries(new FormData(e.currentTarget))
    p.shop = o?.shop || p.shop
    p.id = text(p.id)
    p.modified = o?.modified
    p.sent = !!p.sent
    if (o && local(o.created) === p.created) p.created = o.created
    if (o && local(o.paid) === p.paid) p.paid = o.paid
    if (o && local(o.deadline) === p.deadline) p.deadline = o.deadline
    lock(true)
    await save('order', p, '订单关联已保存')
    lock(false)
  }
  return (
    <Dialog title={o ? '编辑关联订单' : '添加订单'} close={close}>
      <form onSubmit={submit}>
        {data.demo && <Note />}
        <h3>
          TikTok Shop <small>马来西亚时间 · UTC+8</small>
        </h3>
        <div className="grid">
          <label>
            所属店铺{o ? <input readOnly value={stores[o.shop]} /> : <StoreSelect value={shop} />}
          </label>
          {field('id', 'TikTok 订单号 *', o?.id, { ...idProps, required: true, readOnly: !!o })}
        </div>
        {field('title', '商品名称', o?.title, {
          maxLength: 240,
          placeholder: '例如 小熊印花纯棉短袖',
        })}
        <div className="grid">
          {dt('created', '下单时间 *', o?.created || data.now, { required: true })}
          {dt('deadline', '发货截止时间', o?.deadline)}
        </div>
        <h3>货叮咚与末端物流</h3>
        <div className="grid">
          {field('hdd', '货叮咚单号', o?.hdd, idProps)}
          {field('tracking', '末端运单号', o?.tracking, idProps)}
        </div>
        <label>
          TikTok 履约状态
          <select name="status" defaultValue={o?.status || 'pending'}>
            {options(statusNames)}
          </select>
        </label>
        <h3>拼多多采购</h3>
        <div className="grid">
          {field('pdd', '拼多多订单号', pdd || o?.pdd, idProps)}
          {dt('paid', '实际付款时间', pdd ? null : o?.paid)}
        </div>
        <label className="tick">
          <input type="checkbox" name="sent" defaultChecked={pdd ? false : o?.sent} />
          拼多多商家已发货
        </label>
        {o?.pdd && <p>更换采购单时，请同时核对付款时间和商家发货状态。</p>}
        <Footer close={close} label={busy ? '保存中…' : '保存订单'} />
      </form>
    </Dialog>
  )
}
export function Detail({ data, a, o, close, open, edit, save, message }) {
  return (
    <Dialog title={a.title} close={close}>
      <div className="inline info">
        {o ? <Product order={o} /> : <ShopIcon shop={a.shop} />}
        <div className="desc">
          <strong>{o?.title || stores[a.shop]}</strong>
          <small>
            {stores[a.shop]} · {timeHint(a, data.now)}
          </small>
        </div>
      </div>
      <p className="note">{tips[a.kind]}</p>
      {o && (
        <>
          <div className="detail">
            {[
              ['TikTok 订单号', o.id],
              ['发货截止', fmt(o.deadline)],
              ['履约状态', statusNames[o.status]],
              ['货叮咚单号', o.hdd],
              ['拼多多订单号', o.pdd],
              ['拼多多付款', fmt(o.paid)],
              ['商家发货', o.pdd ? (o.sent ? '已发货' : '未发货') : '未关联'],
              ['末端运单号', o.tracking],
            ].map(([k, v]) => (
              <div className="row" key={k}>
                <span>{k}</span>
                <b>
                  {v || '未关联'}
                  {v && k.endsWith('号') && (
                    <button
                      className="bare"
                      aria-label={'复制' + k}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(v)
                          message('已复制')
                        } catch {
                          message('请长按单号复制')
                        }
                      }}
                    >
                      <Copy size={14} />
                    </button>
                  )}
                </b>
              </div>
            ))}
          </div>
          <div className="platforms">
            {Object.keys(platforms).map((id) => (
              <Link key={id} id={id} />
            ))}
          </div>
        </>
      )}
      <div className="footer">
        <button
          onClick={() => save('dismiss', { id: a.id, done: !a.done }, a.done ? '已恢复' : '已处理')}
        >
          {a.done ? '恢复提醒' : '标为已处理'}
        </button>
        <button
          className="primary"
          onClick={() => (o ? edit(o) : open({ type: 'score', shop: a.shop }))}
        >
          {o ? '编辑关联订单' : '更新评分'}
        </button>
      </div>
    </Dialog>
  )
}
export function Import({ close, data, save }) {
  const [csv, setCsv] = useState(''),
    [error, setError] = useState('')
  return (
    <Dialog title="导入订单 CSV" close={close}>
      {data.demo && <Note />}
      <p>
        请按模板整理 UTF-8 表格，单号列设为文本。每行用店铺和 TikTok 订单号关联，留空的列保留原值。
      </p>
      <a className="textlink" href="/api/template.csv" download>
        下载空白模板 ↓
      </a>
      <p>
        shop 填 kids（童装店）或 women（女装店）。日期用马来西亚时间 YYYY-MM-DD HH:mm。sent 填 1
        表示商家已发货，0 表示未发货。
      </p>
      <details>
        <summary>查看履约状态代码</summary>
        <p>
          {Object.entries(statusNames)
            .map(([k, v]) => k + ' ' + v)
            .join('、')}
        </p>
      </details>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save('import', { csv })
        }}
      >
        <label>
          选择文件
          <input
            type="file"
            required
            accept=".csv,text/csv"
            onChange={async (e) => {
              setCsv('')
              setError('')
              const f = e.target.files[0]
              if (!f) return
              if (f.size > 900000) return setError('请拆分至 900 KB 以内')
              setCsv(await f.text())
            }}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="footer">
          <button type="button" onClick={close}>
            取消
          </button>
          <button className="primary" disabled={!csv}>
            确认导入
          </button>
        </div>
      </form>
    </Dialog>
  )
}
export function Share({ data, pdd, edit, close }) {
  return (
    <Dialog title="关联拼多多采购单" close={close}>
      <p>
        {pdd
          ? '识别到单号 ' + pdd + '，请核对并选择对应的 TikTok 订单。'
          : '未识别到完整采购单号，请选择订单并手动粘贴。'}
      </p>
      {data.orders
        .filter((o) => !o.pdd && o.status === 'pending')
        .map((o) => (
          <button className="shoprow" key={keyOf(o)} onClick={() => edit(o, pdd)}>
            <Product order={o} />
            <div className="desc">
              <strong>{o.title || '未命名商品'}</strong>
              <small>
                {stores[o.shop]} · {o.id}
              </small>
            </div>
            <ChevronRight size={18} />
          </button>
        ))}
      <button className="primary" onClick={() => edit(null, pdd)}>
        新建关联订单
      </button>
    </Dialog>
  )
}
export function Score({ data, editing, close, save, chosen, open }) {
  const { config, scores, orders } = data
  if (editing)
    return (
      <Dialog title={stores[editing] + ' · 更新评分'} close={close}>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save('score', { shop: editing, value: Number(e.target.score.value) })
          }}
        >
          <p>
            请在卖家中心核对该店当前的 5 分制店铺表现分。
            {data.demo ? '当前只会保存为演示数据。' : ''}
          </p>
          {field('score', '店铺评分', scores[editing]?.value, {
            type: 'number',
            step: 0.01,
            min: 0,
            max: 5,
            required: true,
          })}
          <Footer close={close} />
        </form>
      </Dialog>
    )
  return (
    <>
      <div className="grid scoregrid">
        {chosen.map((s) => {
          const c = config[s],
            score = scores[s],
            work = orders.filter((o) => o.shop === s)
          const late = work.filter(
            (o) => o.status === 'pending' && o.deadline && o.deadline <= data.now,
          ).length
          const fail = work.filter((o) => o.status === 'failed').length
          return (
            <section className="card scorecard" key={s}>
              <div className="row">
                <div className="inline">
                  <ShopIcon shop={s} />
                  <h2>{stores[s]}</h2>
                </div>
                <button onClick={() => open({ type: 'score', shop: s })}>更新评分</button>
              </div>
              <div className="scoreline">
                <Rating score={score} />
                <span>个人目标 {c.target.toFixed(2)} 分</span>
              </div>
              <p>
                {score ? '上次记录 ' + fmt(score.at) : '尚未录入'}{' '}
                {score && score.value < c.target && ' · 低于目标'}
              </p>
              <div className="tip">
                <BellRing size={17} />
                {c.review
                  ? '每日 ' + String(c.reviewHour).padStart(2, '0') + ':00 复查'
                  : '复查提醒已关闭'}
              </div>
              <h3>当前订单里要跟进的事</h3>
              <p>
                逾期待发货 {late} 单，派送失败 {fail} 单。
                {late
                  ? '优先核实发货扫描和交接凭证。'
                  : fail
                    ? '联系承运商，确认二次派送。'
                    : '复核缺货、取消与退货原因。'}
              </p>
              <p>
                {s === 'kids'
                  ? '检查童装尺码表的身高范围、面料和洗后缩水说明，核对同款不同供应商的实测尺寸。'
                  : '核对女装实测胸围、腰围、裙长及实物色差，针对尺码退货更新商品说明。'}
              </p>
            </section>
          )
        })}
      </div>
      <section className="card guide">
        <h2>每日检查清单</h2>
        <h3>发货与取消</h3>
        <p>
          检查卖家中心的逾期、卖家责任取消和缺货记录。在采购前确认库存与交期，给货代收货和揽收留出时间。
        </p>
        <h3>商品体验</h3>
        <p>
          按 SKU
          归类差评和退货原因。高频问题先核对实物与详情页，再决定补充说明、更换货源或暂停销售。
        </p>
        <h3>客服与售后</h3>
        <p>处理未回复咨询和售后申请。对首派失败的订单，使用平台站内信沟通并跟踪重派结果。</p>
        <p className="note">
          以上为运营建议，评分来自手动记录。个人目标与平台考核分开管理，具体指标和规则以马来西亚卖家中心为准。
        </p>
        <Link id="tt">打开 TikTok 卖家中心</Link>
      </section>
    </>
  )
}
export function Connections({ close, chosen, data, open }) {
  return (
    <Dialog title="平台连接" close={close}>
      {data.demo && <Note />}
      {Object.keys(platforms).map((id) => (
        <section className="integration" key={id}>
          <Link id={id} />
          <p>
            {id === 'tt'
              ? '在服务端分别配置两家店铺的访问令牌和 shop_cipher 后，定时读取订单。已授权货叮咚的店铺也可以走货叮咚数据源。'
              : id === 'hdd'
                ? '在货叮咚「系统 → 开放平台 → MCP 管理」确认已开通。先检测工具，再核对两家店铺和订单字段。'
                : '优先从货叮咚同步已关联的采购信息。也可从拼多多复制订单号和付款时间到订单关联页，发货后更新勾选。'}
          </p>
          {id === 'hdd' && (
            <button
              type="button"
              className="inspectEntry"
              onClick={() => open({ type: 'inspect' })}
            >
              {data.hddCheck ? '检测货叮咚连接' : '查看 MCP 接入步骤'}
              <ArrowRight size={16} />
            </button>
          )}
          {id === 'hdd' && data.desktop && (
            <button className="inspectEntry" onClick={() => open({ type: 'monitor' })}>
              管理店铺订单查询 <ArrowRight size={16} />
            </button>
          )}
          {chosen.map((s) => {
            const sync = data.sync[s + ':' + id],
              bridge = data.bridge[s + ':' + id]
            return (
              <div key={s} className="row">
                <span>{stores[s]}</span>
                <small>
                  {data.demo
                    ? '演示 · 未连接'
                    : sync?.failed
                      ? '同步失败 ' + fmt(sync.failed)
                      : sync?.success
                        ? '最近同步 ' + fmt(sync.success)
                        : bridge
                          ? '收到事件 ' + fmt(bridge)
                          : sync
                            ? '等待首次同步'
                            : id === 'pdd'
                              ? '手动或关联采购'
                              : '未配置直连'}
                </small>
              </div>
            )
          })}
        </section>
      ))}
      <p>打开平台入口不会自动授权。请勿把平台密码或密钥填入订单信息。</p>
    </Dialog>
  )
}
async function device() {
  if (!navigator.serviceWorker || !('PushManager' in window) || !('Notification' in window))
    throw Error('此浏览器不支持推送，请使用 HTTPS 或安装到手机主屏幕')
  return navigator.serviceWorker.ready
}
async function currentSub() {
  return (await device()).pushManager.getSubscription()
}
export function Settings({
  desktopAlerts,
  data,
  shop,
  save,
  open,
  request,
  refresh,
  message,
  fail,
}) {
  const [s, select] = useState(shop),
    [on, toggle] = useState(false),
    [busy, setBusy] = useState(false)
  const config = data.config[s]
  useEffect(() => {
    currentSub()
      .then((sub) => toggle(!!sub))
      .catch(() => {})
  }, [])
  async function notify(type) {
    if (busy) return
    setBusy(true)
    try {
      if (type === 'logout') {
        let sub
        try {
          sub = await currentSub()
        } catch {}
        await request('logout', { endpoint: sub?.endpoint })
        if (sub) await sub.unsubscribe()
        location.reload()
        return
      }
      if (!('Notification' in window))
        throw Error('请使用支持推送的浏览器，iPhone 需先添加到主屏幕')
      if (type !== 'off' && (await Notification.requestPermission()) !== 'granted')
        throw Error('请在系统设置中允许此网站发送通知')
      const reg = await device()
      if (data.demo) {
        await reg.showNotification('包裹铃 · 本机测试', {
          body: '这是演示通知，未连接真实店铺。',
          icon: '/icon-192.png',
        })
        message('已请求显示本机通知')
        return
      }
      let sub = await reg.pushManager.getSubscription()
      if (type === 'off') {
        if (sub) {
          await request('unsubscribe', { endpoint: sub.endpoint })
          await sub.unsubscribe()
        }
        toggle(false)
        message('本机通知已关闭')
      } else {
        if (!sub)
          sub = await reg.pushManager.subscribe({
            applicationServerKey: data.pushKey,
            userVisibleOnly: true,
          })
        await request('subscribe', sub.toJSON())
        toggle(true)
        if (type === 'test') {
          await request('test', { endpoint: sub.endpoint })
          message('推送服务已接受测试请求')
        } else message('已开启本机通知')
      }
      refresh()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="settings">
      <section className="card">
        <div className="row">
          <h2>店铺提醒规则</h2>
          <StoreSelect value={s} onChange={(e) => select(e.target.value)} />
        </div>
        <form
          key={s}
          onSubmit={(e) => {
            e.preventDefault()
            const p = Object.fromEntries(new FormData(e.currentTarget))
            save(
              'config',
              { ...p, shop: s, review: !!p.review, newOrders: !!p.newOrders },
              '已保存' + stores[s] + '的规则',
            )
          }}
        >
          <label className="tick">
            <input name="newOrders" type="checkbox" defaultChecked={config.newOrders} />
            TikTok 新订单提醒
          </label>
          {field('lead', '发货截止前提前提醒（小时）', config.lead, {
            type: 'number',
            step: 1,
            min: 1,
            max: 72,
            required: true,
          })}
          {field('purchase', '拼多多付款后仍未发货（小时）', config.purchase, {
            type: 'number',
            step: 1,
            min: 1,
            max: 168,
            required: true,
          })}
          <p>首派失败和发货逾期自动提醒。确认处理后，同一阶段不再重复推送。</p>
          <label className="tick">
            <input name="review" type="checkbox" defaultChecked={config.review} />
            每日评分复查与低分提醒
          </label>
          <div className="grid">
            {field('reviewHour', '每日复查时间（0–23 时）', config.reviewHour, {
              type: 'number',
              min: 0,
              max: 23,
              required: true,
            })}
            {field('target', '个人目标分（1–5）', config.target, {
              type: 'number',
              step: 0.01,
              min: 1,
              max: 5,
              required: true,
            })}
          </div>
          <button className="primary">保存{stores[s]}规则</button>
        </form>
      </section>
      <div className="rail">
        <section className="card">
          <h2 className="inline">
            <MonitorSmartphone size={21} />
            {data.desktop ? '电脑通知' : '手机与电脑通知'}
          </h2>
          {data.desktop ? (
            <DesktopAlerts alerts={desktopAlerts} />
          ) : (
            <>
              <p>
                {data.demo
                  ? '演示环境可以测试本机通知，不会发送真实订单推送。'
                  : !data.pushKey
                    ? '服务端尚未配置 PUSH_SUBJECT，当前仅支持站内提醒。'
                    : '已订阅 ' + data.devices + ' 台设备。请在每台设备上分别开启。'}
              </p>
              {data.lastPushFailure && (
                <p className="error">上次推送异常 {fmt(data.lastPushFailure)}，请发送测试确认。</p>
              )}
              <div className="actions">
                {data.demo ? (
                  <button disabled={busy} onClick={() => notify('test')}>
                    测试本机通知
                  </button>
                ) : (
                  data.pushKey && (
                    <>
                      <button
                        disabled={busy}
                        className={on ? '' : 'primary'}
                        onClick={() => notify(on ? 'off' : 'on')}
                      >
                        {on ? '关闭本机通知' : '开启本机通知'}
                      </button>
                      {on && (
                        <button disabled={busy} onClick={() => notify('test')}>
                          发送测试
                        </button>
                      )}
                    </>
                  )
                )}
              </div>
              <h3>安装到手机</h3>
              <p>
                iPhone 使用 iOS 16.4 或更新版本，在 Safari 里点分享 →
                添加到主屏幕，从桌面图标打开后允许通知。安卓和电脑可使用 Chrome 的安装应用功能。
              </p>
              <p>推送需要持续运行的 HTTPS 服务，并受浏览器及系统省电影响。</p>
            </>
          )}
        </section>
        <section className="card">
          <div className="row">
            <h2>数据来源</h2>
            <button className="subtle" onClick={() => open({ type: 'connections' })}>
              管理连接 <ArrowRight size={15} />
            </button>
          </div>
          {Object.keys(platforms).map((id) => (
            <Link key={id} id={id} />
          ))}
          {data.demo && <Note />}
          {!data.demo && (
            <button disabled={busy} onClick={() => notify('logout')}>
              <LogOut size={16} />
              退出本机
            </button>
          )}
        </section>
      </div>
    </div>
  )
}
