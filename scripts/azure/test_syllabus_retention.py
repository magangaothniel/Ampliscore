import json
import unittest
from unittest.mock import patch

from syllabus_retention import read_config, report


def lifecycle(prefix="syllabi/", enabled=True, **filters):
    return {"name": "private-rule", "enabled": enabled, "type": "Lifecycle",
            "definition": {
                "filters": {"prefixMatch": [prefix], "blobTypes": ["blockBlob"], **filters},
                "actions": {"baseBlob": {"delete": {"daysAfterModificationGreaterThan": 14}},
                            "version": {"delete": {"daysAfterCreationGreaterThan": 7}}},
            }}


def run(rules):
    responses = iter([False, {"blob": {"enabled": True, "days": 5}, "versions": True,
                              "container": {"enabled": False}, "restore": {"enabled": False}}, rules])
    return report(lambda *_: next(responses))


class RetentionTest(unittest.TestCase):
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
        execute.return_value.stdout = "null"
        report(read_config)
        commands = [call.args[0] for call in execute.call_args_list]
        self.assertEqual([c[3:c.index("--subscription")-2] for c in commands],
                         [["show"], ["blob-service-properties", "show"], ["management-policy", "show"]])
        self.assertTrue(all(c[:3] == ["az", "storage", "account"] for c in commands))
