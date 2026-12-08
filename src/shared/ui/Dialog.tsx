// The app's one pop-up. Small ones are a card in the middle of the screen. Big ones (`big`) scroll,
// keep their buttons in a bar at the bottom, have a ✕ to close, and fill the whole screen on phones.
import type { ReactNode } from 'react'
import { Modal, View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native'
import { useStyles } from '../theme/theme'
import type { Palette } from '../theme/themes'
import { useIsWide } from './ui'

export function Dialog({ title, onClose, children, buttons, visible = true, big, maxWidth, kicker, underTitle, alert }: {
    title: string
    onClose: () => void
    children: ReactNode
    /** The buttons along the bottom, lined up on the right. */
    buttons?: ReactNode
    visible?: boolean
    big?: boolean
    maxWidth?: number
    /** Small text above the title, like "Step 1 of 4". */
    kicker?: string
    /** Under the title, above the scrolling part (big ones only), like a progress bar. */
    underTitle?: ReactNode
    /** Read out straight away by screen readers, for "Are you sure?" questions. */
    alert?: boolean
}) {
    const s = useStyles(makeStyles)
    const wide = useIsWide()
    if (!visible) return null
    const phone = big && !wide

    return (
        <Modal visible transparent animationType={phone ? 'slide' : 'fade'} onRequestClose={onClose}>
            <View style={[s.overlay, phone && s.overlayPhone]}>
                {big ? (
                    <View style={[s.big, { maxWidth: maxWidth ?? 600 }, phone && s.bigPhone]}>
                        <View style={s.header}>
                            <View style={{ flexShrink: 1 }}>
                                {kicker && <Text style={s.kicker}>{kicker}</Text>}
                                <Text style={[s.title, s.bigTitle]} accessibilityRole="header">{title}</Text>
                            </View>
                            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={s.x} hitSlop={8}>
                                <Text style={s.xText}>✕</Text>
                            </TouchableOpacity>
                        </View>
                        {underTitle}
                        <ScrollView style={s.body} contentContainerStyle={s.bodyContent} keyboardShouldPersistTaps="handled">
                            {children}
                        </ScrollView>
                        {buttons && <View style={s.footer}>{buttons}</View>}
                    </View>
                ) : (
                    <View style={[s.small, { maxWidth: maxWidth ?? 440 }]} accessibilityRole={alert ? 'alert' : undefined}>
                        <Text style={s.title} accessibilityRole="header">{title}</Text>
                        {children}
                        {buttons && <View style={s.buttons}>{buttons}</View>}
                    </View>
                )}
            </View>
        </Modal>
    )
}

const makeStyles = (C: Palette) => StyleSheet.create({
    overlay: { flex: 1, backgroundColor: C.scrim, justifyContent: 'center', alignItems: 'center', padding: 16 },
    overlayPhone: { padding: 0, justifyContent: 'flex-end' },
    small: { backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 22, width: '100%' },
    title: { fontSize: 18, fontWeight: '700', color: C.ink, marginBottom: 12 },
    buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 8 },
    big: { backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.line, width: '100%', maxHeight: '92%' },
    bigPhone: { flex: 1, maxHeight: '100%', borderRadius: 0, borderWidth: 0 },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 },
    kicker: { fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 2 },
    bigTitle: { fontSize: 20, marginBottom: 0 },
    x: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: C.surfaceAlt },
    xText: { fontSize: 16, color: C.muted, fontWeight: '700' },
    body: { flexGrow: 0, flexShrink: 1, borderTopWidth: 1, borderColor: C.line },
    bodyContent: { padding: 20 },
    footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: 1, borderColor: C.line },
})
