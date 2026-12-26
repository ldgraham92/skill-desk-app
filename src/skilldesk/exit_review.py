"""Coordinate native close requests without persisting unfinished jobs."""
from .experience import tree_digest


class ExitReview:
    def __init__(self, manager, descriptions):
        self.manager = manager
        self.descriptions = descriptions
        self.decision = None

    def pending(self):
        for token,draft in list(self.manager.drafts.items()):
            for key,folder in draft['paths'].items():
                if key in draft.get('installed',{}): continue
                saved = draft.get('savedCopies',{}).get(key)
                if saved and saved[0] == tree_digest(folder) and saved[1].is_dir(): continue
                yield dict(draft=token,candidate=key)

    def review(self):
        self.decision = None
        with self.manager.lock:
            return dict(drafts=sum(1 for _ in self.pending()),
                        running=self.manager.busy or self.descriptions.running)

    def choose(self, choice):
        if choice not in ('stay','save','quit'): raise ValueError('Choose how to close Skill-Desk.')
        if choice == 'stay':
            self.decision = 'stay'
            return dict(stay=True)
        with self.manager.lock:
            if self.manager.busy:
                for event in self.manager.cancellations.values(): event.set()
                return dict(waiting=True)
            if self.descriptions.running:
                self.descriptions.control('cancel')
                return dict(waiting=True)
            if choice == 'save':
                for item in list(self.pending()): self.manager.save_draft(item)
            for token in list(self.manager.drafts): self.manager.discard(dict(draft=token))
            self.decision = 'continue'
            return dict(ready=True)
