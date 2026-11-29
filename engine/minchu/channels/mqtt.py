"""MQTT publisher for ESP32 village beacons (optional; beacons can also poll
GET /api/beacons/{id}/state over plain HTTP)."""

from __future__ import annotations

import json
import logging
import socket

from ..config import settings

log = logging.getLogger("minchu.mqtt")


def broker_address(host: str, port: int) -> str:
    """Prefer an IPv4 address: some networks black-hole IPv6 to public brokers
    (seen with broker.hivemq.com), which stalls paho's connect for ~10 s."""
    try:
        return socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)[0][4][0]
    except OSError:
        return host


class BeaconMqtt:
    def __init__(self) -> None:
        self.client = None
        self.connected = False
        if not settings.mqtt_enabled:
            return
        try:
            import paho.mqtt.client as mqtt

            self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="minchu-engine", clean_session=True)
            self.client.on_connect = self._on_connect
            self.client.on_disconnect = self._on_disconnect
            self.client.connect_async(broker_address(settings.mqtt_host, settings.mqtt_port), settings.mqtt_port, keepalive=30)
            self.client.loop_start()
        except Exception as exc:
            log.warning("MQTT unavailable: %r", exc)
            self.client = None

    def _on_connect(self, client, userdata, flags, reason_code, properties=None):  # noqa: ANN001
        self.connected = True
        log.info("MQTT connected to %s", settings.mqtt_host)

    def _on_disconnect(self, client, userdata, flags, reason_code, properties=None):  # noqa: ANN001
        self.connected = False

    def publish(self, beacon_id: str, payload: dict) -> None:
        if not self.client:
            return
        topic = f"{settings.mqtt_prefix}/beacon/{beacon_id}"
        try:
            self.client.publish(topic, json.dumps(payload), qos=1, retain=True)
        except Exception as exc:
            log.warning("MQTT publish failed: %r", exc)

    def close(self) -> None:
        if self.client:
            self.client.loop_stop()
            self.client.disconnect()
