import { createPortal } from 'react-dom'
import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  LayoutDashboard,
  Boxes,
  ChartNoAxesCombined,
  Settings2,
  ChevronDown,
  ChevronRight,
  ArrowRight,
  RefreshCw,
  Plus,
  Search,
  Upload,
  Check,
  Undo2,
  ShoppingBag,
  PackageOpen,
  Truck,
  Clock3,
  Store,
  BellRing,
} from 'lucide-react'
import {
  Brand,
  Flag,
  ShopIcon,
  Link,
  Product,
  Empty,
  Rating,
  stores,
  platforms,
  statusNames,
  local,
  date,
  keyOf,
  timeHint,
  PlatformIcon,
} from './ui'
import { OrderForm, Settings, Score, Import, Detail, Connections, Share } from './panels'
import { OrderSync } from './order-sync'
import { HddInspector } from './inspector'
import { OrderImport } from './order-import'
import { useDesktopAlerts } from './desktop-alerts'
import './style.css'

const pages = [
  ['今日概览', LayoutDashboard],
  ['订单关联', Boxes],
  ['店铺表现', ChartNoAxesCombined],
  ['提醒设置', Settings2],
]
const groups = [
  ['新订单', ShoppingBag, ['new'], 'blue'],
  ['发货预警', Clock3, ['late', 'due', 'missing'], 'red'],
  ['采购超时', PackageOpen, ['purchase', 'payment'], 'amber'],
  ['首派未签收', Truck, ['failed'], 'violet'],
]
const color = (k) => groups.find((g) => g[2].includes(k))?.[3] || 'amber'
export async function request(path, body) {
  const res = await fetch(
    '/api/' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store' },
  )
  const result = await res.json()
  if (!res.ok) throw Object.assign(new Error(result.error || '操作失败'), { code: res.status })
  return result
}

function Login({ login, error }) {
  return (
    <main className="login">
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault()
          login(e.target.password.value)
        }}
      >
        <Brand />
        <h2>登录双店工作台</h2>
        <label>
          个人访问密码
          <input name="password" autoComplete="current-password" required type="password" />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary">登录</button>
      </form>
    </main>
  )
}
function App() {
  const [data, setData] = useState(),
    [page, setPage] = useState(0),
    [shop, setShop] = useState('all'),
    [toaster, toast] = useState(''),
    [loginError, setLoginError] = useState(''),
    [offline, setOffline] = useState(false)
  const [modal, open] = useState(null),
    [group, filter] = useState(-1),
    [handled, setHandled] = useState(false)
  const [query, setQuery] = useState(''),
    [status, setStatus] = useState(''),
    [loading, setLoading] = useState(false)
  const version = useRef(0),
    timers = useRef({})
  function message(text) {
    toast(text)
    clearTimeout(timers.current.toast)
    timers.current.toast = setTimeout(() => toast(''), 3600)
  }
  function fail(err) {
    message(err.message || '操作失败，请稍后重试')
  }
  async function refresh(visible = false) {
    const n = ++version.current
    if (visible) setLoading(true)
    try {
      const result = await request('state')
      if (n !== version.current) return
      setData(result)
      setOffline(false)
      if (visible) message('已刷新本地订单和提醒')
      if (location.hash.startsWith('#share=')) {
        open({ type: 'share', pdd: location.hash.slice(7).match(/^\d{6}-\d{8,30}$/)?.[0] || '' })
        history.replaceState({}, '', location.pathname)
      }
    } catch (e) {
      if (n !== version.current) return
      if (e.code === 401) {
        setData(null)
        open(null)
      } else setOffline(true)
    } finally {
      if (visible) setTimeout(() => setLoading(false), 500)
    }
  }
  useEffect(() => {
    const launch = location.hash.match(/^#launch=([a-zA-Z0-9_-]{43})$/)
    if (launch && location.hostname === '127.0.0.1') {
      history.replaceState({}, '', location.pathname)
      request('login', { password: launch[1] })
        .then(async () => {
          await refresh()
          open({ type: 'inspect' })
        })
        .catch(() => {
          setLoginError('本机链接已失效，请关闭窗口并重新启动包裹铃。')
          setData(null)
        })
    } else refresh()
    const update = () => refresh()
    const timer = setInterval(update, 15000)
    window.addEventListener('focus', update)
    navigator.serviceWorker?.addEventListener('message', update)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', update)
      navigator.serviceWorker?.removeEventListener('message', update)
    }
  }, [])
  async function login(password) {
    try {
      await request('login', { password })
      setLoginError('')
      await refresh()
    } catch (e) {
      setLoginError(e.message)
    }
  }
  async function save(path, p, success = '已保存') {
    try {
      const r = await request(path, p)
      open(null)
      message(r.count ? '已导入 ' + r.count + ' 条记录' : success)
      await refresh()
      return true
    } catch (e) {
      fail(e)
      return false
    }
  }
  function go(i) {
    setPage(i)
    filter(-1)
    setHandled(false)
    setQuery('')
    setStatus('')
    open(null)
    window.scrollTo(0, 0)
  }
  const desktopAlerts = useDesktopAlerts(data, message)
  if (data === null) return <Login login={login} error={loginError} />
  if (!data)
    return (
      <main className="login">
        <Brand />
        {offline ? <button onClick={() => refresh()}>连接失败，点此重试</button> : '正在读取订单…'}
      </main>
    )
  const { orders, alerts, now, config, scores, demo } = data
  const match = (o) => shop === 'all' || shop === o.shop
  const orderById = new Map(orders.map((o) => [keyOf(o), o]))
  const listed = orders
    .filter(match)
    .filter((o) => !status || o.status === status)
    .filter((o) =>
      [o.id, o.title, o.pdd, o.hdd, o.tracking]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
    )
  const pending = alerts.filter(match).filter((a) => !a.done)
  const shown = alerts
    .filter(match)
    .filter((a) => !!a.done === handled && (group < 0 || groups[group][2].includes(a.kind)))
  const chosen = Object.keys(stores).filter((s) => shop === 'all' || s === shop)
  const storeSelect = (
    <label className="store-select">
      <Store size={17} />
      <select
        aria-label="店铺筛选"
        value={shop}
        onChange={(e) => {
          setShop(e.target.value)
          filter(-1)
        }}
      >
        <option value="all">全部店铺</option>
        {Object.entries(stores).map(([k, v]) => (
          <option value={k} key={k}>
            {v}
          </option>
        ))}
      </select>
      <ChevronDown size={15} />
    </label>
  )
  const close = () => open(null)
  const edit = (o, pdd) => open({ type: 'edit', o, pdd })
  const context = {
    desktopAlerts,
    data,
    save,
    fail,
    open,
    edit,
    go,
    message,
    refresh,
    close,
    request,
    shop: shop === 'all' ? 'kids' : shop,
  }
  const showConnections = () => open({ type: 'connections' })
  const syncIssue = Object.values(data.sync).some((s) => s.failed)
  return (
    <div className="app">
      <aside>
        <div className="logo">
          <Brand />
          {demo && <span className="demo">演示</span>}
        </div>
        <nav>
          {pages.map(([label, I], i) => (
            <button key={label} onClick={() => go(i)} className={page === i ? 'active' : ''}>
              <I size={20} />
              {label}
              {i === 0 && pending.length > 0 && <em>{pending.length}</em>}
            </button>
          ))}
        </nav>
        <section className="quick">
          <h4>平台快捷入口</h4>
          {Object.keys(platforms).map((id) => (
            <Link key={id} id={id} />
          ))}
        </section>
        <div className="region">
          <Flag />
          <div>
            马来西亚<small>MYT · UTC+8</small>
          </div>
        </div>
      </aside>
      <main className="workspace">
        <div className="mobilebar">
          <Brand />
          {demo && <span className="demo">演示</span>}
          <span className="stretch" />
          {storeSelect}
        </div>
        <header>
          <div>
            <h1>{pages[page][0]}</h1>
            <div className="date">
              {date(now)} <span>·</span> 马来西亚时间 {local(now).slice(11)}
            </div>
          </div>
          <div className="actions">
            {storeSelect}
            <button
              className="square"
              title="刷新工作台"
              aria-label="刷新工作台"
              onClick={() => refresh(true)}
            >
              <RefreshCw size={17} className={loading ? 'spin' : ''} />
            </button>
            {page < 2 && (
              <button className="primary" onClick={() => edit()}>
                <Plus size={18} />
                添加订单
              </button>
            )}
          </div>
        </header>
        {offline && <div className="warn">暂时无法连接服务器，当前为上次加载的订单。</div>}
        {data.monitor && (data.monitor.active || data.monitor.error) && (
          <button
            className={'monitorBar ' + (data.monitor.error ? 'monitorError' : '')}
            onClick={() => open({ type: 'monitor' })}
          >
            <RefreshCw size={16} />
            {data.monitor.error
              ? '货叮咚查询已暂停 · 查看原因'
              : '货叮咚 · ' +
                (data.monitor.busy ? '读取中' : data.monitor.stores.length + ' 家店每 5 分钟查询') +
                ' · 本次跳过 ' +
                data.monitor.stores.reduce((n, s) => n + s.skipped, 0) +
                ' 单 · 管理'}
            <ChevronRight size={16} />
          </button>
        )}
        {syncIssue && (
          <button className="warn" onClick={showConnections}>
            部分平台同步失败，请检查连接和授权有效期。查看详情 →
          </button>
        )}
        {page === 0 && (
          <>
            <section className="hero">
              <img src="/courier.svg" className="courier" alt="" />
              <div className="summary">
                <h2>待处理提醒</h2>
                <strong>{pending.length}</strong>
                <span>条</span>
              </div>
              <div className="metrics">
                {groups.map(([label, I, kinds, c], i) => (
                  <button
                    className={group === i ? 'selected' : ''}
                    key={label}
                    onClick={() => {
                      setHandled(false)
                      filter(group === i ? -1 : i)
                    }}
                  >
                    <span>
                      <I size={17} className={c} />
                      {label}
                    </span>
                    <b>{pending.filter((a) => kinds.includes(a.kind)).length}</b>
                  </button>
                ))}
              </div>
            </section>
            <div className="columns">
              <section className="card list">
                <div className="row cardhead">
                  <h2>提醒清单</h2>
                  <div className="switch">
                    {['待处理', '已处理'].map((t, i) => (
                      <button
                        key={t}
                        className={handled === !!i ? 'chosen' : ''}
                        onClick={() => {
                          setHandled(!!i)
                          filter(-1)
                        }}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="chips">
                  {['全部', ...groups.map((g) => g[0])].map((t, i) => (
                    <button
                      key={t}
                      className={i - 1 === group ? 'chosen' : ''}
                      onClick={() => filter(i - 1)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                {!shown.length && (
                  <Empty>{handled ? '暂无已处理的有效提醒' : '当前没有待处理提醒'}</Empty>
                )}
                {shown.map((a) => {
                  const o = orderById.get(a.order)
                  return (
                    <article className="item" key={a.id}>
                      <button className="itembody" onClick={() => open({ type: 'detail', a, o })}>
                        {o ? <Product order={o} /> : <ShopIcon shop={a.shop} />}
                        <div className="desc">
                          <strong>{o?.title || (o ? 'TikTok 订单' : '店铺评分复查')}</strong>
                          <small>
                            {stores[a.shop]}
                            {o && (
                              <>
                                {' '}
                                <span>·</span> #{o.id}
                              </>
                            )}
                          </small>
                        </div>
                        <div className="tagblock">
                          <span className={'tag ' + (a.kind === 'due' ? 'amber' : color(a.kind))}>
                            {a.title}
                          </span>
                          <small>{timeHint(a, now)}</small>
                        </div>
                      </button>
                      <button
                        className="complete"
                        title={a.done ? '恢复提醒' : '标为已处理'}
                        aria-label={(a.done ? '恢复提醒' : '标为已处理') + a.title}
                        onClick={() =>
                          save(
                            'dismiss',
                            { id: a.id, done: !a.done },
                            a.done ? '已恢复提醒' : '已处理，可在已处理列表中恢复',
                          )
                        }
                      >
                        {a.done ? <Undo2 size={16} /> : <Check size={17} />}
                      </button>
                    </article>
                  )
                })}
              </section>
              <div className="rail">
                <section className="card">
                  <div className="row cardhead">
                    <h2>店铺表现</h2>
                    <button className="subtle" onClick={() => go(2)}>
                      详情 <ArrowRight size={15} />
                    </button>
                  </div>
                  {chosen.map((s) => (
                    <button
                      key={s}
                      className="shoprow"
                      onClick={() => open({ type: 'score', shop: s })}
                    >
                      <ShopIcon shop={s} />
                      <div className="desc">
                        <strong>{stores[s]}</strong>
                        <small>{pending.filter((a) => a.shop === s).length} 条待处理</small>
                      </div>
                      <Rating score={scores[s]} />
                    </button>
                  ))}
                  <div className="tip">
                    <BellRing size={17} />
                    <span>
                      {demo ? '评分为演示数据，点击店铺可更新。' : '评分由你记录，以卖家中心为准。'}
                    </span>
                  </div>
                </section>
                <section className="card channels">
                  <div className="row cardhead">
                    <h2>平台连接</h2>
                    <button className="subtle" onClick={showConnections}>
                      管理 <ArrowRight size={15} />
                    </button>
                  </div>
                  {Object.entries(platforms).map(([id, [name]]) => {
                    const all = chosen.map((s) => data.sync[s + ':' + id])
                    const label = demo
                      ? '演示数据'
                      : all.some((t) => t?.failed)
                        ? '同步异常'
                        : all.every((t) => t?.success)
                          ? '已同步'
                          : all.some((t) => t?.success)
                            ? '部分同步'
                            : chosen.some((s) => data.bridge[s + ':' + id])
                              ? '收到事件'
                              : all.some(Boolean)
                                ? '等待同步'
                                : id === 'pdd'
                                  ? '手动关联'
                                  : '待配置'
                    return (
                      <button key={id} className="conn" onClick={showConnections}>
                        <PlatformIcon id={id} />
                        {name}
                        <span className={'status ' + (label === '已同步' ? 'ok' : '')}>
                          {label}
                        </span>
                      </button>
                    )
                  })}
                </section>
                <button className="card setup" onClick={() => go(3)}>
                  <span className="nicon">
                    <BellRing size={19} />
                  </span>
                  <div className="desc">
                    <strong>{data.desktop ? '本次电脑通知' : '手机与电脑通知'}</strong>
                    <small>
                      {data.desktop
                        ? desktopAlerts.enabled
                          ? '已开启'
                          : '待开启'
                        : demo
                          ? '试用本机通知'
                          : data.devices + ' 台设备订阅'}
                    </small>
                  </div>
                  <ChevronRight size={18} />
                </button>
              </div>
            </div>
          </>
        )}
        {page === 1 && (
          <section className="card orders">
            <div className="tools">
              <label className="search">
                <Search size={18} />
                <input
                  placeholder="搜索商品名、订单号或运单号"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <select
                aria-label="履约状态"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">全部状态</option>
                {Object.entries(statusNames).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <button onClick={() => open({ type: data.desktop ? 'table' : 'import' })}>
                <Upload size={16} />
                {data.desktop ? '导入订单表' : '导入 CSV'}
              </button>
            </div>
            <div className="orderrow legend">
              <span>商品 / 店铺（{listed.length}）</span>
              <span>TikTok 订单</span>
              <span>货叮咚单号</span>
              <span>拼多多采购单</span>
              <span>履约状态</span>
            </div>
            {listed.map((o) => (
              <button className="orderrow" key={keyOf(o)} onClick={() => edit(o)}>
                <div className="inline">
                  <Product order={o} />
                  <div className="desc">
                    <strong>{o.title || '未命名商品'}</strong>
                    <small>{stores[o.shop]}</small>
                  </div>
                </div>
                <span>
                  <i>TikTok</i>
                  {o.id}
                </span>
                <span>
                  <i>货叮咚</i>
                  {o.hdd || '待关联'}
                </span>
                <span>
                  <i>拼多多</i>
                  {o.pdd || '待关联'}
                  {o.pdd && <small>{o.sent ? '商家已发货' : '商家未发货'}</small>}
                </span>
                <span className="tag blue">{statusNames[o.status]}</span>
                <ChevronRight size={16} />
              </button>
            ))}
            {!listed.length && <Empty>没有匹配的订单</Empty>}
          </section>
        )}
        {page === 2 && <Score {...context} chosen={chosen} />}
        {page === 3 && <Settings {...context} key={shop} />}
      </main>
      {modal?.type === 'edit' && <OrderForm {...context} order={modal.o} pdd={modal.pdd} />}
      {modal?.type === 'score' && <Score {...context} editing={modal.shop} />}
      {modal?.type === 'table' && data.desktop && <OrderImport {...context} />}
      {modal?.type === 'import' && <Import {...context} />}
      {modal?.type === 'detail' && <Detail {...context} {...modal} />}
      {modal?.type === 'connections' && <Connections {...context} chosen={chosen} />}
      {modal?.type === 'monitor' && data.desktop && <OrderSync {...context} />}
      {modal?.type === 'inspect' && <HddInspector {...context} />}
      {modal?.type === 'share' && <Share {...context} pdd={modal.pdd} />}
      {toaster &&
        createPortal(
          <div className="toast" role="status">
            {toaster}
          </div>,
          (modal && document.getElementById('messages')) || document.body,
        )}
    </div>
  )
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
createRoot(document.getElementById('root')).render(<App />)
