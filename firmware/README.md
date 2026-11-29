# Minchu village beacon (ESP32)

A ₹400 siren-and-light for the panchayat office, school or temple. It warns people who have no phone: farm labourers, children and the elderly.

## Bill of materials (approx.)

| Part | ₹ |
|---|---|
| ESP32 dev board (DevKitC / NodeMCU-32S) | 300 |
| 12 V piezo siren + NPN transistor (2N2222 / TIP120) + 1 kΩ | 60 |
| Red, amber, green 10 mm LEDs + 220 Ω resistors (or a WS2812 ring) | 20 |
| Solar charge board (TP4056) + 18650 cell + 6 V panel (off-grid) | optional |

## Wiring

```
ESP32 GPIO25 ──220Ω──▶|── GND     (red)
ESP32 GPIO26 ──220Ω──▶|── GND     (amber)
ESP32 GPIO27 ──220Ω──▶|── GND     (green)
ESP32 GPIO14 ──1kΩ── B (NPN)  C ── siren(-)   siren(+) ── 12 V   E ── GND (common with ESP32)
Battery+ ──100k──┬──100k── GND
                 └── GPIO35  (battery voltage sense)
```

## Flash

1. Arduino IDE → Boards Manager → install **esp32 by Espressif**.
2. Open `beacon/beacon.ino` and set `WIFI_SSID`, `WIFI_PASSWORD`, `ENGINE_URL` (the laptop's LAN IP, e.g. `http://192.168.1.10:8000`, or your deployed engine) and `BEACON_ID`. `BCN-DEMO` is the demo villager's village; other IDs are listed on the web app's **Village beacons** page.
3. Upload, then open Serial Monitor at 115200 baud.

The beacon polls `GET /api/beacons/<id>/state` every 3 s and posts a heartbeat (battery, RSSI) every minute. Once a heartbeat arrives, the dashboard marks it **ESP32 online** instead of virtual. For push instead of polling, set `USE_MQTT 1` (install *PubSubClient*) and run the engine with `MQTT_ENABLED=1`. Both default to the public HiveMQ broker under `minchu/demo/beacon/<id>`.

| Light | Meaning |
|---|---|
| Green blip every 5 s | alive, no threat |
| Amber steady | **Watch**: storm within the hour |
| Red slow blink + siren burst | **Warning**: lightning within 30 min, go to a pucca building |
| Red fast blink + wailing siren | **Danger**: lightning striking nearby |
| Green steady | **All clear** |
| Amber blinking | **No signal** from the engine for 2 min, so it is never a silent all-clear |

No hardware at the demo? Open `/beacon/view?id=BCN-DEMO` full-screen on a spare phone. It behaves exactly like the device, including the siren once you tap "Enable siren".
