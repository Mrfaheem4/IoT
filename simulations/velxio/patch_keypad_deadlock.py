"""Local fix for a deadlock in Velxio's ESP32 emulator (image digest in velxio.sh).

velxio.sh runs this inside the container on every start. It changes one file there,
/app/app/services/esp32_worker.py, and does nothing if the fix is already in.

The bug: a key press (sensor_update) takes _sensors_lock and then waits for QEMU's global
lock. QEMU's own thread holds the global lock and takes _sensors_lock on every pin change.
The Keypad library changes pins all the time, so after a few keys both threads wait for each
other and the simulated ESP32 stops for good. The fix moves the pin writes to after
_sensors_lock is released, as the worker already does for its infrared part.

Velxio is AGPL-3.0; this patch to it is offered under the same licence.
"""
import os
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/app/app/services/esp32_worker.py"
MARK = "# ecs-local-fix: keypad deadlock"

EDITS = [
    ("""            _ir_pending: list = []
            with _sensors_lock:
""", f"""            _ir_pending: list = []
            _kp_pending: list = []  {MARK}
            with _sensors_lock:
"""),
    ("""                            if _lock_iothread:
                                _lock_iothread(b'esp32_worker.py:keypad', 0)
                            try:
                                _keypad_apply(kp.set_held(cmd.get('pressed')))
                            finally:
                                if _unlock_iothread:
                                    _unlock_iothread()
""", """                            _kp_pending.append((kp, cmd.get('pressed')))
"""),
    ("""            for _g, _p in _ir_pending:
""", """            for _kp, _held in _kp_pending:
                if _lock_iothread:
                    _lock_iothread(b'esp32_worker.py:keypad', 0)
                try:
                    _keypad_apply(_kp.set_held(_held))
                finally:
                    if _unlock_iothread:
                        _unlock_iothread()

            for _g, _p in _ir_pending:
"""),
]

src = open(PATH, encoding="utf-8").read()
if MARK in src:
    print("keypad fix: already in place")
    sys.exit(0)
for old, new in EDITS:
    if src.count(old) != 1:
        sys.exit("keypad fix: this Velxio version is different, nothing changed. Check whether it still needs the fix.")
    src = src.replace(old, new)
compile(src, PATH, "exec")
tmp = PATH + ".ecs-new"
with open(tmp, "w", encoding="utf-8") as f:
    f.write(src)
os.replace(tmp, PATH)
print("keypad fix: applied")
