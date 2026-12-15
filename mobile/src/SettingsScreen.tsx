import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { automationRequest, apiUrl } from './api';
import { linkLabels, type RoomConnection } from './useRoom';
import { timeLabel, type Configuration, type Settings } from './types';
import { Button, Card, colors, Icon, Notice, rounded, Section, ui } from './components/ui';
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
      setConfig(result.configuration); setForm(makeForm(result.configuration.settings)); room.confirm(result); setStage('');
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
  const field = (key: keyof Settings, label: string, unit: string, step = 0) => <Field label={label} unit={unit} step={step} value={String(form?.[key] ?? '')} disabled={busy} onChange={v => update(key,v)}/>;
  return <>
    <View style={s.intro}><Icon name="auto" color={colors.action} size={24}/><Text style={[ui.text, { flex: 1 }]}>{busy ? stage : 'Ces règles sont enregistrées sur la carte. Elles continuent même si vous fermez l’app.'}</Text>{busy && <ActivityIndicator size="small" color={colors.action}/>}</View>
    {!form && !busy && <Card style={s.group}><Text style={ui.error}>{error || 'Les réglages doivent être lus avant de pouvoir les modifier.'}</Text><Button icon="refresh" onPress={load}>Réessayer la lecture</Button></Card>}
    {form && <>
      <Section title="Chauffage" detail="La consigne suit la présence dans la pièce."/>
      <Card style={s.group}>{field('comfort','Confort, pièce occupée','°C',.5)}<View style={ui.divider}/>{field('eco','Éco, pièce inoccupée','°C',.5)}</Card>
      <Section title="Lumière" detail="La grande lampe éclaire le jour, la petite le soir, si la pièce est occupée et sombre."/>
      <Card style={s.group}><View style={s.row}><Text style={[ui.cardTitle, { flex: 1 }]}>Tenir compte de la lumière naturelle</Text><Switch accessibilityLabel="Utiliser le capteur de luminosité" value={form.useLightSensor === true} disabled={busy} onValueChange={v => update('useLightSensor',v)} trackColor={{ false: colors.off, true: colors.action }} thumbColor="#fff"/></View>
        {form.useLightSensor ? <>{field('lightThreshold','Assez clair à partir de','lux',10)}<Text style={s.hint}>Valeur estimée : le capteur n’est pas étalonné.</Text></> : <Text style={s.hint}>Les lampes suivent seulement la présence et l’heure.</Text>}
        <View style={ui.divider}/>{field('nightStart','Début du soir','')}{field('nightEnd','Fin de la nuit','')}<Text style={s.hint}>Heure de Paris, au format HH:MM.</Text></Card>
      <Section title="Présence et commandes"/>
      <Card style={s.group}>{field('absenceSeconds','Pièce vide après','min',1)}<Text style={s.hint}>Sans mouvement pendant ce délai, les lampes s’éteignent et le chauffage passe en Éco.</Text><View style={ui.divider}/>{field('manualSeconds','Vous gardez la main pendant','min',1)}<Text style={s.hint}>Ensuite, la pièce reprend ses règles.</Text></Card>
      <Card style={s.group}><Pressable accessibilityRole="button" aria-expanded={advanced} onPress={() => setAdvanced(v => !v)} style={s.row}><Text style={[ui.cardTitle, { flex: 1 }]}>Réglages avancés</Text><Icon name={advanced ? 'minus' : 'plus'} color={colors.action}/></Pressable>{advanced && <>{field('lightHysteresis','Marge de luminosité','lux',5)}{field('heatHysteresis','Marge de chauffage','°C',.1)}<Text style={s.hint}>Ces marges évitent les changements trop fréquents. La lampe se rallume sous le seuil moins la marge, le chauffage démarre sous la consigne moins la marge.</Text></>}</Card>
      {!!error && <Notice danger icon="alert" title="Réglages non appliqués">{error}</Notice>}
      {!!success && <View accessibilityLiveRegion="polite" style={s.success}><Icon name="check" color={colors.text}/><Text style={[ui.text, { flex: 1, color: colors.text }]}>{success}</Text></View>}
      {dirty && <Text style={s.hint}>Modifications pas encore envoyées. Elles comptent seulement après la réponse de la carte.</Text>}
      <Button icon="check" onPress={save} disabled={!dirty} loading={busy}>Appliquer à ma pièce</Button>
      {dirty ? <Button secondary disabled={busy} onPress={() => { if (config) setForm(makeForm(config.settings)); setError(''); }}>Annuler mes modifications</Button> : <Button icon="refresh" secondary onPress={load} disabled={busy}>Relire depuis la carte</Button>}
    </>}
    <Section title="Connexion"/>
    <Card style={s.group}><View style={s.row}><Icon name="wifi" color={colors.action}/><View style={{ flex: 1 }}><Text style={ui.cardTitle}>{linkLabels[room.link]}</Text><Text style={ui.text}>{room.live ? 'Les états sont reçus en direct.' : 'Les états affichés peuvent être anciens.'}</Text></View></View><Button secondary icon="refresh" onPress={room.reconnect}>Relancer la connexion</Button><Pressable accessibilityRole="button" aria-expanded={diagnostics} onPress={() => setDiagnostics(v => !v)} style={s.link}><Text style={s.linkText}>{diagnostics ? 'Masquer le diagnostic' : 'Diagnostic de la connexion'}</Text></Pressable>
      {diagnostics && <><Text selectable style={s.hint}>Service : {room.mqttUrl}{'\n'}Historique et réglages : {apiUrl || 'Non configuré'}{config ? `\nConfiguration de la carte : version ${config.revision}` : ''}{room.error ? `\nDernière erreur : ${room.error}` : ''}</Text>{!!room.testMessage && <Text accessibilityLiveRegion="polite" style={s.result}>{room.testMessage}</Text>}<Button secondary onPress={() => room.test()} loading={room.testing} disabled={!room.ready}>Tester la réponse de la carte</Button><Button secondary onPress={() => room.test(true)} disabled={!room.ready || room.testing}>Tester le service seul</Button><Button secondary onPress={() => room.measure(0)} disabled={!room.live || room.testing}>Mesurer la latence en QoS 0</Button><Button secondary onPress={() => room.measure(1)} disabled={!room.live || room.testing}>Mesurer la latence en QoS 1</Button></>}
    </Card>
  </>;
}
// step 0 = time typed as HH:MM. Other values can be typed or changed with the two buttons.
function Field({ label, value, unit, disabled, onChange, step }: { label: string; value: string; unit: string; disabled: boolean; onChange: (value: string) => void; step: number }) {
  const current = Number(value.replace(',','.')), usable = value.trim() !== '' && Number.isFinite(current);
  const move = (delta: number) => onChange(String(Math.max(0, Math.round((current + delta) * 100) / 100)).replace('.',','));
  const stepper = (icon: 'minus' | 'plus', delta: number) => <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${icon === 'plus' ? 'augmenter' : 'diminuer'}`} disabled={disabled || !usable} onPress={() => move(delta)} style={({ pressed }) => [s.step, pressed && { opacity: .6 }]}><Icon name={icon} size={20} color={colors.action}/></Pressable>;
  return <View style={s.field}><Text style={s.fieldLabel}>{label}</Text><View style={s.control}>{step > 0 && stepper('minus', -step)}<View style={s.value}><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled} keyboardType={step ? 'decimal-pad' : 'numbers-and-punctuation'} autoCorrect={false} selectTextOnFocus style={s.input} maxLength={step ? 12 : 5}/>{!!unit && <Text style={s.unit}>{unit}</Text>}</View>{step > 0 && stepper('plus', step)}</View></View>;
}
const s = StyleSheet.create({
  intro: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 6 }, group: { gap: 14 }, row: { flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 44 }, hint: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 10 }, fieldLabel: { flex: 1, fontSize: 16, lineHeight: 21, fontWeight: '600', color: colors.text }, control: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: colors.tint, borderRadius: 14 }, step: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }, value: { minWidth: 74, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingVertical: 4 }, input: { color: colors.text, fontSize: 19, fontWeight: '700', textAlign: 'center', width: 74, padding: 0, fontFamily: rounded }, unit: { color: colors.muted, fontSize: 12 },
  success: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 15, borderRadius: 16, backgroundColor: '#C5DADC' }, link: { minHeight: 44, justifyContent: 'center', alignItems: 'center' }, linkText: { fontSize: 16, color: colors.action, fontWeight: '600' }, result: { fontSize: 16, lineHeight: 23, fontWeight: '600', color: colors.text },
});
