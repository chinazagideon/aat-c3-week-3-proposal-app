import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "quiet";

const STYLES: Record<Variant, string> = {
  primary: "bg-brand text-white not-disabled:hover:bg-brand-strong",
  secondary: "border border-field bg-surface text-ink not-disabled:hover:bg-canvas",
  quiet: "text-brand underline-offset-4 not-disabled:hover:underline",
};

export function buttonClass(variant: Variant = "primary") {
  return `inline-flex min-h-10 items-center justify-center rounded-md px-4 text-sm font-medium transition-colors disabled:opacity-55 ${STYLES[variant]}`;
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

export function Button({ variant = "primary", type = "button", ...props }: ButtonProps) {
  return <button type={type} className={buttonClass(variant)} {...props} />;
}
