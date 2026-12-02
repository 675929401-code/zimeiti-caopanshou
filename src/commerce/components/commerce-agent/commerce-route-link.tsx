'use client';

import Link from 'next/link';
import {createContext, useContext, type ComponentProps} from 'react';

export const CommerceRouteContext = createContext<((href: string) => void) | null>(null);

export function CommerceRouteLink(props: Omit<ComponentProps<typeof Link>, 'href' | 'onNavigate'> & {href: string}) {
  const navigate = useContext(CommerceRouteContext);
  return <Link {...props} onNavigate={event => {
    if (navigate) {
      event.preventDefault();
      navigate(props.href);
    }
  }} />;
}
