import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle, type StyleProp } from 'react-native';
import Svg, { Path, Circle, Rect, Line, Polyline } from 'react-native-svg';
export const colors = { bg: '#F5F4F0', card: '#FFFFFF', text: '#202B29', muted: '#77817B', line: '#E4E7E0', green: '#266454', mint: '#E3EDE6', lime: '#DCE9AA', amber: '#AC6D2F', danger: '#B3463B' };
export type IconName = 'home' | 'activity' | 'settings' | 'sun' | 'moon' | 'drop' | 'person' | 'heat' | 'bulb' | 'lamp' | 'arrow' | 'check' | 'wifi' | 'refresh' | 'clock' | 'power' | 'alert' | 'leaf' | 'chevron';
export function Icon({ name, size = 22, color = colors.text }: { name: IconName; size?: number; color?: string }) {
  const paths: Partial<Record<IconName, ReactNode>> = {
    home: <><Path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/><Path d="M9 21v-8h6v8"/></>,
    activity: <><Path d="M3 17h3l3-9 4 13 3-11 2 7h3"/><Path d="M3 3v18h18" opacity=".3"/></>,
    settings: <><Path d="M4 7h16M4 17h16"/><Circle cx="8" cy="7" r="3" fill={colors.bg}/><Circle cx="16" cy="17" r="3" fill={colors.bg}/></>,
    sun: <><Circle cx="12" cy="12" r="4"/><Path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>,
    moon: <Path d="M20.5 14a8.5 8.5 0 0 1-10.5-10.5A8.5 8.5 0 1 0 20.5 14Z"/>,
    drop: <Path d="M12 3C9 7 5.5 10.3 5.5 14a6.5 6.5 0 0 0 13 0c0-3.7-3.5-7-6.5-11Zm-3.5 12a3.5 3.5 0 0 0 3.5 3.5"/>,
    person: <><Circle cx="12" cy="7" r="3.5"/><Path d="M5 21v-3a7 7 0 0 1 14 0v3"/></>,
    heat: <><Path d="M7 3c-4 4 4 5 0 9m5-9c-4 4 4 5 0 9m5-9c-4 4 4 5 0 9"/><Rect x="3" y="15" width="18" height="6" rx="2"/></>,
    bulb: <><Path d="M9 17h6m-6 3h6m-5 2h4M8 15c0-2-3-3-3-6a7 7 0 0 1 14 0c0 3-3 4-3 6"/></>,
    lamp: <><Path d="m7 3-4 11h18L17 3ZM12 14v7m-4 0h8"/><Path d="M17 14v4"/></>,
    arrow: <><Path d="M5 12h14m-5-5 5 5-5 5"/></>,
    check: <Path d="m5 12 4 4L19 6"/>,
    chevron: <Path d="m9 5 7 7-7 7"/>,
    wifi: <><Path d="M3 8a14 14 0 0 1 18 0M6 12a9 9 0 0 1 12 0m-9 4a4 4 0 0 1 6 0"/><Circle cx="12" cy="20" r=".6" fill={color}/></>,
    refresh: <><Path d="M20 7v5h-5M4 17v-5h5"/><Path d="M6 6a8 8 0 0 1 14 6M4 12a8 8 0 0 0 14 6"/></>,
    clock: <><Circle cx="12" cy="12" r="9"/><Path d="M12 6v6l4 2"/></>,
    power: <><Path d="M12 2v10m-6-7a9 9 0 1 0 12 0"/></>,
    alert: <><Path d="m12 3 10 18H2ZM12 9v5"/><Circle cx="12" cy="17" r=".7" fill={color}/></>,
    leaf: <><Path d="M21 3C4 1 1 11 6 17S23 20 21 3Z"/><Path d="M3 22 16 9"/></>,
  };
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round">{paths[name]}</Svg>;
}
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) { return <View style={[ui.card, style]}>{children}</View>; }
export function Button({ children, onPress, disabled, loading, secondary, icon, label }: { children: ReactNode; onPress: () => void; disabled?: boolean; loading?: boolean; secondary?: boolean; icon?: IconName; label?: string }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }} disabled={disabled || loading} onPress={onPress} style={({ pressed }) => [ui.button, secondary && ui.secondary, (disabled || loading) && { opacity: 0.45 }, pressed && { opacity: .8 }]}>
    {loading ? <ActivityIndicator size="small" color={secondary ? colors.green : '#fff'}/> : icon ? <Icon name={icon} color={secondary ? colors.green : '#fff'} size={18}/> : null}<Text style={[ui.buttonText, secondary && { color: colors.green }]}>{children}</Text>
  </Pressable>;
}
export function Badge({ text, active = false, warning = false }: { text: string; active?: boolean; warning?: boolean }) {
  return <View style={[ui.badge, warning ? { backgroundColor: '#F8ECDA' } : active && { backgroundColor: colors.mint }]}><View style={[ui.dot, { backgroundColor: warning ? colors.amber : active ? colors.green : '#9AA29B' }]}/><Text style={[ui.badgeText, { color: warning ? colors.amber : active ? colors.green : colors.muted }]}>{text}</Text></View>;
}
export function Section({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) { return <View style={ui.section}><View style={{ flex: 1 }}><Text style={ui.title}>{title}</Text>{detail && <Text style={ui.subtitle}>{detail}</Text>}</View>{action}</View>; }
export const ui = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 24, padding: 21, borderColor: '#EBEDE7', borderWidth: 1 },
  title: { fontSize: 21, fontWeight: '600', letterSpacing: -.5, color: colors.text },
  subtitle: { color: colors.muted, fontSize: 13, lineHeight: 20, marginTop: 4 },
  kicker: { color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1.8 },
  section: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 },
  button: { minHeight: 50, borderRadius: 15, backgroundColor: colors.green, paddingHorizontal: 18, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  secondary: { backgroundColor: colors.mint }, buttonText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  badge: { alignSelf: 'flex-start', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: '#F0F2ED', flexDirection: 'row', alignItems: 'center', gap: 6 },
  badgeText: { fontSize: 10, fontWeight: '600' }, dot: { width: 5, height: 5, borderRadius: 3 },
  text: { fontSize: 13, lineHeight: 20, color: colors.muted }, divider: { height: 1, backgroundColor: colors.line },
  error: { fontSize: 12, lineHeight: 19, color: colors.danger },
});
