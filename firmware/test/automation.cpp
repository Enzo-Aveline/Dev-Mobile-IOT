#include <cassert>
#include <cstdio>
#include <string>
#include "AutomationProtocol.h"
#include "../../hardware/uno-r4-smartroom/ldr_sensor.h"
using namespace smartroom;
static void sensors(AutomationCore& e, uint32_t t, bool motion, float temp=19, float lux=100) {
  e.sampleMotion(motion,t); e.sampleTemperature(temp,t); e.sampleLight(lux,true,t);
}
static time_t utc(const char* value) {
  tm t={}; int year,month;
  assert(sscanf(value,"%d-%d-%dT%d:%d:%d",&year,&month,&t.tm_mday,&t.tm_hour,&t.tm_min,&t.tm_sec)==6);
  t.tm_year=year-1900;t.tm_mon=month-1;
  return timegm(&t);
}
static std::string stored;
static bool storageWorks=true;
static bool save(const char* data,size_t n,uint32_t) {
  if (!storageWorks) return false;
  stored.assign(data,n);return true;
}
static void command(AutomationProtocol& p,const std::string& json,uint32_t now=1000) {
  assert(p.command("automation/config/set",reinterpret_cast<const uint8_t*>(json.data()),json.size(),now));
}
int main() {
  AutomationCore rejected; rejected.settings.absenceSeconds=60;
  sensors(rejected,100,false);
  sensors(rejected,60100,false);
  assert(rejected.evaluate(60100,720).occupied==0);
  sensors(rejected,60300,true);assert(rejected.evaluate(60300,720).occupied==1);
  std::puts("PASS one-minute absence and new motion detection");
  // Known divider: 50 kOhm LDR at 10 lux over 10 kOhm fixed gives ADC 50/300.
  assert(std::fabs(dividerLux(50,300,10000,50000,0.7f)-10) < 0.001f);
  assert(dividerLux(100,300,10000,50000,0.7f) > dividerLux(50,300,10000,50000,0.7f));
  assert(std::isnan(dividerLux(0,4095,10000,50000,0.7f)));
  assert(std::isnan(dividerLux(4095,4095,10000,50000,0.7f)));
  assert(std::isnan(dividerLux(2000,4095,0,50000,0.7f)));
  std::puts("PASS physical LDR divider orientation, reference resistance and saturation");
  AutomationCore e;
  auto d=e.evaluate(0,12*60);
  assert(d.occupied==-1&&!d.large&&!d.small&&!d.heating&&std::isnan(d.setpoint));
  sensors(e,1000,true);
  d=e.evaluate(1000,7*60); assert(d.large&&!d.small&&d.heating&&d.setpoint==20);
  d=e.evaluate(1000,20*60-1); assert(d.large&&!d.small);
  d=e.evaluate(1000,20*60); assert(!d.large&&d.small);
  d=e.evaluate(1000,7*60-1); assert(!d.large&&d.small);
  e.sampleLight(200,true,1000);d=e.evaluate(1000,12*60);assert(!d.large&&!d.small);
  e.sampleLight(180,true,1000);d=e.evaluate(1000,12*60);assert(!d.large);
  e.sampleLight(179.9f,true,1000);d=e.evaluate(1000,12*60);assert(d.large);
  e.sampleLight(199.9f,true,1000);d=e.evaluate(1000,12*60);assert(d.large);
  e.sampleLight(NAN,false,1000);d=e.evaluate(1000,12*60);assert(!d.large&&std::string(d.lightingReason)=="light_invalid");
  e.settings.useLightSensor=false;d=e.evaluate(1000,12*60);assert(d.large);
  d=e.evaluate(1000,-1);assert(!d.large&&!d.small&&d.heating);
  d=e.evaluate(21001,12*60);assert(d.occupied==-1&&!d.heating&&!d.large);
  std::puts("PASS startup, schedule boundaries, 200/180 lux, no-LDR policy, missing clock and stale inputs");

  AutomationCore absence;absence.settings.useLightSensor=false;
  sensors(absence,100,true,19);
  sensors(absence,300099,false,19);
  d=absence.evaluate(300099,12*60);assert(d.occupied==1&&d.large&&d.setpoint==20);
  sensors(absence,300100,false,19);
  d=absence.evaluate(300100,12*60);assert(d.occupied==0&&!d.large&&!d.small&&d.setpoint==16&&!d.heating);
  sensors(absence,300101,true,15);
  d=absence.evaluate(300101,12*60);assert(d.occupied==1&&d.heating);
  AutomationCore initialLow;
  sensors(initialLow,100,false);assert(initialLow.evaluate(100,720).occupied==-1);
  sensors(initialLow,300100,false);assert(initialLow.evaluate(300100,720).occupied==0);
  std::puts("PASS exact five-minute absence, initial unknown occupancy and new detection");

  AutomationCore manual;manual.settings.useLightSensor=false;
  sensors(manual,0,true,21);manual.evaluate(0,720);
  manual.overrideLamp(true,true,0);d=manual.evaluate(0,720);assert(d.large&&d.small&&d.manualLighting);
  sensors(manual,299999,true,21);d=manual.evaluate(299999,720);assert(d.manualLighting&&d.small&&d.lightingRemaining==1);
  sensors(manual,300000,true,21);d=manual.evaluate(300000,720);assert(!d.manualLighting&&d.large&&!d.small);
  manual.overrideHeating(true,300000);d=manual.evaluate(300000,720);assert(d.heating&&d.manualHeating);
  manual.automatic();d=manual.evaluate(300000,720);assert(!d.heating&&!d.manualHeating);
  AutomationCore wrap;wrap.settings.useLightSensor=false;wrap.settings.manualSeconds=5;
  const uint32_t start=UINT32_MAX-2000;
  sensors(wrap,start,true,21);wrap.evaluate(start,720);wrap.overrideLamp(false,false,start);
  sensors(wrap,start+4999,true,21);assert(wrap.evaluate(start+4999,720).manualLighting);
  sensors(wrap,start+5000,true,21);assert(!wrap.evaluate(start+5000,720).manualLighting);
  std::puts("PASS manual priority/expiry/return to auto and millis rollover");

  AutomationCore heat;
  sensors(heat,0,true,19.5f);assert(!heat.evaluate(0,720).heating);
  sensors(heat,1,true,19.49f);assert(heat.evaluate(1,720).heating);
  sensors(heat,2,true,19.9f);assert(heat.evaluate(2,720).heating);
  sensors(heat,3,true,20);assert(!heat.evaluate(3,720).heating);
  heat.sampleTemperature(NAN,4);assert(!heat.evaluate(4,720).heating);
  assert(parisMinute(0)==-1);
  assert(parisMinute(utc("2026-03-29T00:59:59"))==119);
  assert(parisMinute(utc("2026-03-29T01:00:00"))==180);
  assert(parisMinute(utc("2026-10-25T00:59:59"))==179);
  assert(parisMinute(utc("2026-10-25T01:00:00"))==120);
  assert(parisMinute(utc("2026-11-26T19:00:00"))==1200);
  assert(parisMinute(utc("2026-06-01T05:00:00"))==420);
  std::puts("PASS thermostat hysteresis, sensor failure and Paris DST transitions");

  AutomationProtocol p(false,save);
  command(p,R"({"version":1,"requestId":"test-1","expectedRevision":0,"settings":{"manualSeconds":5,"comfort":21}})");
  assert(p.revision==1&&p.core.settings.manualSeconds==5&&p.core.settings.comfort==21);
  AutomationProtocol reboot(true,save);assert(reboot.load(stored.c_str()));
  assert(reboot.revision==1&&!reboot.core.settings.useLightSensor&&reboot.core.settings.comfort==21);
  command(p,R"({"version":1,"requestId":"stale","expectedRevision":0,"settings":{"comfort":22}})");
  assert(p.revision==1&&p.core.settings.comfort==21);
  for(const auto& patch: {R"({"comfort":true})",R"({"manualSeconds":0})",R"({"nightStart":65536})",R"({"comfort":10,"eco":16})",R"({"lightHysteresis":200})",R"({"unknown":1})"}) {
    command(p,std::string(R"({"version":1,"requestId":"bad","expectedRevision":1,"settings":)")+patch+"}");
    assert(p.revision==1&&p.core.settings.comfort==21);
  }
  storageWorks=false;
  command(p,R"({"version":1,"requestId":"failed","expectedRevision":1,"settings":{"comfort":22}})");
  assert(p.revision==1&&p.core.settings.comfort==21);
  JsonDocument ack;p.acknowledgment(ack);assert(ack["ok"]==false&&ack["error"]=="storage_failed");
  assert(!reboot.load("{broken"));
  std::puts("PASS strict configuration, revision conflict, persistence reload and failed-save rejection");
}
