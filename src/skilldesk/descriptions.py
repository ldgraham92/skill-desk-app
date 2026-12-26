"""One opt-in description queue, independent of the filesystem watcher."""
import hashlib
import threading
from .durable_state import StateFile
from .job_control import cancellation, Cancelled


class Descriptions:
    def __init__(self, catalog, state, enabled):
        self.catalog, self.enabled = catalog, enabled
        self.settings = StateFile(state/'description-settings.json', {})
        self.stop = threading.Event()
        self.running = self.paused = False
        self.done = self.total = 0
        self.queue = set()

    def status(self):
        with self.catalog.lock:
            return dict(enabled=self.enabled, automatic=self.settings.value.get('automatic') is True,
                        missing=len(self.catalog.missing), running=self.running, paused=self.paused,
                        done=self.done, total=self.total)

    def known(self):
        return {key:hashlib.sha256(key.rpartition(':')[0].encode()).hexdigest()
                for key in self.catalog.missing}

    def control(self, action):
        with self.catalog.lock:
            if not self.enabled:
                raise ValueError('Description authoring is disabled by --no-author.')
            if action in ('on','off'):
                self.settings.save(dict(automatic=action=='on',known=list(self.known().values())))
            elif action == 'start' and not self.running:
                self.paused = False
                self.queue.clear()
                self.enqueue(self.catalog.missing)
            elif action in ('pause','cancel'):
                self.paused = action=='pause'
                if not self.paused: self.queue.clear()
                self.stop.set()
            else:
                raise ValueError('Choose an available description action.')
            return self.status()

    def discovered(self):
        with self.catalog.lock:
            if not self.enabled or not self.status()['automatic']: return
            known = set(self.settings.value.get('known',[]))
            new = {k:v for k,v in self.known().items() if v not in known}
            if new:
                self.settings.save(dict(automatic=True,known=sorted(known.union(new.values()))))
                if not self.paused: self.enqueue(new)

    def enqueue(self, keys):
        if not self.running:
            self.done = self.total = 0
            self.stop.clear()
        self.total += len(set(keys)-self.queue)
        self.queue.update(keys)
        if self.queue and not self.running:
            self.running = True
            threading.Thread(target=self.run,daemon=True).start()

    def run(self):
        try:
            with cancellation(self.stop):
                while True:
                    with self.catalog.lock:
                        if self.stop.is_set() or not self.queue: break
                        key = self.queue.pop()
                    self.catalog.write_current(key)
                    with self.catalog.lock: self.done += 1
                    self.catalog.notify()
        except Cancelled:
            pass
        finally:
            self.catalog.refresh(False)
            with self.catalog.lock:
                self.running = False
                if self.queue and not self.stop.is_set(): self.enqueue([])
            self.catalog.notify()
