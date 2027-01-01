import { useState, type InputHTMLAttributes } from "react";

interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  /** So password managers know whether to fill one in or suggest one. */
  autoComplete: "current-password" | "new-password";
}

/** A password box with a button to check what was typed. It starts hidden. */
export function PasswordInput({ className = "", ...props }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        {...props}
        type={visible ? "text" : "password"}
        // While it's shown it is a text box, and those are corrected and sent to some spelling services.
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className={`${className} pr-16`}
      />
      <button
        type="button"
        aria-label={visible ? "Hide password" : "Show password"}
        aria-controls={props.id}
        onClick={() => setVisible(!visible)}
        className="absolute inset-y-0 right-0 rounded-md px-3 text-sm font-medium text-brand underline-offset-4 hover:underline"
      >
        {visible ? "Hide" : "Show"}
      </button>
    </div>
  );
}
