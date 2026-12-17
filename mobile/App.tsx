import { StatusBar } from 'expo-status-bar';
import { useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAssociation, PairingScreen, ReconnectingScreen, Unpair } from './src/security';
import { useRoom, linkLabels } from './src/useRoom';
import { RoomScreen } from './src/RoomScreen';
import { SettingsScreen } from './src/SettingsScreen';
import { PrivacyControls } from './src/Privacy';
import { History } from './src/History';
import { colors, Icon, type IconName } from './src/components/ui';
type Tab = 'room' | 'activity' | 'settings';
const tabs: { key: Tab; name: string; icon: IconName }[] = [ { key: 'room', name: 'Pièce', icon: 'home' }, { key: 'activity', name: 'Activité', icon: 'activity' }, { key: 'settings', name: 'Réglages', icon: 'settings' } ];
const titles: Record<Tab, string> = { room: 'Ma pièce', activity: 'Activité', settings: 'Réglages' };
export default function App() {
  const association = useAssociation();
  const room = useRoom(association.grant, association.rejected);
  const [historyRevision,setHistoryRevision] = useState(0);
  const [tab, setTab] = useState<Tab>('room');
  const [visited, setVisited] = useState<Tab[]>(['room']);
  const scroll = useRef<ComponentRef<typeof ScrollView> | null>(null);
  function navigate(key: Tab) { setTab(key); setVisited(v => v.includes(key) ? v : [...v,key]); scroll.current?.scrollTo({ y: 0, animated: false }); }
  // Without access yet, the last known state is shown read-only; otherwise wait or pair.
  const online = !!association.grant;
  const waiting = !online && (association.associated || association.restoring);
  const offlineView = !online && association.associated && !!room.automation;
  if (waiting && !offlineView) return <ReconnectingScreen association={association}/>;
  if (!online && !offlineView) return <PairingScreen association={association}/>;
  return <SafeAreaView style={s.safe}><StatusBar style="dark"/><KeyboardAvoidingView style={s.frame} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={s.header}><Text accessibilityRole="header" style={s.title}>{titles[online ? tab : 'room']}</Text><View accessible accessibilityLabel={linkLabels[room.link]} style={s.connection}><View style={[s.dot, room.live ? { backgroundColor: colors.action } : { borderWidth: 2, borderColor: colors.amber }]}/><Text style={s.connectionText}>{linkLabels[room.link]}</Text></View></View>
    <ScrollView ref={scroll} style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={[s.screen, online && tab !== 'room' && s.hidden]}><RoomScreen room={room} openSettings={() => { if (online) navigate('settings'); }}/></View>
      {online && visited.includes('activity') && <View style={[s.screen, tab !== 'activity' && s.hidden]}><History key={historyRevision}/></View>}
      {online && visited.includes('settings') && <View style={[s.screen, tab !== 'settings' && s.hidden]}><SettingsScreen room={room}/><PrivacyControls onChanged={() => setHistoryRevision(v=>v+1)}/><Unpair onConfirm={() => { void association.clear(); }}/></View>}
    </ScrollView>
    {online && <View accessibilityRole="tablist" style={s.nav}>{tabs.map(item => { const on = tab === item.key; return <Pressable key={item.key} accessibilityRole="tab" aria-selected={on} accessibilityLabel={item.name} onPress={() => navigate(item.key)} style={s.navButton}><View style={[s.navIcon, on && s.navIconActive]}><Icon name={item.icon} color={on ? colors.text : colors.muted} size={23}/></View><Text style={[s.navLabel, on && { color: colors.text, fontWeight: '700' }]}>{item.name}</Text></Pressable>; })}</View>}
  </KeyboardAvoidingView></SafeAreaView>;
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg }, frame: { flex: 1, width: '100%', maxWidth: 600, alignSelf: 'center' },
  header: { paddingHorizontal: 20, paddingTop: Platform.OS === 'android' ? 34 : 8, paddingBottom: 10, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6 }, title: { color: colors.text, fontSize: 30, fontWeight: '700', letterSpacing: -.5 },
  connection: { flexDirection: 'row', alignItems: 'center', gap: 7 }, dot: { width: 10, height: 10, borderRadius: 5 }, connectionText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  scroll: { flex: 1 }, content: { paddingHorizontal: 16, paddingTop: 2, paddingBottom: 24 }, screen: { gap: 12 }, hidden: { display: 'none' },
  nav: { flexDirection: 'row', backgroundColor: colors.bg, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 6, paddingBottom: 4 }, navButton: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 52, gap: 2 }, navIcon: { paddingHorizontal: 20, paddingVertical: 4, borderRadius: 16 }, navIconActive: { backgroundColor: '#C5DADC' }, navLabel: { color: colors.muted, fontSize: 13, fontWeight: '500' },
});
