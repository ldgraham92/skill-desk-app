"""Coordinate native app updates with local skill work."""
import threading
from .job_control import checkpoint

class UpdateGate:
    def __init__(self):
        self.lock = threading.Lock()
        self.pending = False

        self.active = self.foreground = 0
        self.changed = threading.Condition(self.lock)

    def author(self, generate, *args, background=False):
        # A foreground request can start immediately. Do not start another
        # background call until the foreground work has drained.
        with self.changed:
            while background and self.foreground and not self.pending:
                checkpoint()
                self.changed.wait(.1)
            checkpoint()
            if self.pending: raise RuntimeError('An app update is ready to install. Reopen after updating.')
            self.active += 1
            if not background: self.foreground += 1
        try:
            return generate(*args)
        finally:
            with self.changed:
                self.active -= 1
                if not background: self.foreground -= 1
                self.changed.notify_all()

    def prepare(self, manager):
        with manager.lock:
            if getattr(getattr(manager, 'nearby', None), 'active', False):
                return {'ready': False, 'reason': 'Close nearby sharing before installing an app update.'}
            if manager.busy or manager.drafts:
                return {'ready': False, 'reason': 'Finish the skill job and install or discard its preview first.'}
            if not self.lock.acquire(blocking=False):
                return {'ready': False, 'reason': 'Waiting for description generation to finish.'}
            try:
                if self.active:
                    return {'ready': False, 'reason': 'Waiting for agent work to finish.'}
                self.pending = True
                return {'ready': True}
            finally: self.lock.release()

    def resume(self):
        with self.lock: self.pending = False
