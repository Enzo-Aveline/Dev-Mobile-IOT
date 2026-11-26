import type { IClientOptions } from 'mqtt';

export function mqttOptions(clientId: string): IClientOptions {
  return {
    clientId,
    clean: true,
    connectTimeout: 10000,
    reconnectPeriod: 3000,
    reconnectOnConnackError: true,
    keepalive: 15,
    protocolVersion: 4,
    // App subscribes in every connect handler and waits for a fresh SUBACK.
    // Automatic resubscription would make the second subscribe return [] from cache.
    resubscribe: false,
  };
}
