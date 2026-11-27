import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Polyline, Stop } from 'react-native-svg';
import { request } from './api';
import { numberLabel, reasons } from './types';
import { Badge, Button, Card, colors, Icon, ui, type IconName } from './components/ui';
type Point = { time: string; value: number | boolean | string };
type HistoryData = { points: Point[]; truncated: boolean };
type Metric = 'temperature' | 'humidity' | 'lux' | 'setpoint';
const labels: Record<Metric, string> = { temperature: 'Température', humidity: 'Humidité', lux: 'Lumière', setpoint: 'Consigne' };
const units: Record<Metric, string> = { temperature: '°C', humidity: '%', lux: 'lux', setpoint: '°C' };
const clock = (value: string | number) => new Date(value).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const fullDate = (value: string) => new Date(value).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export function History() {
  const [metric, setMetric] = useState<Metric>('temperature');
  const [period, setPeriod] = useState<1 | 6 | 24>(1);
  const [kind, setKind] = useState<'measures' | 'events'>('measures');
  const [data, setData] = useState<HistoryData | null>(null);
  const [events, setEvents] = useState<{ time: string; text: string; icon: IconName }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [range, setRange] = useState({ start: Date.now() - 3600000, end: Date.now() });
  const requestId = useRef(0);
  async function load() {
    const id = ++requestId.current; setLoading(true); setError('');
    const end = Date.now(), start = end - period * 3600000;
    const suffix = `&start=${encodeURIComponent(new Date(start).toISOString())}&end=${encodeURIComponent(new Date(end).toISOString())}`;
    try {
      if (kind === 'measures') {
        const result = await request<HistoryData>(`/api/v1/history?metric=${metric}${suffix}`, {}, 12000);
        if (id !== requestId.current) return;
        setData({ ...result, points: result.points.filter(p => typeof p.value === 'number' && Number.isFinite(p.value) && Number.isFinite(Date.parse(p.time))) }); setRange({ start, end });
      } else {
        const metrics = ['lighting_reason','heating','occupied','mode'] as const;
        const results = await Promise.all(metrics.map(m => request<HistoryData>(`/api/v1/history?metric=${m}${suffix}`, {}, 12000)));
        if (id !== requestId.current) return;
        const rows: { time: string; text: string; icon: IconName }[] = [];
        results.forEach((result, index) => {
          let previous: unknown = Symbol();
          for (const p of result.points) {
            if (p.value === previous) continue;
            previous = p.value;
            const key = metrics[index];
            const text = key === 'lighting_reason' ? reasons[String(p.value)] : key === 'heating' ? p.value === true ? 'Demande de chauffage activée' : 'Chauffage en veille' : key === 'occupied' ? p.value === true ? 'Pièce occupée' : 'Absence confirmée' : p.value === 'auto' ? 'Pilotage automatique' : 'Priorité manuelle';
            if (text) rows.push({ time: p.time, text, icon: key === 'lighting_reason' ? 'bulb' : key === 'heating' ? 'heat' : key === 'occupied' ? 'person' : 'leaf' });
          }
        });
        setEvents(rows.sort((a,b) => Date.parse(b.time) - Date.parse(a.time)).slice(0,60));
      }
    } catch (err) { if (id === requestId.current) setError((err as Error).message); }
    finally { if (id === requestId.current) setLoading(false); }
  }
  useEffect(() => { setData(null); setEvents([]); void load(); return () => { requestId.current++; }; }, [metric, period, kind]);
  const points = (data?.points || []) as { time: string; value: number }[];
  const latest = points[points.length - 1];
  const minimum = points.length ? Math.min(...points.map(p => p.value)) : 0;
  const maximum = points.length ? Math.max(...points.map(p => p.value)) : 0;
  const margin = Math.max((maximum - minimum) * .18, metric === 'lux' ? 1 : .5);
  const low = minimum - margin, high = maximum + margin;
  const x = (p: { time: string }) => 4 + (Date.parse(p.time) - range.start) / (range.end - range.start) * 286;
  const y = (p: { value: number }) => 10 + (high - p.value) / (high - low) * 145;
  const segments: typeof points[] = [];
  points.forEach((p,i) => {
    if (!i || Date.parse(p.time) - Date.parse(points[i-1].time) > 60000) segments.push([]);
    segments[segments.length - 1].push(p);
  });
  const plot = segments.map(segment => segment.filter((_,i) => !i || i === segment.length - 1 || i % Math.max(1,Math.ceil(segment.length / 220)) === 0));
  return <>
    <View><Text style={ui.kicker}>LE RYTHME DE VOTRE PIÈCE</Text><Text style={s.heading}>Activité</Text><Text style={ui.subtitle}>Comprendre ce qui se passe, au fil du temps.</Text></View>
    <View style={s.segment}>{(['measures','events'] as const).map(k => <Pressable accessibilityRole="tab" accessibilityState={{ selected: kind === k }} key={k} onPress={() => setKind(k)} style={[s.tab, kind === k && s.tabActive]}><Text style={[s.tabText, kind === k && { color: colors.green }]}>{k === 'measures' ? 'Les mesures' : 'Les événements'}</Text></Pressable>)}</View>
    <View style={s.periodRow}><View style={s.periods}>{([1,6,24] as const).map(p => <Pressable key={p} accessibilityRole="button" accessibilityLabel={`Afficher ${p} heures`} accessibilityState={{ selected: period === p }} onPress={() => setPeriod(p)} style={[s.period, period === p && s.periodActive]}><Text style={[s.periodText, period === p && { color: '#fff' }]}>{p} h</Text></Pressable>)}</View><Pressable accessibilityRole="button" accessibilityLabel="Actualiser l’activité" disabled={loading} onPress={load} style={s.refresh}>{loading ? <ActivityIndicator size="small" color={colors.green}/> : <Icon name="refresh" size={19} color={colors.green}/>}</Pressable></View>
    {kind === 'measures' && <><View style={s.filters}>{(Object.keys(labels) as Metric[]).map(m => <Pressable accessibilityRole="button" accessibilityState={{ selected: metric === m }} key={m} onPress={() => setMetric(m)} style={[s.filter, metric === m && s.filterActive]}><Text style={[s.filterText, metric === m && { color: colors.green }]}>{labels[m]}</Text></Pressable>)}</View>
      <Card style={s.chartCard}><View style={s.chartHead}><View><Text style={ui.kicker}>{labels[metric].toUpperCase()}</Text><Text style={s.latest}>{latest ? numberLabel(latest.value, metric === 'lux' ? 0 : 1) : '—'}<Text style={s.unit}> {units[metric]}</Text></Text></View><Badge text={loading ? 'Chargement' : 'Historique'}/></View>
        {latest ? <><Text style={s.lastDate}>Dernière réception · {fullDate(latest.time)}</Text><View style={s.chart} accessibilityLabel={`Évolution de ${labels[metric]}, minimum ${numberLabel(minimum)}, maximum ${numberLabel(maximum)} ${units[metric]}`}><View style={s.axis}>{[high,(low+high)/2,low].map((v,i) => <Text key={i} style={s.axisText}>{numberLabel(v, metric === 'lux' ? 0 : 1)}</Text>)}</View><View style={{ flex: 1 }}><Svg width="100%" height={170} viewBox="0 0 300 170" preserveAspectRatio="none"><Defs><LinearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#7FAD87" stopOpacity=".3"/><Stop offset="1" stopColor="#7FAD87" stopOpacity=".01"/></LinearGradient></Defs>{[10,82,155].map(v => <Line key={v} x1="0" x2="300" y1={v} y2={v} stroke="#E2E7DA" strokeDasharray="3 5"/>)}
          {plot.map((segment,i) => <ViewlessChart key={i} segment={segment} x={x} y={y}/>)}<Circle cx={x(latest)} cy={y(latest)} r="4" fill={colors.green} stroke="#fff" strokeWidth="2"/></Svg><View style={s.timeAxis}><Text style={s.axisText}>{clock(range.start)}</Text><Text style={s.axisText}>{clock((range.start+range.end)/2)}</Text><Text style={s.axisText}>{clock(range.end)}</Text></View></View></View><View style={s.stats}><View><Text style={s.statLabel}>MINIMUM</Text><Text style={s.stat}>{numberLabel(minimum)} <Text style={s.statUnit}>{units[metric]}</Text></Text></View><View><Text style={s.statLabel}>MAXIMUM</Text><Text style={s.stat}>{numberLabel(maximum)} <Text style={s.statUnit}>{units[metric]}</Text></Text></View><View><Text style={s.statLabel}>MESURES</Text><Text style={s.stat}>{points.length}</Text></View></View><Text style={s.caption}>Les interruptions de réception restent visibles.{data?.truncated ? ' Période limitée aux 5 000 mesures les plus récentes.' : ''}</Text></> : <View style={s.empty}><Icon name="activity" size={32} color="#A3B399"/><Text style={ui.text}>{loading ? 'Les mesures arrivent…' : 'Aucune mesure sur cette période.'}</Text></View>}
      </Card>{!!latest && <Card><Text style={s.cardTitle}>Les dernières mesures</Text>{points.slice(-5).reverse().map((p,i) => <View style={s.measure} key={`${p.time}-${i}`}><Text style={ui.text}>{fullDate(p.time)}</Text><Text style={s.measureValue}>{numberLabel(p.value,metric === 'lux' ? 0 : 1)} {units[metric]}</Text></View>)}</Card>}</>}
    {kind === 'events' && <Card><Text style={s.cardTitle}>Dans votre pièce</Text><Text style={[ui.text, { marginTop: 6, marginBottom: 18 }]}>États observés et changements enregistrés sur {period} heure{period > 1 ? 's' : ''}.</Text>{events.map((e,i) => <View style={s.event} key={`${e.time}-${i}`}><View style={s.eventIcon}><Icon name={e.icon} size={18} color={colors.green}/></View><View style={{ flex: 1 }}><Text style={s.eventTitle}>{e.text}</Text><Text style={s.eventTime}>{fullDate(e.time)}</Text></View></View>)}{!events.length && <Text style={ui.text}>{loading ? 'Lecture des événements…' : 'Aucun événement enregistré sur cette période.'}</Text>}</Card>}
    {!!error && <Card><Text accessibilityLiveRegion="polite" style={ui.error}>{error}</Text><View style={{ height: 12 }}/><Button secondary onPress={load}>Réessayer</Button></Card>}
    <Text style={s.caption}>L’historique reflète les données reçues. Les périodes sans connexion ne sont pas reconstituées.</Text>
  </>;
}
function ViewlessChart({ segment, x, y }: { segment: { time: string; value: number }[]; x: (p: { time: string }) => number; y: (p: { value: number }) => number }) {
  if (segment.length === 1) return <Circle cx={x(segment[0])} cy={y(segment[0])} r="2" fill={colors.green}/>;
  const path = segment.map((p,i) => `${i ? 'L' : 'M'}${x(p)},${y(p)}`).join(' ');
  return <><Path d={`${path} L${x(segment[segment.length-1])},160 L${x(segment[0])},160 Z`} fill="url(#chartFill)"/><Path d={path} fill="none" stroke={colors.green} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/></>;
}
const s = StyleSheet.create({ heading: { fontSize: 35, fontWeight: '600', letterSpacing: -1.3, color: colors.text, marginTop: 7 }, segment: { backgroundColor: '#E9EDE3', borderRadius: 16, padding: 4, flexDirection: 'row' }, tab: { flex: 1, borderRadius: 12, minHeight: 45, alignItems: 'center', justifyContent: 'center' }, tabActive: { backgroundColor: '#fff' }, tabText: { color: colors.muted, fontSize: 13, fontWeight: '600' }, periodRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, periods: { flexDirection: 'row', gap: 6 }, period: { minWidth: 55, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#EBEEE5' }, periodActive: { backgroundColor: colors.green }, periodText: { color: colors.muted, fontSize: 12, fontWeight: '600' }, refresh: { padding: 12, backgroundColor: '#E8EDE2', borderRadius: 13 }, filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, filter: { paddingVertical: 11, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: '#fff' }, filterActive: { borderColor: '#B6C8B3', backgroundColor: colors.mint }, filterText: { color: colors.muted, fontSize: 11 }, chartCard: { backgroundColor: '#FDFEFA', gap: 12 }, chartHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }, latest: { color: colors.text, fontSize: 43, fontWeight: '400', letterSpacing: -1.7, marginTop: 10 }, unit: { fontSize: 20, color: colors.muted, letterSpacing: -.5 }, lastDate: { color: colors.muted, fontSize: 10 }, chart: { flexDirection: 'row', gap: 8, paddingTop: 14 }, axis: { height: 170, paddingTop: 7, paddingBottom: 12, alignItems: 'flex-end', justifyContent: 'space-between', minWidth: 31 }, axisText: { color: '#87947F', fontSize: 9 }, timeAxis: { flexDirection: 'row', justifyContent: 'space-between' }, stats: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 15, borderTopWidth: 1, borderColor: colors.line, marginTop: 10 }, statLabel: { fontSize: 8, letterSpacing: 1.1, color: colors.muted, fontWeight: '600' }, stat: { fontSize: 20, color: colors.text, marginTop: 7 }, statUnit: { fontSize: 11 }, caption: { color: colors.muted, fontSize: 10, lineHeight: 17 }, empty: { paddingVertical: 45, alignItems: 'center', gap: 12 }, cardTitle: { fontSize: 15, fontWeight: '600', color: colors.text }, measure: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 13, borderBottomWidth: 1, borderColor: colors.line, gap: 10 }, measureValue: { fontSize: 13, fontWeight: '600', color: colors.text }, event: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, borderTopWidth: 1, borderColor: colors.line }, eventIcon: { padding: 10, borderRadius: 13, backgroundColor: colors.mint }, eventTitle: { fontSize: 12, lineHeight: 19, color: colors.text }, eventTime: { fontSize: 10, color: colors.muted, marginTop: 3 } });
