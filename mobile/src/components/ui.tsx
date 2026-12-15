import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text, View, type ViewStyle, type StyleProp } from 'react-native';
import Svg, { Path, Circle, Rect } from 'react-native-svg';
// Colour means state: "lamp" only when a lamp is confirmed on, "ember" only for heating or an alert.
export const colors = { bg: '#E9EFEF', card: '#FFFFFF', text: '#12363B', muted: '#4A5E61', line: '#D3DEDE', action: '#1F6F78', tint: '#DCE9E9', lamp: '#F7C65B', ember: '#F8DDD0', danger: '#9C3516', warnBg: '#FBEBCB', amber: '#70430F', off: '#8A9C9E' };
// Rounded system digits on iPhone, default system font elsewhere: no font file to load.
export const rounded = Platform.select({ ios: 'ui-rounded', default: undefined });
export type IconName = 'home' | 'activity' | 'settings' | 'sun' | 'moon' | 'drop' | 'person' | 'heat' | 'bulb' | 'lamp' | 'arrow' | 'check' | 'wifi' | 'refresh' | 'clock' | 'alert' | 'auto' | 'hand' | 'chevron' | 'plus' | 'minus';
export function Icon({ name, size = 22, color = colors.text }: { name: IconName; size?: number; color?: string }) {
  const paths: Record<IconName, ReactNode> = {
    home: <><Path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/><Path d="M9 21v-8h6v8"/></>,
    activity: <Path d="M3 13h4l3-8 4 14 3-9 1 3h3"/>,
    settings: <><Path d="M4 7h3m6 0h7M4 17h7m6 0h3"/><Circle cx="10" cy="7" r="3"/><Circle cx="14" cy="17" r="3"/></>,
    sun: <><Circle cx="12" cy="12" r="4"/><Path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>,
    moon: <Path d="M20.5 14a8.5 8.5 0 0 1-10.5-10.5A8.5 8.5 0 1 0 20.5 14Z"/>,
    drop: <Path d="M12 3C9 7 5.5 10.3 5.5 14a6.5 6.5 0 0 0 13 0c0-3.7-3.5-7-6.5-11Z"/>,
    person: <><Circle cx="12" cy="7" r="3.5"/><Path d="M5 21v-3a7 7 0 0 1 14 0v3"/></>,
    heat: <><Path d="M7 3c-3 3 3 4 0 7m5-7c-3 3 3 4 0 7m5-7c-3 3 3 4 0 7"/><Rect x="3" y="14" width="18" height="7" rx="2"/></>,
    bulb: <Path d="M9 18h6m-5 3h4M8.5 15c0-2-3-3-3-6.500a6.500 6.500 0 0 1 13 0c0 3.500-3 4.500-3 6.500Z"/>,
    lamp: <Path d="m8 4-3.500 9h15L16 4ZM12 13v7m-4 0h8"/>,
    arrow: <Path d="M5 12h14m-5-5 5 5-5 5"/>,
    check: <Path d="m5 12 4 4L19 6"/>,
    chevron: <Path d="m9 5 7 7-7 7"/>,
    wifi: <><Path d="M3 8a14 14 0 0 1 18 0M6 12a9 9 0 0 1 12 0m-9 4a4 4 0 0 1 6 0"/><Circle cx="12" cy="20" r=".6" fill={color}/></>,
    refresh: <><Path d="M20 7v5h-5M4 17v-5h5"/><Path d="M6 6a8 8 0 0 1 14 6M4 12a8 8 0 0 0 14 6"/></>,
    clock: <><Circle cx="12" cy="12" r="9"/><Path d="M12 6v6l4 2"/></>,
    alert: <><Path d="m12 3 10 18H2ZM12 9v5"/><Circle cx="12" cy="17" r=".7" fill={color}/></>,
    auto: <><Path d="M20 12a8 8 0 1 1-2.500-5.800M20 3v4h-4"/><Path d="m9 12 2 2 4-4"/></>,
    hand: <Path d="M8 12V5.500a1.500 1.500 0 0 1 3 0V11m0-6.500a1.500 1.500 0 0 1 3 0V11m0-4.500a1.500 1.500 0 0 1 3 0V15a6 6 0 0 1-6 6c-3 0-4-1.500-7-6.500a1.500 1.500 0 0 1 2.500-1.500L8 14.500"/>,
    plus: <Path d="M12 5v14M5 12h14"/>,
    minus: <Path d="M5 12h14"/>,
  };
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">{paths[name]}</Svg>;
}
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) { return <View style={[ui.card, style]}>{children}</View>; }
export function Button({ children, onPress, disabled, loading, secondary, icon, label }: { children: ReactNode; onPress: () => void; disabled?: boolean; loading?: boolean; secondary?: boolean; icon?: IconName; label?: string }) {
  const color = secondary ? colors.action : '#fff';
  return <Pressable accessibilityRole="button" accessibilityLabel={label} aria-disabled={!!disabled || !!loading} aria-busy={!!loading} disabled={disabled || loading} onPress={onPress} style={({ pressed }) => [ui.button, secondary && ui.secondary, (disabled || loading) && { opacity: .45 }, pressed && { opacity: .75 }]}>
    {loading ? <ActivityIndicator size="small" color={color}/> : icon ? <Icon name={icon} color={color} size={19}/> : null}<Text style={[ui.buttonText, { color }]}>{children}</Text>
  </Pressable>;
}
export function Section({ title, detail }: { title: string; detail?: string }) { return <View style={ui.section}><Text accessibilityRole="header" style={ui.title}>{title}</Text>{!!detail && <Text style={ui.text}>{detail}</Text>}</View>; }
export function Notice({ icon, title, children, danger }: { icon: IconName; title: string; children: ReactNode; danger?: boolean }) {
  const color = danger ? colors.danger : colors.amber;
  return <View accessibilityLiveRegion={danger ? 'assertive' : 'polite'} style={[ui.notice, danger && { backgroundColor: colors.ember }]}><Icon name={icon} color={color}/><View style={{ flex: 1, gap: 3 }}><Text style={{ color, fontSize: 16, fontWeight: '700' }}>{title}</Text>{typeof children === 'string' ? <Text style={{ color, fontSize: 14, lineHeight: 20 }}>{children}</Text> : children}</View></View>;
}
export function Segmented<T extends string | number>({ options, value, onChange, role = 'button' }: { options: { key: T; label: string; a11y?: string }[]; value: T; onChange: (value: T) => void; role?: 'tab' | 'button' }) {
  return <View style={ui.segmented}>{options.map(o => <Pressable key={o.key} accessibilityRole={role} accessibilityLabel={o.a11y || o.label} aria-selected={value === o.key} onPress={() => onChange(o.key)} style={[ui.segment, value === o.key && ui.segmentOn]}><Text style={[ui.segmentText, value === o.key && { color: colors.text }]}>{o.label}</Text></Pressable>)}</View>;
}
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => sub.remove();
  }, []);
  return reduced;
}
// The colour spreads only once the card has confirmed the new state.
export function StateFill({ on, color }: { on: boolean; color: string }) {
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => { Animated.timing(opacity, { toValue: on ? 1 : 0, duration: reduced ? 0 : 280, useNativeDriver: Platform.OS !== 'web' }).start(); }, [on, reduced]);
  return <Animated.View style={[StyleSheet.absoluteFill, { pointerEvents: 'none', backgroundColor: color, opacity }]}/>;
}
// Drawing only: the whole tile around it is the switch.
export function SwitchMark({ on, faded }: { on: boolean; faded?: boolean }) {
  return <View style={[ui.track, { backgroundColor: on ? colors.text : colors.off }, faded && { opacity: .45 }]}><View style={[ui.thumb, on && { alignSelf: 'flex-end' }]}/></View>;
}
export const ui = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 20, padding: 18 },
  title: { fontSize: 20, fontWeight: '700', color: colors.text, letterSpacing: -.2 },
  cardTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  section: { gap: 3, marginTop: 14 },
  button: { minHeight: 50, borderRadius: 14, backgroundColor: colors.action, paddingHorizontal: 18, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  secondary: { backgroundColor: colors.tint }, buttonText: { fontSize: 16, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  text: { fontSize: 15, lineHeight: 21, color: colors.muted }, divider: { height: 1, backgroundColor: colors.line },
  error: { fontSize: 15, lineHeight: 21, color: colors.danger },
  notice: { backgroundColor: colors.warnBg, padding: 15, borderRadius: 16, flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  segmented: { backgroundColor: '#D5E0E1', borderRadius: 13, padding: 3, flexDirection: 'row' }, segment: { flex: 1, borderRadius: 10, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }, segmentOn: { backgroundColor: '#fff' }, segmentText: { color: colors.muted, fontSize: 15, fontWeight: '600' },
  track: { width: 44, height: 26, borderRadius: 13, padding: 3 }, thumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' },
});
