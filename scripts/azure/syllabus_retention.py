"""Read-only Azure Cloud Shell report. Never list files or print raw policies."""

import json
import subprocess
import sys

RESOURCE = (
    "https://management.azure.com/subscriptions/064b7a7c-7d8a-46db-a802-27b0ee09a10b"
    "/resourceGroups/rg-ampliscore-prod/providers/Microsoft.Storage/storageAccounts/stampliscoreprod01"
)
API_VERSION = "2023-05-01"
PREFIX = "syllabi/"
AGE_FIELDS = ("daysAfterModificationGreaterThan", "daysAfterCreationGreaterThan",
              "daysAfterLastAccessTimeGreaterThan", "daysAfterLastTierChangeGreaterThan")


class ReadFailure(Exception):
    """Only pass fixed diagnostic labels to the report."""


def read_config(path):
    # ARM returns the properties envelope directly. CLI storage wrappers may
    # flatten or omit fields, and querying policy.rules there can return null.
    try:
        result = subprocess.run(
            ["az", "rest", "--method", "get", "--url",
             f"{RESOURCE}{path}?api-version={API_VERSION}",
             "--only-show-errors", "--output", "json"],
            check=True, capture_output=True, text=True, timeout=60,
        )
        response = json.loads(result.stdout)
    except subprocess.CalledProcessError as exc:
        detail = (exc.stderr or "").lower()
        if "authorizationfailed" in detail or "forbidden" in detail:
            raise ReadFailure("access denied") from None
        if "managementpolicynotfound" in detail and path == "/managementPolicies/default":
            raise ReadFailure("policy not configured") from None
        if "resourcenotfound" in detail or "not found" in detail:
            raise ReadFailure("resource not found") from None
        if "az login" in detail or "expiredauthenticationtoken" in detail:
            raise ReadFailure("sign-in required") from None
        raise ReadFailure("Azure request failed") from None
    except FileNotFoundError:
        raise ReadFailure("Azure CLI unavailable") from None
    except subprocess.TimeoutExpired:
        raise ReadFailure("request timed out") from None
    except (OSError, ValueError):
        raise ReadFailure("unreadable response") from None
    if not isinstance(response, dict) or not isinstance(response.get("properties"), dict):
        raise ReadFailure("missing properties")
    return response["properties"]


def flag(value):
    return value if isinstance(value, bool) else "unknown"


def recovery(value):
    if not isinstance(value, dict):
        return "unknown"
    days = value.get("days")
    return {"enabled": flag(value.get("enabled")),
            "days": days if type(days) is int else None}


def summarize_rule(rule):
    if not isinstance(rule, dict):
        return {"scope": "unknown"}
    definition = rule.get("definition") or {}
    filters = definition.get("filters") or {}
    prefixes = filters.get("prefixMatch") or []
    types = filters.get("blobTypes") or []
    if not isinstance(prefixes, list) or not all(isinstance(p, str) for p in prefixes):
        return {"scope": "unknown"}
    if not isinstance(types, list) or any(not isinstance(t, str) for t in types):
        return {"scope": "unknown"}
    if types and "blockBlob" not in types:
        return None
    if prefixes and not any(PREFIX.startswith(p) or p.startswith(PREFIX) for p in prefixes):
        return None
    covers = not prefixes or any(PREFIX.startswith(p) for p in prefixes)
    restricted = any(v for k, v in filters.items() if k not in ("prefixMatch", "blobTypes"))
    scope = "all syllabus paths" if covers and not restricted else "partial or filtered"
    if not types or rule.get("type") != "Lifecycle":
        scope = "unknown"
    summary = {"enabled": flag(rule.get("enabled")), "scope": scope,
               "syllabiOnly": bool(prefixes) and all(p.startswith(PREFIX) for p in prefixes)}
    for kind in ("baseBlob", "snapshot", "version"):
        action = ((definition.get("actions") or {}).get(kind) or {}).get("delete")
        if action is None:
            summary[kind] = "no deletion"
            continue
        ages = {field: action[field] for field in AGE_FIELDS
                if isinstance(action, dict) and type(action.get(field)) in (int, float)}
        summary[kind] = ages if ages and len(ages) == len(action) else "review condition"
    return summary


def report(read=read_config):
    diagnostics = {}

    def properties(label, path):
        try:
            result = read(path)
        except ReadFailure as exc:
            diagnostics[label] = str(exc)
            return {}
        if not isinstance(result, dict):
            diagnostics[label] = "missing properties"
            return {}
        diagnostics[label] = "read"
        return result

    public = properties("account", "").get("allowBlobPublicAccess")
    settings = properties("blobService", "/blobServices/default")
    policy = properties("lifecycle", "/managementPolicies/default").get("policy")
    rules = policy.get("rules") if isinstance(policy, dict) else None
    service = {
        "blob": settings.get("deleteRetentionPolicy"),
        "container": settings.get("containerDeleteRetentionPolicy"),
        "versions": settings.get("isVersioningEnabled"),
        "restore": settings.get("restorePolicy"),
    } if settings else {}
    summaries = []
    if isinstance(rules, list):
        for rule in rules:
            try:
                summary = summarize_rule(rule)
            except (TypeError, AttributeError):
                summary = {"scope": "unknown"}
            if summary:
                summaries.append(summary)
    recovery_settings = {
        "blobRecovery": recovery(service.get("blob")),
        "containerRecovery": recovery(service.get("container")),
        "pointInTimeRestore": recovery(service.get("restore")),
    }
    checks = []
    if public is not False:
        checks.append("Verify that public blob access is disabled.")
    if not service:
        checks.append("Blob recovery configuration unavailable.")
    elif flag(service.get("versions")) == "unknown" or any(
        setting == "unknown" or setting["enabled"] == "unknown" or
        (setting["enabled"] and setting["days"] is None)
        for setting in recovery_settings.values()
    ):
        checks.append("Some recovery settings are unknown. Check the storage account configuration.")
    if not isinstance(rules, list):
        reason = diagnostics["lifecycle"]
        if reason == "read":
            reason = "rules absent from response"
            diagnostics["lifecycle"] = reason
        checks.append(f"Lifecycle policy review required ({reason}).")
    else:
        complete = [r for r in summaries if r.get("enabled") is True and r["scope"] == "all syllabus paths"]
        if any(r.get("enabled") is True and r.get("syllabiOnly") is False and
               any(r[kind] != "no deletion" for kind in ("baseBlob", "version", "snapshot"))
               for r in summaries):
            checks.append("Deletion rule may affect other containers. Verify the syllabi/ prefix immediately.")
        for kind, label in (("baseBlob", "uploads"), ("version", "versions"), ("snapshot", "snapshots")):
            if not any(isinstance(r[kind], dict) for r in complete):
                checks.append(f"No confirmed deletion rule for all syllabus {label}. "
                              "Check whether these exist and how they expire.")
        if any(r["scope"] == "unknown" or "review condition" in r.values() for r in summaries):
            checks.append("Review unsupported rule details in Azure.")
    return {
        "configurationReads": diagnostics,
        "publicBlobAccessAllowed": flag(public),
        **recovery_settings,
        "versioning": flag(service.get("versions")),
        "syllabusRules": summaries,
        "sevenDaySyllabusRule": any(
            r.get("enabled") is True and r.get("scope") == "all syllabus paths" and
            r.get("syllabiOnly") and r.get("baseBlob") == {"daysAfterCreationGreaterThan": 7}
            for r in summaries
        ),
        "review": checks,
        "requiredFollowUp": "Verify deletion within 30 days of account closure, including recoverable copies. "
                            "Upload age alone cannot confirm that deadline.",
    }


if __name__ == "__main__":
    result = report()
    print(json.dumps(result, indent=2))
    if result["review"]:
        sys.exit(1)
