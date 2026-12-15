import { StatusBar } from 'expo-status-bar';
import { useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAssociation, PairingScreen, ReconnectingScreen } from './src/security';
import { useRoom, linkLabels } from './src/useRoom';
import { RoomScreen } from './src/RoomScreen';
import { SettingsScreen } from './src/SettingsScreen';
import { PrivacyControls } from './src/Privacy';
import { History } from './src/History';
import { colors, Icon, type IconName } from './src/components/ui';
type Tab = 'room' | 'activity' | 'settings';
const tabs: { key: Tab; name: string; icon: IconName }[] = [ { key: 'room', name: 'Pièce', icon: 'home' }, { key: 'activity', name: 'Activité', icon: 'activity' }, { key: 'settings', name: 'Réglages', icon: 'settings' } ];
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
    <View style={s.header}><View style={s.brand}><View style={s.logo}><Icon name="home" color="#fff" size={17}/></View><Text style={s.brandText}>smartroom<Text style={s.brandDot}>.</Text></Text></View><View style={s.connection}><View style={[s.dot, { backgroundColor: room.live ? colors.green : '#BDAD80' }]}/><Text style={s.connectionText}>{linkLabels[room.link]}</Text></View></View>
    <ScrollView ref={scroll} style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={[s.screen, online && tab !== 'room' && s.hidden]}><RoomScreen room={room} openSettings={() => { if (online) navigate('settings'); }}/></View>
      {online && visited.includes('activity') && <View style={[s.screen, tab !== 'activity' && s.hidden]}><History key={historyRevision}/></View>}
      {online && visited.includes('settings') && <View style={[s.screen, tab !== 'settings' && s.hidden]}><SettingsScreen room={room}/><PrivacyControls onChanged={() => setHistoryRevision(v=>v+1)}/><Pressable accessibilityRole="button" onPress={() => { void association.clear(); }}><Text style={{ color: colors.green, paddingVertical: 16 }}>Dissocier ce téléphone</Text></Pressable></View>}
    </ScrollView>
    {online && <View style={s.navWrap}><View style={s.nav}>{tabs.map(item => <Pressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected: tab === item.key }} accessibilityLabel={item.name} onPress={() => navigate(item.key)} style={s.navButton}><View style={[s.navIcon, tab === item.key && s.navIconActive]}><Icon name={item.icon} color={tab === item.key ? colors.green : '#626B60'} size={21}/></View><Text style={[s.navLabel, tab === item.key && { color: colors.green, fontWeight: '700' }]}>{item.name}</Text></Pressable>)}</View></View>}
  </KeyboardAvoidingView></SafeAreaView>;
}
const s = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.bg }, frame: { flex: 1, width: '100%', maxWidth: 600, alignSelf: 'center' }, header: { paddingHorizontal: 23, paddingTop: Platform.OS === 'android' ? 25 : 12, paddingBottom: 21, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }, brand: { flexDirection: 'row', alignItems: 'center', gap: 8 }, logo: { backgroundColor: colors.green, width: 29, height: 29, borderRadius: 10, justifyContent: 'center', alignItems: 'center' }, brandText: { color: colors.text, fontSize: 18, fontWeight: '600', letterSpacing: -.8 }, brandDot: { color: colors.green }, connection: { flexDirection: 'row', alignItems: 'center', gap: 5 }, dot: { width: 5, height: 5, borderRadius: 3 }, connectionText: { color: colors.muted, fontSize: 10 }, scroll: { flex: 1 }, content: { paddingHorizontal: 21, paddingTop: 8, paddingBottom: 28 }, screen: { gap: 16 }, hidden: { display: 'none' }, navWrap: { paddingHorizontal: 21, paddingBottom: 8, paddingTop: 8, backgroundColor: colors.bg }, nav: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E8DF', borderRadius: 23, paddingVertical: 8 }, navButton: { flex: 1, alignItems: 'center', minHeight: 53, justifyContent: 'center', gap: 3 }, navIcon: { paddingHorizontal: 18, paddingVertical: 6, borderRadius: 15 }, navIconActive: { backgroundColor: '#E8EFDE' }, navLabel: { color: '#626B60', fontSize: 10 } });
