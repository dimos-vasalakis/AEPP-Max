import type { Metadata } from "next";
import { Suspense } from "react";
import { NewPasswordForm } from "@/components/auth/NewPasswordForm";

export const metadata: Metadata = { title: "Νέος κωδικός · AEPP Max" };

export default function PasswordPage() {
  return (
    // The Λευκό theme, as the login page.
    <main
      data-theme="light"
      className="flex min-h-dvh items-center justify-center bg-bg p-4 text-text"
    >
      <Suspense>
        <NewPasswordForm />
      </Suspense>
    </main>
  );
}
