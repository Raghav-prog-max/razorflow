"""The risk features, in the order the API sends them.

The source of truth is `apps/api/src/domain/risk-features.ts`; `test_contract.py`
fails if this list and the exported CSV header ever disagree.
"""

FEATURE_NAMES: list[str] = [
    "amount_log",
    "new_device",
    "device_velocity_1h",
    "geo_mismatch",
    "foreign_ip",
    "night_hour",
    "is_card",
    "is_upi",
    "customer_tenure_days",
    "customer_prior_payments",
    "amount_vs_customer_avg",
]

FEATURE_LABELS: dict[str, str] = {
    "amount_log": "High transaction value",
    "new_device": "New device",
    "device_velocity_1h": "Unusual transaction velocity",
    "geo_mismatch": "Geographic anomaly",
    "foreign_ip": "Request from outside India",
    "night_hour": "Odd-hours activity",
    "is_card": "Card payment",
    "is_upi": "UPI payment",
    "customer_tenure_days": "New customer",
    "customer_prior_payments": "No payment history",
    "amount_vs_customer_avg": "Far above this customer's usual spend",
}

# What a feature is replaced with to measure its contribution ("what if this were ordinary?").
NEUTRAL: dict[str, float] = {
    "new_device": 0.0,
    "device_velocity_1h": 0.0,
    "geo_mismatch": 0.0,
    "foreign_ip": 0.0,
    "night_hour": 0.0,
}

# Policy thresholds live in the API (classify()); these copies are only for the model card.
REVIEW_AT = 60
BLOCK_AT = 85
