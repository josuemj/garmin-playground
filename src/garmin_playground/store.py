"""Almacenamiento en disco, idempotente: un JSON por actividad."""
from __future__ import annotations

import json
from pathlib import Path


class Store:
    def __init__(self, root: Path):
        self.root = Path(root)
        self.summaries = self.root / "activities"
        self.details = self.root / "details"
        self.splits = self.root / "splits"
        for d in (self.summaries, self.details, self.splits):
            d.mkdir(parents=True, exist_ok=True)

    def _w(self, path: Path, obj) -> None:
        path.write_text(json.dumps(obj, ensure_ascii=False, indent=1))

    def known_ids(self) -> set[int]:
        return {int(p.stem) for p in self.summaries.glob("*.json")}

    def has_details(self, aid: int) -> bool:
        return (self.details / f"{aid}.json").exists()

    def save_summary(self, a: dict) -> None:
        self._w(self.summaries / f"{a['activityId']}.json", a)

    def save_details(self, aid: int, d: dict) -> None:
        self._w(self.details / f"{aid}.json", d)

    def save_splits(self, aid: int, d: dict) -> None:
        self._w(self.splits / f"{aid}.json", d)

    def load_summaries(self) -> list[dict]:
        out = [json.loads(p.read_text()) for p in self.summaries.glob("*.json")]
        return sorted(out, key=lambda a: a.get("startTimeLocal", ""))

    def save_weight(self, w: dict) -> None:
        self._w(self.root / "weight.json", w)
