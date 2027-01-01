import React, { useState } from "react";
import { twMerge } from "tailwind-merge";
import { FiEye, FiEyeOff } from "react-icons/fi";

interface PasswordInputProps {
  label: string;
  value?: string;
  className?: string;
  id?: string;
  autoComplete?: string;
  onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;
}

const PasswordInput: React.FC<PasswordInputProps> = ({
  label,
  onChange,
  value,
  className,
  id,
  autoComplete,
}) => {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="relative w-full">
      <input
        id={id}
        required
        value={value ?? ""}
        placeholder={label}
        aria-label={label}
        autoComplete={autoComplete}
        type={showPassword ? "text" : "password"}
        onChange={onChange}
        className={twMerge(
          "min-h-12 w-full rounded-lg bg-neutral-800 p-2.5 pr-12 text-base text-white outline-none focus:border-sky-500 sm:text-sm",
          className
        )}
      />
      <button
        type="button"
        aria-label={showPassword ? "Hide password" : "Show password"}
        className="absolute right-3 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-neutral-300 hover:bg-neutral-700 hover:text-white"
        onClick={() => setShowPassword((visible) => !visible)}
      >
        {showPassword ? <FiEyeOff size={20} /> : <FiEye size={20} />}
      </button>
    </div>
  );
};

export default PasswordInput;
