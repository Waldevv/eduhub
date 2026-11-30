"use client";

import * as React from "react";
import { Info, type LucideIcon } from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import { cn } from "./utils";

interface InfoTipProps {
  children: React.ReactNode;
  className?: string;
  label?: string;
  side?: "top" | "right" | "bottom" | "left";
  /** ícone no lugar do "i" (por exemplo, um alerta) */
  icon?: LucideIcon;
}

/** Ícone "i" que explica uma parte da tela ao passar o mouse (ou focar com o teclado). */
export function InfoTip({ children, className, label = "Mais informações", side = "bottom", icon: Icon = Info }: InfoTipProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={cn(
            "inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-500 transition-colors hover:text-slate-600 focus-visible:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300",
            className,
          )}
        >
          <Icon className="h-4 w-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side={side} sideOffset={6} className="max-w-xs text-left leading-relaxed">
        {children}
      </TooltipContent>
    </Tooltip>
  );
}
