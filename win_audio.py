"""Capture the Windows default output and publish downsampled visualization frames."""
import logging
import os
import threading
import time

BANDS = 40
SAMPLES = 72
RESTART_AFTER = 4
ZERO = {'bands': [0] * BANDS, 'wave': [0] * SAMPLES, 'level': 0}
log = logging.getLogger(__name__)


class FrameAnalyzer:
    def __init__(self, np, rate, channels, block_size):
        self.np = np
        self.channels = channels
        self.window = np.hanning(block_size).astype(np.float32)
        self.norm = self.window.sum() / 2
        bins = np.fft.rfftfreq(block_size, 1 / rate)
        edges = np.geomspace(35, min(18000, rate * .46), BANDS + 1)
        self.bins = []
        for start, end in zip(edges[:-1], edges[1:]):
            low = max(1, min(len(bins)-1, int(np.searchsorted(bins, start))))
            high = max(low+1, min(len(bins), int(np.searchsorted(bins, end))))
            self.bins.append(slice(low, high))

    def __call__(self, raw):
        np = self.np
        samples = np.frombuffer(raw, dtype=np.float32).reshape(-1, self.channels)
        power = np.mean(samples * samples, axis=0)
        level = float(np.sqrt(power.max()))
        if level < 0.00015:
            return ZERO
        spectrum = np.abs(np.fft.rfft(samples * self.window[:, None], axis=0)).max(axis=1) / self.norm
        peaks = np.array([spectrum[band].max() for band in self.bins])
        scaled = np.round(np.clip((20 * np.log10(np.maximum(peaks, 1e-7)) + 68) / 62, 0, 1), 3)
        wave = samples[np.linspace(0, len(samples)-1, SAMPLES, dtype=int), int(power.argmax())]
        return {'bands': scaled.tolist(), 'wave': np.round(np.clip(wave, -1, 1), 3).tolist(),
                'level': round(min(1, level), 4)}


class AudioSpectrum:
    def __init__(self):
        self.lock = threading.Lock()
        self.worker = None
        self.until = 0
        self.status = 'starting' if os.name == 'nt' else 'unsupported'
        self.latest = (0, ZERO)

    def frame(self):
        now = time.monotonic()
        if os.name == 'nt':
            with self.lock:
                self.until = now + 4
                if self.worker is None or not self.worker.is_alive():
                    self.worker = threading.Thread(target=self.capture, name='WASAPI', daemon=True)
                    self.worker.start()
        captured, data = self.latest
        return {
            'status': self.status,
            **(data if self.status == 'ready' and now - captured < .5 else ZERO),
        }

    def capture(self):
        self.status = 'starting'
        try:
            import numpy as np
            import pyaudiowpatch as paw
        except ImportError:
            self.status = 'dependency'
            while time.monotonic() < self.until:
                time.sleep(.5)
            return

        while time.monotonic() < self.until:
            try:
                with paw.PyAudio() as audio:
                    device = audio.get_default_wasapi_loopback()
                    rate = int(device['defaultSampleRate'])
                    channels = int(device['maxInputChannels'])
                    block_size = max(1024, round(rate / 25))
                    analyzer = FrameAnalyzer(np, rate, channels, block_size)
                    self.latest = (0, ZERO)

                    def on_audio(raw, frames, time_info, flags):
                        if frames == block_size and raw:
                            self.latest = (time.monotonic(), analyzer(raw))
                        return None, paw.paContinue

                    with audio.open(format=paw.paFloat32, channels=channels, rate=rate,
                                    input=True, input_device_index=device['index'],
                                    frames_per_buffer=block_size, stream_callback=on_audio) as stream:
                        self.status = 'ready'
                        opened = time.monotonic()
                        while time.monotonic() < self.until and stream.is_active():
                            time.sleep(.18)
                            # PortAudio keeps the device list from when it started. After boot or
                            # a change of the default output, the open endpoint stops delivering
                            # audio, so a quiet stream is reopened to pick up the current device.
                            # A silent loopback also delivers nothing, so the reopen is harmless.
                            last = max(self.latest[0], opened)
                            if time.monotonic() - last > RESTART_AFTER:
                                break
                        else:
                            if time.monotonic() < self.until:
                                raise OSError('O fluxo de captação foi interrompido.')
            except Exception as exc:  # LookupError at boot, before the audio endpoints exist

                if self.status != 'unavailable':
                    log.warning('WASAPI Loopback: %s', exc)
                self.status = 'unavailable'
                time.sleep(1.5)
        self.status = 'starting'

