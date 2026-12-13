from datetime import datetime, timezone

from admin_metrics import aggregate_analysis_requests, aggregate_daily_metrics


def test_analysis_requests_group_by_week_and_classify_outcomes():
    result = aggregate_analysis_requests(
        [
            {"createdAt": "2026-01-05T10:00:00+00:00", "status": "success"},
            {"createdAt": "2026-01-06T10:00:00+00:00", "status": "failure"},
            {"createdAt": "2026-01-12T10:00:00+00:00", "status": "cancelled"},
            {"createdAt": "not-a-date", "status": "success"},
        ],
        interval="weekly",
    )

    assert result["buckets"] == [
        {
            "period": "2026-01-05",
            "totalAnalyses": 2,
            "successfulAnalyses": 1,
            "failedAnalyses": 1,
        },
        {
            "period": "2026-01-12",
            "totalAnalyses": 1,
            "successfulAnalyses": 0,
            "failedAnalyses": 1,
        },
    ]
    assert result["totals"] == {
        "totalAnalyses": 3,
        "successfulAnalyses": 1,
        "failedAnalyses": 2,
    }


def test_analysis_requests_group_by_eastern_date_near_utc_midnight():
    result = aggregate_analysis_requests(
        [
            {
                "createdAt": "2026-12-07T04:30:00+00:00",
                "completedAt": "2026-12-07T04:30:00+00:00",
                "status": "success",
            },
            {
                "createdAt": datetime(2026, 12, 7, 5, 30, tzinfo=timezone.utc),
                "completedAt": datetime(2026, 12, 7, 5, 30, tzinfo=timezone.utc),
                "status": "success",
            }
        ],
        interval="daily",
    )

    assert result["buckets"] == [
        {
            "period": "2026-12-06",
            "totalAnalyses": 1,
            "successfulAnalyses": 1,
            "failedAnalyses": 0,
        },
        {
            "period": "2026-12-07",
            "totalAnalyses": 1,
            "successfulAnalyses": 1,
            "failedAnalyses": 0,
        },
    ]


def test_analysis_requests_group_eastern_week_and_month_boundaries():
    weekly = aggregate_analysis_requests(
        [
            {"completedAt": "2026-12-07T04:30:00+00:00", "status": "success"},
            {"completedAt": "2026-12-07T05:30:00+00:00", "status": "failure"},
        ],
        interval="weekly",
    )
    monthly = aggregate_analysis_requests(
        [
            {"completedAt": "2026-12-01T04:30:00+00:00", "status": "success"},
            {"completedAt": "2026-12-01T05:30:00+00:00", "status": "failure"},
        ],
        interval="monthly",
    )

    assert weekly["buckets"] == [
        {
            "period": "2026-11-30",
            "totalAnalyses": 1,
            "successfulAnalyses": 1,
            "failedAnalyses": 0,
        },
        {
            "period": "2026-12-07",
            "totalAnalyses": 1,
            "successfulAnalyses": 0,
            "failedAnalyses": 1,
        },
    ]
    assert monthly["buckets"] == [
        {
            "period": "2026-11",
            "totalAnalyses": 1,
            "successfulAnalyses": 1,
            "failedAnalyses": 0,
        },
        {
            "period": "2026-12",
            "totalAnalyses": 1,
            "successfulAnalyses": 0,
            "failedAnalyses": 1,
        },
    ]


def test_analysis_requests_respect_eastern_daylight_saving_transition():
    result = aggregate_analysis_requests(
        [
            {"completedAt": "2026-03-08T04:30:00+00:00", "status": "success"},
            {"completedAt": "2026-03-08T07:30:00+00:00", "status": "success"},
        ],
        interval="daily",
    )

    assert [bucket["period"] for bucket in result["buckets"]] == [
        "2026-03-07",
        "2026-03-08",
    ]


def test_daily_metrics_group_into_months_and_derive_successes():
    result = aggregate_daily_metrics(
        [
            {"date": "2026-02-01", "totalAnalyses": 4, "totalFailures": 1},
            {"date": "2026-02-20", "totalAnalyses": 3, "totalFailures": 2},
            {"date": "missing", "totalAnalyses": 10, "totalFailures": 0},
        ],
        interval="monthly",
    )

    assert result["buckets"] == [
        {
            "period": "2026-02",
            "totalAnalyses": 7,
            "successfulAnalyses": 4,
            "failedAnalyses": 3,
        }
    ]


def test_daily_metrics_keep_existing_date_only_calendar_day():
    result = aggregate_daily_metrics(
        [{"date": "2026-12-07", "totalAnalyses": 2, "totalFailures": 0}],
        interval="daily",
    )

    assert result["buckets"][0]["period"] == "2026-12-07"


def test_daily_metrics_monthly_aggregation_uses_calendar_months():
    result = aggregate_daily_metrics(
        [
            {"date": "2026-11-30", "totalAnalyses": 2, "totalFailures": 1},
            {"date": "2026-12-01", "totalAnalyses": 3, "totalFailures": 0},
        ],
        interval="monthly",
    )

    assert result["buckets"] == [
        {
            "period": "2026-11",
            "totalAnalyses": 2,
            "successfulAnalyses": 1,
            "failedAnalyses": 1,
        },
        {
            "period": "2026-12",
            "totalAnalyses": 3,
            "successfulAnalyses": 3,
            "failedAnalyses": 0,
        },
    ]


def test_invalid_interval_is_rejected():
    try:
        aggregate_analysis_requests([], interval="yearly")
    except ValueError as exc:
        assert str(exc) == "interval must be daily, weekly, or monthly"
    else:
        raise AssertionError("invalid interval should raise ValueError")
