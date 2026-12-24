import json
import subprocess
import unittest
from unittest.mock import patch

from syllabus_retention import RESOURCE, read_config, report


def lifecycle(prefix="syllabi/", enabled=True, **filters):
    return {"name": "private-rule", "enabled": enabled, "type": "Lifecycle",
            "definition": {
                "filters": {"prefixMatch": [prefix], "blobTypes": ["blockBlob"], **filters},
                "actions": {"baseBlob": {"delete": {"daysAfterModificationGreaterThan": 14}},
                            "version": {"delete": {"daysAfterCreationGreaterThan": 7}}},
            }}


def run(rules):
    responses = iter([
        {"allowBlobPublicAccess": False},
        {"deleteRetentionPolicy": {"enabled": True, "days": 5}, "isVersioningEnabled": True,
         "containerDeleteRetentionPolicy": {"enabled": False}, "restorePolicy": {"enabled": False}},
        {"policy": {"rules": rules}},
    ])
    return report(lambda *_: next(responses))


class RetentionTest(unittest.TestCase):
    def test_seven_day_rule_must_be_scoped_and_based_on_creation(self):
        rule = lifecycle()
        self.assertFalse(run([rule])["sevenDaySyllabusRule"])
        rule["definition"]["actions"]["baseBlob"]["delete"] = {"daysAfterCreationGreaterThan": 7}
        self.assertTrue(run([rule])["sevenDaySyllabusRule"])
        for prefixes in ([], ["syllabi"], ["syllabi/", "other/"]):
            rule["definition"]["filters"]["prefixMatch"] = prefixes
            result = run([rule])
            self.assertFalse(result["sevenDaySyllabusRule"])
            self.assertIn("other containers", result["review"][0])

    def test_full_coverage_still_requires_account_closure_check(self):
        summary = run([lifecycle(), lifecycle("catalog/")])
        self.assertEqual(len(summary["syllabusRules"]), 1)
        rule = summary["syllabusRules"][0]
        self.assertEqual(rule["baseBlob"]["daysAfterModificationGreaterThan"], 14)
        self.assertEqual(rule["version"]["daysAfterCreationGreaterThan"], 7)
        self.assertEqual(rule["snapshot"], "no deletion")
        self.assertEqual(summary["blobRecovery"]["days"], 5)
        self.assertEqual(len(summary["review"]), 1)
        self.assertIn("snapshots", summary["review"][0])
        self.assertIn("account closure", summary["requiredFollowUp"])

    def test_complete_rules_and_unrecognized_conditions(self):
        rule = lifecycle()
        actions = rule["definition"]["actions"]
        actions["snapshot"] = {"delete": {"daysAfterCreationGreaterThan": 14}}
        self.assertEqual(run([rule])["review"], [])
        actions["version"] = {"delete": {"private-condition": 12}}
        result = run([rule])
        self.assertNotIn("private", json.dumps(result))
        self.assertIn("versions", result["review"][0])

    def test_no_rule_names_paths_or_tag_values_in_report(self):
        summary = run([lifecycle("syllabi/private-student/"),
                       lifecycle(blobIndexMatch=[{"name": "private-tag", "value": "private-value"}]),
                       lifecycle(enabled=False)])
        self.assertNotIn("private", json.dumps(summary))
        self.assertIn("No confirmed", summary["review"][0])

    def test_unknown_and_missing_configuration_are_unresolved(self):
        summary = report(lambda *_: None)
        self.assertEqual(summary["publicBlobAccessAllowed"], "unknown")
        self.assertEqual(len(summary["review"]), 3)
        for rules in [[], [{"definition": "unexpected"}], [lifecycle("other/")]]:
            self.assertIn("No confirmed", run(rules)["review"][0])

    @patch("syllabus_retention.subprocess.run")
    def test_only_read_account_configuration(self, execute):
        execute.return_value.stdout = '{"properties":{}}'
        report(read_config)
        commands = [call.args[0] for call in execute.call_args_list]
        self.assertEqual([c[5].split("?")[0] for c in commands], [
            RESOURCE, RESOURCE + "/blobServices/default", RESOURCE + "/managementPolicies/default"])
        self.assertTrue(all(c[:5] == ["az", "rest", "--method", "get", "--url"] for c in commands))

    @patch("syllabus_retention.subprocess.run")
    def test_service_omissions_do_not_imply_disabled_or_missing_policy(self, execute):
        for code, reason in (("ManagementPolicyNotFound", "policy not configured"),
                             ("AuthorizationFailed", "access denied"),
                             ("ResourceNotFound", "resource not found"),
                             ("unknown", "Azure request failed")):
            execute.side_effect = [
                subprocess.CompletedProcess([], 0, '{"properties":{"allowBlobPublicAccess":false}}'),
                subprocess.CompletedProcess([], 0, '{"properties":{"deleteRetentionPolicy":{"enabled":false}}}'),
                subprocess.CalledProcessError(1, [], stderr=code + " private-path"),
            ]
            summary = report()
            self.assertIs(summary["publicBlobAccessAllowed"], False)
            self.assertIs(summary["blobRecovery"]["enabled"], False)
            for field in ("versioning", "containerRecovery", "pointInTimeRestore"):
                self.assertEqual(summary[field], "unknown")
            self.assertEqual(summary["configurationReads"]["lifecycle"], reason)
            self.assertNotIn("private-path", json.dumps(summary))

    @patch("syllabus_retention.subprocess.run")
    def test_empty_policy_differs_from_unreadable_configuration(self, execute):
        execute.return_value.stdout = '{"properties":{"policy":{"rules":[]}}}'
        self.assertEqual(report()["configurationReads"]["lifecycle"], "read")
        execute.return_value.stdout = '{"properties":{}}'
        self.assertEqual(report()["configurationReads"]["lifecycle"], "rules absent from response")
        execute.return_value.stdout = "invalid"
        self.assertEqual(report()["configurationReads"]["lifecycle"], "unreadable response")
