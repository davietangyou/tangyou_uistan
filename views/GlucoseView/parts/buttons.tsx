import React from "react";

type Props = React.ButtonHTMLAttributes<HTMLButtonElement> & { icon?: React.ReactNode; fullWidth?: boolean };

export function SecondaryButton({ children, icon, fullWidth = false, className = "", disabled, type = "button", ...rest }: Props) {
    return (
        <button
            {...rest}
            type={type}
            disabled={disabled}
            className={[
                "t-body inline-flex items-center justify-center gap-2 rounded-[16px]",
                "min-h-[56px] px-5 font-semibold",
                "border border-border bg-surface text-text-primary",
                "transition-[transform,background-color] duration-150 ease-out",
                "enabled:active:scale-[0.96]",
                disabled ? "cursor-not-allowed opacity-50" : "hover:bg-surface-subtle",
                fullWidth ? "w-full" : "",
                className,
            ].join(" ")}
        >
            {icon && <span aria-hidden="true">{icon}</span>}
            <span>{children}</span>
        </button>
    );
}
