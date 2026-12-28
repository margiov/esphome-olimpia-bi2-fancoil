#pragma once
// Wi-Fi network changes from the web page, with automatic rollback to the previous settings.
//   GET  /network.json                network status (never the password)
//   POST /network  ssid=..&psk=..     try a new network
//   POST /network  firmware=1         back to the network in secrets.yaml, with DHCP
//   POST /network  mode=dhcp          same network, address from the router
//   POST /network  mode=static&ip=..&mask=..&gw=..&dns=..
//   POST /network  test_ap=1          simulate a missing Wi-Fi for TEST_AP_MS, to test the fallback network
//   POST /network  appsk=..           fallback network password (empty = the one in secrets.yaml), no restart
//   POST /network  confirm=1          the page is reachable: keep the static IP on trial
// A new network is kept only if the ESP connects within TRIAL_MS; otherwise it restarts on the previous one.
// A wrong static IP still looks "connected", so the page must confirm it within CONFIRM_MS. Credentials live in
// their own preference: ESPHome's (save_wifi_sta) is tied to the configuration hash and is lost whenever the
// firmware changes.
#include <cstring>
#include <string>
#include "esp_event.h"
#include "esp_netif.h"
#include "esp_wifi.h"
#include "esphome/components/web_server_base/web_server_base.h"
#include "esphome/components/web_server_idf/web_server_idf.h"
#include "esphome/components/wifi/wifi_component.h"
#include "esphome/core/application.h"
#include "esphome/core/helpers.h"
#include "esphome/core/log.h"
#include "esphome/core/preferences.h"

namespace wifi_settings {
using namespace esphome;
static const char *const TAG = "wifi_settings";
static constexpr uint32_t TRIAL_MS = 75000;    // less than the 90 s after which the fallback access point starts
static constexpr uint32_t CONFIRM_MS = 180000;
static constexpr uint32_t TEST_AP_MS = 360000;
static constexpr uint8_t SIMULATE = 2;  // value of on_trial
static constexpr uint32_t STABLE_MS = 10000;

struct Settings {
  char ssid[33];  // empty = network from secrets.yaml
  char psk[65];
  uint32_t ip, mask, gw, dns;  // network byte order; ip 0 = DHCP
};
struct ApData {
  char psk[64];  // empty = secrets.yaml
};
struct Data {
  Settings active;
  Settings trial;
  uint8_t on_trial;  // 0 no, 1 new settings, 2 simulated missing Wi-Fi
  uint8_t result;     // 0 no trial, 1 succeeded, 2 failed, 3 fallback started, 4 fallback did not start
};

class WifiSettings : public AsyncWebHandler {
 public:
  // before Wi-Fi starts
  void load() {
    this->pref_ap_ = global_preferences->make_preference<ApData>(fnv1_hash("fancoil_fallback_v1"), true);
    this->firmware_ap_password_ = wifi::global_wifi_component->get_ap().get_password().str();
    if (!this->pref_ap_.load(&this->ap_))
      this->ap_ = {};
    this->apply_ap_();
    this->pref_ = global_preferences->make_preference<Data>(fnv1_hash("fancoil_network_v1"), true);
    if (!this->pref_.load(&this->data_))
      this->data_ = {};
    if (this->data_.on_trial == SIMULATE) {
      // cleared from flash right away: any restart goes back to the normal network
      this->simulating_ = true;
      this->finish_(4);
      wifi::WiFiAP ap{};
      ap.set_ssid("fancoil-missing-net");
      ap.set_password("no-network");
      wifi::global_wifi_component->set_sta(ap);
      return;
    }
    const Settings &c = this->data_.on_trial ? this->data_.trial : this->data_.active;
    this->settings_ = c;
    if (c.ssid[0] != '\0') {
      wifi::WiFiAP ap{};
      ap.set_ssid(c.ssid);
      ap.set_password(c.psk);
      wifi::global_wifi_component->set_sta(ap);
    }
  }
  // after Wi-Fi starts: on every connection, replaces DHCP with the static IP
  void prepare_ip() {
    if (this->settings_.ip != 0)
      esp_event_handler_instance_register(WIFI_EVENT, WIFI_EVENT_STA_CONNECTED, &WifiSettings::on_connected_, this, nullptr);
  }
  void register_handler() { web_server_base::global_web_server_base->add_handler(this); }

  // from the main loop, every second
  void loop() {
    const uint32_t now = millis();
    const bool up = wifi::global_wifi_component->is_connected();
    if (!up) {
      this->up_since_ = 0;
    } else if (this->up_since_ == 0) {
      this->up_since_ = now;
    }
    if (this->simulating_ && !this->restart_at_) {
      if (this->ap_active_() && this->data_.result != 3)
        this->finish_(3);
      if (now > TEST_AP_MS)
        this->restart_at_ = now;
    }
    if (this->data_.on_trial && !this->restart_at_) {
      const bool is_static = this->data_.trial.ip != 0;
      bool confirmed;
      {
        LockGuard g(this->mutex_);
        confirmed = this->confirmed_;
      }
      if (up && now - this->up_since_ >= STABLE_MS && (!is_static || confirmed)) {
        ESP_LOGI(TAG, "New network confirmed");
        this->data_.active = this->data_.trial;
        this->finish_(1);
      } else if ((!up && now > TRIAL_MS) || (is_static && now > CONFIRM_MS)) {
        ESP_LOGW(TAG, "New network unreachable: going back to the previous one");
        this->finish_(2);
        this->restart_at_ = now;
      }
    }
    {
      LockGuard g(this->mutex_);
      if (this->ap_requested_) {
        this->ap_requested_ = false;
        this->ap_ = this->new_ap_;
        this->new_ap_ = {};
        this->pref_ap_.save(&this->ap_);
        global_preferences->sync();
        this->apply_ap_();
        ESP_LOGI(TAG, "Fallback network password updated");
      }
      if (this->requested_) {
        this->requested_ = false;
        this->data_.trial = this->new_;
        if (this->ip_only_) {  // same network, only the address changes
          memcpy(this->data_.trial.ssid, this->data_.active.ssid, sizeof(this->data_.active.ssid));
          memcpy(this->data_.trial.psk, this->data_.active.psk, sizeof(this->data_.active.psk));
        }
        this->data_.on_trial = this->ap_only_ ? SIMULATE : 1;
        this->data_.result = 0;
        this->save_();
        this->restart_at_ = now;
      }
    }
    if (this->restart_at_ && now - this->restart_at_ > 1500)
      App.safe_reboot();
    this->snapshot_(up);
  }

  bool canHandle(AsyncWebServerRequest *r) const override {
    char b[AsyncWebServerRequest::URL_BUF_SIZE];
    StringRef u = r->url_to(b);
    return (r->method() == HTTP_GET && u == "/network.json") || (r->method() == HTTP_POST && u == "/network");
  }
  void handleRequest(AsyncWebServerRequest *r) override {
    if (r->method() == HTTP_GET) {
      std::string j;
      {
        LockGuard g(this->mutex_);
        j = this->json_;
      }
      r->send(200, "application/json", j.c_str());
      return;
    }
    if (r->arg("confirm") == "1") {
      LockGuard g(this->mutex_);
      this->confirmed_ = true;
      r->send(200, "text/plain", "ok");
      return;
    }
    if (r->hasArg("appsk")) {
      const std::string p = r->arg("appsk");
      bool ok = p.empty() || (p.size() >= 8 && p.size() <= 63);
      for (char ch : p)
        ok = ok && ch >= 32 && ch <= 126;
      if (ok) {
        LockGuard g(this->mutex_);
        this->new_ap_ = {};
        memcpy(this->new_ap_.psk, p.data(), p.size());
        this->ap_requested_ = true;
      }
      r->send(ok ? 200 : 400, "text/plain", ok ? "ok" : "invalid password");
      return;
    }
    Settings c{};
    const std::string mode = r->arg("mode");
    if (mode == "static") {
      if (!parse_(r, "ip", c.ip) || !parse_(r, "mask", c.mask) || !parse_(r, "gw", c.gw) || !parse_(r, "dns", c.dns) ||
          !valid_(c)) {
        r->send(400, "text/plain", "invalid addresses");
        return;
      }
    } else if (mode.empty() && r->arg("firmware") != "1" && r->arg("test_ap") != "1") {
      const std::string s = r->arg("ssid"), p = r->arg("psk");
      if (s.empty() || s.size() > 32 || (!p.empty() && (p.size() < 8 || p.size() > 64))) {
        r->send(400, "text/plain", "invalid data");
        return;
      }
      memcpy(c.ssid, s.data(), s.size());
      memcpy(c.psk, p.data(), p.size());
    }
    bool busy;
    {
      LockGuard g(this->mutex_);
      busy = this->busy_ || this->requested_;
      if (!busy) {
        this->new_ = c;
        this->ip_only_ = !mode.empty();
        this->ap_only_ = r->arg("test_ap") == "1";
        this->requested_ = true;
      }
    }
    r->send(busy ? 409 : 200, "text/plain", busy ? "trial in progress" : "ok");
  }

 protected:
  static bool ap_active_() {
    wifi_mode_t m = WIFI_MODE_NULL;
    esp_wifi_get_mode(&m);
    return m == WIFI_MODE_AP || m == WIFI_MODE_APSTA;
  }
  // applies the next time the fallback network starts
  void apply_ap_() {
    wifi::WiFiAP a = wifi::global_wifi_component->get_ap();
    a.set_password(this->ap_.psk[0] != '\0' ? std::string(this->ap_.psk) : this->firmware_ap_password_);
    wifi::global_wifi_component->set_ap(a);
  }
  static bool parse_(AsyncWebServerRequest *r, const char *name, uint32_t &out) {
    esp_ip4_addr_t a{};
    if (esp_netif_str_to_ip4(r->arg(name).c_str(), &a) != ESP_OK)
      return false;
    out = a.addr;
    return out != 0;
  }
  static bool valid_(const Settings &c) {
    const uint32_t ip = ntohl(c.ip), m = ntohl(c.mask), gw = ntohl(c.gw), host = ~m;
    if ((host & (host + 1)) != 0 || host < 3 || m == 0)  // non-contiguous or too narrow netmask
      return false;
    if ((ip & m) != (gw & m) || ip == gw || (ip >> 24) == 127 || (ip >> 24) >= 224)
      return false;
    return (ip & host) != 0 && (ip & host) != host && (gw & host) != 0 && (gw & host) != host;
  }
  static void on_connected_(void *arg, esp_event_base_t, int32_t, void *) {
    const Settings &c = static_cast<WifiSettings *>(arg)->settings_;
    esp_netif_t *n = esp_netif_get_handle_from_ifkey("WIFI_STA_DEF");
    if (n == nullptr)
      return;
    esp_netif_dhcpc_stop(n);
    esp_netif_ip_info_t i{};
    i.ip.addr = c.ip;
    i.netmask.addr = c.mask;
    i.gw.addr = c.gw;
    esp_netif_set_ip_info(n, &i);
    esp_netif_dns_info_t d{};
    d.ip.type = ESP_IPADDR_TYPE_V4;
    d.ip.u_addr.ip4.addr = c.dns;
    esp_netif_set_dns_info(n, ESP_NETIF_DNS_MAIN, &d);
  }
  void save_() {
    this->pref_.save(&this->data_);
    global_preferences->sync();
  }
  void finish_(uint8_t result) {
    this->data_.trial = {};
    this->data_.on_trial = 0;
    this->data_.result = result;
    this->save_();
  }
  void snapshot_(bool up) {
    char ssid[wifi::SSID_BUFFER_SIZE], esc[32 * 6 + 1], ap[32 * 6 + 1], mac[MAC_ADDRESS_PRETTY_BUFFER_SIZE], b[900];
    json_escape_into_buffer(esc, StringRef(wifi::global_wifi_component->wifi_ssid_to(ssid)));
    json_escape_into_buffer(ap, wifi::global_wifi_component->get_ap().get_ssid());
    const bool ap_up = ap_active_();
    const uint32_t remaining = this->simulating_ && millis() < TEST_AP_MS ? (TEST_AP_MS - millis()) / 1000 : 0;
    esp_netif_ip_info_t ip{};
    esp_netif_dns_info_t dns{};
    esp_netif_t *n = esp_netif_get_handle_from_ifkey("WIFI_STA_DEF");
    if (n != nullptr) {
      esp_netif_get_ip_info(n, &ip);
      esp_netif_get_dns_info(n, ESP_NETIF_DNS_MAIN, &dns);
    }
    snprintf(b, sizeof(b),
             "{\"ssid\":\"%s\",\"up\":%s,\"ip\":\"" IPSTR "\",\"mask\":\"" IPSTR "\",\"gw\":\"" IPSTR "\",\"dns\":\"" IPSTR
             "\",\"mac\":\"%s\",\"host\":\"%s\",\"trial\":%s,\"result\":%u,\"firmware\":%s,\"static\":%s,\"ap\":\"%s\",\"ap_up\":%s,\"ap_fw\":%s,\"simulating\":%u}",
             esc, up ? "true" : "false", IP2STR(&ip.ip), IP2STR(&ip.netmask), IP2STR(&ip.gw),
             IP2STR(&dns.ip.u_addr.ip4), get_mac_address_pretty_into_buffer(mac), App.get_name().c_str(),
             this->data_.on_trial ? "true" : "false", this->data_.result, this->data_.active.ssid[0] ? "false" : "true",
             this->settings_.ip ? "true" : "false", ap, ap_up ? "true" : "false", this->ap_.psk[0] ? "false" : "true", (unsigned) remaining);
    LockGuard g(this->mutex_);
    this->json_ = b;
    this->busy_ = this->data_.on_trial || this->simulating_ || this->restart_at_;
  }

  ESPPreferenceObject pref_;
  ESPPreferenceObject pref_ap_;
  ApData ap_{};
  ApData new_ap_{};
  std::string firmware_ap_password_;
  bool ap_requested_{false};
  Data data_{};
  Mutex mutex_;  // guards new_ap_, ap_requested_, new_, ip_only_, ap_only_, confirmed_, requested_, busy_, json_ (shared with the HTTP task)
  Settings settings_{};     // settings in use since boot, unchanged until restart
  Settings new_{};
  bool ip_only_{false};
  bool ap_only_{false};
  bool simulating_{false};
  bool confirmed_{false};
  bool requested_{false};
  bool busy_{false};
  std::string json_{"{}"};
  uint32_t up_since_{0};
  uint32_t restart_at_{0};
};

inline WifiSettings &instance() {
  static WifiSettings r;
  return r;
}
}  // namespace wifi_settings
