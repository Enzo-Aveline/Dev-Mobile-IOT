import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { automationRequest, apiUrl } from './api';
import { linkLabels, type RoomConnection } from './useRoom';
import { timeLabel, type Configuration, type Settings } from './types';
import { Badge, Button, Card, colors, Icon, Section, ui } from './components/ui';
import { mqttUrl } from './config';
type Form = Record<keyof Settings, string | boolean>;
const makeForm = (s: Settings): Form => Object.fromEntries(Object.entries(s).map(([k,v]) => [k, k === 'nightStart' || k === 'nightEnd' ? timeLabel(v as number) : typeof v === 'boolean' ? v : k === 'absenceSeconds' || k === 'manualSeconds' ? String((v as number) / 60) : String(v).replace('.',',')])) as Form;
const num = (value: string | boolean, label: string) => {
  if (typeof value !== 'string' || !/^\d+(?:[.,]\d+)?$/.test(value.trim())) throw new Error(`${label} : entrez un nombre valide.`);
  return Number(value.replace(',','.'));
};
function getSettings(f: Form): Settings {
  const hour = (key: 'nightStart' | 'nightEnd') => {
    const match = String(f[key]).match(/^(\d{1,2}):(\d{2})$/);
    if (!match || +match[1] > 23 || +match[2] > 59) throw new Error('Saisissez les horaires au format HH:MM, de 00:00 à 23:59.');
    return +match[1] * 60 + +match[2];
  };
  const s: Settings = { comfort: num(f.comfort,'Confort'), eco: num(f.eco,'Éco'), nightStart: hour('nightStart'), nightEnd: hour('nightEnd'),
    absenceSeconds: Math.round(num(f.absenceSeconds,'Délai d’absence') * 60), manualSeconds: Math.round(num(f.manualSeconds,'Priorité manuelle') * 60),
    lightThreshold: num(f.lightThreshold,'Seuil lumineux'), lightHysteresis: num(f.lightHysteresis,'Marge lumineuse'), heatHysteresis: num(f.heatHysteresis,'Marge de chauffage'), useLightSensor: f.useLightSensor === true };
  if (s.comfort < 5 || s.comfort > 30 || s.eco < 5 || s.eco > s.comfort) throw new Error('Les consignes doivent être entre 5 et 30 °C. Éco doit être inférieure ou égale à Confort.');
  if (s.nightStart === s.nightEnd) throw new Error('Le début et la fin de la nuit doivent être différents.');
  if (s.absenceSeconds < 5 || s.absenceSeconds > 3600 || s.manualSeconds < 5 || s.manualSeconds > 3600) throw new Error('Les délais doivent être compris entre 5 secondes et 60 minutes.');
  if (s.lightThreshold < 1 || s.lightThreshold > 100000 || s.lightHysteresis < 0 || s.lightHysteresis >= s.lightThreshold) throw new Error('Le seuil lumineux doit être supérieur à sa marge et compris entre 1 et 100 000 lux.');
  if (s.heatHysteresis < .1 || s.heatHysteresis > 5) throw new Error('La marge de chauffage doit être entre 0,1 et 5 °C.');
  return s;
}
export function SettingsScreen({ room }: { room: RoomConnection }) {
  const [config, setConfig] = useState<Configuration | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [diagnostics, setDiagnostics] = useState(false);
  const dirty = !!form && !!config && JSON.stringify(form) !== JSON.stringify(makeForm(config.settings));
  async function load() {
    setBusy(true); setError(''); setSuccess(''); setStage('Lecture des réglages sur la carte…');
    try {
      const result = await automationRequest('read');
      if (!result.configuration) throw new Error('La carte n’a pas retourné sa configuration.');
      setConfig(result.configuration); setForm(makeForm(result.configuration.settings)); room.confirm(result); setStage('Réglages lus et confirmés par la carte.');
    } catch (err) { setError((err as Error).message); setStage(''); } finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []);
  async function save() {
    if (!form || !config) return;
    setError(''); setSuccess('');
    let settings: Settings;
    try { settings = getSettings(form); } catch (err) { setError((err as Error).message); return; }
    setBusy(true); setStage('Validation serveur, puis attente de la carte…');
    try {
      const result = await automationRequest('settings', { expectedRevision: config.revision, settings });
      if (!result.configuration) throw new Error('Confirmation incomplète. Relisez les réglages.');
      setConfig(result.configuration); setForm(makeForm(result.configuration.settings)); room.confirm(result);
      setSuccess('Réglages validés par le serveur, enregistrés et appliqués par la carte.'); setStage('');
    } catch (err) { setError((err as Error).message); setStage(''); } finally { setBusy(false); }
  }
  const update = (key: keyof Settings, value: string | boolean) => { setForm(f => f && { ...f, [key]: value }); setSuccess(''); };
  const field = (key: keyof Settings, label: string, unit: string, time = false) => <Field label={label} unit={unit} value={String(form?.[key] ?? '')} disabled={busy} time={time} onChange={v => update(key,v)}/>;
  return <>
    <View><Text style={ui.kicker}>UNE PIÈCE À VOTRE RYTHME</Text><Text style={s.heading}>Réglages</Text><Text style={ui.subtitle}>Un confort qui s’adapte à vos habitudes.</Text></View>
    <Card style={s.statusCard}><View style={s.statusTop}><Icon name="leaf" color={colors.green} size={24}/><View style={{ flex: 1 }}><Text style={s.cardTitle}>Vos règles, sur la carte</Text><Text style={ui.subtitle}>Elles continuent même si vous fermez l’app.</Text></View></View><Badge active={!!config} text={config ? `Configuration lue · v${config.revision}` : 'Lecture en attente'}/>{busy && <View style={s.progress}><ActivityIndicator size="small" color={colors.green}/><Text style={ui.text}>{stage}</Text></View>}</Card>
    {!form && !busy && <Card><Text style={ui.error}>{error || 'Les réglages doivent être lus avant de pouvoir les modifier.'}</Text><View style={{ height: 15 }}/><Button icon="refresh" onPress={load}>Réessayer la lecture</Button></Card>}
    {form && <>
      <Section title="Votre confort" detail="Une consigne pour chaque moment"/>
      <Card style={s.group}><View style={s.labelRow}><View style={[s.icon, { backgroundColor: '#F9EFE1' }]}><Icon name="heat" color={colors.amber}/></View><View style={{ flex: 1 }}><Text style={s.cardTitle}>Température souhaitée</Text><Text style={ui.subtitle}>Le chauffage suit l’occupation de la pièce.</Text></View></View><View style={s.row}>{field('comfort','Confort · pièce occupée','°C')}{field('eco','Éco · pièce inoccupée','°C')}</View><Text style={s.hint}>Le voyant de la carte représente la demande de chauffage.</Text></Card>
      <Section title="La bonne lumière" detail="De jour comme en soirée"/>
      <Card style={s.group}><View style={s.labelRow}><View style={s.icon}><Icon name="sun" color={colors.green}/></View><View style={{ flex: 1 }}><Text style={s.cardTitle}>Tenir compte de la lumière</Text><Text style={ui.subtitle}>Allumer seulement lorsque c’est utile.</Text></View><Switch accessibilityLabel="Utiliser le capteur de luminosité" value={form.useLightSensor === true} disabled={busy} onValueChange={v => update('useLightSensor',v)} trackColor={{ false: '#DFE4DB', true: colors.green }} thumbColor="#fff"/></View>
        {form.useLightSensor ? <>{field('lightThreshold','Lumière suffisante à partir de','lux')}<Text style={s.hint}>Les lux de la LDR physique sont estimés et restent à calibrer.</Text></> : <Text style={s.hint}>L’éclairage dépend uniquement de la présence et de l’heure.</Text>}
        <View style={ui.divider}/><View style={s.labelRow}><Icon name="moon" size={18} color={colors.green}/><Text style={s.cardTitle}>Ambiance du soir</Text></View><View style={s.row}>{field('nightStart','Du soir','',true)}{field('nightEnd','Au matin','',true)}</View><Text style={s.hint}>Heure de Paris · Petite lampe la nuit, grande lampe le jour, si la pièce est occupée et sombre.</Text>
      </Card>
      <Section title="Présence et commandes" detail="Des transitions en douceur"/>
      <Card style={s.group}><View style={s.labelRow}><Icon name="person" color={colors.green}/><Text style={s.cardTitle}>Après la dernière détection</Text></View>{field('absenceSeconds','Confirmer l’absence après','min')}<Text style={s.hint}>Les lampes s’éteignent et le chauffage passe en Éco. Un nouveau mouvement relance ce délai.</Text><View style={ui.divider}/><View style={s.labelRow}><Icon name="clock" color={colors.green}/><Text style={s.cardTitle}>Quand vous prenez la main</Text></View>{field('manualSeconds','Garder la priorité manuelle pendant','min')}<Text style={s.hint}>Ensuite, la pièce reprend ses règles automatiques.</Text></Card>
      <Card style={s.group}><Pressable accessibilityRole="button" accessibilityState={{ expanded: advanced }} onPress={() => setAdvanced(v => !v)} style={s.labelRow}><View style={{ flex: 1 }}><Text style={s.cardTitle}>Réglages avancés</Text><Text style={ui.subtitle}>Éviter les changements trop fréquents</Text></View><Icon name="settings" color={colors.green}/></Pressable>{advanced && <>{field('lightHysteresis','Marge de luminosité','lux')}{field('heatHysteresis','Marge de chauffage','°C')}<Text style={s.hint}>Rallumage sous le seuil moins la marge. Chauffage déclenché sous la consigne moins sa marge.</Text></>}</Card>
      {!!error && <View style={s.feedback}><Icon name="alert" color={colors.danger}/><Text accessibilityLiveRegion="assertive" style={[ui.error, { flex: 1 }]}>{error}</Text></View>}
      {!!success && <View style={[s.feedback, { backgroundColor: colors.mint }]}><Icon name="check" color={colors.green}/><Text accessibilityLiveRegion="polite" style={{ color: colors.green, fontSize: 12, flex: 1, lineHeight: 19 }}>{success}</Text></View>}
      <Button icon="check" onPress={save} disabled={!dirty} loading={busy}>Appliquer à ma pièce</Button><Button icon="refresh" secondary onPress={load} disabled={busy || dirty}>Relire depuis la carte</Button>
      {dirty && <><Text style={s.unsaved}>Modifications locales. Seule une réponse de la carte confirme leur application. En cas de doute, annulez le brouillon puis relisez la carte.</Text><Pressable accessibilityRole="button" disabled={busy} onPress={() => { if (config) setForm(makeForm(config.settings)); setError(''); }} style={s.cancel}><Text style={s.link}>Annuler mes modifications</Text></Pressable></>}
    </>}
    <Section title="Connexion"/>
    <Card style={s.group}><View style={s.labelRow}><Icon name="wifi" color={colors.green}/><View style={{ flex: 1 }}><Text style={s.cardTitle}>{room.live ? 'Votre pièce est connectée' : linkLabels[room.link]}</Text><Text style={ui.subtitle}>{room.live ? 'Les états sont reçus en direct.' : 'Les données anciennes ne confirment pas la connexion.'}</Text></View></View><Button secondary icon="refresh" onPress={room.reconnect}>Relancer la connexion</Button><Pressable accessibilityRole="button" onPress={() => setDiagnostics(v => !v)}><Text style={s.link}>{diagnostics ? 'Masquer le diagnostic' : 'Diagnostic de la connexion'}</Text></Pressable>
      {diagnostics && <><Text selectable style={s.hint}>Service : {room.mqttUrl}{'\n'}Historique et réglages : {apiUrl || 'Non configuré'}{room.error ? `\nDernière erreur : ${room.error}` : ''}</Text><Button secondary onPress={() => room.test()} loading={room.testing} disabled={!room.ready}>Tester la réponse de la carte</Button><Button secondary onPress={() => room.test(true)} disabled={!room.ready || room.testing}>Tester le service seul</Button><Button secondary onPress={() => room.measure(0)} disabled={!room.live || room.testing}>Mesurer la latence en QoS 0</Button><Button secondary onPress={() => room.measure(1)} disabled={!room.live || room.testing}>Mesurer la latence en QoS 1</Button>{!!room.testMessage && <Text accessibilityLiveRegion="polite" style={ui.text}>{room.testMessage}</Text>}</>}
    </Card>
  </>;
}
function Field({ label, value, unit, disabled, onChange, time }: { label: string; value: string; unit: string; disabled: boolean; onChange: (value: string) => void; time?: boolean }) {
  return <View style={s.field}><Text style={s.fieldLabel}>{label}</Text><View style={s.inputWrap}><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled} keyboardType={time ? 'numbers-and-punctuation' : 'decimal-pad'} autoCorrect={false} selectTextOnFocus style={s.input} maxLength={time ? 5 : 12}/>{!!unit && <Text style={s.unit}>{unit}</Text>}</View></View>;
}
const s = StyleSheet.create({ heading: { fontSize: 35, letterSpacing: -1.3, fontWeight: '600', color: colors.text, marginTop: 7 }, statusCard: { backgroundColor: '#EAEFE2', gap: 17 }, statusTop: { flexDirection: 'row', gap: 13, alignItems: 'center' }, cardTitle: { fontSize: 13, fontWeight: '600', color: colors.text }, progress: { flexDirection: 'row', gap: 8, alignItems: 'center' }, group: { gap: 18 }, labelRow: { flexDirection: 'row', gap: 10, alignItems: 'center' }, icon: { backgroundColor: colors.mint, padding: 9, borderRadius: 13 }, row: { flexDirection: 'row', gap: 12 }, field: { flex: 1, gap: 7 }, fieldLabel: { fontSize: 11, color: colors.muted, lineHeight: 17 }, inputWrap: { backgroundColor: '#F6F7F2', borderColor: '#E3E7DF', borderWidth: 1, borderRadius: 13, minHeight: 54, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13 }, input: { flex: 1, color: colors.text, fontSize: 19, minHeight: 50, minWidth: 0, padding: 0 }, unit: { color: colors.muted, fontSize: 12, marginLeft: 4 }, hint: { fontSize: 11, color: colors.muted, lineHeight: 18 }, feedback: { backgroundColor: '#F9ECE5', padding: 15, borderRadius: 15, flexDirection: 'row', alignItems: 'center', gap: 10 }, unsaved: { fontSize: 11, color: colors.amber, lineHeight: 18, textAlign: 'center' }, link: { fontSize: 12, color: colors.green, fontWeight: '600' }, cancel: { alignSelf: 'center', padding: 12 } });
