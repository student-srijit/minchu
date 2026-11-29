/*
 * Minchu village beacon — ESP32 firmware
 * --------------------------------------
 * Polls the Minchu engine for this beacon's alert level and drives a siren
 * and red / amber / green lights. Optional MQTT push (set USE_MQTT 1).
 *
 *   clear      green blip every 5 s (alive)
 *   watch      amber steady
 *   warning    red slow blink + short siren burst every 15 s
 *   danger     red fast blink + continuous wailing siren
 *   all_clear  green steady
 *
 * If the engine is unreachable for 2 minutes the beacon shows amber blinking
 * ("no signal") so villagers know it is not a silent all-clear.
 *
 * Board: any ESP32 dev kit (Arduino core for ESP32 2.x/3.x). No extra
 * libraries needed for HTTP mode. MQTT mode needs "PubSubClient".
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>

// ---------------- configure me ----------------
const char* WIFI_SSID     = "YOUR_WIFI";
const char* WIFI_PASSWORD = "YOUR_PASSWORD";
const char* ENGINE_URL    = "http://192.168.1.10:8000";   // laptop LAN IP or deployed URL
const char* BEACON_ID     = "BCN-DEMO";
#define USE_MQTT 0
const char* MQTT_HOST     = "broker.hivemq.com";
const int   MQTT_PORT     = 1883;
const char* MQTT_PREFIX   = "minchu/demo";
// ----------------------------------------------

const int PIN_RED    = 25;
const int PIN_AMBER  = 26;
const int PIN_GREEN  = 27;
const int PIN_SIREN  = 14;   // through an NPN transistor / MOSFET to a 12 V piezo siren
const int PIN_BATT   = 35;   // battery via 100k/100k divider (ADC1 pin)
const char* FIRMWARE = "minchu-beacon/1.0";

const unsigned long POLL_MS      = 3000;
const unsigned long HEARTBEAT_MS = 60000;
const unsigned long OFFLINE_MS   = 120000;

String level = "clear";
unsigned long lastOk = 0, lastPoll = 0, lastBeat = 0, lastBurst = 0;

#if USE_MQTT
#include <PubSubClient.h>
WiFiClient mqttNet;
PubSubClient mqtt(mqttNet);
#endif

void setLights(bool r, bool a, bool g) {
  digitalWrite(PIN_RED, r);
  digitalWrite(PIN_AMBER, a);
  digitalWrite(PIN_GREEN, g);
}

void siren(bool on) { digitalWrite(PIN_SIREN, on ? HIGH : LOW); }

String jsonField(const String& body, const char* key) {
  // tiny parser for {"key":"value"} - avoids a JSON library dependency
  String k = String("\"") + key + "\":";
  int i = body.indexOf(k);
  if (i < 0) return "";
  i += k.length();
  while (i < (int)body.length() && body[i] == ' ') i++;
  if (body[i] == '"') {
    int j = body.indexOf('"', i + 1);
    return j > i ? body.substring(i + 1, j) : "";
  }
  int j = i;
  while (j < (int)body.length() && body[j] != ',' && body[j] != '}') j++;
  return body.substring(i, j);
}

bool httpRequest(const String& url, const char* method, const String& payload, String& out) {
  HTTPClient http;
  WiFiClientSecure secure;
  bool https = url.startsWith("https");
  if (https) {
    secure.setInsecure();  // demo: skip cert pinning; pin the CA in production
    http.begin(secure, url);
  } else {
    http.begin(url);
  }
  http.setTimeout(4000);
  int code;
  if (strcmp(method, "POST") == 0) {
    http.addHeader("Content-Type", "application/json");
    code = http.POST(payload);
  } else {
    code = http.GET();
  }
  if (code == 200) out = http.getString();
  http.end();
  return code == 200;
}

float batteryVolts() {
  uint32_t mv = analogReadMilliVolts(PIN_BATT);
  return (mv * 2.0f) / 1000.0f;  // divider halves the voltage
}

void poll() {
  String body;
  if (httpRequest(String(ENGINE_URL) + "/api/beacons/" + BEACON_ID + "/state", "GET", "", body)) {
    String l = jsonField(body, "level");
    if (l.length()) {
      if (l != level) Serial.printf("level %s -> %s\n", level.c_str(), l.c_str());
      level = l;
      lastOk = millis();
    }
  }
}

void heartbeat() {
  String out;
  String payload = String("{\"battery\":") + String(batteryVolts(), 2) + ",\"firmware\":\"" + FIRMWARE + "\",\"rssi\":" + WiFi.RSSI() + "}";
  if (httpRequest(String(ENGINE_URL) + "/api/beacons/" + BEACON_ID + "/heartbeat", "POST", payload, out)) lastOk = millis();
}

#if USE_MQTT
void onMqtt(char* topic, byte* payload, unsigned int len) {
  String body;
  for (unsigned int i = 0; i < len; i++) body += (char)payload[i];
  String l = jsonField(body, "level");
  if (l.length()) {
    level = l;
    lastOk = millis();
  }
}
void ensureMqtt() {
  if (mqtt.connected()) return;
  String id = String("minchu-") + BEACON_ID + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  if (mqtt.connect(id.c_str())) {
    String topic = String(MQTT_PREFIX) + "/beacon/" + BEACON_ID;
    mqtt.subscribe(topic.c_str(), 1);
  }
}
#endif

void render() {
  unsigned long t = millis();
  bool offline = lastOk == 0 || t - lastOk > OFFLINE_MS;
  if (offline) {  // amber blink = no signal (never a silent all-clear)
    setLights(false, (t / 500) % 2, false);
    siren(false);
    return;
  }
  if (level == "danger") {
    bool on = (t / 125) % 2;
    setLights(on, false, false);
    siren((t / 400) % 2);  // wailing on/off
  } else if (level == "warning") {
    setLights((t / 600) % 2, false, false);
    if (t - lastBurst > 15000) lastBurst = t;
    siren(t - lastBurst < 1200 && (t / 200) % 2);
  } else if (level == "watch") {
    setLights(false, true, false);
    siren(false);
  } else if (level == "all_clear") {
    setLights(false, false, true);
    siren(false);
  } else {
    setLights(false, false, (t % 5000) < 120);  // alive blip
    siren(false);
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_RED, OUTPUT);
  pinMode(PIN_AMBER, OUTPUT);
  pinMode(PIN_GREEN, OUTPUT);
  pinMode(PIN_SIREN, OUTPUT);
  // lamp test
  setLights(true, false, false); delay(250);
  setLights(false, true, false); delay(250);
  setLights(false, false, true); delay(250);
  setLights(false, false, false);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.printf("Minchu beacon %s connecting to %s\n", BEACON_ID, WIFI_SSID);
#if USE_MQTT
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqtt);
#endif
}

void loop() {
  unsigned long t = millis();
  if (WiFi.status() == WL_CONNECTED) {
#if USE_MQTT
    ensureMqtt();
    mqtt.loop();
#endif
    if (t - lastPoll > POLL_MS) {
      lastPoll = t;
      poll();
    }
    if (t - lastBeat > HEARTBEAT_MS || lastBeat == 0) {
      lastBeat = t;
      heartbeat();
    }
  }
  render();
  delay(20);
}
