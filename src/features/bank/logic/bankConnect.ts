// Plaid's sign-in window (https://plaid.com/docs/link/web/). People log in to their bank there; the app
// never sees bank passwords. It needs a session from the server first, and returns a one-time token that
// the server exchanges for a lasting one.
import { Platform } from 'react-native'
import { callBank } from './bank'

/** What the sign-in window gives back, ready to send to the server's "link" action. */
export interface BankLinkResult {
    institutionName?: string
    publicToken: string
}

/** Linking uses Plaid's web sign-in window, so it's available on the website. */
export function bankLinkingAvailable(): boolean {
    return Platform.OS === 'web'
}

const loading: Record<string, Promise<void>> = {}
function loadScript(src: string, globalName: string): Promise<void> {
    if ((globalThis as any)[globalName]) return Promise.resolve()
    loading[src] ??= new Promise((resolve, reject) => {
        const s = document.createElement('script')
        s.src = src
        s.onload = () => resolve()
        s.onerror = () => { delete loading[src]; reject(new Error("Couldn't load the bank sign-in. Check your connection.")) }
        document.body.appendChild(s)
    })
    return loading[src]
}

/** Opens the bank sign-in. Resolves with what to send to the server, or null if the person closed it. */
export async function openBankConnect(): Promise<BankLinkResult | null> {
    if (!bankLinkingAvailable()) throw new Error('Bank linking is only available on the website.')
    const { linkToken } = await callBank('link-session')
    if (!linkToken) throw new Error("Couldn't start the bank sign-in. Please try again.")
    await loadScript('https://cdn.plaid.com/link/v2/stable/link-initialize.js', 'Plaid')
    return new Promise(resolve => {
        const handler = (globalThis as any).Plaid.create({
            token: linkToken,
            onSuccess: (publicToken: string, metadata: any) =>
                resolve({ publicToken, institutionName: metadata?.institution?.name ?? undefined }),
            onExit: () => resolve(null),
        })
        handler.open()
    })
}
