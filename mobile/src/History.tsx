import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { roomId } from './config';

const apiUrl = process.env.EXPO_PUBLIC_API_URL;
type Point = { time: string; value: number };
type Metric = 'temperature' | 'humidity' | 'lux';
type Period = 1 | 6 | 24;
const clock = (time: string) => new Date(time).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dateTime = (time: string) => new Date(time).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function History() {
  const [metric, setMetric] = useState<Metric>('temperature');
  const [period, setPeriod] = useState<Period>(24);
  const [points, setPoints] = useState<Point[]>([]);
  const [message, setMessage] = useState('Choisissez une mesure pour afficher son évolution.');
  const [loading, setLoading] = useState(false);
  async function load(selected: Metric, hours: Period) {
    setMetric(selected); setPeriod(hours); setPoints([]);
    if (!apiUrl) { setMessage('Adresse de l’API non configurée.'); return; }
    setLoading(true); setMessage('Chargement…');
    try {
      const end = new Date();
      const start = new Date(end.getTime() - hours * 3600000);
      const params = `metric=${selected}&room=${encodeURIComponent(roomId)}&start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
      const response = await fetch(`${apiUrl.replace(/\/$/, '')}/api/v1/history?${params}`);
      if (!response.ok) throw new Error('API indisponible');
      const data = await response.json();
      if (!Array.isArray(data.points)) throw new Error('Réponse invalide');
      const valid: Point[] = data.points.filter((p: Point) => typeof p.value === 'number' && Number.isFinite(p.value) && typeof p.time === 'string' && Number.isFinite(Date.parse(p.time)));
      valid.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
      setPoints(valid);
      setMessage(valid.length ? `${valid.length} mesures${data.truncated ? ' · résultats limités aux plus récentes' : ''}` : 'Aucune mesure sur cette période.');
    } catch { setMessage('Impossible de charger l’historique. Vérifiez l’API et le réseau.'); }
    finally { setLoading(false); }
  }
  const unit = metric === 'temperature' ? '°C' : metric === 'humidity' ? '%' : 'lux';
  const min = points.length ? Math.min(...points.map(p => p.value)) : 0;
  const max = points.length ? Math.max(...points.map(p => p.value)) : 0;
  const margin = max === min ? Math.max(1, Math.abs(max) * 0.05) : (max - min) * 0.12;
  const low = min - margin, high = max + margin;
  const first = points[0], last = points[points.length - 1];
  const startTime = first ? Date.parse(first.time) : 0;
  const endTime = last ? Date.parse(last.time) : 0;
  const chartPoints = points.length > 240 ? points.filter((_, i) => i === 0 || i === points.length - 1 || i % Math.ceil(points.length / 238) === 0) : points;
  const x = (p: Point) => endTime === startTime ? 150 : 4 + 292 * (Date.parse(p.time) - startTime) / (endTime - startTime);
  const y = (p: Point) => 8 + 144 * (high - p.value) / (high - low);
  // Do not draw a continuous line over a gap in the received readings.
  const segments: Point[][] = [];
  chartPoints.forEach(p => {
    const segment = segments[segments.length - 1];
    const gap = segment && Date.parse(p.time) - Date.parse(segment[segment.length - 1].time);
    if (!segment || gap > Math.max(60000, hoursPerSample(points) * 3)) segments.push([p]);
    else segment.push(p);
  });
  return <View style={s.card}>
    <View style={s.heading}><View><Text style={s.kicker}>VOTRE PIÈCE DANS LE TEMPS</Text><Text style={s.title}>Historique</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Actualiser l’historique" disabled={loading} onPress={() => load(metric, period)} style={s.refresh}><Text style={s.refreshText}>↻</Text></Pressable>
    </View>
    <View style={s.row}>{(['temperature', 'humidity', 'lux'] as const).map(item => <Pressable accessibilityRole="button" accessibilityState={{ selected: metric === item, disabled: loading }} key={item} disabled={loading} onPress={() => load(item, period)} style={[s.button, metric === item && s.selected]}><Text style={[s.buttonText, metric === item && s.selectedText]}>{item === 'temperature' ? 'Température' : item === 'humidity' ? 'Humidité' : 'Lumière'}</Text></Pressable>)}</View>
    <View style={s.periods}>{([1, 6, 24] as const).map(hours => <Pressable accessibilityRole="button" accessibilityState={{ selected: period === hours, disabled: loading }} key={hours} disabled={loading} onPress={() => load(metric, hours)} style={[s.period, period === hours && s.periodSelected]}><Text style={[s.periodText, period === hours && s.periodTextSelected]}>{hours} h</Text></Pressable>)}</View>
    <Text accessibilityLiveRegion="polite" style={s.text}>{message}</Text>
    {last && <>
      <View style={s.readingRow}><View><Text style={s.label}>DERNIÈRE MESURE</Text><Text style={s.value}>{last.value.toFixed(1)} <Text style={s.valueUnit}>{unit}</Text></Text></View><Text style={s.lastDate}>{dateTime(last.time)}</Text></View>
      <View style={s.chartRow} accessibilityLabel={`De ${dateTime(first.time)} à ${dateTime(last.time)}. Minimum ${min.toFixed(1)}, maximum ${max.toFixed(1)} ${unit}.`}>
        <View style={s.axis}><Text style={s.axisText}>{high.toFixed(1)}</Text><Text style={s.axisText}>{((high + low) / 2).toFixed(1)}</Text><Text style={s.axisText}>{low.toFixed(1)}</Text></View>
        <View style={s.plot}><Svg width="100%" height="160" viewBox="0 0 300 160" preserveAspectRatio="none">
          {[8, 80, 152].map(v => <Line key={v} x1="0" x2="300" y1={v} y2={v} stroke="#3b5b4c" strokeWidth="1" />)}
          {segments.map((segment, i) => <Polyline key={i} points={segment.map(p => `${x(p)},${y(p)}`).join(' ')} fill="none" stroke="#a5e4bf" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />)}
          {segments.filter(segment => segment.length === 1).map((segment, i) => <Circle key={i} cx={x(segment[0])} cy={y(segment[0])} r="3" fill="#a5e4bf" />)}
          <Circle cx={x(last)} cy={y(last)} r="3.5" fill="#e1ffeb" />
        </Svg><View style={s.timeRow}><Text style={s.axisText}>{clock(first.time)}</Text><Text style={s.axisText}>{clock(last.time)}</Text></View></View>
      </View>
      <View style={s.summary}><Text style={s.text}>Min  <Text style={s.strong}>{min.toFixed(1)} {unit}</Text></Text><Text style={s.text}>Max  <Text style={s.strong}>{max.toFixed(1)} {unit}</Text></Text></View>
      <Text style={s.caption}>Courbe sur les mesures reçues · les interruptions restent visibles.</Text>
      <Text style={s.label}>DERNIÈRES MESURES</Text>
      {points.slice(-3).reverse().map((p, i) => <View style={s.measureRow} key={`${p.time}-${i}`}><Text style={s.text}>{dateTime(p.time)}</Text><Text style={s.strong}>{p.value.toFixed(1)} {unit}</Text></View>)}
    </>}
  </View>;
}
function hoursPerSample(points: Point[]) {
  if (points.length < 2) return 0;
  return (Date.parse(points[points.length - 1].time) - Date.parse(points[0].time)) / Math.min(points.length - 1, 239);
}
const s = StyleSheet.create({
  card: { backgroundColor: '#1b382f', borderRadius: 22, padding: 22, gap: 14, borderWidth: 1, borderColor: '#2e4b3f' },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kicker: { color: '#a5e4bf', fontSize: 10, letterSpacing: 1.2, marginBottom: 6 },
  title: { color: '#f6faf5', fontSize: 22, fontWeight: '700' },
  refresh: { borderRadius: 20, backgroundColor: '#305549', width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  refreshText: { color: '#d8f6e1', fontSize: 25 },
  text: { color: '#b3c8bb', fontSize: 12, lineHeight: 18 },
  caption: { color: '#b3c8bb', fontSize: 11, lineHeight: 16 },
  row: { flexDirection: 'row', gap: 8 },
  button: { flex: 1, backgroundColor: '#263f35', borderRadius: 12, padding: 12, minHeight: 48, justifyContent: 'center' },
  selected: { backgroundColor: '#a5e4bf' },
  buttonText: { color: '#d3e5d8', textAlign: 'center', fontWeight: '600', fontSize: 13 },
  selectedText: { color: '#102924' },
  periods: { flexDirection: 'row', gap: 8 },
  period: { paddingHorizontal: 15, paddingVertical: 8, borderRadius: 20, backgroundColor: '#263f35' },
  periodSelected: { backgroundColor: '#486c58' },
  periodText: { color: '#b3c8bb', fontSize: 12 },
  periodTextSelected: { color: '#f6faf5', fontWeight: '700' },
  readingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10 },
  label: { color: '#b7d2c2', fontSize: 10, fontWeight: '600', letterSpacing: 1 },
  value: { color: '#f6faf5', fontSize: 32, fontWeight: '700', marginTop: 4 },
  valueUnit: { fontSize: 17, color: '#b7d2c2' },
  lastDate: { color: '#b3c8bb', fontSize: 11, textAlign: 'right', flexShrink: 1 },
  chartRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  axis: { height: 160, justifyContent: 'space-between', alignItems: 'flex-end', minWidth: 36 },
  axisText: { color: '#a9c2b2', fontSize: 10 },
  plot: { flex: 1 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 5 },
  summary: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 2 },
  strong: { color: '#f6faf5', fontWeight: '600', fontSize: 12 },
  measureRow: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: '#345044', paddingTop: 9 },
});
