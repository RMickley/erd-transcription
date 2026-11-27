"""identical -- exact-match baseline. See compute.py."""
from .compute import IdenticalResult, compute
from .step import IdenticalConfig, IdenticalStep

__all__ = ["IdenticalResult", "IdenticalConfig", "IdenticalStep", "compute"]
