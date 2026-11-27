"""isomorph -- structural-isomorphism-modulo-labels. See compute.py."""
from .compute import IsomorphResult, compute
from .step import IsomorphConfig, IsomorphStep

__all__ = ["IsomorphResult", "IsomorphConfig", "IsomorphStep", "compute"]
