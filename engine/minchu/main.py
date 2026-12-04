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

from . import api, db, recovery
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
        info = db.summary()
        log.info(
            "Database ready: %s · %s · %d villages · %d people registered · %s",
            info["dialect"],
            info["url"] if info["persistent"] else "local file",
            info["villages"],
            info["people"],
            "persistent: data survives restarts" if info["persistent"] else "EPHEMERAL: this is a SQLite file, data is lost when a free host restarts (set DATABASE_URL to a free Postgres)",
        )
        recovery.recover_after_restart(core.clock.now())
        settings.audio_dir.mkdir(parents=True, exist_ok=True)
        if settings.telegram_enabled:
            from .channels.telegram import TelegramBot

            core.telegram = TelegramBot(core)
            tasks.append(asyncio.create_task(core.telegram.run()))
        from . import ai

        tasks.append(asyncio.create_task(ai.verify()))
        if settings.twilio_enabled:
            from .channels import twilio

            async def keep_verified_numbers() -> None:
                while True:
                    try:
                        n = await twilio.refresh_verified()
                        log.info("Twilio: %d number(s) verified in the console", n)
                    except Exception as exc:  # noqa: BLE001
                        log.warning("could not list Twilio verified numbers: %r", exc)
                    await asyncio.sleep(600)

            tasks.append(asyncio.create_task(keep_verified_numbers()))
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
        db.engine.dispose()  # hand every pooled connection back cleanly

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
    from . import routes_forecast  # field safety clock + speech, in their own router

    routes_forecast.bind(core)
    app.include_router(routes_forecast.router)
    from .routes_ground import router as ground_router  # citizen ground truth: GET /api/ground

    app.include_router(ground_router)
    from . import routes_webpush  # Web Push: browser notifications with one-tap I'm-safe buttons

    routes_webpush.bind(core)
    app.include_router(routes_webpush.router)
    from .routes_household import router as household_router  # households, dependants, individual safety

    app.include_router(household_router)
    from .routes_help import router as help_router  # help requests, live location, emergency calls

    app.include_router(help_router)
    app.state.core = core
    return app


app = create_app()
