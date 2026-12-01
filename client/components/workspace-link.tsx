"use client";

import NextLink from "next/link";
import type { ComponentProps } from "react";
import { pushWorkspaceView } from "../lib/navigation";

// These views are rendered by Workspace; their server page contains no data.
export function WorkspaceLink({ href, onClick, scroll, ...props }: Omit<ComponentProps<typeof NextLink>, "href"> & { href: string }) {
  return <NextLink {...props} href={href} scroll={scroll} prefetch={false} onClick={event => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
      || (props.target && props.target !== "_self") || !href.startsWith("/") || href.startsWith("//")) return;
    event.preventDefault();
    pushWorkspaceView(href);
    if (scroll !== false) window.scrollTo(0, 0);
  }} />;
}
