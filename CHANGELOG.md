# Changelog

The version is `esphome.project.version` in the YAML file. It is shown at the bottom of the web page, under *Device*, and in Home Assistant.

## 1.2.0 - 2026-12-29

- The ESP32 chip temperature is shown under *Device* and in Home Assistant, to spot overheating in the enclosure.

## 1.1.1 - 2026-12-28

- "Turned off without temperature" has a value right after a restart, instead of staying unknown until the fan coil is turned on.

## 1.1.0 - 2026-12-28

- Auto-off: the fan coil is turned off after 20 minutes without a room temperature. It can be disabled from the web page and from Home Assistant.
- The firmware uses 20 °C until the first room temperature arrives.
- The page confirms a restart even when the ESP does not answer.
- The firmware version is shown on the web page and in Home Assistant.

## 1.0.0 - 2026-12-28

- First release.
