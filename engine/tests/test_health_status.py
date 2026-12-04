from minchu.health import _add_status


def r(key, ok, detail="x"):
    return {"key": key, "label": key, "ok": ok, "ms": 1, "detail": detail, "kind": "free", "needs_key": False}


def test_open_meteo_down_but_backup_working_is_degraded_not_failed():
    out = {x["key"]: x for x in _add_status([r("open_meteo", False, "429"), r("met_no", True), r("overpass", False, "busy")])}
    assert out["open_meteo"]["status"] == "degraded" and "MET Norway" in out["open_meteo"]["detail"]
    assert out["met_no"]["status"] == "ok"
    assert out["overpass"]["status"] == "build"  # never counted in the headline


def test_both_weather_feeds_down_is_a_real_failure():
    out = {x["key"]: x for x in _add_status([r("open_meteo", False), r("met_no", False)])}
    assert out["open_meteo"]["status"] == "failed" and out["met_no"]["status"] == "failed"


def test_unconfigured_is_off():
    assert _add_status([r("groq", None)])[0]["status"] == "off"
