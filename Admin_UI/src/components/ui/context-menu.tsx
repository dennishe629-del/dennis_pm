import * as React from "react";
import { cn } from "@/lib/utils";

// 简化版 ContextMenu - 无 radix 依赖

interface ContextMenuProps {
  children: React.ReactNode;
}

const ContextMenuContext = React.createContext<{
  open: boolean;
  setOpen: (open: boolean) => void;
  position: { x: number; y: number };
  setPosition: (pos: { x: number; y: number }) => void;
} | null>(null);

const ContextMenu: React.FC<ContextMenuProps> = ({ children }) => {
  const [open, setOpen] = React.useState(false);
  const [position, setPosition] = React.useState({ x: 0, y: 0 });
  return (
    <ContextMenuContext.Provider value={{ open, setOpen, position, setPosition }}>
      {children}
    </ContextMenuContext.Provider>
  );
};

const ContextMenuTrigger: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  children,
  ...props
}) => {
  const context = React.useContext(ContextMenuContext);
  if (!context) throw new Error("ContextMenuTrigger must be used within ContextMenu");

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    context.setPosition({ x: e.clientX, y: e.clientY });
    context.setOpen(true);
  };

  return (
    <div {...props} onContextMenu={handleContextMenu}>
      {children}
    </div>
  );
};

const ContextMenuContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...props
}) => {
  const context = React.useContext(ContextMenuContext);
  if (!context) throw new Error("ContextMenuContent must be used within ContextMenu");

  if (!context.open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-40"
        onClick={() => context.setOpen(false)}
      />
      <div
        className={cn(
          "fixed z-50 min-w-[8rem] overflow-hidden rounded-md border border-zinc-200 bg-white p-1 text-zinc-900 shadow-md",
          className
        )}
        style={{ left: context.position.x, top: context.position.y }}
        {...props}
      />
    </>
  );
};

const ContextMenuItem: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...props
}) => (
  <div
    className={cn(
      "relative flex cursor-pointer select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-zinc-100",
      className
    )}
    {...props}
  />
);

const ContextMenuLabel: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...props
}) => (
  <div className={cn("px-2 py-1.5 text-sm font-semibold text-zinc-700", className)} {...props} />
);

const ContextMenuSeparator: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
}) => <div className={cn("-mx-1 my-1 h-px bg-zinc-200", className)} />;

export {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
};
