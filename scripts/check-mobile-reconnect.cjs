'use strict';

// Local regression test: device restart, then subscriber transport interruption.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const mqtt = require('../mobile/node_modules/mqtt');
const ts = require('../mobile/node_modules/typescript');

// Use the app's actual options, compiled with its installed TypeScript version.
const filename = path.resolve(__dirname, '../mobile/src/mqttOptions.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const optionsModule = new Module(filename, module);
optionsModule._compile(compiled, filename);
const { mqttOptions } = optionsModule.exports;

const url = process.argv[2] || 'mqtt://127.0.0.1:1883';
const prefix = `smartroom/reconnect-test-${Date.now()}`;
const topics = ['probe/ack', 'mobile-check', 'led/state', 'lamp/small/state', 'sensors/room', 'sensors/presence', 'sensors/light'].map(t => `${prefix}/${t}`);
const options = mqttOptions(`reconnect-test-${Date.now()}`);
// Accelerate only the test's retry delay (app: 3 seconds).
options.reconnectPeriod = 100;
if (process.argv.includes('--legacy')) options.resubscribe = true;

const client = mqtt.connect(url, options);
const publishers = new Set();
let finished = false;
let connections = 0;
let sequence = 0;
const timeout = setTimeout(() => finish(new Error('No recovery within 15 seconds')), 15000);

function finish(error) {
  if (finished) return;
  finished = true;
  clearTimeout(timeout);
  client.end(true);
  publishers.forEach(publisher => publisher.end(true));
  if (error) {
    console.error('FAIL:', error.message);
    process.exitCode = 1;
  } else console.log(`PASS: new device messages received; ${topics.length} subscriptions confirmed after reconnect`);
}

function publish(value) {
  const publisher = mqtt.connect(url, { reconnectPeriod: 0, connectTimeout: 3000 });
  publishers.add(publisher);
  publisher.on('error', finish);
  publisher.on('connect', () => {
    publisher.publish(`${prefix}/sensors/room`, JSON.stringify(value), { qos: 1, retain: false }, error => {
      publisher.end();
      publishers.delete(publisher);
      if (error) finish(error);
    });
  });
}

client.on('error', finish);
client.on('connect', () => {
  connections++;
  client.subscribe(topics, { qos: 1 }, (error, grants) => {
    if (finished) return;
    try {
      assert.ifError(error);
      assert.equal(grants?.length, topics.length, `Connection ${connections}: incomplete subscription acknowledgments`);
      assert(grants.every(grant => Number(grant.qos) !== 128), 'Subscription refused');
      publish({ temperature: connections === 1 ? 21 : 23, humidity: 45, sequence: connections === 1 ? 1 : 3 });
    } catch (failure) { finish(failure); }
  });
});
client.on('message', (topic, payload, packet) => {
  if (topic !== `${prefix}/sensors/room` || packet.retain || finished) return;
  const value = JSON.parse(payload.toString());
  if (value.sequence <= sequence) return;
  sequence = value.sequence;
  if (sequence === 1) publish({ temperature: 22, humidity: 46, sequence: 2 });
  else if (sequence === 2) client.stream.destroy();
  else if (sequence === 3) finish();
});
