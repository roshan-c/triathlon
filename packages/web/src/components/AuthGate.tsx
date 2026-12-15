import { useEffect } from "react";
import type { ReactNode } from "react";
import { init, useAppState } from "../lib/store";
import { BrandMark, GitHubIcon, Spinner } from "./ui";

interface AuthGateProps {
  children: ReactNode;
}

export function AuthGate({ children }: AuthGateProps) {
  const state = useAppState();

  useEffect(() => {
    void init();
  }, []);

  if (state.authStatus === "loading") {
    return (
      <div className="flex h-full items-center justify-center bg-app text-muted">
        <div className="flex flex-col items-center gap-3">
          <BrandMark size={28} className="text-accent" />
          <div className="flex items-center gap-2 text-xs">
            <Spinner size={14} />
            Loading workspace…
          </div>
        </div>
      </div>
    );
  }

  if (state.authStatus === "unauthenticated") {
    return (
      <div className="auth-shell flex h-full items-center justify-center px-4">
        <div className="card w-full max-w-sm p-8 shadow-2xl">
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-elevated text-accent">
              <BrandMark size={24} />
            </div>
            <h1 className="text-lg font-semibold tracking-tight text-fg">Sign in to Triathlon</h1>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              Connect your GitHub account to sync issues, pull requests, and documents with your
              agents.
            </p>
          </div>
          {state.error !== null && (
            <div className="mb-4 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-[11px] text-danger">
              {state.error}
            </div>
          )}
          <a href="/api/auth/github/login" className="btn btn-primary h-9 w-full text-[13px]">
            <GitHubIcon size={15} />
            Continue with GitHub
          </a>
          <p className="mt-4 text-center text-[10.5px] text-dim">
            Sessions are cookie-based. Personal API tokens are available in Settings after sign-in.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
