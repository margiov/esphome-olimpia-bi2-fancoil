# Olimpia Splendid Bi2 fan coil with ESP32 and ESPHome

[ESPHome](https://esphome.io) firmware to control an **Olimpia Splendid Bi2 SL Smart S1** fan coil with the **B0872** touch kit over Modbus RS485, from **Home Assistant** or from a **web page served by the ESP32**. Each fan coil needs its own ESP32.

The fan coil protocol is handled by [r0bb10's `olimpia_bridge` component](https://github.com/r0bb10/ESPHome-Olimpia-Bridge). This repository adds a complete configuration, the web page and the network management.

![Fan coil web page](docs/web-page.png)

> [!WARNING]
> There is mains voltage (230 V) inside the fan coil. Work on it **only with its breaker switched off**: standby from the touch panel does not cut the power. The isolation between the Modbus line and the mains has not been verified. This is an unofficial project, with no warranty and no affiliation with Olimpia Splendid.

## Features

- Mode, target temperature and fan speed from Home Assistant and from the web page.
- Room temperature from a Home Assistant sensor, with a manual fallback value. Until the first temperature arrives, the firmware uses 20 °C.
- ESP32 chip temperature, to check that the enclosure does not overheat. It is uncalibrated and does not measure the room.
- Auto-off: if the fan coil is on and no temperature (sensor or manual value) is available for 20 minutes, it is turned off. It stays off until you turn it on again. You can disable this from the web page or from Home Assistant.
- Readings of water temperature, fan, valves, alarms and fan coil parameters.
- Works without Home Assistant and without Internet access.
- Wi-Fi network and static IP or DHCP can be changed from the page, with automatic rollback if the new settings do not work.
- Fallback Wi-Fi network when the home one is unreachable.

## Hardware

| Part | Notes |
|---|---|
| ESP32 DevKitC (WROOM-32) | 38 pins, USB-C. `P17` on the board means GPIO17. |
| **MAX3485** module | **3.3 V**, with RO, RE, DE and DI pins. 5 V MAX485 modules and "auto-direction" modules with only TXD/RXD are not suitable. |
| Good quality 5 V USB power supply | The ESP32 stays on all the time. |
| USB **data** cable | For the first upload. |
| Wires | Dupont wires between ESP32 and module; bare wire, such as a pair from a network cable, to the fan coil. |

## Wiring

![Wiring diagram](docs/wiring.svg)

| ESP32 | MAX3485 |
|---|---|
| 3V3 (never 5V) | VCC |
| GND | GND |
| P17 | DI |
| P16 | RO |
| P4 | DE |
| P18 | RE |

| MAX3485 | Fan coil (MODBUS terminal block) |
|---|---|
| **A** | **orange** wire, labelled B |
| **B** | **yellow** wire, labelled A |
| GND | not connected |

**A and B are crossed on purpose**: this is what works with these modules, together with `inverted: false` in the configuration. Other modules may need the opposite polarity (see [Troubleshooting](#troubleshooting)).

The terminal block is behind the side panel, outside the electrical box, which does not need to be opened:

<img src="docs/modbus-terminal.jpg" width="480" alt="MODBUS terminal block with the orange and yellow wires">

## Installation

### 1. Prepare the files

You need [`uv`](https://docs.astral.sh/uv/getting-started/installation/), which runs ESPHome without installing it.

```bash
git clone https://github.com/margiov/esphome-olimpia-bi2-fancoil.git
cd esphome-olimpia-bi2-fancoil
cp secrets.example.yaml secrets.yaml
chmod 600 secrets.yaml
```

1. Fill in `secrets.yaml`. The Wi-Fi network must be 2.4 GHz.
2. In `fancoil-living-room.yaml`, change `hostname`, `room` and `temp_sensor`. For more fan coils, make one copy of the file for each.

### 2. Flash the firmware

The first upload is done over USB, with the ESP32 **disconnected from the fan coil**.

```bash
ls /dev/ttyUSB* /dev/ttyACM*     # find the port
uvx esphome run fancoil-living-room.yaml --device /dev/ttyUSB0 --upload_speed 115200
```

- If it stays on "Connecting....", hold down the **BOOT** button on the board.
- If you have no permission on the port, on Debian and Ubuntu run `sudo usermod -aG dialout $USER`, then log out and back in.

Later updates go over Wi-Fi:

```bash
uvx esphome run fancoil-living-room.yaml --device <ESP IP address>
```

Before installing it, open `http://<ESP IP address>`: username `admin`, password `web_password`. The address is shown in the logs and in your router's device list.

### 3. Connect the fan coil

1. Switch off the fan coil's breaker.
2. Connect the two A/B wires to the terminal block.
3. Power the ESP32, then switch the breaker back on.

### 4. Set up the fan coil

1. Turn the fan coil on from the touch panel.
2. Hold **ON/Stand-by** and **−** for at least 5 seconds, until it beeps.
3. Scroll through the parameters with **+** and **−**. ON/Stand-by shows the value; holding it for more than 3 seconds makes it editable. The mode button (sun/snowflake) confirms.

   | Parameter | Value |
   |---|---|
   | CF | **rE** (remote control) |
   | bU | **AS** (Modbus ASCII) |
   | Ad | **1** |

4. Switch the breaker off and on again: parameters are applied at power-up.

With CF = rE the touch panel and the remote control are disabled. To go back to panel control, set **CF = AU** and power cycle at the breaker.

### 5. Add it to Home Assistant

*Settings → Devices & services → Add integration → ESPHome*, with the ESP32's IP address and the `api_key`.

## Fallback network

If the home Wi-Fi is missing, after about 90 seconds the ESP32 creates a network named after `hostname`. Connect with `ap_password` and open `http://192.168.4.1`. From the page you can change that password and run a 6-minute test.

The page uses HTTP with digest authentication: keep it on your local network and **do not expose it to the Internet**.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| **E5** on the display, high "Modbus errors" | The fan coil receives no valid messages. Check CF, bU, Ad and the contacts, then swap A and B with the breaker off. |
| Fan stopped while heating | Water below 30 °C (the limit is shown in the parameters). When cooling, the limit is 20 °C. |
| The page says "Turned off: no room temperature for 20 minutes" | Home Assistant or the room sensor was unavailable. Check them and turn the fan coil on again, or set a manual temperature. |
| Dark panel that does not react to touch | Normal in rE mode while the fan coil is off. |
| Touch panel only shows "rE" | Remote control is active, normal. |
| Forgot the passwords saved from the page | Over USB: `uvx esptool erase-flash`, then flash the firmware again. Flashing alone keeps the saved settings. |

## Test status

- **Modbus**: communication tested on two Bi2 SL Smart S1 units with the B0872 kit, with ESPHome 2026.12.2.
- **Web page, static IP, DHCP and fallback network**: tested on ESP32 boards; the fallback network with an Italian-language build of this firmware.
- **20 °C default**: tested on a freshly erased ESP32 and with a fan coil connected: fan stopped and valves closed while off.
- **Auto-off**: tested on a fan coil with the timer shortened to 2 minutes: without a temperature, disabled, and with a manual value.
- **Not tested yet**: the fan with hot or cold water circulating, and switching to a different Wi-Fi network.

## Files

| File | Content |
|---|---|
| `fancoil-living-room.yaml` | example configuration |
| `CHANGELOG.md` | firmware versions |
| `secrets.example.yaml` | template for passwords and keys |
| `web/fancoil.js`, `web/fancoil.css` | web page; it looks entities up by name, so renaming them requires changes here too |
| `web/wifi_settings.h` | network, static IP and fallback network |

## Credits

- **[r0bb10/ESPHome-Olimpia-Bridge](https://github.com/r0bb10/ESPHome-Olimpia-Bridge)** (MIT): the `olimpia_bridge` component, which handles the Modbus protocol and the climate entity. It is downloaded at build time, pinned to commit [`b2b8e82`](https://github.com/r0bb10/ESPHome-Olimpia-Bridge/commit/b2b8e825a0aa213dfc12c3a7eb508cd6a93ed2cf). Much of the register information also comes from its documentation.
- **[dumpfheimer/olimpia_splendid_bi2_modbus_controller](https://github.com/dumpfheimer/olimpia_splendid_bi2_modbus_controller)**: the original project for the Bi2, used as a reference for wiring and undocumented registers. None of its code is included.
- **[ESPHome](https://github.com/esphome/esphome)**: the platform this firmware is built on.

## License

[MIT](LICENSE) for the files in this repository. ESPHome and the `olimpia_bridge` component keep their own licenses.
