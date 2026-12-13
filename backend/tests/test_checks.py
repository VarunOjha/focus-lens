from lens.loader import checks, source


def run(focus_file):
    types, ruleset = focus_file.open()
    report = checks.check_conformance(focus_file.session, types, ruleset)
    if not report.blocked:
        source.create_src_view(focus_file.session, types, ruleset)
        checks.check_trust(focus_file.session, types, ruleset, report)
    return report


def rule_ids(report, severity=None):
    return {issue.rule_id for issue in report.issues if severity in (None, issue.severity)}


def test_clean_file_has_no_errors(focus_file):
    report = run(focus_file.write())
    assert report.version == "1.0"
    assert not report.blocked
    assert rule_ids(report, checks.ERROR) == set()
    assert report.checks_passed == report.checks_total


V1_2_COLUMNS = ("InvoiceId", "BillingAccountType", "SubAccountType", "PricingCurrency", "SkuMeter", "ServiceSubcategory",
                "CommitmentDiscountUnit")
V1_3_COLUMNS = ("ServiceProviderName", "HostProviderName", "AllocatedMethodId", "AllocatedResourceId")


def text_columns(names):
    return ", ".join(f"'x' AS {name}" for name in names)


def test_version_1_2_is_detected_from_its_columns(focus_file):
    report = run(focus_file.write(extra=text_columns(V1_2_COLUMNS)))
    assert report.version == "1.2"


def test_version_1_3_is_detected_from_its_columns(focus_file):
    report = run(focus_file.write(extra=text_columns(V1_2_COLUMNS + V1_3_COLUMNS)))
    assert report.version == "1.3"


def test_a_few_newer_columns_do_not_change_the_version(focus_file):
    report = run(focus_file.write(extra=text_columns(("BillingAccountType", "SubAccountType"))))
    assert report.version == "1.0"
    assert "unknown-column" in rule_ids(report, checks.INFO)


def test_contract_commitment_files_are_recognised(focus_file):
    focus_file.session.execute(
        f"COPY (SELECT 'c-1' AS ContractCommitmentId, 100.0 AS ContractCommitmentCost, 'USD' AS BillingCurrency) "
        f"TO '{focus_file.path}' (FORMAT parquet)"
    )
    types, _ = focus_file.open()
    issue = checks.other_dataset(types)
    assert issue.severity == checks.BLOCKER
    assert "Contract Commitment" in issue.title


def test_missing_core_column_blocks_the_load(focus_file):
    report = run(focus_file.write(exclude=("BilledCost",)))
    assert report.blocked
    assert [i.column_name for i in report.issues if i.severity == checks.BLOCKER] == ["BilledCost"]


def test_missing_optional_column_is_reported_but_loads(focus_file):
    report = run(focus_file.write(exclude=("Tags", "EffectiveCost")))
    missing = {i.column_name: i.severity for i in report.issues if i.rule_id == "column-missing"}
    assert not report.blocked
    assert missing == {"Tags": checks.INFO, "EffectiveCost": checks.ERROR}


def test_wrong_letter_case_is_a_warning_and_is_normalised(focus_file):
    report = run(focus_file.write(replace={"ChargeCategory": "'usage'"}))
    issue = next(i for i in report.issues if i.rule_id == "allowed-value")
    assert issue.severity == checks.WARNING
    assert focus_file.session.execute("SELECT DISTINCT charge_category FROM src").fetchall() == [("Usage",)]


def test_value_outside_allowed_list_is_an_error(focus_file):
    report = run(focus_file.write(replace={"ChargeCategory": "'Fee'"}))
    issue = next(i for i in report.issues if i.rule_id == "allowed-value")
    assert issue.severity == checks.ERROR
    assert issue.examples == [{"value": "Fee", "rows": 80}]


def test_text_nulls_count_as_nulls(focus_file):
    report = run(focus_file.write(replace={"PublisherName": "'NULL'"}))
    assert {"null", "text-null"} <= rule_ids(report)


def test_numbers_stored_as_text_are_a_warning_when_they_convert(focus_file):
    report = run(focus_file.write(replace={"ListCost": "'1.5'"}))
    issue = next(i for i in report.issues if i.rule_id == "type")
    assert issue.severity == checks.WARNING


def test_rounded_effective_cost_is_flagged(focus_file):
    report = run(focus_file.write(replace={"EffectiveCost": "round(EffectiveCost)"}))
    issue = next(i for i in report.issues if i.rule_id == "effective-rounded")
    assert issue.provider == "Acme Cloud"
    assert "rates" in issue.affects


def test_list_cost_arithmetic_is_checked(focus_file):
    report = run(focus_file.write(replace={"ListCost": "ListCost * 3"}))
    assert "listcost-arithmetic" in rule_ids(report, checks.WARNING)


def test_days_without_rows_are_reported(focus_file):
    report = run(focus_file.write(replace={
        "ChargePeriodStart": "CASE WHEN ChargePeriodStart = TIMESTAMP '2025-01-10' THEN TIMESTAMP '2025-01-11' ELSE ChargePeriodStart END",
    }))
    assert "coverage-gap" in rule_ids(report, checks.WARNING)


def test_identical_rows_are_a_note(focus_file):
    report = run(focus_file.write(replace={"ResourceId": "'vm-0'"}))
    issue = next(i for i in report.issues if i.rule_id == "identical-rows")
    assert issue.severity == checks.INFO
    assert issue.affected_rows == 60


def test_currency_must_match_its_format(focus_file):
    report = run(focus_file.write(replace={"BillingCurrency": "'usd'"}))
    issue = next(i for i in report.issues if i.rule_id == "format")
    assert issue.column_name == "BillingCurrency"
    assert issue.expected == "Text matching ^[A-Z]{3}$, for example USD."
    assert issue.examples == [{"value": "usd", "rows": 80}]


def test_every_issue_says_what_is_expected(focus_file):
    report = run(focus_file.write(
        exclude=("Tags", "ListCost"),
        replace={"ChargeCategory": "'Fee'", "PublisherName": "'NULL'", "EffectiveCost": "round(EffectiveCost)"},
        extra="1 AS Id",
    ))
    assert len(report.issues) >= 6
    assert all(issue.expected for issue in report.issues)
    assert {issue.provider for issue in report.issues} <= {None, "Acme Cloud"}
