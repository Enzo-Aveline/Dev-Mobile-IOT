import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { request } from './api';
import { numberLabel, reasons } from './types';
import { Button, Card, colors, Icon, rounded, Segmented, ui, type IconName } from './components/ui';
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
  const [width, setWidth] = useState(290);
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
            if (text) rows.push({ time: p.time, text, icon: key === 'lighting_reason' ? 'bulb' : key === 'heating' ? 'heat' : key === 'occupied' ? 'person' : 'auto' });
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
  const x = (p: { time: string }) => 4 + (Date.parse(p.time) - range.start) / (range.end - range.start) * (width - 12);
  const y = (p: { value: number }) => 10 + (high - p.value) / (high - low) * 145;
  const segments: typeof points[] = [];
  points.forEach((p,i) => {
    if (!i || Date.parse(p.time) - Date.parse(points[i-1].time) > 60000) segments.push([]);
    segments[segments.length - 1].push(p);
  });
  const plot = segments.map(segment => segment.filter((_,i) => !i || i === segment.length - 1 || i % Math.max(1,Math.ceil(segment.length / 220)) === 0));
  const digits = metric === 'lux' ? 0 : 1, unit = units[metric];
  return <>
    <Segmented role="tab" value={kind} onChange={setKind} options={[{ key: 'measures', label: 'Mesures' }, { key: 'events', label: 'Événements' }]}/>
    {kind === 'measures' && <View style={s.filters}>{(Object.keys(labels) as Metric[]).map(m => <Pressable accessibilityRole="button" aria-selected={metric === m} key={m} onPress={() => setMetric(m)} style={[s.filter, metric === m && s.filterActive]}><Text style={[s.filterText, metric === m && { color: '#fff' }]}>{labels[m]}</Text></Pressable>)}</View>}
    <Card style={{ gap: 14 }}>
      <View style={s.head}><View style={{ flex: 1 }}>{kind === 'measures' ? <><Text style={s.latest}>{latest ? numberLabel(latest.value, digits) : '—'}<Text style={s.unit}> {unit}</Text></Text><Text style={ui.text}>{latest ? `Reçu le ${fullDate(latest.time)}` : labels[metric]}</Text></> : <><Text style={ui.title}>Dans votre pièce</Text><Text style={ui.text}>Ce que la carte a décidé ou observé</Text></>}</View>
        <Pressable accessibilityRole="button" accessibilityLabel="Actualiser l’activité" disabled={loading} onPress={load} style={s.refresh}>{loading ? <ActivityIndicator size="small" color={colors.action}/> : <Icon name="refresh" size={21} color={colors.action}/>}</Pressable></View>
      {kind === 'measures' && (latest ? <><View style={s.chart} accessible accessibilityLabel={`Évolution de ${labels[metric]}, minimum ${numberLabel(minimum, digits)}, maximum ${numberLabel(maximum, digits)} ${unit}`}><View style={s.axis}>{[high,(low+high)/2,low].map((v,i) => <Text key={i} style={s.axisText}>{numberLabel(v, digits)}</Text>)}</View><View style={{ flex: 1 }} onLayout={e => setWidth(Math.max(1, e.nativeEvent.layout.width))}><Svg width={width} height={170}>{[10,82,155].map(v => <Line key={v} x1="0" x2={width} y1={v} y2={v} stroke={colors.line}/>)}
        {plot.map((segment,i) => <ViewlessChart key={i} segment={segment} x={x} y={y}/>)}<Circle cx={x(latest)} cy={y(latest)} r="5" fill={colors.action} stroke="#fff" strokeWidth="2"/></Svg><View style={s.timeAxis}><Text style={s.axisText}>{clock(range.start)}</Text><Text style={s.axisText}>{clock((range.start+range.end)/2)}</Text><Text style={s.axisText}>{clock(range.end)}</Text></View></View></View>
        <View style={s.stats}><Stat label="Minimum" value={`${numberLabel(minimum, digits)} ${unit}`}/><Stat label="Maximum" value={`${numberLabel(maximum, digits)} ${unit}`}/><Stat label="Mesures" value={points.length.toLocaleString('fr-FR')}/></View></> : !error && <View style={s.empty}><Icon name="activity" size={32} color={colors.off}/><Text style={ui.text}>{loading ? 'Les mesures arrivent…' : 'Aucune mesure sur cette période.'}</Text></View>)}
      {kind === 'events' && <View>{events.map((e,i) => <View style={s.event} key={`${e.time}-${i}`}><Icon name={e.icon} size={22} color={colors.action}/><View style={{ flex: 1 }}><Text style={s.eventTitle}>{e.text}</Text><Text style={s.eventTime}>{fullDate(e.time)}</Text></View></View>)}{!events.length && !error && <Text style={[ui.text, { paddingVertical: 24 }]}>{loading ? 'Lecture des événements…' : `Aucun événement depuis ${period} h. Choisissez une période plus longue.`}</Text>}</View>}
      {!!error && <><Text accessibilityLiveRegion="polite" style={ui.error}>{error}</Text><Button secondary icon="refresh" onPress={load}>Réessayer</Button></>}
      <Segmented value={period} onChange={setPeriod} options={([1,6,24] as const).map(p => ({ key: p, label: `${p} h`, a11y: p === 1 ? 'Afficher 1 heure' : `Afficher ${p} heures` }))}/>
    </Card>
    {kind === 'measures' && <Text style={s.caption}>Un trou dans la courbe correspond à une période sans réception.{data?.truncated ? ' Seules les 5 000 mesures les plus récentes sont affichées.' : ''}</Text>}
    {kind === 'measures' && !!latest && <Card><Text style={ui.title}>Dernières mesures</Text>{points.slice(-5).reverse().map((p,i) => <View style={[s.measure, i > 0 && s.separated]} key={`${p.time}-${i}`}><Text style={ui.text}>{fullDate(p.time)}</Text><Text style={s.measureValue}>{numberLabel(p.value, digits)} {unit}</Text></View>)}</Card>}
  </>;
}
function Stat({ label, value }: { label: string; value: string }) { return <View accessible><Text style={s.statLabel}>{label}</Text><Text style={s.stat}>{value}</Text></View>; }
function ViewlessChart({ segment, x, y }: { segment: { time: string; value: number }[]; x: (p: { time: string }) => number; y: (p: { value: number }) => number }) {
  if (segment.length === 1) return <Circle cx={x(segment[0])} cy={y(segment[0])} r="2" fill={colors.action}/>;
  const path = segment.map((p,i) => `${i ? 'L' : 'M'}${x(p)},${y(p)}`).join(' ');
  return <><Path d={`${path} L${x(segment[segment.length-1])},155 L${x(segment[0])},155 Z`} fill={colors.action} opacity=".12"/><Path d={path} fill="none" stroke={colors.action} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/></>;
}
const s = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 }, filter: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 22, backgroundColor: '#fff' }, filterActive: { backgroundColor: colors.action }, filterText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 }, refresh: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tint, borderRadius: 14 },
  latest: { color: colors.text, fontSize: 44, lineHeight: 50, fontWeight: '600', letterSpacing: -1, fontFamily: rounded }, unit: { fontSize: 22, color: colors.muted, letterSpacing: 0 },
  chart: { flexDirection: 'row', gap: 8 }, axis: { height: 170, paddingBottom: 6, alignItems: 'flex-end', justifyContent: 'space-between', minWidth: 34 }, axisText: { color: colors.muted, fontSize: 12 }, timeAxis: { flexDirection: 'row', justifyContent: 'space-between' },
  stats: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 13, borderTopWidth: 1, borderColor: colors.line }, statLabel: { fontSize: 13, color: colors.muted }, stat: { fontSize: 18, fontWeight: '700', color: colors.text, marginTop: 2, fontFamily: rounded },
  caption: { color: colors.muted, fontSize: 13, lineHeight: 18, paddingHorizontal: 6 }, empty: { paddingVertical: 45, alignItems: 'center', gap: 12 }, measure: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 46, gap: 10 }, separated: { borderTopWidth: 1, borderColor: colors.line }, measureValue: { fontSize: 16, fontWeight: '600', color: colors.text },
  event: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 11, borderTopWidth: 1, borderColor: colors.line }, eventTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.text }, eventTime: { fontSize: 13, color: colors.muted },
});
