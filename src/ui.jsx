import React, { useEffect, useRef } from 'react'
import {
  X,
  ArrowUpRight,
  ShoppingBag,
  Heart,
  Box,
  Shirt,
  Star,
  CheckCircle,
} from 'lucide-react'
export const stores = { kids: '童装店', women: '女装店' }
export const platforms = {
  tt: ['TikTok Shop', 'https://seller.tiktokshopglobalselling.com/'],
  hdd: ['货叮咚', 'https://www.huodingdong.com/'],
  pdd: ['拼多多', 'https://mobile.yangkeduo.com/'],
}
export const statusNames = {
  pending: '待发货',
  shipped: '运输中',
  out: '派送中',
  failed: '派送失败',
  delivered: '已签收',
  cancelled: '已取消',
}
export const keyOf = (o) => o.shop + ':' + o.id
export const tips = {
  late: '立即在卖家中心核对揽收扫描和截止时间。向货叮咚或承运商核实异常，保留交接凭证。',
  due: '核对拼多多发货与货叮咚入仓进度，确认可在截止前交接给承运商。',
  failed: '核实失败原因，通过 TikTok 站内信与买家确认方便收件的时段，并联系承运商安排再次派送。',
  purchase: '打开拼多多核实物流并催发，确认能否赶上货代截单。必要时检查备选货源。',
  new: '在卖家中心核对付款、尺码与颜色，确认货源后关联采购单。',
  missing: '请从卖家中心复制订单的实际发货截止时间，补录后才能倒计时。',
  payment: '录入拼多多付款时间后才能计算商家未发货时长。',
  score: '在卖家中心核对店铺表现和异常订单，更新分数并处理主要扣分原因。',
}
export function local(ms) {
  return ms ? new Date(ms + 28800000).toISOString().slice(0, 16) : ''
}
export function fmt(ms) {
  return ms ? local(ms).slice(5).replace('T', ' ') : '未填写'
}
export function date(ms) {
  const d = new Date(ms + 28800000)
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日  星期${'日一二三四五六'[d.getUTCDay()]}`
}
export function elapsed(ms) {
  const m = Math.max(0, Math.floor(Math.abs(ms) / 60000)),
    h = Math.floor(m / 60)
  return h ? `${h}小时${m % 60 ? (m % 60) + '分' : ''}` : m ? m + '分钟' : '不到1分钟'
}
export function timeHint(a, now) {
  const t = elapsed(now - a.when)
  return a.kind === 'late'
    ? '已超 ' + t
    : a.kind === 'due'
      ? '剩余 ' + t
      : a.kind === 'purchase'
        ? '已等 ' + t
        : a.kind === 'score'
          ? fmt(a.when)
          : t + '前'
}
export function Brand() {
  return (
    <div className="brand">
      <img src="/mark.svg" alt="" />
      包裹铃
    </div>
  )
}
export function PlatformIcon({ id }) {
  return (
    <span className={'platform ' + id}>
      {id === 'tt' ? (
        <svg viewBox="0 0 24 24" width="19">
          <path
            fill="white"
            d="M13 2h3a5 5 0 0 0 5 5v3.4a8.5 8.5 0 0 1-5-1.7V16a6.5 6.5 0 1 1-7-6.5v3.4a3.1 3.1 0 1 0 3.6 3.1V2Z"
          />
        </svg>
      ) : id === 'pdd' ? (
        <Heart size={16} fill="white" />
      ) : (
        <Box size={18} />
      )}
    </span>
  )
}
export function Link({ id, children }) {
  return (
    <a className="external" href={platforms[id][1]} target="_blank" rel="noreferrer">
      <PlatformIcon id={id} />
      {children || platforms[id][0]}
      <ArrowUpRight size={15} />
    </a>
  )
}
export function Flag() {
  return (
    <svg width="24" height="16" viewBox="0 0 24 16" aria-label="马来西亚">
      <rect width="24" height="16" fill="#fff" />
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} y={(16 / 7) * i} width="24" height="1.143" fill="#e62e3c" />
      ))}
      <path d="M0 0h12v9H0Z" fill="#202c79" />
      <circle cx="5" cy="4.5" r="3.1" fill="#ffd343" />
      <circle cx="6" cy="4.5" r="2.7" fill="#202c79" />
      <path
        d="m8 2 .5 1.6 1.5-.5-.8 1.4.8 1.4-1.5-.5L8 7l-.5-1.6-1.5.5.8-1.4L6 3.1l1.5.5Z"
        fill="#ffd343"
      />
    </svg>
  )
}
export function ShopIcon({ shop }) {
  return (
    <span className={'shopicon ' + shop}>
      {shop === 'kids' ? <Shirt size={22} /> : <ShoppingBag size={21} />}
    </span>
  )
}
export function Rating({ score }) {
  return (
    <span className="rating">
      <Star fill="#ffb238" stroke="#ffb238" size={16} />
      {score ? score.value.toFixed(2) : '待录入'}
    </span>
  )
}
export function Empty({ children }) {
  return (
    <div className="empty">
      <CheckCircle size={34} />
      {children}
    </div>
  )
}
export function Dialog({ title, close, children }) {
  const ref = useRef()
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <section>
        <div className="row dialogtitle">
          <h2>{title}</h2>
          <button className="bare" aria-label="关闭" onClick={close}>
            <X size={21} />
          </button>
        </div>
        {children}
        <div id="messages" />
      </section>
    </dialog>
  )
}
export function Product({ order: o }) {
  const dress = /裙/.test(o.title),
    pants = /裤|背带/.test(o.title),
    bear = /熊/.test(o.title)
  const colors = dress
    ? o.shop === 'women'
      ? ['#fce9dd', '#e88f73', '#b55a42']
      : ['#fbe6ee', '#e490af', '#bb4b71']
    : pants
      ? ['#e6effa', '#80a5cb', '#4678a3']
      : bear
        ? ['#f7eddb', '#eab768', '#975a33']
        : o.shop === 'women'
          ? ['#efe9fb', '#b9a1db', '#8563b0']
          : ['#e2f4f1', '#76baaf', '#367e71']
  const [bg, base, dark] = colors
  return (
    <span className="product" style={{ background: bg }}>
      <svg viewBox="0 0 56 56" aria-hidden="true">
        <ellipse cx="28" cy="47" rx="16" ry="2.3" fill={dark} opacity=".12" />
        {pants ? (
          <>
            <path d="M16 9h24l1 14 4 21-13 2-4-20-4 20-13-2 4-21Z" fill={base} />
            <path
              d="M16 13h24M29 13v8M15 20q6 0 7-7m19 7q-6 0-7-7M12 41l12 2m8 0 12-2"
              fill="none"
              stroke={dark}
              strokeWidth="1.4"
            />
            <circle cx="28" cy="11" r="1.1" fill="#ffeeb6" />
          </>
        ) : (
          <>
            <path
              d={
                dress
                  ? 'M21 8 12 12 7 23l9 4 3-4v3l-9 17q18 6 36 0l-9-17v-3l3 4 9-4-5-11-9-4q-6 8-14 0'
                  : 'M20 10 11 13 5 25l10 5 3-5-2 20q12 2 24 0l-2-20 3 5 10-5-6-12-9-3q-8 8-16 0'
              }
              fill={base}
              stroke={dark}
              strokeWidth=".7"
            />
            <path
              d="M20 10q8 12 16 0M7 22l10 5m22 0 10-5"
              stroke={dark}
              strokeWidth="1.6"
              fill="none"
              opacity=".5"
            />
            {dress ? (
              <>
                <path d="M19 25h18" stroke={dark} strokeWidth="2" />
                {[
                  [16, 17],
                  [27, 20],
                  [39, 16],
                  [24, 31],
                  [35, 32],
                  [18, 39],
                  [28, 40],
                  [39, 39],
                ].map(([x, y]) => (
                  <g key={x} transform={`translate(${x} ${y})`}>
                    <path
                      d="M-2 0h4M0-2v4"
                      stroke="#fff5ea"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                    <circle r="1" fill="#ffc850" />
                  </g>
                ))}
              </>
            ) : bear ? (
              <g fill="#945931">
                <circle cx="22" cy="24" r="3.6" />
                <circle cx="34" cy="24" r="3.6" />
                <circle cx="28" cy="29" r="8" />
                <ellipse cx="28" cy="31" rx="4.6" ry="3.6" fill="#ffeed5" />
                <path
                  stroke="#472924"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  d="M25 27h.1M31 27h.1M27.5 30h1"
                />
              </g>
            ) : (
              <path
                d="M19 41h18M20 13q8 11 16 0"
                stroke="white"
                strokeWidth="2"
                fill="none"
                opacity=".6"
              />
            )}
          </>
        )}
      </svg>
    </span>
  )
}
