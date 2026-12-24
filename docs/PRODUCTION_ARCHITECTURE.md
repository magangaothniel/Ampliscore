# Ampliscore service map

Solid connections represent the existing foundation. Dotted connections need activation or external verification. Check the activation checklist before a demo.

```mermaid
flowchart LR
  Web[Next.js on Vercel] --> DB[Supabase Auth and Postgres]
  iOS[Expo iOS] --> DB
  Web --> Stripe
  iOS -.-> Apple[Apple IAP and RevenueCat]
  Apple -.-> Web
  Web --> Resend
  Web -->|Syllabus| API
  iOS -.->|Syllabus| API
  Web -.->|Prediction, moderation and search| API
  subgraph Azure Central US
    ACR[Container Registry] --> API[Container Apps]
    API --> Blob[Private Blob Storage]
    API --> DI[Document Intelligence]
    API --> AOAI[Azure OpenAI gpt-5-4-mini]
    API --> Monitor[Application Insights]
    API -.-> Safety[AI Content Safety]
    API -.-> Search[AI Search]
    API -.-> Redis[Redis cache]
    Timer[Functions timer] -.-> Bus[Service Bus Standard]
    Bus -.-> Delivery[Function queue worker]
    Catalog[Catalog function] -.-> Blob
  end
  Catalog -.->|Approved aggregate data| DB
  Timer -.->|Eligible subscriber IDs| Web
  Delivery -.->|One digest per subscriber| Web
```

The website and iOS app use their signed-in user's database access for ordinary course operations. The web server checks subscription access and prediction usage. Queue messages contain a user ID and digest date. The catalog job reads an approved data feed separately from syllabus uploads. Shared setup links contain a snapshot of course details, categories and exam dates. Revocation stops future access to the snapshot. Existing copies belong to the recipient.

## Syllabus retention review

The parser stores a private copy before extraction. An unreadable file, a failed AI response or an abandoned review can still leave a copy. The parser reads the in-memory upload. Saved courses and shared snapshots do not require the blob. The next API deployment uses an account prefix and random identifier without the original filename. Old names remain unchanged.

The web account deletion handler removes Supabase data and avatars and requests a hard Auth deletion. The pending [cleanup migration](../web/src/lib/migrations/2026-12-23-syllabus-cleanup.sql) queues that deletion transactionally. A [disabled-by-default timer](../services/functions/README.md#account-closure-and-syllabus-files) removes recognized original uploads under the exact account prefix and checks again after a day. Neither the migration nor the worker has been activated. The privacy policy promises deletion within 30 days after account closure, subject to legal exceptions. The repository alone cannot confirm compliance.

1. With read access, run `bash scripts/azure/review-syllabus-retention.sh` from the checkout. Alternatively upload [syllabus_retention.py](../scripts/azure/syllabus_retention.py) alone to [Azure Cloud Shell](https://shell.azure.com/) in Bash mode and run `python3 syllabus_retention.py`. No local Azure installation is needed for Cloud Shell. Only share the JSON summary. It omits rule names, raw filters, tags and object paths. A nonzero exit indicates items in `review`. Missing settings and unsupported conditions require manual review. An empty list still requires the account closure test below.
2. Check `configurationReads` before interpreting `syllabusRules`. An empty list with a failed read means coverage is unknown. If Azure returns `ManagementPolicyNotFound`, no management policy is configured. For access denied, have an authorized reader check the configuration. If a property is omitted, verify it under Storage account → Data protection. Never infer that an omitted setting is disabled.
3. Check that `sevenDaySyllabusRule` is true for the proposed creation-based rule and review any warnings about other containers. Confirm public access is disabled. Check enabled lifecycle rules for block blobs under `syllabi/`, including legacy names. Check exclusions, versions, snapshots, soft delete and recovery settings. Allow time for asynchronous cleanup. A rule based on upload age alone does not establish deletion within 30 days after closure.
4. In staging, use fictional files for a completed import, failed scan and abandoned review. Verify the full retention timeline for each when the test account closes. Verify saved course data still works independently of the archived file. Record elapsed times without student details or object paths.
5. If coverage is missing, obtain approval for an expiration policy or an account-closure cleanup process and verify it in staging before rollout. Do not apply account-wide policies to unrelated containers. Review the public notice and any notification obligations before changing retention terms.
