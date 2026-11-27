import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import type { RoomConnection } from './useRoom';
import { automationRequest } from './api';
import { countdown, numberLabel, reasons, type Confirmation } from './types';
import { Badge, Button, Card, colors, Icon, Section, ui, type IconName } from './components/ui';
import { RoomScene } from './components/RoomScene';
export function RoomScreen({ room, openSettings }: { room: RoomConnection; openSettings: () => void }) {
  const [returning, setReturning] = useState(false);
  const [message, setMessage] = useState('');
  const a = room.automation?.value;
  const tempFresh = room.fresh(room.reading) && (!room.live || a?.temperatureValid !== false);
  const lightFresh = room.fresh(room.light) && room.light?.value.valid && (!room.live || a?.lightValid !== false);
  const temp = room.reading?.value.temperature;
  const presence = room.live ? a?.occupied === null ? 'À vérifier' : a?.occupied ? 'Occupée' : 'Inoccupée' : 'Inconnue';
  const elapsed = room.automation ? Math.floor((room.now - room.automation.receivedAt) / 1000) : 0;
  const lightingLeft = Math.max(0, (a?.lightingRemainingSeconds || 0) - elapsed);
  const heatLeft = Math.max(0, (a?.heatingRemainingSeconds || 0) - elapsed);
  async function auto() {
    setReturning(true); setMessage('Retour automatique en attente de la carte…');
    try { const result = await automationRequest('mode', { mode: 'auto' }); room.confirm(result); setMessage('Mode automatique confirmé par la carte.'); }
    catch (error) { setMessage((error as Error).message); } finally { setReturning(false); }
  }
  return <>
    <View style={s.intro}><View><Text style={ui.kicker}>CHEZ VOUS, TOUT SIMPLEMENT</Text><Text style={s.heading}>Ma pièce</Text></View><View style={s.roomIcon}><Icon name="home" color={colors.green} size={23}/></View></View>
    <Card style={s.hero}>
      <View style={s.heroTop}><View><Text style={s.heroLabel}>PIÈCE PRINCIPALE</Text><Text style={s.heroSub}>{room.live ? 'Votre ambiance, en direct' : room.automation ? 'Dernier état connu' : 'En attente de votre pièce'}</Text></View><Badge active={room.live} text={room.live ? 'En direct' : 'Hors ligne'}/></View>
      <View style={s.heroMiddle}><View style={s.temperature}><Text style={s.temp}>{temp === undefined ? '—' : numberLabel(temp)}<Text style={s.degree}>{temp === undefined ? '' : '°'}</Text></Text><Text style={s.tempLabel}>{tempFresh ? 'Température ambiante' : temp === undefined ? 'Capteur en attente' : 'Dernière température'}</Text><View style={s.presence}><Icon name="person" size={14} color={colors.green}/><Text style={s.presenceText}>{presence}</Text></View></View><View style={s.scene}><RoomScene large={a?.large || false} small={a?.small || false} live={room.live}/></View></View>
      <View style={s.heroFoot}><Icon name={room.live && a?.mode === 'auto' ? 'leaf' : 'clock'} size={15} color={colors.green}/><Text style={s.heroFootText}>{room.live ? a?.mode === 'auto' ? 'L’automatisation veille sur votre pièce' : 'Vous gardez la main, temporairement' : 'Les automatismes restent gérés par la carte'}</Text></View>
    </Card>
    {!room.live && <View style={s.notice}><Icon name="wifi" color={colors.amber} size={20}/><Text style={s.noticeText}>{room.ready ? 'Le service est connecté, mais la carte ne transmet pas de données récentes.' : 'Connexion interrompue. Les derniers états restent visibles ; les commandes seront disponibles après la reprise.'}</Text></View>}
    {tempFresh && temp !== undefined && temp >= 28 && <View style={[s.notice, { backgroundColor: '#F9E9E1' }]}><Icon name="alert" color={colors.danger}/><View style={{ flex: 1 }}><Text style={{ color: colors.danger, fontWeight: '600', fontSize: 13 }}>Température élevée</Text><Text style={s.noticeText}>{numberLabel(temp)} °C dans la pièce · seuil d’alerte à 28 °C.</Text></View></View>}
    <View style={s.metrics}>
      <Metric icon="drop" label="Humidité" value={room.reading ? `${numberLabel(room.reading.value.humidity,0)} %` : '—'} detail={tempFresh ? 'Mesure en direct' : 'Mesure indisponible'} muted={!tempFresh}/>
      <Metric icon="sun" label="Luminosité" value={room.light?.value.lux != null ? `${numberLabel(room.light.value.lux,0)}` : '—'} detail={lightFresh ? room.light?.value.estimated ? 'lux estimés' : 'lux' : 'Mesure indisponible'} muted={!lightFresh}/>
    </View>
    <Section title="Les équipements" detail="Votre lumière, votre confort" action={<Text style={s.counter}>3 équipements</Text>}/>
    <View style={s.devices}>{(['large','small'] as const).map((key, index) => <Card key={key} style={[s.device, room.live && a?.[key] && s.deviceOn]}>
      <View style={s.deviceTop}><View style={[s.deviceIcon, room.live && a?.[key] && { backgroundColor: '#E7EDCF' }]}><Icon name={index ? 'lamp' : 'bulb'} color={colors.green} size={26}/></View><Switch accessibilityLabel={index ? 'Petite lampe' : 'Grande lampe'} value={a?.[key] || false} disabled={!room.live || !!room.busy[key]} onValueChange={v => room.command(key,v)} trackColor={{ false: '#DFE4DB', true: colors.green }} thumbColor="#fff"/></View>
      <Text style={s.deviceName}>{index ? 'Petite lampe' : 'Grande lampe'}</Text><Text style={s.deviceDetail}>{index ? 'Une lumière douce' : 'L’éclairage principal'}</Text>
      <View style={s.deviceStatus}>{room.busy[key] ? <ActivityIndicator color={colors.green} size="small"/> : <View style={[s.statusDot, { backgroundColor: !room.live ? '#B8BDB6' : a?.[key] ? colors.green : '#9EA69D' }]}/>}<Text style={s.deviceState}>{room.busy[key] ? 'Confirmation…' : !a ? 'État inconnu' : !room.live ? 'État ancien' : a[key] ? 'Allumée' : 'Éteinte'}</Text></View>
      {!!room.messages[key] && <Text accessibilityLiveRegion="polite" style={s.commandText}>{room.messages[key]}</Text>}
    </Card>)}</View>
    <Card style={s.heating}>
      <View style={s.heatHead}><View style={s.heatIcon}><Icon name="heat" color={colors.amber} size={25}/></View><View style={{ flex: 1 }}><Text style={s.deviceName}>Chauffage</Text><Text style={s.deviceDetail}>Régulation de la pièce</Text></View><Badge active={room.live && !!a?.heating} text={!room.live ? 'Inconnu' : a?.heating ? 'En chauffe' : 'En veille'}/></View>
      <View style={s.heatValue}><View><Text style={ui.kicker}>CONSIGNE ACTIVE</Text><Text style={s.target}>{a?.setpoint == null ? '—' : numberLabel(a.setpoint)}<Text style={s.targetUnit}>{a?.setpoint == null ? '' : ' °C'}</Text></Text></View><Pressable accessibilityRole="button" accessibilityLabel="Modifier les consignes de chauffage" onPress={openSettings} style={s.modify}><Text style={s.modifyText}>Ajuster</Text><Icon name="arrow" size={16} color={colors.green}/></Pressable></View>
      <View style={ui.divider}/><View style={s.heatBottom}><View style={{ flex: 1 }}><Text style={s.heatReason}>{room.live && a ? reasons[a.heatingReason] : 'En attente de données récentes'}</Text><Text style={s.deviceDetail}>Indicateur simulé sur la carte</Text></View><Switch accessibilityLabel="Commande manuelle du chauffage" value={a?.heating || false} disabled={!room.live || !!room.busy.heating} onValueChange={v => room.command('heating',v)} trackColor={{ false: '#DFE4DB', true: colors.green }} thumbColor="#fff"/></View>
      {!!room.messages.heating && <Text accessibilityLiveRegion="polite" style={s.commandText}>{room.messages.heating}</Text>}
    </Card>
    <Section title="Une pièce qui s’adapte" detail="Les bonnes décisions, au bon moment"/>
    <Card style={s.autoCard}><View style={s.autoTop}><View style={s.autoIcon}><Icon name="leaf" color={colors.green} size={24}/></View><View style={{ flex: 1 }}><Text style={s.deviceName}>{room.live && a?.mode === 'manual' ? 'Priorité manuelle' : 'Pilotage automatique'}</Text><Text style={s.deviceDetail}>{room.live ? 'Actif sur votre carte' : 'Dernier mode non vérifié'}</Text></View><Badge text={room.live ? a?.mode === 'auto' ? 'Auto' : 'Manuel' : 'Inconnu'} active={room.live}/></View>
      <View style={s.reason}><Icon name={a?.lightingReason === 'presence_night' ? 'moon' : 'sun'} size={18} color={colors.green}/><Text style={s.reasonText}>{room.live && a ? reasons[a.lightingReason] : 'La prochaine décision apparaîtra à la reconnexion.'}</Text></View>
      {room.live && a?.mode === 'manual' && <><Text style={ui.text}>{a.lightingMode === 'manual' ? `Éclairage : retour automatique dans ${countdown(lightingLeft)}. ` : ''}{a.heatingMode === 'manual' ? `Chauffage : ${countdown(heatLeft)}.` : ''}</Text><Button icon="refresh" onPress={auto} loading={returning}>Revenir en automatique</Button></>}
      <Pressable accessibilityRole="button" onPress={openSettings} style={s.rulesLink}><Text style={s.modifyText}>Voir et personnaliser les règles</Text><Icon name="arrow" size={17} color={colors.green}/></Pressable>
      {!!message && <Text accessibilityLiveRegion="polite" style={ui.text}>{message}</Text>}
    </Card>
    <View style={s.footer}><Icon name="clock" size={13} color={colors.muted}/><Text style={s.footerText}>{room.automation ? `Dernière réponse ${elapsed < 2 ? 'à l’instant' : `il y a ${countdown(elapsed)}`}` : 'Les données apparaîtront dès que la carte répondra.'}</Text></View>
  </>;
}
function Metric({ icon, label, value, detail, muted }: { icon: IconName; label: string; value: string; detail: string; muted?: boolean }) { return <Card style={s.metric}><View style={s.metricHead}><Icon name={icon} size={17} color={colors.green}/><Text style={s.metricLabel}>{label}</Text></View><Text style={[s.metricValue, muted && { color: '#8C958C' }]}>{value}</Text><Text style={s.metricDetail}>{detail}</Text></Card>; }
const s = StyleSheet.create({
  intro: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }, heading: { color: colors.text, fontSize: 35, fontWeight: '600', letterSpacing: -1.4, marginTop: 7 }, roomIcon: { width: 48, height: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  hero: { backgroundColor: '#EAEFE2', padding: 20, overflow: 'hidden', borderColor: '#E0E7D7' }, heroTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 4 }, heroLabel: { color: '#536A55', fontSize: 10, letterSpacing: 1.7, fontWeight: '700' }, heroSub: { color: '#6C7C69', marginTop: 6, fontSize: 11 },
  heroMiddle: { flexDirection: 'row', alignItems: 'center', minHeight: 187, marginTop: -2 }, temperature: { width: '43%', zIndex: 1 }, temp: { fontSize: 54, letterSpacing: -3.5, fontWeight: '400', color: '#2F493B' }, degree: { fontSize: 35, letterSpacing: -1 }, tempLabel: { color: '#6A7F68', fontSize: 10, marginTop: 2 }, scene: { position: 'absolute', width: '80%', right: -42, top: 0 }, presence: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 14 }, presenceText: { color: colors.green, fontSize: 11, fontWeight: '600' },
  heroFoot: { borderTopWidth: 1, borderTopColor: '#D8E1CE', paddingTop: 13, flexDirection: 'row', alignItems: 'center', gap: 6 }, heroFootText: { color: '#4B654D', fontSize: 10, flex: 1 },
  notice: { backgroundColor: '#F6EEDD', padding: 15, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }, noticeText: { flex: 1, color: '#876742', fontSize: 12, lineHeight: 18 }, metrics: { flexDirection: 'row', gap: 12 }, metric: { flex: 1, padding: 17, borderRadius: 19 }, metricHead: { flexDirection: 'row', alignItems: 'center', gap: 7 }, metricLabel: { fontSize: 12, color: colors.muted }, metricValue: { fontSize: 27, color: colors.text, fontWeight: '500', letterSpacing: -.8, marginTop: 13 }, metricDetail: { fontSize: 10, color: colors.muted, marginTop: 5 },
  counter: { color: colors.muted, fontSize: 10 }, devices: { flexDirection: 'row', gap: 12 }, device: { flex: 1, borderRadius: 21, padding: 17, minHeight: 185 }, deviceOn: { backgroundColor: '#F1F5E7', borderColor: '#D9E3CA' }, deviceTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 3, marginBottom: 16 }, deviceIcon: { borderRadius: 13, padding: 9, backgroundColor: '#F0F3EC' }, deviceName: { fontSize: 14, fontWeight: '600', color: colors.text }, deviceDetail: { fontSize: 10, lineHeight: 16, color: colors.muted, marginTop: 3 }, deviceStatus: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 17 }, statusDot: { width: 5, height: 5, borderRadius: 4 }, deviceState: { fontSize: 11, color: colors.muted }, commandText: { fontSize: 10, lineHeight: 16, color: colors.muted, marginTop: 9 },
  heating: { gap: 17 }, heatHead: { flexDirection: 'row', alignItems: 'center', gap: 11 }, heatIcon: { backgroundColor: '#F9EFE1', padding: 11, borderRadius: 15 }, heatValue: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 5 }, target: { fontSize: 40, letterSpacing: -1.5, color: colors.text, marginTop: 7 }, targetUnit: { fontSize: 20, letterSpacing: -.5, color: colors.muted }, modify: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, backgroundColor: colors.mint, borderRadius: 13 }, modifyText: { fontSize: 12, fontWeight: '600', color: colors.green }, heatBottom: { flexDirection: 'row', alignItems: 'center', gap: 10 }, heatReason: { fontSize: 11, color: colors.text, lineHeight: 17 },
  autoCard: { gap: 15 }, autoTop: { flexDirection: 'row', alignItems: 'center', gap: 11 }, autoIcon: { backgroundColor: colors.mint, padding: 10, borderRadius: 14 }, reason: { padding: 13, borderRadius: 13, backgroundColor: '#F5F6F0', flexDirection: 'row', gap: 9, alignItems: 'center' }, reasonText: { fontSize: 12, color: '#56694F', flex: 1, lineHeight: 18 }, rulesLink: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 40 }, footer: { flexDirection: 'row', justifyContent: 'center', gap: 6, alignItems: 'center', paddingVertical: 8 }, footerText: { color: colors.muted, fontSize: 10 },
});
