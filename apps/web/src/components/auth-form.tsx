"use client";

import { loginSchema, registerSchema } from "@gpi/validation";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Card, inputClass } from "./ui";

interface Values {
  email: string;
  password: string;
  name?: string;
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<Values>({ defaultValues: { email: "", password: "", name: "" } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    // The same Zod schemas as the API validate here, so messages match what the server would say.
    const parsed = (mode === "login" ? loginSchema : registerSchema).safeParse({
      ...values,
      locale,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === "email" || field === "password" || field === "name")
          form.setError(field, { message: issue.message });
      }
      return;
    }
    try {
      await api.request("POST", mode === "login" ? "/auth/login" : "/auth/register", {
        body: parsed.data,
      });
      await qc.invalidateQueries({ queryKey: ["me"] });
      router.replace("/dashboard");
    } catch (err) {
      setServerError(err instanceof Error ? err.message : t("error"));
    }
  });

  return (
    <main className="grid min-h-screen place-items-center p-6">
      <Card className="w-full max-w-sm">
        <h1 className="text-xl font-semibold">{t(mode === "login" ? "signIn" : "register")}</h1>
        <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">{t("appName")}</p>
        <form onSubmit={onSubmit} noValidate className="mt-5 space-y-4">
          {mode === "register" && (
            <Field label={t("name")} error={errors.name?.message}>
              <input className={inputClass} autoComplete="name" {...form.register("name")} />
            </Field>
          )}
          <Field label={t("email")} error={errors.email?.message}>
            <input
              className={inputClass}
              type="email"
              autoComplete="email"
              {...form.register("email")}
            />
          </Field>
          <Field label={t("password")} error={errors.password?.message}>
            <input
              className={inputClass}
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              {...form.register("password")}
            />
          </Field>
          {serverError && (
            <p role="alert" className="text-sm text-[var(--color-danger)]">
              {serverError}
            </p>
          )}
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-[var(--color-primary-foreground)] disabled:opacity-60"
          >
            {t(mode === "login" ? "signIn" : "register")}
          </button>
        </form>
        <p className="mt-4 text-sm text-[var(--color-muted-foreground)]">
          {t(mode === "login" ? "noAccount" : "haveAccount")}{" "}
          <Link
            className="font-medium text-[var(--color-primary)] underline"
            href={mode === "login" ? "/register" : "/login"}
          >
            {t(mode === "login" ? "register" : "signIn")}
          </Link>
        </p>
      </Card>
    </main>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {error && (
        <span role="alert" className="block text-xs text-[var(--color-danger)]">
          {error}
        </span>
      )}
    </label>
  );
}
