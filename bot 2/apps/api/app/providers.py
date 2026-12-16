from abc import ABC, abstractmethod
import random

class GameProvider(ABC):
    @abstractmethod
    def play_match(self, uid: str) -> dict: ...

class MockGameProvider(GameProvider):
    """Deterministic local simulator; outputs are always labeled simulated."""
    def play_match(self, uid: str) -> dict:
        seed = sum(map(ord, uid))
        rng = random.Random(seed + random.randint(0, 1_000_000))
        return {"simulated": True, "xp": rng.randint(80, 240), "duration_seconds": rng.randint(600, 1800)}

class OfficialGameProvider(GameProvider):
    def __init__(self):
        raise RuntimeError("Official provider disabled: requires documented, authorized provider API details.")

def get_provider():
    from .settings import settings
    if settings.provider == "official": return OfficialGameProvider()
    return MockGameProvider()
