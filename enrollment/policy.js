'use strict';

const telemetry = ['sensors/room', 'sensors/presence', 'sensors/light', 'led/state',
  'lamp/small/state', 'heating/state', 'automation/state', 'automation/config/state', 'automation/ack', 'probe/ack', 'device/status'];
const commands = ['led/set', 'lamp/small/set', 'heating/set', 'probe/ping'];
const control = ['automation/get', 'automation/config/set', 'automation/mode/set'];

function roleDefinition(principal) {
  const { id, role, prefix } = principal;
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(id) || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(prefix)) throw new Error('Invalid principal configuration');
  let publish, subscribe;
  if (role === 'device') { publish = [...telemetry, "history/sample"]; subscribe = ["history/ack", ...commands, ...control]; }
  else if (role === 'mobile') {
    publish = [...commands, 'mobile-check/%u'];
    subscribe = [...telemetry.filter(s => !['automation/ack','automation/config/state'].includes(s)), 'mobile-check/%u'];
  } else if (role === 'api') { publish = control; subscribe = ['automation/state','automation/config/state','automation/ack']; }
  else if (role === 'collector') { publish = ['history/ack']; subscribe = ['history/sample'].concat(telemetry.filter(s => !['automation/ack','automation/config/state','probe/ack','device/status'].includes(s))); }
  else throw new Error('Invalid principal role');
  const acls = [];
  for (const topic of publish) acls.push({ acltype:'publishClientSend', topic:`${prefix}/${topic}`, allow:true, priority:0 });
  for (const topic of subscribe) {
    acls.push({ acltype:topic.includes('%u') ? 'subscribePattern' : 'subscribeLiteral', topic:`${prefix}/${topic}`, allow:true, priority:0 });
    acls.push({ acltype:'publishClientReceive', topic:`${prefix}/${topic}`, allow:true, priority:0 });
  }
  return { rolename:`sr-${id}`, acls };
}
module.exports = { roleDefinition };
