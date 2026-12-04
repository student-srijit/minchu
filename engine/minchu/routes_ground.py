"""GET /api/ground: the public citizen ground-truth layer (see ground.py). Registered by main.create_app."""

from __future__ import annotations

from fastapi import APIRouter, Query

from . import api, ground

router = APIRouter()


@router.get("/api/ground")
def ground_layer(minutes: int = Query(180, description="how far back to look; clamped to 1..1440")) -> dict:
    """What people on the ground report (lightning, damage, injuries), clustered, and whether it matches a tracked storm.
    Public and read-only. Never contains who reported, their notes or their phone numbers."""
    return ground.layer(api.core, minutes)
