"use client";

import { ApiClient } from "@gpi/api-client";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { API_URL } from "@/lib/env";
import { StatusCard } from "./status-card";

export function SystemStatus() {
  const client = useMemo(() => new ApiClient({ baseUrl: API_URL }), []);
  const { data, isPending, isError, error } = useQuery({
    queryKey: ["health"],
    queryFn: () => client.health(),
    refetchInterval: 15_000,
  });

  if (isError) {
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        <StatusCard
          name="API"
          status="down"
          error={error instanceof Error ? error.message : "Unreachable"}
        />
        <StatusCard name="PostgreSQL" status="loading" />
        <StatusCard name="Redis" status="loading" />
      </div>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <StatusCard name="API" status={isPending ? "loading" : "up"} />
      <StatusCard
        name="PostgreSQL"
        status={data?.checks.postgres?.status ?? "loading"}
        {...(data?.checks.postgres?.latencyMs !== undefined
          ? { latencyMs: data.checks.postgres.latencyMs }
          : {})}
        {...(data?.checks.postgres?.error ? { error: data.checks.postgres.error } : {})}
      />
      <StatusCard
        name="Redis"
        status={data?.checks.redis?.status ?? "loading"}
        {...(data?.checks.redis?.latencyMs !== undefined
          ? { latencyMs: data.checks.redis.latencyMs }
          : {})}
        {...(data?.checks.redis?.error ? { error: data.checks.redis.error } : {})}
      />
    </div>
  );
}
