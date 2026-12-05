import type { ButtonHTMLAttributes, ComponentProps, HTMLAttributes, InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cn } from "../lib/utils";

export function Button({
  className,
  variant = "default",
  size = "md",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "secondary" | "outline" | "ghost" | "destructive";
  size?: "sm" | "md";
}) {
  return <button className={cn(
    "inline-flex cursor-pointer items-center justify-center rounded-full font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45",
    size === "sm" ? "h-7 px-3 text-xs" : "h-8 px-3.5 text-xs",
    variant === "default" && "bg-primary text-primary-foreground shadow-sm hover:opacity-90",
    variant === "secondary" && "bg-secondary text-secondary-foreground hover:bg-accent",
    variant === "outline" && "border border-input bg-transparent text-foreground hover:bg-secondary",
    variant === "ghost" && "text-muted-foreground hover:bg-secondary hover:text-foreground",
    variant === "destructive" && "border border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/20",
    className,
  )} {...props} />;
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(
    "h-8 cursor-pointer rounded-full border border-input bg-background px-3 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45",
    className,
  )} {...props} />;
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(
    "h-8 rounded-lg border border-input bg-background px-2.5 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
    className,
  )} {...props} />;
}

export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn("rounded-2xl border border-border bg-card text-card-foreground", className)} {...props} />;
}

export function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={cn("inline-flex items-center rounded-full border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground", className)} {...props} />;
}

export function FileInput({ className, ...props }: ComponentProps<"input">) {
  return <input type="file" className={cn("sr-only", className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn("h-full w-full resize-none border-0 bg-transparent p-4 font-mono text-[12.5px] leading-6 text-foreground outline-none", className)} {...props} />;
}
