"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState, type ComponentPropsWithoutRef } from "react";

import styles from "./password-input.module.css";

type PasswordInputProps = Omit<ComponentPropsWithoutRef<"input">, "type"> & {
  id: string;
  fieldLabel?: string;
};

export function PasswordInput({
  fieldLabel = "password",
  className,
  ...props
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <div className={styles.field}>
      <input
        {...props}
        className={`${className ?? ""} ${styles.input}`}
        type={visible ? "text" : "password"}
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
      />
      <button
        type="button"
        aria-controls={props.id}
        aria-label={`${visible ? "Hide" : "Show"} ${fieldLabel}`}
        disabled={props.disabled}
        onClick={() => setVisible((current) => !current)}
        className={`${styles.toggle} rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-teal-700 disabled:opacity-50`}
      >
        <Icon size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
