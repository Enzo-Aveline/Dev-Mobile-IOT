import { useEffect, useRef, useState } from 'react';
import { Linking, Modal, SafeAreaView, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import notice from '../../shared/privacy/notice.json';
import { request } from './api';
import { roomId } from './config';
import { Button, Card, Section, colors, ui } from './components/ui';

type Policy = { enabled: boolean; deletionPending: boolean; retentionDays: number };
type ExportPage = { records: object[]; nextCursor: string | null; notice: typeof notice };
export function PrivacyNoticeButton() {
  const [visible, setVisible] = useState(false);
  return <><Button secondary onPress={() => setVisible(true)}>Confidentialité et données</Button>
    <Modal visible={visible} onRequestClose={() => setVisible(false)} animationType="slide">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 18 }}>
          <Text style={ui.title}>Vos données dans SmartRoom</Text>
          <Text style={ui.text}>Responsable : {notice.controller}</Text>
          <Button secondary onPress={() => { void Linking.openURL('mailto:' + notice.contact); }}>{notice.contact}</Button>
          {[
            ['Pourquoi ces données', notice.purpose], ['Usage prévu', notice.context],
            ['Données traitées', notice.data.join('\n')], ['Qui y accède', notice.recipients],
            ['Hébergement', notice.hosting], ['Conservation', `${notice.retentionDays} jours pour l’historique. ${notice.retentionReason} Les sauvegardes gérées sont supprimées après ${notice.backupDays} jours. La suppression physique InfluxDB suit son cycle de maintenance.`],
            ['Tampon de la carte', notice.deviceBuffer], ['Association du téléphone', notice.accessRetention], ['Vos choix', notice.choices], ['Effacer l’historique', notice.erasure],
            ['Vos droits', notice.rights], ['Protection des accès', notice.security], ['Version de développement', notice.development],
          ].map(([title,text]) => <View key={title} style={{ gap: 6 }}><Text style={[ui.title, { fontSize: 17 }]}>{title}</Text><Text style={ui.text}>{text}</Text></View>)}
          <Button secondary onPress={() => { void Linking.openURL('https://www.cnil.fr/fr/plaintes'); }}>Contacter la CNIL</Button>
          <Text style={ui.text}>Notice mise à jour le 27 novembre 2026</Text>
          <Button onPress={() => setVisible(false)}>Fermer</Button>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  </>;
}

export function PrivacyControls({ onChanged }: { onChanged: () => void }) {
  const erasureId = useRef('');
  const [policy,setPolicy] = useState<Policy | null>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  const [confirmation,setConfirmation] = useState('');
  async function load() {
    try { const next = await request<Policy>('/api/v1/privacy'); if (policy?.deletionPending && !next.deletionPending) setMessage('Effacement terminé pour toute la pièce.'); setPolicy(next); setError(''); }
    catch (e) { setError((e as Error).message); }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => { if (!policy?.deletionPending) return; const timer = setInterval(() => { void load(); },5000); return () => clearInterval(timer); },[policy?.deletionPending]);
  async function change(enabled: boolean) {
    setBusy(true); setError(''); setMessage('');
    try {
      setPolicy(await request<Policy>('/api/v1/privacy/recording',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled})}));
      setMessage(enabled ? 'Enregistrement repris pour toute la pièce.' : 'Historique suspendu pour toute la pièce. Le direct reste actif.');
      onChanged();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function erase() {
    if (confirmation !== 'EFFACER') return;
    setBusy(true); setError(''); setMessage('');
    if (!erasureId.current) erasureId.current = 'erase-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    try {
      setPolicy(await request<Policy>('/api/v1/privacy/history',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmRoom:roomId,requestId:erasureId.current})}));
      erasureId.current = ''; setConfirmation(''); setMessage('Historique effacé pour toute la pièce.'); onChanged();
    } catch (e) { await load(); setError((e as Error).message); onChanged(); }
    finally { setBusy(false); }
  }
  async function exportHistory() {
    setBusy(true); setError(''); setMessage('Préparation de l’export…');
    let file: File | undefined;
    let handle: ReturnType<File['open']> | undefined;
    try {
      if (!await Sharing.isAvailableAsync()) throw new Error('Le partage de fichier est disponible dans l’application sur téléphone.');
      file = new File(Paths.cache,`smartroom-history-${Date.now()}.ndjson`);
      await file.create(); handle = file.open(FileMode.WriteOnly);
      const encoder = new TextEncoder();
      const currentPolicy = await request<Policy>('/api/v1/privacy');
      const end = new Date().toISOString();
      const start = new Date(Date.now() - 30 * 86400000).toISOString();
      await handle.writeBytes(encoder.encode(JSON.stringify({format:'smartroom-history-v1',room:roomId,start,end,notice,privacy:currentPolicy,values:'Les valeurs des mesures sont encodées sous forme de chaînes.'})+'\n'));
      let cursor: string | null = null;
      let count = 0;
      do {
        const params = new URLSearchParams({start,end,...(cursor?{cursor}:{})});
        const page: ExportPage = await request<ExportPage>('/api/v1/privacy/export?'+params);
        if (page.records.length) await handle.writeBytes(encoder.encode(page.records.map(r=>JSON.stringify(r)).join('\n')+'\n'));
        cursor = page.nextCursor; count += page.records.length;
        setMessage(`Export en cours : ${count} valeurs`);
      } while (cursor);
      handle.close(); handle = undefined;
      await Sharing.shareAsync(file.uri,{mimeType:'application/x-ndjson',UTI:'public.plain-text',dialogTitle:'Enregistrer l’historique SmartRoom'});
      setMessage(`Export préparé : ${count} valeurs. Les copies partagées sont sous votre contrôle.`);
    } catch (e) { setError((e as Error).message); setMessage(''); }
    finally { try { handle?.close(); if (file?.exists) await file.delete(); } catch {} setBusy(false); }
  }
  return <>
    <Section title="Confidentialité"/>
    <Card style={{ gap: 16 }}>
      <PrivacyNoticeButton/>
      <Text style={ui.text}>Historique de toute la pièce conservé {policy?.retentionDays || 30} jours. Les personnes qui utilisent la pièce doivent être informées de la collecte de présence.</Text>
      <View style={{ flexDirection:'row',alignItems:'center',gap:12 }}><Text style={[ui.cardTitle,{flex:1}]}>Enregistrer l’historique</Text><Switch accessibilityLabel="Enregistrer l’historique de toute la pièce" value={policy?.enabled || false} disabled={!policy || busy} onValueChange={v=>{void change(v);}} trackColor={{false:colors.off,true:colors.action}}/></View>
      {!policy && <Button secondary onPress={() => { void load(); }}>Charger les options</Button>}
      {policy?.deletionPending && <Text style={ui.error}>Une demande d’effacement est en cours. Les anciennes mesures sont masquées.</Text>}
      <Button secondary loading={busy} disabled={!policy} onPress={() => { void exportHistory(); }}>Exporter les 30 derniers jours</Button>
      <View style={ui.divider}/>
      <Text style={ui.text}>L’effacement supprime l’historique de toute la pièce jusqu’à maintenant. Les nouvelles mesures seront enregistrées si l’option reste active. Saisissez EFFACER pour confirmer.</Text>
      <TextInput accessibilityLabel="Confirmation d’effacement" value={confirmation} onChangeText={setConfirmation} autoCapitalize="characters" autoCorrect={false} editable={!busy} placeholder="EFFACER" placeholderTextColor={colors.muted} style={{borderWidth:1,borderColor:colors.off,borderRadius:14,minHeight:50,paddingHorizontal:14,fontSize:16,color:colors.text}}/>
      <Button disabled={!policy || policy.deletionPending || confirmation !== 'EFFACER' || busy} onPress={() => { void erase(); }}>Effacer l’historique de la pièce</Button>
      {!!message && <Text accessibilityLiveRegion="polite" style={ui.text}>{message}</Text>}
      {!!error && <Text accessibilityLiveRegion="polite" style={ui.error}>{error}</Text>}
    </Card>
  </>;
}
