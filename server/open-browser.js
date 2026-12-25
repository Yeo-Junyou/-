import { spawn } from 'node:child_process'
import { win32 } from 'node:path'

// Windows can reject process creation synchronously or emit an error later.
// Browser launch is optional. Neither failure should stop the local listener.
export function openBrowser(url, onFailure, start = spawn) {
  try {
    const explorer = win32.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe')
    const child = start(explorer, [url], { stdio: 'ignore', windowsHide: true })
    child.once('error', () => onFailure())
  } catch {
    onFailure()
  }
}
