'use client';

import {IntentRouteLink} from '@/components/intent-route-link';
import {createContext, useContext, type ComponentProps} from 'react';

export const CommerceRouteContext = createContext<((href: string) => void) | null>(null);

export function CommerceRouteLink(props: Omit<ComponentProps<typeof IntentRouteLink>, 'href' | 'onNavigate'> & {href: string}) {
  const navigate = useContext(CommerceRouteContext);
  return <IntentRouteLink {...props} onNavigate={event => {
    if (navigate) {
      event.preventDefault();
      navigate(props.href);
    }
  }} />;
}
