export interface Env {
  readonly DB: D1Database;
  readonly DOCS_BUCKET?: R2Bucket;
  readonly SYNC_HUB: DurableObjectNamespace;
  readonly ASSETS?: Fetcher;
  readonly ENVIRONMENT: string;
  readonly GITHUB_OAUTH_CLIENT_ID?: string;
  readonly GITHUB_OAUTH_CLIENT_SECRET?: string;
  readonly ALLOWED_GITHUB_LOGIN?: string;
  readonly SESSION_SECRET?: string;
  readonly GITHUB_APP_ID?: string;
  readonly GITHUB_APP_PRIVATE_KEY?: string;
  readonly GITHUB_WEBHOOK_SECRET?: string;
  readonly VAPID_PUBLIC_KEY?: string;
  readonly VAPID_PRIVATE_KEY?: string;
  readonly VAPID_SUBJECT?: string;
  readonly DEV_BYPASS_AUTH?: string;
}
