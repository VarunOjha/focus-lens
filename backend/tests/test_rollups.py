import pytest

from lens.loader import rollups, source


def prepare(focus_file, **write):
    types, ruleset = focus_file.write(**write).open()
    source.create_src_view(focus_file.session, types, ruleset)
    rollups.compute(focus_file.session, "daily")
    return focus_file.session


def test_daily_rollup_keeps_the_file_total(focus_file):
    session = prepare(focus_file)
    billed, rows = session.execute("SELECT sum(billed), sum(row_count) FROM daily").fetchone()
    assert billed == pytest.approx(80 * 1.25)
    assert rows == 80


def test_tag_rollup_has_one_row_per_key_and_value(focus_file):
    session = prepare(focus_file)
    rollups.compute(session, "tag_daily")
    totals = session.execute("SELECT tag_key, tag_value, sum(billed) FROM tag_daily GROUP BY ALL ORDER BY 1").fetchall()
    assert totals == [("env", "prod", pytest.approx(100.0)), ("team", "a", pytest.approx(100.0))]


def test_resource_rollup_keeps_each_resource(focus_file):
    session = prepare(focus_file)
    rollups.compute(session, "resource_daily")
    assert session.execute("SELECT count(DISTINCT resource_id) FROM resource_daily").fetchone()[0] == 3


def test_a_spike_is_flagged_as_an_anomaly(focus_file):
    spike = "CASE WHEN ChargePeriodStart = TIMESTAMP '2025-01-18' THEN BilledCost * 40 ELSE BilledCost END"
    session = prepare(focus_file, replace={"BilledCost": spike})
    rollups.compute(session, "anomalies")
    flagged = session.execute("SELECT charge_date, cost, baseline FROM anomalies WHERE metric = 'billed'").fetchall()
    assert [(str(day), cost, baseline) for day, cost, baseline in flagged] == [("2025-01-18", pytest.approx(200.0), pytest.approx(5.0))]


def test_steady_spend_has_no_anomalies(focus_file):
    session = prepare(focus_file)
    rollups.compute(session, "anomalies")
    assert session.execute("SELECT count(*) FROM anomalies").fetchone()[0] == 0
