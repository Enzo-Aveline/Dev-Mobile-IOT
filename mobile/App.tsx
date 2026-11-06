import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, StyleSheet, Text, View } from 'react-native';

export default function App() {
  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <View style={styles.content}>
        <Text style={styles.eyebrow}>PROJET MOBILE · IOT</Text>
        <Text style={styles.title}>SmartRoom</Text>
        <Text style={styles.subtitle}>Votre pièce connectée</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Application initialisée</Text>
          <Text style={styles.body}>Expo · React Native · TypeScript</Text>
          <Text style={styles.status}>Broker non configuré · déconnecté</Text>
          <Text style={styles.body}>Les commandes et les mesures seront disponibles après l’intégration MQTT.</Text>
        </View>
        <Text style={styles.footer}>Aucune donnée capteur reçue</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#102924' },
  content: { flex: 1, justifyContent: 'center', padding: 28, maxWidth: 600, width: '100%', alignSelf: 'center' },
  eyebrow: { color: '#91c9ac', fontSize: 12, letterSpacing: 2, marginBottom: 18 },
  title: { color: '#ffffff', fontSize: 44, fontWeight: '700' },
  subtitle: { color: '#c2d8cf', fontSize: 19, marginTop: 8, marginBottom: 32 },
  card: { backgroundColor: '#1d3b32', borderRadius: 20, padding: 24, gap: 14 },
  cardTitle: { color: '#ffffff', fontSize: 21, fontWeight: '600' },
  body: { color: '#c2d8cf', fontSize: 16, lineHeight: 24 },
  status: { color: '#f5ca83', fontSize: 15 },
  footer: { color: '#91aa9f', fontSize: 14, marginTop: 24 },
});
