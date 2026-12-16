#pragma once
#include <WiFiSSLClient.h>
#include <ArduinoJson.h>
#include <EEPROM.h>
#include <AutomationProtocol.h>
#include "ota_update.h"
#if __has_include("security.local.h")
#include "security.local.h"
#else
#error "Executer task security:setup pour generer security.local.h (CA publique et adresse HTTPS)"
#endif

// Credentials use separate flash erase blocks, beyond the automation settings.
// EEPROM is not a secure element: someone with physical access can extract it.
struct AssociationRecord { uint32_t magic, revision, crc; char refresh[44]; };
class SecureAssociation {
  String serialLine, pairingCode, refreshToken;
  uint32_t generation=0, issuedAt=0, lifetime=0, lastAttempt=0;
  bool attempted=false, announced=false;
  bool readRecord(int slot,AssociationRecord& r) {
    if(EEPROM.length()<4096)return false;
    EEPROM.get(2048+slot*1024,r);
    return r.magic==0x53524132 && r.revision>0 && r.refresh[43]==0 && token(r.refresh) && r.crc==smartroom::settingsCrc(r.refresh,43);
  }
  bool save(const String& refresh) {
    AssociationRecord r={};r.magic=0x53524132;r.revision=generation+1;refresh.toCharArray(r.refresh,sizeof(r.refresh));r.crc=smartroom::settingsCrc(r.refresh,43);
    if(EEPROM.length()<4096)return false;
    EEPROM.put(2048+(r.revision%2)*1024,r);
    AssociationRecord check;
    if(!readRecord(r.revision%2,check)||check.revision!=r.revision||strcmp(check.refresh,r.refresh))return false;
    generation=r.revision;return true;
  }
  static bool token(const String& value) {
    if(value.length()!=43)return false;
    for(unsigned i=0;i<value.length();i++){const char c=value[i];if(!isalnum(c)&&c!='_'&&c!='-')return false;}return true;
  }
  bool request(const char* route,const String& body,String& response,int& status) {
    WiFiSSLClient https;https.setTimeout(12000);https.setConnectionTimeout(6000);https.setCACert(SMARTROOM_HTTPS_CA);
    if(!https.connect(SMARTROOM_ENROLLMENT_HOST,SMARTROOM_ENROLLMENT_PORT)){
      https.stop();
      WiFiClient probe;probe.setConnectionTimeout(3000);
      const bool reachable=probe.connect(SMARTROOM_ENROLLMENT_HOST,SMARTROOM_ENROLLMENT_PORT);probe.stop();
      Serial.print("Diagnostic HTTPS : TCP=");Serial.print(reachable?"ok":"injoignable");Serial.print(" IP=");Serial.print(WiFi.localIP());Serial.print(" firmware WiFi=");Serial.print(WiFi.firmwareVersion());Serial.print(" UTC=");Serial.println(WiFi.getTime());
      return false;
    }
    https.print(String("POST ")+route+" HTTP/1.1\r\nHost: "+SMARTROOM_ENROLLMENT_HOST+":"+SMARTROOM_ENROLLMENT_PORT+"\r\nContent-Type: application/json\r\nConnection: close\r\n"+firmwareUpdater.headers()+"Content-Length: "+body.length()+"\r\n\r\n"+body);
    const uint32_t start=millis();String line;unsigned total=0;int length=-1;bool first=true,headers=false;
    while(millis()-start<12000 && !headers && (https.available()||https.connected())){
      if(!https.available()){delay(1);continue;}char c=https.read();if(++total>8192){https.stop();return false;}
      if(c=='\n'){
        line.trim();if(first){if(!line.startsWith("HTTP/1.1 ")){https.stop();return false;}status=line.substring(9,12).toInt();first=false;}
        else if(!line.length())headers=true;
        else {String lower=line;lower.toLowerCase();if(lower.startsWith("content-length:"))length=line.substring(15).toInt();if(lower.startsWith("transfer-encoding:")){https.stop();return false;}}
        line="";
      }else line+=c;
    }
    if(!headers||length<0||length>12288){https.stop();return false;}
    response.reserve(length);
    while(response.length()<(unsigned)length && millis()-start<12000 && (https.available()||https.connected())){
      const int available=https.available();
      if(available>0){
        uint8_t chunk[128];const size_t wanted=min((unsigned)sizeof(chunk),min((unsigned)available,(unsigned)length-response.length()));
        const int count=https.read(chunk,wanted);for(int i=0;i<count;i++)response+=char(chunk[i]);
      }else delay(1);
    }
    https.stop();return response.length()==(unsigned)length;
  }
public:
  uint32_t issuerEpoch = 0;
  String brokerHost,username,password,ca;
  uint16_t brokerPort=0;
  void begin() {
    AssociationRecord a,b;const bool va=readRecord(0,a),vb=readRecord(1,b);
    if(va||vb){const AssociationRecord& r=!va||(vb&&b.revision>a.revision)?b:a;generation=r.revision;refreshToken=r.refresh;}
    Serial.println("Securite active : association HTTPS, MQTT TLS authentifie ; aucun broker public");
  }
  void pollSerial() {
    while(Serial.available()){
      const char c=Serial.read();
      if(c=='\r')continue;
      if(c=='\n'){
        if(serialLine.startsWith("enroll ") && token(serialLine.substring(7))){pairingCode=serialLine.substring(7);attempted=false;announced=false;Serial.println("Code recu par USB ; association en cours");}
        else if(serialLine.length())Serial.println("Commande USB attendue : enroll <code a usage unique>");
        serialLine="";
      }else if(serialLine.length()<80)serialLine+=c;else serialLine="";
    }
  }
  bool valid() const {return lifetime && millis()-issuedAt<lifetime;}
  bool due() const {return !valid() || millis()-issuedAt>=lifetime-60000UL;}
  bool maintain() {
    if(!pairingCode.length()&&!refreshToken.length()){
      if(!announced){Serial.println("Association requise : task security:code -- arduino-1 puis task security:arduino:pair");announced=true;}return false;
    }
    if(!pairingCode.length()&&!due())return false;
    if(attempted&&millis()-lastAttempt<15000)return false;attempted=true;lastAttempt=millis();
    const bool pairing=pairingCode.length();String body=pairing?String("{\"code\":\"")+pairingCode+"\"}":String("{\"refreshToken\":\"")+refreshToken+"\"}";
    String response;int status=0;
    if(!request(pairing?"/v1/enroll":"/v1/refresh",body,response,status)){Serial.println("Association HTTPS indisponible : reseau ou certificat ; pas de repli public");return false;}
    if(status!=200){
      if(status==401){pairingCode="";refreshToken="";lifetime=0;announced=false;Serial.println("Association expiree/revoquee : nouveau code USB requis");}
      else Serial.println("Association temporairement refusee");return false;
    }
    pairingCode="";
    JsonDocument d;
    if(deserializeJson(d,response)){Serial.println("Association : JSON invalide");return false;}response="";
    const String host=d["mqtt"]["host"]|"",user=d["mqtt"]["username"]|"",pass=d["mqtt"]["password"]|"",root=d["mqtt"]["ca"]|"",refresh=d["refreshToken"]|"";
    const int port=d["mqtt"]["port"]|0;const uint32_t seconds=d["expiresIn"]|0;
    if(d["version"]!=1||d["client"]["id"]!="arduino-1"||d["client"]["role"]!="device"||d["client"]["room"]!=SMARTROOM_ROOM_ID||d["client"]["device"]!=SMARTROOM_DEVICE_ID||d["client"]["prefix"]!=SMARTROOM_TOPIC_PREFIX||host.length()==0||host.length()>253||port<1||port>65535||user.length()<1||user.length()>96||d["mqtt"]["clientId"]!=user||!token(pass)||!token(refresh)||seconds<120||seconds>3600||!root.startsWith("-----BEGIN CERTIFICATE-----")||root.indexOf("PRIVATE KEY")>=0){Serial.println("Association : identite ou parametres invalides");return false;}
    if(!save(refresh)){lifetime=0;refreshToken="";Serial.println("Association : stockage EEPROM impossible, nouveau code requis");return false;}
    issuerEpoch = static_cast<uint32_t>(d["expiresAt"].as<double>() / 1000.0) - seconds;
    refreshToken=refresh;brokerHost=host;brokerPort=port;username=user;password=pass;ca=root;issuedAt=millis();lifetime=seconds*1000UL;
    firmwareUpdater.offer(d["firmware"]);
    Serial.println("Association HTTPS valide ; identifiants temporaires renouveles");return true;
  }
};
