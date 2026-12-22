"use client";

import { ContextMenu } from "@base-ui/react/context-menu";
import { Menu } from "@base-ui/react/menu";
import { Copy, Forward, MoreHorizontal, Pencil, Pin, PinOff, Reply, Trash2 } from "lucide-react";
import { type ReactNode } from "react";
import { cn } from "@/lib/utils";

const popupClass = "min-w-40 max-w-[calc(100vw-1rem)] rounded-xl border border-slate-200 bg-white p-1.5 text-sm text-slate-800 shadow-lg outline-none";
const itemClass = "flex cursor-default items-center gap-2 rounded-md px-2.5 py-1.5 outline-none data-highlighted:bg-sky-50 data-highlighted:text-sky-950 data-disabled:opacity-40 [&_svg]:size-4";

export type MessageAction = "reply" | "copy" | "forward" | "edit" | "delete" | "pin" | { emoji: string };
type MessageActionProps = {
  canForward: boolean;
  canCopy?: boolean;
  canPin?: boolean;
  pinned?: boolean;
  canEdit: boolean;
  canDelete: boolean;
  reactions: readonly string[];
  activeReaction?: string;
  busy: boolean;
};
type OnAction = (action: MessageAction) => void;

function Items({ context, actions, onAction }: { context?: boolean; actions: MessageActionProps; onAction: OnAction }) {
  const Item = context ? ContextMenu.Item : Menu.Item;
  const Separator = context ? ContextMenu.Separator : Menu.Separator;
  return <>
    <Item className={itemClass} onClick={() => onAction("reply")}><Reply aria-hidden />Reply</Item>
    {actions.canCopy !== false && <Item className={itemClass} onClick={() => onAction("copy")}><Copy aria-hidden />Copy text</Item>}
    <Item className={itemClass} disabled={!actions.canForward || actions.busy} onClick={() => onAction("forward")}><Forward aria-hidden />Forward…</Item>
    {actions.canPin && <Item className={itemClass} disabled={actions.busy} onClick={() => onAction("pin")}>{actions.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}{actions.pinned ? "Unpin message" : "Pin message"}</Item>}
    {actions.canEdit && <Item className={itemClass} disabled={actions.busy} onClick={() => onAction("edit")}><Pencil aria-hidden />Edit</Item>}
    {actions.canDelete && <Item className={cn(itemClass, "text-rose-700")} disabled={actions.busy} onClick={() => onAction("delete")}><Trash2 aria-hidden />Delete</Item>}
    <Separator className="my-1 border-t border-slate-100" />
    <div role="group" aria-label="Reactions" className="grid grid-cols-6 gap-0.5">
      {actions.reactions.map((emoji) => <Item key={emoji} disabled={actions.busy} aria-label={`React ${emoji}`}
        className={cn("cursor-default rounded-md px-1 py-1.5 text-center outline-none data-highlighted:bg-sky-100 data-disabled:opacity-40",
          actions.activeReaction === emoji && "bg-sky-50 ring-1 ring-sky-600")}
        onClick={() => onAction({ emoji })}>{emoji}</Item>)}
    </div>
  </>;
}

export function MessageActionArea({ children, className, actions, onAction }: { children: ReactNode; className: string; actions?: MessageActionProps; onAction: OnAction }) {
  if (!actions) return <article className={className}>{children}</article>;
  return <ContextMenu.Root>
    <ContextMenu.Trigger render={<article />} className={className}>{children}</ContextMenu.Trigger>
    <ContextMenu.Portal>
      <ContextMenu.Positioner className="z-[60]" sideOffset={4} collisionPadding={8}>
        <ContextMenu.Popup className={popupClass} aria-label="Message actions"><Items context actions={actions} onAction={onAction} /></ContextMenu.Popup>
      </ContextMenu.Positioner>
    </ContextMenu.Portal>
  </ContextMenu.Root>;
}

export function MessageActionButton({ actions, onAction }: { actions: MessageActionProps; onAction: OnAction }) {
  return <Menu.Root>
    <Menu.Trigger aria-label="Message actions" className="-mt-0.5 shrink-0 rounded px-1 text-slate-600 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-sky-600">
      <MoreHorizontal aria-hidden className="size-4" />
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner className="z-[60]" side="bottom" align="end" sideOffset={4} collisionPadding={8}>
        <Menu.Popup className={popupClass} aria-label="Message actions"><Items actions={actions} onAction={onAction} /></Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>;
}
