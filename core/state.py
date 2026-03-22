import time

class AppState:
    def __init__(self):
        self.unlocked = False
        self.pwd_hash = None
        self.progress = {}
        self.last_heartbeat = time.time()
        self.preview_generating = set()

state = AppState()