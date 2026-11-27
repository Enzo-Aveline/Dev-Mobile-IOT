'use strict';
const mqtt = require('mqtt');
const { randomUUID } = require('node:crypto');
const { roleDefinition } = require('./policy');

class BrokerControl {
  constructor({ url, ca, username, password, principals = {} }) {
    if (!url.startsWith('mqtts://')) throw new Error('Broker control requires TLS');
    this.pending=new Map();this.ready=false;
    this.client=mqtt.connect(url,{ ca, username, password, clientId:'sr-enrollment-admin',
      clean:true, reconnectPeriod:2000, connectTimeout:10000, resubscribe:false, rejectUnauthorized:true, minVersion:'TLSv1.2' });
    this.client.on('connect',()=>this.client.subscribe('$CONTROL/dynamic-security/v1/response',{qos:1},(err,grants)=>{
      if (err || grants?.length!==1 || Number(grants[0].qos)===128) return;
      // Apply current ACL definitions to existing installations as well as new ones.
      const sync = async () => {
        for (const principal of Object.values(principals)) {
          await this.call('modifyRole',roleDefinition(principal),true);
        }
        this.ready = this.client.connected;
      };
      sync().catch(() => this.client.stream.destroy());
    }));
    this.client.on('close',()=>{this.ready=false;this.rejectPending();});
    this.client.on('error',()=>{this.ready=false;});
    this.client.on('message',(topic,bytes,packet)=>{
      if (packet.retain || bytes.length>65536)return;
      let data;try{data=JSON.parse(bytes.toString());}catch{return;}
      for(const reply of data.responses||[]) {
        const p=this.pending.get(reply.correlationData);
        if(!p || reply.command!==p.command)continue;
        clearTimeout(p.timer);this.pending.delete(reply.correlationData);
        if(reply.error){const error=new Error('Broker command refused');error.brokerError=reply.error;p.reject(error);}
        else p.resolve(reply.data);
      }
    });
  }
  rejectPending() {
    for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new Error('Broker unavailable'));}
    this.pending.clear();
  }
  call(command, values={}, synchronizing=false) {
    if(!this.ready && !synchronizing)return Promise.reject(new Error('Broker unavailable'));
    const correlationData=randomUUID();
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(correlationData);reject(new Error('Broker control timeout'));},10000);
      this.pending.set(correlationData,{command,resolve,reject,timer});
      this.client.publish('$CONTROL/dynamic-security/v1',JSON.stringify({commands:[{command,...values,correlationData}]}),{qos:1,retain:false},error=>{
        if(error){clearTimeout(timer);this.pending.delete(correlationData);reject(new Error('Broker unavailable'));}
      });
    });
  }
  async provision({ username, password, principal, existing }) {
    const role=roleDefinition(principal).rolename;
    if(existing) {
      await this.disable(username);
      await this.call('setClientPassword',{username,password});
      await this.call('enableClient',{username});
    } else await this.call('createClient',{username,password,clientid:username,roles:[{rolename:role,priority:0}]});
  }
  async disable(username) {
    try{await this.call('disableClient',{username});}
    catch(error){if(!/client not found/i.test(error.brokerError||''))throw error;}
  }
  close(){this.ready=false;this.rejectPending();this.client.end(true);}
}
module.exports={ BrokerControl };
