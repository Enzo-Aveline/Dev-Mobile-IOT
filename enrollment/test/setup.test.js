'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {lanEndpoint}=require('../setup');
const host='room.example.test',ports={enrollment:8443,mqtt:8883,wss:8884};
test('production announces the public addresses served by Caddy and keeps MQTT TLS for the board',()=>{
  assert.deepEqual(lanEndpoint(host,ports,true),{apiUrl:`https://${host}`,
    mqtt:{host,port:8883,url:`mqtts://${host}:8883`,wssUrl:`wss://${host}/mqtt`}});
});
test('outside production the direct ports are unchanged',()=>{
  assert.deepEqual(lanEndpoint(host,ports,false),{apiUrl:`https://${host}:3443`,
    mqtt:{host,port:8883,url:`mqtts://${host}:8883`,wssUrl:`wss://${host}:8884/mqtt`}});
});
