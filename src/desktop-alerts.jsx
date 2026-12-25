import React, { useEffect, useRef, useState } from 'react'
import { stores } from './ui'
import { summaries } from './summaries'

export function useDesktopAlerts(data, message) {
  const [enabled, setEnabled] = useState(false)
  const seen = useRef(new Set())
  const enabledRef = useRef(false)
  function stop() {
    enabledRef.current = false
    setEnabled(false)
  }
  async function toggle() {
    if (enabledRef.current) return stop()
    try {
      if (!('Notification' in window)) throw Error('当前浏览器不支持通知。')
      if ((await Notification.requestPermission()) !== 'granted')
        throw Error('请在浏览器和 Windows 中允许本机通知。')
      new Notification('包裹铃 · 本机通知已开启', {
        body: '本次打开期间，将提示新出现的待处理事项。',
        icon: '/icon-192.png',
      })
      seen.current = new Set(data.alerts.map((a) => a.id))
      enabledRef.current = true
      setEnabled(true)
    } catch (e) {
      stop()
      message(e.message || '无法开启本机通知。')
    }
  }
  useEffect(() => {
    if (!data?.desktop) {
      if (enabledRef.current) stop()
      return
    }
    if (!enabled || !enabledRef.current) return
    try {
      for (const [shop, body] of summaries(data.alerts, seen.current)) {
        const notification = new Notification('包裹铃 · ' + stores[shop], {
          body,
          icon: '/icon-192.png',
        })
        notification.onclick = () => {
          window.focus()
          notification.close()
        }
      }
    } catch {
      stop()
      message('本机通知暂停，请检查浏览器通知权限。')
    }
  }, [data, enabled])
  return { enabled, toggle }
}

export function DesktopAlerts({ alerts }) {
  return (
    <>
      <p>
        只提示开启后新出现的提醒，通知不含订单号。请保持本页和黑色窗口运行。浏览器休眠时可能延迟，重启后需重新开启。
      </p>
      <button className={alerts.enabled ? '' : 'primary'} onClick={alerts.toggle}>
        {alerts.enabled ? '关闭本次电脑通知' : '开启本次电脑通知'}
      </button>
      <p className="note">
        本机版按导入、授权查询和手动记录生成提醒。手机推送需另行部署常驻的 HTTPS 服务。
      </p>
    </>
  )
}
