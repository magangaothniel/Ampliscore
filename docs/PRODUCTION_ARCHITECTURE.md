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
