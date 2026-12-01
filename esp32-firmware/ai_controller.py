# ============================================
# ESP32 AI 指揮官 — EZ Start Kit+ MicroPython 韌體
# ============================================
# 透過 USB Web Serial (115200 baud) 接收單行 JSON 指令並控制硬體：
# - 紅 / 黃 / 藍 LED (使用 ezkit 的 led_*_pwm 支援 0~100% 亮度與閃爍)
# - 3 顆 WS2812 RGB 燈條 (單顆控制 / 彩虹 / 呼吸 / 警燈 / 閃光)
# - 蜂鳴器 (短嗶音 / 內建或自訂旋律)
# - OLED 128x64 螢幕 (支援繁體中文 oled_zh 與 100kHz SoftI2C 重試)
# - 繼電器 (GPIO 25)
# - 感測器回報 (DHT11 溫濕度 / 光敏電阻 / 旋鈕 / 按鈕 A, B)
# ============================================

import json
import sys
import time
try:
    import select
except ImportError:
    import uselect as select

_HAS_OLED = False
_EZKIT_LOADED = False
oled = None

try:
    from lib.ezkit import *
    _EZKIT_LOADED = True
    _HAS_OLED = oled is not None
except Exception:
    # 若板子上尚未上傳 lib/ezkit.py 或開機 I2C 暫時無回應，改用內建腳位初始化以免整支程式崩潰
    from machine import Pin, ADC, PWM, SoftI2C
    import dht
    import neopixel

    led_red_pwm = PWM(Pin(16), freq=1000, duty=0)
    led_yellow_pwm = PWM(Pin(12), freq=1000, duty=0)
    led_blue_pwm = PWM(Pin(13), freq=1000, duty=0)
    btn_a = Pin(5, Pin.IN, Pin.PULL_UP)
    btn_b = Pin(36, Pin.IN)
    light_sensor = ADC(Pin(39))
    light_sensor.atten(ADC.ATTN_11DB)
    potentiometer = ADC(Pin(34))
    potentiometer.atten(ADC.ATTN_11DB)
    buzzer = PWM(Pin(14), freq=1000, duty=0)
    dht_sensor = dht.DHT11(Pin(15))
    NUM_PIXELS = 3
    np = neopixel.NeoPixel(Pin(26), NUM_PIXELS)
    relay = Pin(25, Pin.OUT)
    relay.value(0)

    def np_fill(r, g, b):
        for i in range(NUM_PIXELS):
            np[i] = (r, g, b)
        np.write()

    def np_clear():
        np_fill(0, 0, 0)

    def hsv_to_rgb(h, s, v):
        h = h % 360
        c = v * s
        x = c * (1 - abs((h / 60) % 2 - 1))
        m = v - c
        if h < 60:
            r, g, b = c, x, 0
        elif h < 120:
            r, g, b = x, c, 0
        elif h < 180:
            r, g, b = 0, c, x
        elif h < 240:
            r, g, b = 0, x, c
        elif h < 300:
            r, g, b = x, 0, c
        else:
            r, g, b = c, 0, x
        return (int((r + m) * 255), int((g + m) * 255), int((b + m) * 255))

    try:
        try:
            from lib import ssd1306 as _ssd
        except ImportError:
            import ssd1306 as _ssd
        time.sleep_ms(120)
        _i2c = SoftI2C(sda=Pin(21), scl=Pin(22), freq=100000)
        for _ in range(2):
            try:
                oled = _ssd.SSD1306_I2C(128, 64, _i2c)
                _HAS_OLED = True
                break
            except OSError:
                time.sleep_ms(60)
    except Exception:
        oled = None
        _HAS_OLED = False

    try:
        from lib.zhfont import draw_text
    except Exception:
        def draw_text(oled_obj, x, y, text):
            if oled_obj is not None:
                oled_obj.text(str(text), x, y, 1)

spoll = select.poll()
spoll.register(sys.stdin, select.POLLIN)

_rx_buf = ""
_pending_cmds = []
_abort_flag = False


def _safe_oled_show():
    """100kHz SoftI2C 安全更新，遇偶發 ENODEV 自動重試一次。"""
    if oled is None:
        return
    for _ in range(2):
        try:
            oled.show()
            return
        except OSError:
            time.sleep_ms(20)


def _oled_banner(line1="ESP32 AI", line2="READY", line3="", line4=""):
    if oled is None:
        return
    try:
        oled.fill(0)
        if line1:
            draw_text(oled, 0, 0, str(line1)[:16])
        if line2:
            draw_text(oled, 0, 16, str(line2)[:16])
        if line3:
            draw_text(oled, 0, 32, str(line3)[:16])
        if line4:
            draw_text(oled, 0, 48, str(line4)[:16])
        _safe_oled_show()
    except Exception:
        pass


def _set_led_pwm(color, on, brightness=100):
    b = max(0, min(100, int(brightness)))
    duty = int(b * 1023 // 100) if on else 0
    if color in ("red", "all"):
        led_red_pwm.duty(duty)
    if color in ("yellow", "all"):
        led_yellow_pwm.duty(duty)
    if color in ("blue", "all"):
        led_blue_pwm.duty(duty)


def _all_hardware_off(clear_oled=False):
    _set_led_pwm("all", False, 0)
    for i in range(NUM_PIXELS):
        np[i] = (0, 0, 0)
    np.write()
    try:
        buzzer.duty(0)
    except Exception:
        pass
    try:
        relay.value(0)
    except Exception:
        pass
    if clear_oled:
        _oled_banner("ESP32 AI", "ALL OFF", "READY", "")


def _poll_serial_lines():
    """非阻塞讀取 stdin，若收到急停 (all_off / stop) 立即設定 _abort_flag。"""
    global _rx_buf, _abort_flag
    while spoll.poll(0):
        ch = sys.stdin.read(1)
        if not ch:
            break
        if ch in ("\n", "\r"):
            line = _rx_buf.strip()
            _rx_buf = ""
            if line:
                _pending_cmds.append(line)
                if '"all_off"' in line or '"stop"' in line:
                    _abort_flag = True
        else:
            if len(_rx_buf) < 4096:
                _rx_buf += ch


def _sleep_interruptible(ms):
    """可被急停指令中斷的延遲。回傳 True 代表被中斷。"""
    global _abort_flag
    target = time.ticks_add(time.ticks_ms(), max(0, int(ms)))
    while time.ticks_diff(target, time.ticks_ms()) > 0:
        _poll_serial_lines()
        if _abort_flag:
            return True
        rem = time.ticks_diff(target, time.ticks_ms())
        time.sleep_ms(15 if rem > 15 else max(1, rem))
    _poll_serial_lines()
    return _abort_flag


def _play_notes(notes):
    for item in notes:
        if _abort_flag:
            break
        freq = int(item.get("freq", 0))
        dur = max(20, min(3000, int(item.get("ms", 180))))
        if freq > 0:
            try:
                buzzer.freq(max(50, min(5000, freq)))
                buzzer.duty(380)
            except Exception:
                pass
        else:
            try:
                buzzer.duty(0)
            except Exception:
                pass
        _sleep_interruptible(dur)
        try:
            buzzer.duty(0)
        except Exception:
            pass
        if _sleep_interruptible(25):
            break
    try:
        buzzer.duty(0)
    except Exception:
        pass


BUILTIN_MELODIES = {
    "twinkle": [
        {"freq": 523, "ms": 220}, {"freq": 523, "ms": 220},
        {"freq": 784, "ms": 220}, {"freq": 784, "ms": 220},
        {"freq": 880, "ms": 220}, {"freq": 880, "ms": 220},
        {"freq": 784, "ms": 420},
        {"freq": 698, "ms": 220}, {"freq": 698, "ms": 220},
        {"freq": 659, "ms": 220}, {"freq": 659, "ms": 220},
        {"freq": 587, "ms": 220}, {"freq": 587, "ms": 220},
        {"freq": 523, "ms": 450},
    ],
    "mario": [
        {"freq": 659, "ms": 130}, {"freq": 659, "ms": 130},
        {"freq": 0, "ms": 110}, {"freq": 659, "ms": 130},
        {"freq": 0, "ms": 110}, {"freq": 523, "ms": 130},
        {"freq": 659, "ms": 150}, {"freq": 784, "ms": 280},
        {"freq": 392, "ms": 280},
    ],
    "alarm": [
        {"freq": 980, "ms": 140}, {"freq": 660, "ms": 140},
        {"freq": 980, "ms": 140}, {"freq": 660, "ms": 140},
        {"freq": 980, "ms": 140}, {"freq": 660, "ms": 140},
    ],
    "success": [
        {"freq": 523, "ms": 110}, {"freq": 659, "ms": 110},
        {"freq": 784, "ms": 110}, {"freq": 1047, "ms": 260},
    ],
    "error": [
        {"freq": 300, "ms": 160}, {"freq": 210, "ms": 280},
    ],
    "starwars": [
        {"freq": 440, "ms": 340}, {"freq": 440, "ms": 340},
        {"freq": 440, "ms": 340}, {"freq": 349, "ms": 250},
        {"freq": 523, "ms": 110}, {"freq": 440, "ms": 340},
        {"freq": 349, "ms": 250}, {"freq": 523, "ms": 110},
        {"freq": 440, "ms": 500},
    ],
}


def _run_rgb_effect(effect, duration_ms, r, g, b):
    duration_ms = max(300, min(10000, int(duration_ms)))
    if effect == "off":
        np_clear()
        return

    end_tick = time.ticks_add(time.ticks_ms(), duration_ms)
    step = 0
    while time.ticks_diff(end_tick, time.ticks_ms()) > 0:
        if _abort_flag:
            break
        if effect == "rainbow":
            for i in range(NUM_PIXELS):
                hue = (step * 12 + i * 90) % 360
                np[i] = hsv_to_rgb(hue, 1.0, 0.45)
            np.write()
            if _sleep_interruptible(45):
                break
        elif effect == "breathe":
            phase = (step % 40)
            ratio = (phase / 20.0) if phase < 20 else ((40 - phase) / 20.0)
            ratio = 0.05 + ratio * 0.95
            np_fill(int(r * ratio), int(g * ratio), int(b * ratio))
            if _sleep_interruptible(35):
                break
        elif effect == "police":
            if step % 2 == 0:
                np[0], np[1], np[2] = (180, 0, 0), (0, 0, 0), (0, 0, 200)
            else:
                np[0], np[1], np[2] = (0, 0, 200), (0, 0, 0), (180, 0, 0)
            np.write()
            if _sleep_interruptible(130):
                break
        elif effect == "flash":
            if step % 2 == 0:
                np_fill(r, g, b)
            else:
                np_clear()
            if _sleep_interruptible(140):
                break
        else:
            break
        step += 1


def _read_all_sensors():
    temp = None
    hum = None
    try:
        dht_sensor.measure()
        temp = dht_sensor.temperature()
        hum = dht_sensor.humidity()
    except Exception:
        pass
    light = light_sensor.read()
    pot = potentiometer.read()
    return {
        "temp": temp,
        "humidity": hum,
        "light": light,
        "pot": pot,
        "btn_a": 1 if btn_a.value() == 0 else 0,
        "btn_b": 1 if btn_b.value() == 0 else 0,
    }


def _emit(payload):
    sys.stdout.write(json.dumps(payload) + "\n")


def _handle_command(raw_line):
    global _abort_flag
    cmd_id = None
    try:
        cmd = json.loads(raw_line)
        cmd_id = cmd.get("id")
        ctype = cmd.get("type", "")
    except Exception as exc:
        _emit({"id": cmd_id, "ok": False, "error": "JSON parse error: " + str(exc)})
        return

    _abort_flag = False
    data = None

    try:
        if ctype == "ping":
            data = {"board": "EZ Start Kit+", "fw": "ai_controller_1.0", "oled": _HAS_OLED, "ezkit": _EZKIT_LOADED}

        elif ctype == "set_led":
            color = cmd.get("color", "red")
            on = bool(cmd.get("on", True))
            brightness = int(cmd.get("brightness", 100))
            _set_led_pwm(color, on, brightness)

        elif ctype == "blink_led":
            color = cmd.get("color", "red")
            times = max(1, min(30, int(cmd.get("times", 3))))
            on_ms = max(50, min(3000, int(cmd.get("on_ms", 250))))
            off_ms = max(50, min(3000, int(cmd.get("off_ms", 250))))
            brightness = max(1, min(100, int(cmd.get("brightness", 100))))
            for i in range(times):
                _set_led_pwm(color, True, brightness)
                if _sleep_interruptible(on_ms):
                    break
                _set_led_pwm(color, False, 0)
                if i < times - 1 and _sleep_interruptible(off_ms):
                    break

        elif ctype == "led_chase":
            rounds = max(1, min(15, int(cmd.get("rounds", 3))))
            step_ms = max(60, min(1000, int(cmd.get("step_ms", 140))))
            colors = ("red", "yellow", "blue")
            for _ in range(rounds):
                for c in colors:
                    _set_led_pwm("all", False, 0)
                    _set_led_pwm(c, True, 100)
                    if _sleep_interruptible(step_ms):
                        break
                if _abort_flag:
                    break
            _set_led_pwm("all", False, 0)

        elif ctype == "set_rgb":
            idx = int(cmd.get("index", -1))
            r = max(0, min(255, int(cmd.get("r", 0))))
            g = max(0, min(255, int(cmd.get("g", 0))))
            b = max(0, min(255, int(cmd.get("b", 0))))
            if idx < 0:
                np_fill(r, g, b)
            elif 0 <= idx < NUM_PIXELS:
                np[idx] = (r, g, b)
                np.write()

        elif ctype == "rgb_effect":
            effect = cmd.get("effect", "rainbow")
            duration_ms = int(cmd.get("duration_ms", 2500))
            r = max(0, min(255, int(cmd.get("r", 0))))
            g = max(0, min(255, int(cmd.get("g", 180))))
            b = max(0, min(255, int(cmd.get("b", 255))))
            _run_rgb_effect(effect, duration_ms, r, g, b)

        elif ctype == "buzzer_beep":
            freq = max(100, min(4000, int(cmd.get("freq", 880))))
            times = max(1, min(20, int(cmd.get("times", 1))))
            on_ms = max(40, min(2000, int(cmd.get("on_ms", 120))))
            off_ms = max(40, min(2000, int(cmd.get("off_ms", 100))))
            for i in range(times):
                try:
                    buzzer.freq(freq)
                    buzzer.duty(380)
                except Exception:
                    pass
                if _sleep_interruptible(on_ms):
                    break
                try:
                    buzzer.duty(0)
                except Exception:
                    pass
                if i < times - 1 and _sleep_interruptible(off_ms):
                    break
            try:
                buzzer.duty(0)
            except Exception:
                pass

        elif ctype == "play_melody":
            song = cmd.get("song", "custom")
            notes = BUILTIN_MELODIES.get(song) if song != "custom" else cmd.get("notes", [])
            if notes:
                _play_notes(notes)

        elif ctype == "oled_text":
            if oled is not None:
                lines = list(cmd.get("lines") or [])
                while len(lines) < 4:
                    lines.append("")
                oled.fill(0)
                for row, text in enumerate(lines[:4]):
                    if text:
                        draw_text(oled, 0, row * 16, str(text)[:16])
                _safe_oled_show()

        elif ctype == "oled_clear":
            if oled is not None:
                oled.fill(0)
                _safe_oled_show()

        elif ctype == "set_relay":
            relay.value(1 if cmd.get("on", False) else 0)

        elif ctype == "read_sensors":
            data = _read_all_sensors()

        elif ctype == "wait":
            _sleep_interruptible(max(50, min(10000, int(cmd.get("ms", 500)))))

        elif ctype in ("all_off", "stop"):
            _all_hardware_off(clear_oled=True)

        else:
            _emit({"id": cmd_id, "ok": False, "error": "Unknown type: " + str(ctype)})
            return

        if _abort_flag and ctype not in ("all_off", "stop"):
            _all_hardware_off(clear_oled=False)
            _emit({"id": cmd_id, "ok": False, "type": ctype, "error": "Aborted"})
        else:
            _emit({"id": cmd_id, "ok": True, "type": ctype, "data": data})
    except Exception as exc:
        _emit({"id": cmd_id, "ok": False, "type": ctype, "error": str(exc)})


def main():
    _all_hardware_off(clear_oled=False)
    _oled_banner("ESP32 AI", "GPT-6.2-SOL", "USB READY", "")
    _emit({"event": "ready", "board": "EZ Start Kit+"})

    while True:
        _poll_serial_lines()
        if _pending_cmds:
            line = _pending_cmds.pop(0)
            _handle_command(line)
        else:
            time.sleep_ms(12)


if __name__ == "__main__":
    main()
