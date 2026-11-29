"""Minchu engine entry point.

    uvicorn minchu.main:app --reload --port 8000
"""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from . import api
from .config import settings
from .core import Core
from .db import init_db
from .realtime import Hub
from .seed import seed_if_empty, sync_demo_phone

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("minchu")


def create_app() -> FastAPI:
    hub = Hub()
    core = Core(hub)
    api.bind(core)
    tasks: list[asyncio.Task] = []

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        init_db()
        seed_if_empty()
        sync_demo_phone()
        core.load()
        settings.audio_dir.mkdir(parents=True, exist_ok=True)
        if settings.telegram_enabled:
            from .channels.telegram import TelegramBot

            core.telegram = TelegramBot(core)
            tasks.append(asyncio.create_task(core.telegram.run()))
        from . import ai

        tasks.append(asyncio.create_task(ai.verify()))
        tasks.append(asyncio.create_task(core.run()))
        for i in range(6):
            tasks.append(asyncio.create_task(core.delivery_worker(i)))
        enabled = [k for k, v in settings.integrations().items() if v["enabled"]]
        log.info("Minchu engine up · mode=%s · integrations: %s", core.mode, ", ".join(enabled))
        yield
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        core.mqtt.close()

    app = FastAPI(title="Minchu engine", version="1.0.0", lifespan=lifespan)
    origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins or ["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    settings.audio_dir.mkdir(parents=True, exist_ok=True)
    app.mount("/audio", StaticFiles(directory=str(settings.audio_dir)), name="audio")
    app.include_router(api.router)
    app.state.core = core
    return app


app = create_app()
