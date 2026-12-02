import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cn } from "../lib/utils";

export function Button({ className, variant = "default", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "secondary" | "outline" | "ghost" }) {
  return <button className={cn("inline-flex h-9 items-center justify-center rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50", variant === "default" && "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90", variant === "secondary" && "bg-secondary text-secondary-foreground hover:bg-secondary/80", variant === "outline" && "border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground", variant === "ghost" && "hover:bg-accent hover:text-accent-foreground", className)} {...props} />;
}

export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn("rounded-xl border border-border bg-card text-card-foreground shadow-sm", className)} {...props} />;
}

export function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground", className)} {...props} />;
}

export function FileInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="file" className={cn("block w-full rounded-md border border-input bg-background px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1 file:text-sm file:font-medium", className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn("min-h-56 w-full resize-y rounded-lg border border-input bg-background p-3 font-mono text-xs leading-5 shadow-sm outline-none focus:ring-2 focus:ring-ring", className)} {...props} />;
}
