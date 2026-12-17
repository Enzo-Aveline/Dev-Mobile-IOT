import { useRef } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Button, colors } from './components/ui';
export type Pairing = { url: string; code: string };
// The QR code holds the service address and the one-time code, so nothing has to be typed.
export function parsePairing(value: string): Pairing | null {
  if (value.length > 400) return null;
  try {
    const data = JSON.parse(value);
    return data?.app === 'smartroom' && data.v === 1 && typeof data.url === 'string' && /^[A-Za-z0-9_-]{43}$/.test(data.code) ? { url: data.url, code: data.code } : null;
  } catch { return null; }
}
export function QrScanner({ onPairing, onUnknown }: { onPairing: (value: Pairing) => void; onUnknown: () => void }) {
  const [permission, ask] = useCameraPermissions();
  const done = useRef(false); // The camera reports the same code many times per second.
  if (!permission) return null;
  if (!permission.granted) return <View style={s.box}>
    <Text style={s.text}>{permission.canAskAgain ? 'L’appareil photo sert uniquement à lire le QR code affiché par votre installation. Aucune image n’est enregistrée.' : 'L’accès à l’appareil photo est refusé. Autorisez-le dans les réglages du téléphone, ou saisissez le code à la main.'}</Text>
    <Button onPress={() => { if (permission.canAskAgain) void ask(); else void Linking.openSettings(); }}>{permission.canAskAgain ? 'Autoriser l’appareil photo' : 'Ouvrir les réglages'}</Button>
  </View>;
  return <View accessible accessibilityLabel="Appareil photo. Visez le QR code affiché sur l’ordinateur." style={s.frame}>
    <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => {
      if (done.current) return;
      const value = parsePairing(data);
      if (value) { done.current = true; onPairing(value); } else onUnknown();
    }}/>
  </View>;
}
const s = StyleSheet.create({ box: { gap: 14 }, text: { color: colors.muted, fontSize: 15, lineHeight: 21 }, frame: { height: 300, borderRadius: 28, overflow: 'hidden', backgroundColor: '#12363B' } });
