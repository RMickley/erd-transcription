"""Datensatz-Layout-Repo, abstrahiert konkrete data_dir und Dateinamen.

Erlaubt step6_jsons.py und (Phase 3) dem Dashboard-Backend, denselben Code
gegen 05-migration und 06-jsoned zu fahren - Wurzelpfad und Dateinamen sind
injizierbar. In step6_jsons.py wird root=SOURCE_ROOT, filenames=Filenames()
benutzt; im Dashboard kommen beide aus den Settings.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterator

from ..schemas import detect_schema, load_json

TASK_RE = re.compile(r"^[a-z]+$")
ID_RE = re.compile(r"^\d{3}$")


@dataclass(frozen=True)
class Filenames:
    """Kanonischer Dateinamen-Katalog pro Dataset-Ordner.

    Wird im Dashboard pro Settings-Aufruf neu instanziert; im step6_jsons.py
    werden die Defaults benutzt (Quell-Namen sind dort gepinnt).
    """
    submission_json: str = "submission.json"
    submission_nx: str = "submission.nx.json"
    submission_png: str = "submission.png"
    correction_json: str = "correction.json"
    correction_review_json: str = "correction_review.json"
    correction_png: str = "correction.png"
    correction_additive_json: str = "correction_additive.json"
    correction_additive_review_json: str = "correction_additive_review.json"
    curated_submission: str = "curated_submission.json"
    curated_correction: str = "curated_correction.json"
    curated_correction_additive: str = "curated_correction_additive.json"
    proof_json: str = "proof.json"
    proof_nx: str = "proof.nx.json"
    kommentar_txt: str = "kommentar.txt"
    reference_json: str = "reference.json"
    reference_nx: str = "reference.nx.json"
    reference_png: str = "reference.png"
    submission_manifest: str = "submission_check_manifest.json"
    correction_manifest: str = "correction_check_manifest.json"
    additive_manifest: str = "additive_check_manifest.json"
    final_manifest: str = "final_greenlight_manifest.json"
    fehlerklassen: str = "fehlerklassen.json"
    notation: str = "notation.json"


@dataclass
class DatasetRepo:
    """Iteration und Roh-Loads auf einem {task}/{NNN}-Layout.

    Profil-agnostisch: 05-migration und 06-jsoned benutzen identische
    Dateinamen; nur root unterscheidet sich.
    """
    root: Path
    filenames: Filenames = field(default_factory=Filenames)

    def iter_uids(self, task_filter: str | None = None
                  ) -> Iterator[tuple[str, str, Path]]:
        """Yields (task, id, dataset_dir) deterministisch sortiert.

        task_filter: nur Tasks mit name == task_filter (None = alle).
        """
        if not self.root.is_dir():
            return
        for task_dir in sorted(self.root.iterdir()):
            if not task_dir.is_dir() or not TASK_RE.match(task_dir.name):
                continue
            if task_filter is not None and task_dir.name != task_filter:
                continue
            for ds_dir in sorted(task_dir.iterdir()):
                if ds_dir.is_dir() and ID_RE.match(ds_dir.name):
                    yield (task_dir.name, ds_dir.name, ds_dir)

    def _load_with_schema(self, path: Path
                          ) -> tuple[dict, str | None] | None:
        if not path.is_file():
            return None
        try:
            obj = load_json(path)
        except (OSError, ValueError):
            return None
        if not isinstance(obj, dict):
            return None
        return obj, detect_schema(obj)

    def read_submission(self, uid: str
                        ) -> tuple[dict, str | None] | None:
        task, ds_id = uid.split("/", 1)
        return self._load_with_schema(
            self.root / task / ds_id / self.filenames.submission_json
        )

    def read_correction(self, uid: str
                        ) -> tuple[dict, str | None] | None:
        task, ds_id = uid.split("/", 1)
        return self._load_with_schema(
            self.root / task / ds_id / self.filenames.correction_json
        )

    def read_additive(self, uid: str
                      ) -> tuple[dict, str | None] | None:
        task, ds_id = uid.split("/", 1)
        return self._load_with_schema(
            self.root / task / ds_id / self.filenames.correction_additive_json
        )
