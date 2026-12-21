#!/usr/bin/env bash
# Owner-run, read-only. In Cloud Shell the Python file can also run by itself.
set -euo pipefail
exec python3 "$(dirname "$0")/syllabus_retention.py"
