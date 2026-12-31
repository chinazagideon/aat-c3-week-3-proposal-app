import type { Metadata } from "next";
import { SetPassword } from "@/components/set-password";

export const metadata: Metadata = { title: "Choose a password | Koya Talent" };

export default function SetPasswordPage() {
  return <SetPassword />;
}
