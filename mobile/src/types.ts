export type Settings = { absenceSeconds: number; manualSeconds: number; nightStart: number; nightEnd: number;
  lightThreshold: number; lightHysteresis: number; comfort: number; eco: number; heatHysteresis: number; useLightSensor: boolean };
export type Automation = { version: number; room: string; device: string; uptimeMs: number; configRevision: number;
  mode: 'auto' | 'manual'; lightingMode: 'auto' | 'manual'; heatingMode: 'auto' | 'manual'; occupied: boolean | null;
  large: boolean; small: boolean; heating: boolean; setpoint: number | null; clockValid: boolean; localMinute: number | null;
  temperatureValid: boolean; lightValid: boolean; lightMode: 'sensor' | 'presence_time'; lightingReason: string; heatingReason: string;
  lightingRemainingSeconds: number; heatingRemainingSeconds: number };
export type Configuration = { version: number; revision: number; settings: Settings };
export type Confirmation = { validated: boolean; confirmed: boolean; requestId: string; confirmedAt: string;
  state: Automation; configuration: Configuration | null };
export const reasons: Record<string, string> = {
  presence_unknown: 'Présence en cours de vérification', absence: 'Pièce inoccupée', clock_invalid: 'Heure en cours de synchronisation',
  light_invalid: 'Luminosité indisponible', bright: 'La lumière naturelle suffit', presence_day: 'Présence détectée · ambiance de jour',
  presence_night: 'Présence détectée · ambiance du soir', temperature_invalid: 'Température indisponible',
  thermostat: 'Régulation selon la consigne', manual: 'Commande manuelle temporaire',
};
export const timeLabel = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2,'0')}:${String(minutes % 60).padStart(2,'0')}`;
export const numberLabel = (value: number, digits = 1) => value.toLocaleString('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const countdown = (seconds: number) => seconds >= 60 ? `${Math.ceil(seconds / 60)} min` : `${Math.ceil(seconds)} s`;
export function validAutomation(value: any): value is Automation {
  return value?.version === 1 && Number.isInteger(value.uptimeMs) && value.uptimeMs >= 0 && value.uptimeMs <= 0xffffffff &&
    ['large','small','heating','clockValid','temperatureValid','lightValid'].every(k => typeof value[k] === 'boolean') &&
    ['mode','lightingMode','heatingMode'].every(k => ['auto','manual'].includes(value[k])) &&
    (value.occupied === null || typeof value.occupied === 'boolean') &&
    (value.setpoint === null || (typeof value.setpoint === 'number' && Number.isFinite(value.setpoint) && value.setpoint >= 5 && value.setpoint <= 30)) &&
    Number.isInteger(value.configRevision) && value.configRevision >= 0 && value.configRevision <= 0xffffffff &&
    ['sensor','presence_time'].includes(value.lightMode) &&
    (value.clockValid ? Number.isInteger(value.localMinute) && value.localMinute >= 0 && value.localMinute < 1440 : value.localMinute === null) &&
    Object.hasOwn(reasons, value.lightingReason) && Object.hasOwn(reasons, value.heatingReason) &&
    ['lightingRemainingSeconds','heatingRemainingSeconds'].every(k => Number.isInteger(value[k]) && value[k] >= 0 && value[k] <= 3600);
}
