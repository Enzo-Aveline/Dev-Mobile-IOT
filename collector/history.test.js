'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { historyEvents } = require('./history');
const now = Date.UTC(2026,0,1);
const sample = {time:String(now - 90000),temperature:0,humidity:32,lux:null,motion:false,
  large:false,small:true,heating:false};
test('history replay keeps capture time and stable series after a lost acknowledgment',() => {
  const data = JSON.stringify(sample);
  const first = historyEvents(data,now);
  assert.deepEqual(first,historyEvents(data,now+10000));
  assert.equal(first.time,now-90000);
  assert.equal(first.events.length,6);
  assert.deepEqual(first.events[1].fields,{valid:false});
  assert.deepEqual(first.events[2].fields,{motion:false});
});
test('partial or invalid samples cannot be acknowledged as complete',() => {
  for (const changes of [{humidity:101},{temperature:null},{small:1},{motion:0},{time:String(now+90000)}]) {
    assert.equal(historyEvents(JSON.stringify({...sample,...changes}),now),null);
  }
  assert.equal(historyEvents(JSON.stringify({time:sample.time}),now),null);
  assert.equal(historyEvents(JSON.stringify({time:sample.time,motion:true}),now).events.length,1);
});
