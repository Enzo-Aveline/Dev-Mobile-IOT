import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { linkLabels, type RoomConnection } from './useRoom';
import { automationRequest } from './api';
import { countdown, numberLabel, reasons } from './types';
import { Button, colors, Icon, Notice, rounded, StateFill, SwitchMark, ui, type IconName } from './components/ui';
import { ambiences, RoomScene, type Ambience } from './components/RoomScene';
const ALERT_AT = 28, DARK_BELOW_LUX = 200;
export function RoomScreen({ room, openSettings }: { room: RoomConnection; openSettings: () => void }) {
  const [returning, setReturning] = useState(false);
  const [message, setMessage] = useState('');
  const a = room.automation?.value;
  const tempFresh = room.fresh(room.reading) && (!room.live || a?.temperatureValid !== false);
  const lightFresh = room.fresh(room.light) && room.light?.value.valid && (!room.live || a?.lightValid !== false);
  const small = useWindowDimensions().width < 360;
  const temp = room.reading?.value.temperature, lux = room.light?.value.lux;
  const presence = !room.live ? 'Présence inconnue' : a?.occupied == null ? 'Présence à vérifier' : a.occupied ? 'Pièce occupée' : 'Pièce inoccupée';
  const elapsed = room.automation ? Math.max(0, Math.floor((room.now - room.automation.receivedAt) / 1000)) : 0;
  const lightingLeft = Math.max(0, (a?.lightingRemainingSeconds || 0) - elapsed);
  const heatLeft = Math.max(0, (a?.heatingRemainingSeconds || 0) - elapsed);
  // The measured light decides between day and night; the clock of the card is only a fallback.
  const dark = lightFresh && lux != null ? lux < DARK_BELOW_LUX : a?.localMinute != null && (a.localMinute < 420 || a.localMinute >= 1200);
  const ambience: Ambience = !room.live ? 'stale' : dark ? 'night' : 'day';
  const c = ambiences[ambience];
  const manual = room.live && a?.mode === 'manual';
  async function auto() {
    setReturning(true); setMessage('Retour automatique en attente de la carte…');
    try { const result = await automationRequest('mode', { mode: 'auto' }); room.confirm(result); setMessage('Mode automatique confirmé par la carte.'); }
    catch (error) { setMessage((error as Error).message); } finally { setReturning(false); }
  }
  return <>
    {!room.live && room.link !== 'connecting' && <Notice icon="wifi" title={linkLabels[room.link]}><Text style={s.noticeText}>{room.link === 'card' ? 'Le service fonctionne. Vérifiez l’alimentation et le Wi-Fi de la carte.' : 'La carte continue ses automatismes. Vérifiez que le téléphone est sur le même réseau.'}</Text>{room.link === 'service' && !!room.mqttUrl && <Pressable accessibilityRole="button" onPress={room.reconnect} style={s.noticeAction}><Text style={[s.noticeText, { fontWeight: '700', textDecorationLine: 'underline' }]}>Relancer la connexion</Text></Pressable>}</Notice>}
    {tempFresh && temp !== undefined && temp >= ALERT_AT && <Notice danger icon="alert" title="Température élevée">{`${numberLabel(temp)} °C dans la pièce. L’alerte se déclenche à ${ALERT_AT} °C.`}</Notice>}
    <View style={[s.hero, { backgroundColor: c.bg }]}>
      <View style={s.heroTop}>
        <View style={{ flex: 1 }}><Text accessibilityLabel={temp === undefined ? 'Température inconnue' : `Température ${numberLabel(temp)} degrés`} numberOfLines={1} adjustsFontSizeToFit style={[s.temp, small && s.tempSmall, { color: c.text }]}>{temp === undefined ? '—' : `${numberLabel(temp)}°`}</Text>
          <Text style={[s.heroText, { color: c.soft }]}>{tempFresh ? presence : temp === undefined ? 'Capteur en attente' : 'Dernière mesure connue'}</Text></View>
        <View style={s.facts}><Fact icon="drop" label="Humidité" value={room.reading ? `${numberLabel(room.reading.value.humidity,0)} %` : '—'} color={c.text} soft={c.soft}/>
          <Fact icon={ambience === 'night' ? 'moon' : 'sun'} label={room.light?.value.estimated ? 'Lumière estimée' : 'Lumière'} value={lux != null ? `${numberLabel(lux,0)} lux` : '—'} color={c.text} soft={c.soft}/></View>
      </View>
      <RoomScene ambience={ambience} large={room.live && !!a?.large} small={room.live && !!a?.small} heating={room.live && !!a?.heating} occupied={room.live && !!a?.occupied}/>
    </View>
    <View style={s.reason}><Icon name={manual ? 'hand' : !room.live ? 'clock' : 'auto'} color={colors.action} size={24}/><View style={{ flex: 1 }}><Text style={ui.cardTitle}>{manual ? 'Vous avez la main' : room.live ? 'Pilotage automatique' : 'Décision inconnue'}</Text>
      <Text accessibilityLiveRegion="polite" style={ui.text}>{!room.live || !a ? 'Elle s’affichera au retour de la carte.' : !manual ? reasons[a.lightingReason] : [a.lightingMode === 'manual' && `Lampes : encore ${countdown(lightingLeft)}`, a.heatingMode === 'manual' && `Chauffage : encore ${countdown(heatLeft)}`].filter(Boolean).join('\n') || 'La carte reprendra ses règles ensuite.'}</Text></View></View>
    {manual && <Button secondary icon="auto" onPress={auto} loading={returning}>Revenir en automatique</Button>}
    {!!message && <Text accessibilityLiveRegion="polite" style={ui.text}>{message}</Text>}
    <View style={s.tiles}>{(['large','small'] as const).map(key => <Tile key={key} room={room} device={key} icon={key === 'large' ? 'bulb' : 'lamp'} name={key === 'large' ? 'Grande lampe' : 'Petite lampe'} on="Allumée" off="Éteinte" fill={colors.lamp}/>)}</View>
    <View><Tile wide room={room} device="heating" icon="heat" name="Chauffage" on="En chauffe" off="En veille" fill={colors.ember} detail={room.live && a && a.heatingReason !== 'thermostat' ? reasons[a.heatingReason] : 'Simulé par un voyant de la carte'}/>
      <Pressable accessibilityRole="button" accessibilityLabel="Modifier les consignes de chauffage" onPress={openSettings} style={({ pressed }) => [s.target, pressed && { opacity: .7 }]}><Text style={[ui.text, { flex: 1 }]}>Consigne active</Text><Text style={s.targetValue}>{a?.setpoint == null ? '—' : `${numberLabel(a.setpoint)} °C`}</Text><Icon name="chevron" size={18} color={colors.action}/></Pressable></View>
    <Text style={s.footer}>{room.automation ? `Dernière réponse de la carte ${elapsed < 6 ? 'à l’instant' : `il y a ${countdown(elapsed)}`}` : 'Les données apparaîtront dès que la carte répondra.'}</Text>
  </>;
}
function Fact({ icon, label, value, color, soft }: { icon: IconName; label: string; value: string; color: string; soft: string }) {
  return <View accessible style={s.fact}><Icon name={icon} size={18} color={soft}/><View><Text style={[s.factValue, { color }]}>{value}</Text><Text style={[s.factLabel, { color: soft }]}>{label}</Text></View></View>;
}
// The whole tile is the switch. Its colour changes only when the card confirms.
function Tile({ room, device, icon, name, on, off, fill, detail, wide }: { room: RoomConnection; device: 'large' | 'small' | 'heating'; icon: IconName; name: string; on: string; off: string; fill: string; detail?: string; wide?: boolean }) {
  const a = room.automation?.value, value = !!a?.[device], busy = !!room.busy[device], lit = room.live && value;
  const state = busy ? 'Confirmation…' : !a ? 'État inconnu' : room.live ? value ? on : off : `${value ? on : off} au dernier relevé`;
  const note = room.messages[device] && !busy ? room.messages[device] : detail;
  return <Pressable accessibilityRole="switch" accessibilityLabel={name} accessibilityValue={{ text: state }} aria-checked={value} aria-disabled={!room.live || busy} aria-busy={busy} disabled={!room.live || busy} onPress={() => room.command(device, !value)} style={({ pressed }) => [s.tile, wide && s.wide, !room.live && s.tileStale, pressed && { transform: [{ scale: .98 }] }]}>
    <StateFill on={lit} color={fill}/>
    <View style={s.tileTop}><Icon name={icon} size={wide ? 28 : 30} color={room.live ? colors.text : colors.muted}/>{!wide && (busy ? <ActivityIndicator color={colors.text} style={s.spinner}/> : <SwitchMark on={lit} faded={!room.live}/>)}</View>
    <View style={wide && { flex: 1 }}><Text style={s.tileName}>{name}</Text><Text style={[s.tileState, lit && { color: colors.text }]}>{state}</Text>{!!note && <Text accessibilityLiveRegion="polite" style={[s.tileNote, lit && { color: colors.text }]}>{note}</Text>}</View>
    {wide && (busy ? <ActivityIndicator color={colors.text} style={s.spinner}/> : <SwitchMark on={lit} faded={!room.live}/>)}
  </Pressable>;
}
const s = StyleSheet.create({
  noticeText: { color: colors.amber, fontSize: 14, lineHeight: 20 }, noticeAction: { minHeight: 44, justifyContent: 'center' },
  hero: { borderRadius: 28, overflow: 'hidden' }, heroTop: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 14, gap: 12 },
  temp: { fontSize: 64, lineHeight: 72, fontWeight: '600', letterSpacing: -2, fontFamily: rounded, fontVariant: ['tabular-nums'] }, tempSmall: { fontSize: 46, lineHeight: 54 }, heroText: { fontSize: 16, fontWeight: '600' },
  facts: { gap: 10, paddingTop: 10, paddingBottom: 10 }, fact: { flexDirection: 'row', gap: 8 }, factValue: { fontSize: 18, fontWeight: '700', fontFamily: rounded }, factLabel: { fontSize: 13 },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 6 },
  tiles: { flexDirection: 'row', gap: 12 }, tile: { flex: 1, minHeight: 132, borderRadius: 22, backgroundColor: '#fff', padding: 16, overflow: 'hidden', justifyContent: 'space-between', gap: 14 }, tileStale: { backgroundColor: 'transparent', borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.off },
  wide: { flexDirection: 'row', alignItems: 'center', minHeight: 84, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }, tileTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, spinner: { height: 26, width: 44 },
  tileName: { fontSize: 17, fontWeight: '700', color: colors.text }, tileState: { fontSize: 15, color: colors.muted, marginTop: 1 }, tileNote: { fontSize: 13, lineHeight: 18, color: colors.muted, marginTop: 3 },
  target: { backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.line, borderBottomLeftRadius: 22, borderBottomRightRadius: 22, minHeight: 50, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }, targetValue: { fontSize: 18, fontWeight: '700', color: colors.text, fontFamily: rounded },
  footer: { color: colors.muted, fontSize: 13, textAlign: 'center', paddingVertical: 4 },
});
