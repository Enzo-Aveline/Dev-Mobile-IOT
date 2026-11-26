export const mqttUrl = process.env.EXPO_PUBLIC_MQTT_URL ?? 'wss://broker.emqx.io:8084/mqtt';
export const topicPrefix = process.env.EXPO_PUBLIC_MQTT_TOPIC_PREFIX ?? 'smartroom/demo-7e4c918b';
export const roomId = process.env.EXPO_PUBLIC_ROOM_ID ?? 'room-1';
export const deviceId = process.env.EXPO_PUBLIC_DEVICE_ID ?? 'esp32-1';
