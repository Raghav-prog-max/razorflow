"""The API and the model must agree on what the features are."""

import re
from pathlib import Path

from razorflow_ml.features import FEATURE_LABELS, FEATURE_NAMES

TS = Path(__file__).resolve().parents[3] / "apps" / "api" / "src" / "domain" / "risk-features.ts"


def test_feature_names_match_the_api():
    source = TS.read_text(encoding="utf8")
    block = source[source.index("FEATURE_NAMES = [") : source.index("] as const")]
    assert re.findall(r'"([a-z_0-9]+)"', block) == FEATURE_NAMES


def test_every_feature_has_a_label():
    assert set(FEATURE_LABELS) == set(FEATURE_NAMES)
