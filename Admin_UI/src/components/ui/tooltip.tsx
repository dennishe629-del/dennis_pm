import * as React from "react";
import { cn } from "@/lib/utils";

// 简化版 Tooltip - 无 radix 依赖，使用原生 title 或简单实现

interface TooltipProps {
  children: React.ReactNode;
  content?: string;
}

const TooltipContext = React.createContext<{
  open: boolean;
  setOpen: (open: boolean) => void;
} | null>(null);

const TooltipProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return <>{children}</>;
};

const Tooltip: React.FC<{ children: React.ReactNode; delayDuration?: number }> = ({
  children,
}) => {
  const [open, setOpen] = React.useState(false);
  return (
    <TooltipContext.Provider value={{ open, setOpen }}>
      {children}
    </TooltipContext.Provider>
  );
};

const TooltipTrigger: React.FC<React.HTMLAttributes<HTMLSpanElement>> = ({
  children,
  ...props
}) => {
  const context = React.useContext(TooltipContext);
  if (!context) return <span {...props}>{children}</span>;

  return (
    <span
      {...props}
      onMouseEnter={() => context.setOpen(true)}
      onMouseLeave={() => context.setOpen(false)}
    >
      {children}
    </span>
  );
};

const TooltipContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => {
  const context = React.useContext(TooltipContext);
  if (!context || !context.open) return null;

  return (
    <div
      className={cn(
        "absolute z-50 overflow-hidden rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-900 shadow-md",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

export { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent };
